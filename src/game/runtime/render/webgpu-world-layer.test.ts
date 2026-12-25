import { describe, expect, it, vi } from "vitest";
import { clampWebGPUScissor, createWebGPUSpritePass, planSpriteRuns } from "./webgpu-sprite-pass";
import { markCanvasChanged } from "./frozen-canvas";
import { createTownSignpostSprites } from "../town/town-signpost";
import { createWorldGpuLayer, resolveWorldRendererPlan } from "./world-gpu-layer";
import { nextWorldRendererSetting, worldRendererSettingLabel } from "./gpu-power-preference";
import { worldSpritesWanted } from "./world-sprites-wanted";
import { createWebGPUTilePool } from "./webgpu-tile-pool";
import { createSpriteRecorder, SPRITE_VERTEX_FLOATS, type SpriteBatch, type SpriteSource } from "./sprite-recorder";
import { setSpriteRecordingBackend, withGpuPortalVortex } from "./gpu-fx-hint";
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
  it("reuses the minimap texture and bindings on repaint and replaces them on resize", async () => {
    vi.stubGlobal("GPUShaderStage", { VERTEX: 1, FRAGMENT: 2 });
    vi.stubGlobal("GPUColorWrite", { ALL: 15 });
    vi.stubGlobal("GPUTextureUsage", { TEXTURE_BINDING: 1, COPY_DST: 2, RENDER_ATTACHMENT: 4 });
    vi.stubGlobal("GPUBufferUsage", { UNIFORM: 1, STORAGE: 2, COPY_DST: 4 });
    try {
      const copy = vi.fn();
      const device = {
        createShaderModule: vi.fn(), createBindGroupLayout: vi.fn(), createPipelineLayout: vi.fn(),
        createRenderPipelineAsync: async () => ({}), createSampler: vi.fn(),
        createTexture: ({ size }: { size: { width: number; height: number } }) =>
          ({ ...size, createView: () => ({}), destroy: vi.fn() }),
        createBuffer: ({ size }: { size: number }) => ({ size, destroy: vi.fn() }),
        createBindGroup: () => ({}), queue: { writeBuffer: vi.fn(), writeTexture: vi.fn(), copyExternalImageToTexture: copy },
      } as unknown as GPUDevice;
      const pass = await createWebGPUSpritePass(device, "rgba8unorm", null);
      const encoder = { setBindGroup: vi.fn(), setPipeline: vi.fn(), draw: vi.fn() } as unknown as GPURenderPassEncoder;
      const source = { width: 252, height: 252 } as HTMLCanvasElement;
      const recording = { vertices: new Float32Array(4 * SPRITE_VERTEX_FLOATS), quads: 1,
        batches: [makeBatch({ first: 0, count: 1, source })] };
      const render = () => pass.draw(encoder, recording, 780, 1688);
      render();
      render();
      expect(copy).toHaveBeenCalledTimes(1);
      const original = copy.mock.calls[0][1].texture;
      markCanvasChanged(source);
      render();
      expect(copy.mock.calls[1][1].texture).toBe(original);
      expect(pass.stats).toMatchObject({ allocations: 1, bindGroups: 1, uploads: 2 });
      source.width = source.height = 240;
      markCanvasChanged(source);
      copy.mockImplementationOnce(() => { throw new Error("source unavailable"); });
      expect(render).toThrow("source unavailable");
      render();
      expect(original.destroy).toHaveBeenCalledOnce();
      expect(copy.mock.calls[2][1].texture).not.toBe(original);
      expect(copy.mock.calls[3][1].texture).toBe(copy.mock.calls[2][1].texture);
      expect(pass.stats).toMatchObject({ allocations: 2, bindGroups: 2, uploads: 3 });
      expect(pass.stats.bytes()).toBe(240 * 240 * 4);
      pass.destroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps a sign at its fractional foot position with one cached sprite per direction", () => {
    const paint = new Proxy({} as Record<string, unknown>, { get: (obj, key: string) => obj[key] ?? (() => {}) });
    const createElement = vi.fn(() => ({ getContext: () => paint }));
    vi.stubGlobal("document", { createElement });
    const drawImage = vi.fn();
    const target = { getTransform: () => ({ a: 1.36, b: 0, c: 0, d: 1.36, e: 0, f: 0 }),
      save: vi.fn(), restore: vi.fn(), drawImage } as unknown as CanvasRenderingContext2D;
    const drawSign = createTownSignpostSprites();
    setSpriteRecordingBackend("webgpu");
    try {
      drawSign(target, 200.25, 400.75, "Town");
      drawSign(target, 200.5, 400.5, "Town");
      drawSign(target, 200.5, 400.5, "Town", true);
      expect(createElement).toHaveBeenCalledTimes(2);
      expect(drawImage).toHaveBeenCalledTimes(3);
      expect(drawImage.mock.calls[0][0]).toBe(drawImage.mock.calls[1][0]);
      expect(drawImage.mock.calls[0][0]).not.toBe(drawImage.mock.calls[2][0]);
      expect(drawImage.mock.calls[1][1] - drawImage.mock.calls[0][1]).toBe(.25);
      expect(drawImage.mock.calls[1][2] - drawImage.mock.calls[0][2]).toBe(-.25);
    } finally {
      setSpriteRecordingBackend(null);
      vi.unstubAllGlobals();
    }
  });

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
  function makeFakeDevice() {
    const copies: number[] = [];
    const createdLayers: number[] = [];
    const fakeTexture = {
      createView: vi.fn(() => ({ label: "view" })),
      destroy: vi.fn(),
    } as unknown as GPUTexture;
    const fakeDevice = {
      limits: { maxTextureArrayLayers: 64 },
      createTexture: vi.fn((desc: { size: { depthOrArrayLayers: number } }) => {
        createdLayers.push(desc.size.depthOrArrayLayers);
        return fakeTexture;
      }),
      queue: {
        copyExternalImageToTexture: vi.fn((_src, dst) => {
          const origin = dst.origin as { z?: number };
          copies.push(origin.z ?? -1);
        }),
      },
    } as unknown as GPUDevice;
    return { fakeDevice, copies, createdLayers };
  }

  it("prepares one neighboring tile per idle frame within the existing array", () => {
    const { fakeDevice, copies, createdLayers } = makeFakeDevice();
    const pool = createWebGPUTilePool(fakeDevice, 6, 3);
    const tile = (key: string) => ({ key, left: 0, top: 0, width: 640, height: 640,
      source: { width: 640, height: 640 } as HTMLCanvasElement });
    const [a, b, c, d] = ["a", "b", "c", "d"].map(tile);
    const floats = new Float32Array(24), uints = new Uint32Array(floats.buffer);
    for (let i = 1; i <= 3; i++) {
      expect(pool.sync([a], 390, 844, 1, floats, uints, [b, c, d]).count).toBe(1);
      expect(copies).toHaveLength(i);
    }
    expect(pool.sync([a, b, c], 390, 844, 1, floats, uints, [d]).count).toBe(3);
    expect(copies).toHaveLength(3);
    expect(createdLayers).toEqual([3]);
    pool.destroy();
  });

  it("shares exact ground edges at fractional camera positions and zoom", () => {
    const pool = createWebGPUTilePool(makeFakeDevice().fakeDevice, 4, 4);
    const source = { width: 640, height: 640 } as HTMLCanvasElement;
    const floats = new Float32Array(32), uints = new Uint32Array(floats.buffer);
    for (const zoom of [.337, .817, 1.112, 1.879]) {
      const tiles = [0, 1, 2, 3].map(i => ({ key: String(i), source,
        left: (i % 2) * 640 - 301.137, top: Math.floor(i / 2) * 640 - 427.95, width: 640, height: 640 }));
      expect(pool.sync(tiles, 800, 700, zoom, floats, uints).count).toBe(4);
      expect(floats[2]).toBe(floats[8]);
      expect(floats[3]).toBe(floats[17]);
      expect(floats[10]).toBe(Math.fround((1280 - 301.137) * zoom));
    }
    pool.destroy();
  });

  it("retains off-screen tiles in VRAM for zero-upload zoom-out and skips 1x1 placeholders", () => {
    const { fakeDevice, copies, createdLayers } = makeFakeDevice();
    const pool = createWebGPUTilePool(fakeDevice, 32, 16);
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
    expect(createdLayers).toEqual([16]);
    expect(copies).toHaveLength(1);
    const layerA = uints[4];

    // Same tile next frame: zero re-uploads.
    const r2 = pool.sync(frame1, 1280, 800, 1, floats, uints);
    expect(r2.count).toBe(1);
    expect(r2.viewChanged).toBe(false);
    expect(copies).toHaveLength(1);

    // Tile A goes off-screen while Tile B enters: Tile A stays cached in its layer, Tile B takes a free layer.
    const frame2: StaticWorldTileFrame[] = [
      { key: "m:2:0", source: realB, left: 0, top: 0, width: 640, height: 640 },
    ];
    const r3 = pool.sync(frame2, 1280, 800, 1, floats, uints);
    expect(r3.count).toBe(1);
    expect(r3.viewChanged).toBe(false);
    expect(uints[4]).not.toBe(layerA);
    expect(copies).toHaveLength(2);

    // Zooming back out brings Tile A back on-screen: zero re-upload and zero texture reallocation.
    const frame3: StaticWorldTileFrame[] = [
      { key: "m:0:0", source: realA, left: 0, top: 0, width: 640, height: 640 },
      { key: "m:2:0", source: realB, left: 640, top: 0, width: 640, height: 640 },
    ];
    const r4 = pool.sync(frame3, 1280, 800, 1, floats, uints);
    expect(r4.count).toBe(2);
    expect(r4.viewChanged).toBe(false);
    expect(uints[4]).toBe(layerA);
    expect(copies).toHaveLength(2);
    expect(fakeDevice.createTexture).toHaveBeenCalledTimes(1);
    pool.destroy();
  });

  it("evicts LRU off-screen layers when the pool is full without reallocating the GPU texture", () => {
    const { fakeDevice, copies } = makeFakeDevice();
    const pool = createWebGPUTilePool(fakeDevice, 2, 2);
    const tile = () => ({ width: 640, height: 640 }) as HTMLCanvasElement;
    const tA = tile(), tB = tile(), tC = tile();
    const floats = new Float32Array(64);
    const uints = new Uint32Array(floats.buffer);

    // Fill both layers (tA on frame 1, tB on frame 2).
    pool.sync([{ key: "m:0:0", source: tA, left: 0, top: 0, width: 640, height: 640 }], 1280, 800, 1, floats, uints);
    const layerA = uints[4];
    pool.sync([{ key: "m:1:0", source: tB, left: 0, top: 0, width: 640, height: 640 }], 1280, 800, 1, floats, uints);
    const layerB = uints[4];
    expect(layerA).not.toBe(layerB);

    // Frame 3 shows tC + tB: tB is visible this frame, so LRU must evict tA (never tB!).
    const r3 = pool.sync([
      { key: "m:2:0", source: tC, left: 0, top: 0, width: 640, height: 640 },
      { key: "m:1:0", source: tB, left: 640, top: 0, width: 640, height: 640 },
    ], 1280, 800, 1, floats, uints);
    expect(r3.count).toBe(2);
    expect(r3.viewChanged).toBe(false);
    expect(uints[4]).toBe(layerA);
    expect(uints[12]).toBe(layerB);
    expect(copies).toHaveLength(3);
    expect(fakeDevice.createTexture).toHaveBeenCalledTimes(1);
    pool.destroy();
  });
});

describe("world renderer selection & fallback chain", () => {
  it("resolves query override and explicit Graphics Renderer settings", () => {
    expect(resolveWorldRendererPlan(null, "auto")).toEqual({ tryWebGPU: true, tryWebGL: true });
    expect(resolveWorldRendererPlan(null, "auto", true)).toEqual({ tryWebGPU: false, tryWebGL: true });
    expect(resolveWorldRendererPlan(null, "webgpu", true)).toEqual({ tryWebGPU: true, tryWebGL: true });
    expect(resolveWorldRendererPlan("webgpu", "auto", true)).toEqual({ tryWebGPU: true, tryWebGL: true });
    expect(resolveWorldRendererPlan(null, "webgl")).toEqual({ tryWebGPU: false, tryWebGL: true });
    expect(resolveWorldRendererPlan(null, "canvas")).toEqual({ tryWebGPU: false, tryWebGL: false });
    expect(resolveWorldRendererPlan("webgl", "auto")).toEqual({ tryWebGPU: false, tryWebGL: true });
    expect(resolveWorldRendererPlan("canvas", "auto")).toEqual({ tryWebGPU: false, tryWebGL: false });
    expect(resolveWorldRendererPlan("webgpu", "canvas")).toEqual({ tryWebGPU: true, tryWebGL: true });
    expect(nextWorldRendererSetting("auto")).toBe("webgpu");
    expect(nextWorldRendererSetting("webgpu")).toBe("webgl");
    expect(nextWorldRendererSetting("webgl")).toBe("canvas");
    expect(nextWorldRendererSetting("canvas")).toBe("auto");
    expect([
      worldRendererSettingLabel("auto"),
      worldRendererSettingLabel("webgpu"),
      worldRendererSettingLabel("webgl"),
      worldRendererSettingLabel("canvas"),
    ]).toEqual(["Auto", "WebGPU", "WebGL", "Canvas 2D"]);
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

describe("GPU portal vortex recording", () => {
  it.each(["webgpu", "webgl"] as const)("emits a full 0..1 portal UV quad at fractional zoom on %s", backend => {
    const recorder = createSpriteRecorder(() => null);
    const fakeCtx = {
      canvas: { width: 1920, height: 1080 },
      getTransform: () => ({ a: 1.581, b: 0, c: 0, d: 1.581, e: 12.37, f: 45.83 }),
      getLineDash: () => [],
      globalAlpha: 1,
      imageSmoothingEnabled: false,
      globalCompositeOperation: "source-over",
      fillStyle: "#000",
      strokeStyle: "#000",
      filter: "none",
      shadowBlur: 0,
      shadowColor: "rgba(0, 0, 0, 0)",
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      font: "10px sans-serif",
      textAlign: "start",
      textBaseline: "alphabetic",
      direction: "inherit",
      lineWidth: 1,
      lineCap: "butt",
      lineJoin: "miter",
      miterLimit: 10,
      lineDashOffset: 0,
      imageSmoothingQuality: "low",
      letterSpacing: "0px",
    } as unknown as CanvasRenderingContext2D;

    recorder.begin(fakeCtx, true);
    setSpriteRecordingBackend(backend);
    try {
      withGpuPortalVortex(false, 1.5, () => {
        recorder.context.fillStyle = "#5ad4ff";
        recorder.context.fillRect(100.3, 200.7, 92, 118);
      });
    } finally {
      setSpriteRecordingBackend(null);
    }

    const rec = recorder.finish();
    expect(rec.quads).toBe(1);
    expect(rec.batches).toHaveLength(1);
    expect(rec.batches[0].stencil).toBe(0);
    expect(rec.batches[0].fx?.mode).toBe(4);
    // Vertices must carry full 0..1 UVs (never 0,0 from stencil path fallback).
    const uvs = [0, 1, 2, 3].map(i => [rec.vertices[i * SPRITE_VERTEX_FLOATS + 2], rec.vertices[i * SPRITE_VERTEX_FLOATS + 3]]);
    expect(uvs).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]]);
  });
});
