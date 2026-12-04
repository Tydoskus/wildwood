import { describe, expect, it, vi } from "vitest";
import { clampWebGPUScissor, planSpriteRuns } from "./webgpu-sprite-pass";
import { createWorldGpuLayer, resolveWorldRendererPlan } from "./world-gpu-layer";
import { nextWorldRendererSetting, worldRendererSettingLabel } from "./gpu-power-preference";
import { worldSpritesWanted } from "./world-sprites-wanted";
import { createWebGPUTilePool } from "./webgpu-tile-pool";
import type { SpriteBatch, SpriteSource } from "./sprite-recorder";
import type { StaticWorldLayer, StaticWorldLayerFrame, StaticWorldTileFrame } from "./world-gpu-types";
import type { WebGPUWorldLayerInstance } from "./webgpu-world-layer";

function makeBatch(overrides: Partial<SpriteBatch> & { first: number; count: number }): SpriteBatch {
  return {
    source: null,
    smooth: false,
    blend: "normal",
    radial: null,
    ring: null,
    linear: false,
    scissor: null,
    stencil: 0,
    ...overrides,
  };
}

describe("WebGPU multi-texture sprite batch merging", () => {
  it("merges interleaved textures and filter/mode switches into one run up to maxSlots", () => {
    const texA = { id: "a" } as unknown as SpriteSource;
    const texB = { id: "b" } as unknown as SpriteSource;
    const texC = { id: "c" } as unknown as SpriteSource;
    const batches: SpriteBatch[] = [
      makeBatch({ source: texA, smooth: false, first: 0, count: 3 }),
      makeBatch({ source: texB, smooth: true, first: 3, count: 2 }),
      makeBatch({ source: null, ring: [0.5, 0.02], first: 5, count: 1 }),
      makeBatch({ source: texA, smooth: true, first: 6, count: 4 }),
      makeBatch({ source: texC, smooth: false, first: 10, count: 2 }),
    ];

    const runs = planSpriteRuns(batches, 8);
    expect(runs).toHaveLength(1);
    expect(runs[0].firstQuad).toBe(0);
    expect(runs[0].quadCount).toBe(12);
    expect(runs[0].sources).toEqual([texA, texB, null, texC]);
    expect(runs[0].entries.map(e => e.slot)).toEqual([0, 1, 2, 0, 3]);
  });

  it("splits runs when distinct textures exceed slot budget, or when blend/stencil/scissor changes", () => {
    const sources = Array.from({ length: 5 }, (_, i) => ({ id: i }) as unknown as SpriteSource);
    const batches: SpriteBatch[] = [
      makeBatch({ source: sources[0], first: 0, count: 1 }),
      makeBatch({ source: sources[1], first: 1, count: 1 }),
      makeBatch({ source: sources[2], first: 2, count: 1 }), // overflows 2-slot cap
      makeBatch({ source: sources[2], blend: "add", first: 3, count: 1 }),
      makeBatch({ source: sources[2], blend: "add", stencil: 1, first: 4, count: 1 }),
      makeBatch({ source: sources[2], blend: "add", stencil: 1, scissor: [0, 0, 100, 100], first: 5, count: 1 }),
    ];

    const runs = planSpriteRuns(batches, 2);
    expect(runs).toHaveLength(5);
    expect(runs.map(r => [r.firstQuad, r.quadCount])).toEqual([
      [0, 2],
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 1],
    ]);
  });

  it("clamps scissor rects strictly to attachment bounds and drops empty rects", () => {
    expect(clampWebGPUScissor([-10, -5, 50, 40], 100, 100)).toEqual([0, 0, 50, 40]);
    expect(clampWebGPUScissor([80, 90, 150, 120], 100, 100)).toEqual([80, 90, 20, 10]);
    expect(clampWebGPUScissor([100, 0, 120, 50], 100, 100)).toBeNull();
    expect(clampWebGPUScissor([20, 30, 10, 40], 100, 100)).toBeNull();
  });
});

describe("WebGPU ground tile array pool", () => {
  it("reuses array layers across walking and skips 1x1 placeholders", () => {
    const copies: number[] = [];
    const fakeTexture = {
      createView: vi.fn(() => ({ label: "view" })),
      destroy: vi.fn(),
    } as unknown as GPUTexture;
    const fakeDevice = {
      limits: { maxTextureArrayLayers: 64 },
      createTexture: vi.fn(() => fakeTexture),
      queue: {
        copyExternalImageToTexture: vi.fn((_src, dst) => {
          const origin = dst.origin as { z?: number };
          copies.push(origin.z ?? -1);
        }),
      },
    } as unknown as GPUDevice;

    const pool = createWebGPUTilePool(fakeDevice, 32);
    const tileCanvas = (size: number) => ({ width: size, height: size }) as HTMLCanvasElement;
    const realA = tileCanvas(640);
    const realB = tileCanvas(640);
    const placeholder = tileCanvas(1);

    const floats = new Float32Array(64);
    const uints = new Uint32Array(floats.buffer);

    const frame1: StaticWorldTileFrame[] = [
      { key: "m:0:0", source: realA, left: 0, top: 0, width: 640, height: 640 },
      { key: "m:1:0", source: placeholder, left: 640, top: 0, width: 640, height: 640 },
    ];
    const r1 = pool.sync(frame1, 1280, 800, 1, floats, uints);
    expect(r1.count).toBe(1);
    expect(r1.viewChanged).toBe(true);
    expect(copies).toHaveLength(1);
    const layerA = uints[4];

    // Same tile next frame: zero re-uploads.
    const r2 = pool.sync(frame1, 1280, 800, 1, floats, uints);
    expect(r2.count).toBe(1);
    expect(r2.viewChanged).toBe(false);
    expect(copies).toHaveLength(1);

    // Tile A scrolls off-screen, tile B enters: reclaims tile A's layer without allocating a new GPU texture.
    const frame2: StaticWorldTileFrame[] = [
      { key: "m:2:0", source: realB, left: 0, top: 0, width: 640, height: 640 },
    ];
    const r3 = pool.sync(frame2, 1280, 800, 1, floats, uints);
    expect(r3.count).toBe(1);
    expect(r3.viewChanged).toBe(false);
    expect(uints[4]).toBe(layerA);
    expect(fakeDevice.createTexture).toHaveBeenCalledTimes(1);
    pool.destroy();
  });
});

describe("world renderer selection & fallback chain", () => {
  it("resolves query override and explicit Graphics Renderer settings", () => {
    expect(resolveWorldRendererPlan(null, "auto")).toEqual({ tryWebGPU: true, tryWebGL: true });
    expect(resolveWorldRendererPlan(null, "auto", true)).toEqual({ tryWebGPU: false, tryWebGL: true });
    expect(resolveWorldRendererPlan("webgpu", "auto", true)).toEqual({ tryWebGPU: true, tryWebGL: true });
    expect(resolveWorldRendererPlan(null, "webgl")).toEqual({ tryWebGPU: false, tryWebGL: true });
    expect(resolveWorldRendererPlan(null, "canvas")).toEqual({ tryWebGPU: false, tryWebGL: false });
    expect(resolveWorldRendererPlan("webgl", "auto")).toEqual({ tryWebGPU: false, tryWebGL: true });
    expect(resolveWorldRendererPlan("canvas", "auto")).toEqual({ tryWebGPU: false, tryWebGL: false });
    expect(resolveWorldRendererPlan("webgpu", "canvas")).toEqual({ tryWebGPU: true, tryWebGL: true });
    expect(nextWorldRendererSetting("auto")).toBe("webgl");
    expect(nextWorldRendererSetting("webgl")).toBe("canvas");
    expect(nextWorldRendererSetting("canvas")).toBe("auto");
    expect([worldRendererSettingLabel("auto"), worldRendererSettingLabel("webgl"), worldRendererSettingLabel("canvas")])
      .toEqual(["Auto", "WebGL", "Canvas 2D"]);
  });

  it("enables GPU world sprites on WebGPU for desktop Safari and Firefox, while keeping WebGL gated", () => {
    const firefox = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0", maxTouchPoints: 0, gpu: {} };
    const safari = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15", maxTouchPoints: 0, gpu: {} };
    expect(worldSpritesWanted("", firefox, "webgpu")).toBe(true);
    expect(worldSpritesWanted("", safari, "webgpu")).toBe(true);
    expect(worldSpritesWanted("", firefox, "webgl")).toBe(false);
    expect(worldSpritesWanted("", safari, "webgl")).toBe(false);
    expect(worldSpritesWanted("?sprites=0", firefox, "webgpu")).toBe(false);
  });

  it("activates WebGPU first and falls back to WebGL if WebGPU is unavailable or fails at runtime", async () => {
    const fakeCanvas = {} as HTMLCanvasElement;
    let glActive = false;
    const glRender = vi.fn(() => glActive);
    const fakeWebGL = (): StaticWorldLayer => ({
      renderer: "webgl",
      prepare: () => { glActive = true; return true; },
      active: () => glActive,
      hide: () => { glActive = false; },
      invalidate: () => {},
      render: glRender,
      setWanted: (on) => { glActive = on; },
    });

    // Case 1: WebGPU unavailable -> automatic WebGL fallback.
    const fallbackLayer = createWorldGpuLayer(fakeCanvas, {
      search: () => "",
      readSetting: () => "auto",
      initWebGPU: async () => null,
      createWebGL: fakeWebGL,
    })!;
    expect(await fallbackLayer.ready!()).toBe("webgl");
    expect(fallbackLayer.activeRenderer?.()).toBe("webgl");

    // Case 2: WebGPU succeeds, then fails mid-frame -> automatic WebGL fallback.
    let gpuActive = true;
    const gpuDestroy = vi.fn(() => { gpuActive = false; });
    let shouldFail = false;
    const fakeWebGPU: WebGPUWorldLayerInstance = {
      renderer: "webgpu",
      prepare: () => gpuActive,
      active: () => gpuActive,
      activeRenderer: () => (gpuActive ? "webgpu" : "canvas2d"),
      hide: () => {},
      invalidate: () => {},
      render: () => !shouldFail,
      endFrame: vi.fn(),
      lost: () => false,
      destroy: gpuDestroy,
      adapterDescription: () => "Apple M3",
      overlay: { draw: null },
    };

    const layer = createWorldGpuLayer(fakeCanvas, {
      search: () => "",
      readSetting: () => "auto",
      initWebGPU: async () => fakeWebGPU,
      createWebGL: fakeWebGL,
    })!;
    expect(await layer.ready!()).toBe("webgpu");
    expect(layer.activeRenderer?.()).toBe("webgpu");
    const sampleFrame: StaticWorldLayerFrame = { backgroundColor: "#000", width: 800, height: 600, dpr: 1, zoom: 1, tiles: [] };
    expect(layer.render(sampleFrame)).toBe(true);

    shouldFail = true;
    expect(layer.render(sampleFrame)).toBe(true);
    expect(gpuDestroy).toHaveBeenCalledOnce();
    expect(layer.activeRenderer?.()).toBe("webgl");
    expect(glRender).toHaveBeenCalled();

    // Case 3: Device loss drops permanently to WebGL on recover() without crash-looping WebGPU.
    let deviceLost = false;
    const initSpy = vi.fn(async () => ({
      ...fakeWebGPU,
      prepare: () => !deviceLost,
      active: () => !deviceLost,
      lost: () => deviceLost,
      destroy: vi.fn(),
    }));
    const lostLayer = createWorldGpuLayer(fakeCanvas, {
      search: () => "",
      readSetting: () => "auto",
      isAppleMobile: () => false,
      initWebGPU: initSpy,
      createWebGL: fakeWebGL,
    })!;
    expect(await lostLayer.ready!()).toBe("webgpu");
    deviceLost = true;
    expect(lostLayer.recover?.()).toBe(true);
    expect(lostLayer.activeRenderer?.()).toBe("webgl");
    expect(initSpy).toHaveBeenCalledTimes(1);

    // Case 4: Explicit setting switch to Canvas 2D disables GPU layers cleanly.
    layer.setRendererMode?.("canvas");
    expect(layer.active()).toBe(false);
    expect(layer.activeRenderer?.()).toBe("canvas2d");
  });
});
