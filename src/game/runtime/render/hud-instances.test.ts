import { afterEach, describe, expect, it, vi } from "vitest";
import { createCanvasPrimitives } from "../../canvas";
import { createCanvasAtlas } from "./canvas-atlas";
import { setCameraZoomPreference } from "./camera-zoom-preference";
import { setSpriteRecordingBackend } from "./gpu-fx-hint";
import { healthBarWidth } from "./health-bar-layout";
import { createHudInstances, HUD_WRITER, packHudBatch, type HudContext } from "./hud-instances";
import { DAMAGE_ZOOM, FOCUS_ZOOM, hudRasterScale, hudZoom } from "./hud-scale";
import { plateSize } from "./nameplate-scale";
import { createSpriteRecorder, SPRITE_VERTEX_FLOATS } from "./sprite-recorder";
import { createWebGLHudInstances, planHudRuns } from "./webgl-hud-instances";
import { planSpriteRuns } from "./webgpu-sprite-pass";

afterEach(() => {
  setSpriteRecordingBackend(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function page(width = 512, height = 512) {
  return { canvas: { width, height } as HTMLCanvasElement, x: 45, y: 8, width: 36, height: 22 };
}

const from = {
  canvas: { width: 780, height: 1600 },
  getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  getLineDash: () => [],
} as unknown as CanvasRenderingContext2D;

function recording() {
  const recorder = createSpriteRecorder(() => null);
  recorder.begin(from, false, true);
  const ctx = recorder.context as HudContext;
  return { ctx, recorder, write: ctx[HUD_WRITER]! };
}

describe("floating HUD recording", () => {
  it("keeps ordinary WebGL when either instancing or isolated vertex state is unavailable", () => {
    const compile = vi.fn();
    for (const supported of ["ANGLE_instanced_arrays", "OES_vertex_array_object"]) {
      const gl = { getExtension: (name: string) => name === supported
        ? { drawArraysInstancedANGLE: vi.fn(), createVertexArrayOES: vi.fn() } : null };
      expect(createWebGLHudInstances(gl as unknown as WebGLRenderingContext, compile)).toBeNull();
    }
    expect(compile).not.toHaveBeenCalled();
  });

  it("reserves space for scientific notation without moving the ends on each hit", () => {
    expect(healthBarWidth(78, "117 / 300")).toBe(78);
    const wide = healthBarWidth(78, "9.98e117 / 9.99e117");
    expect(wide).toBeGreaterThan(100);
    expect(healthBarWidth(78, "1 / 9.99e117")).toBe(wide);
  });

  it("keeps full opacity precision, culls offscreen glyphs and leaves ordinary vertices contiguous", () => {
    const { recorder, ctx, write } = recording();
    const cell = page();
    ctx.fillRect(10, 20, 3, 8);
    ctx.globalAlpha = .37;
    write(cell, -3, -9);
    write(cell, 2, 10);
    write(cell, -36, 0);
    write(cell, 780, 0);
    ctx.globalAlpha = 0;
    write(cell, 2, 10);
    ctx.globalAlpha = 1;
    ctx.fillRect(110, 120, 3, 8);
    const { batches, vertices, quads, hud } = recorder.finish();
    expect(quads).toBe(4);
    expect(batches.map(b => [b.first, b.count, b.hudFirst])).toEqual([[0, 1, undefined], [1, 2, 0], [3, 1, undefined]]);
    expect(vertices[4 * SPRITE_VERTEX_FLOATS] - vertices[0]).toBe(100);
    expect(hud?.count).toBe(2);
    expect(new Float32Array(hud!.words.buffer)[3]).toBe(Math.fround(.37));
    expect(planSpriteRuns(batches)).toHaveLength(1);
    recorder.begin(from);
    expect(ctx[HUD_WRITER]).toBeUndefined();
    ctx.fillRect(1, 2, 3, 4);
    expect(recorder.finish().hud).toBeUndefined();
  });

  it("respects effects and clip boundaries, including the four texture limit on WebGL", () => {
    const { ctx, write, recorder } = recording();
    const cells = Array.from({ length: 5 }, () => page());
    for (const i of [0, 1, 2, 3, 1, 4]) write(cells[i], 10, 15);
    ctx.save();
    ctx.beginPath(); ctx.rect(2, 4, 15, 16); ctx.clip();
    write(cells[0], 10, 15);
    ctx.restore();
    ctx.fillRect(0, 0, 10, 20);
    write(cells[0], 10, 15);
    ctx.globalCompositeOperation = "lighter";
    expect(ctx[HUD_WRITER]).toBeUndefined();
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "blur(1px)";
    expect(ctx[HUD_WRITER]).toBeUndefined();
    const { batches, hud } = recorder.finish();
    const packed = hud!.words.slice();
    const runs = planHudRuns(batches, packed);
    expect(runs.map(r => [r.first, r.count, r.pages.length])).toEqual([[0, 5, 4], [5, 1, 1], [6, 1, 1], [7, 1, 1]]);
    expect(batches[6].scissor).toEqual([2, 4, 17, 20]);
    expect(Array.from({ length: 8 }, (_, i) => packed[i * 4 + 1] >> 12 & 3)).toEqual([0, 1, 2, 3, 1, 0, 0, 0]);
  });

  it.each([[512, 512], [1024, 1024], [1024, 256]])("packs signed coordinates and UVs on %i × %i pages", (width, height) => {
    const instances = createHudInstances();
    const cell = { ...page(width, height), width, height, x: 0, y: 0 };
    for (let i = 0; i < 300; i++) instances.append(cell, -17, 311, .45);
    const words = new Uint32Array(8);
    packHudBatch(words, 1, 256 | 5, cell.canvas, instances.data, 299, 1);
    expect(words[0]).toBe(0);
    expect(words[4] & 2047).toBe(1024 | 256 | 5);
    expect([((words[4] >>> 11) & 2047) + 1, (words[4] >>> 22) + 1]).toEqual([width, height]);
    expect([words[5] << 16 >> 16, words[5] >> 16]).toEqual([-17, 311]);
    expect([(words[6] >> 12 & 15) * width, (words[6] >>> 28) * height]).toEqual([1024, 1024]);
    expect(new Float32Array(words.buffer)[7]).toBe(Math.fround(.45));
  });

  it("recycles a full page only after the last queued frame has finished", () => {
    const clearRect = vi.fn();
    const atlas = createCanvasAtlas({ pageSize: 8, maxPages: 1, createCanvas: () =>
      ({ getContext: () => ({ clearRect }) } as unknown as HTMLCanvasElement) });
    setSpriteRecordingBackend("webgl");
    atlas.resetIfFull();
    expect(atlas.allocate(8, 8)).toBeTruthy();
    expect(atlas.allocate(1, 1)).toBeNull();
    expect(atlas.resetIfFull()).toBe(false);
    expect(clearRect).not.toHaveBeenCalled();
    setSpriteRecordingBackend(null);
    setSpriteRecordingBackend("webgl");
    expect(atlas.resetIfFull()).toBe(true);
    expect(clearRect).toHaveBeenCalledOnce();
  });

  it("caches complete labels at both scales, including accents, colour runs and different outlines", () => {
    const { ctx, recorder } = recording();
    const paint = vi.fn();
    const target = new Proxy({
      fillText: paint, measureText: (text: string) => ({ width: text.length * 6, actualBoundingBoxAscent: 9 }),
    } as Record<string, unknown>, { get: (obj, key: string) => obj[key] ?? (() => {}) });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => target }) });
    vi.stubGlobal("window", { devicePixelRatio: 2 });
    setSpriteRecordingBackend("webgpu");
    const labels = createCanvasPrimitives(ctx);
    for (const scale of [2, 2 * FOCUS_ZOOM, 2, 2 * FOCUS_ZOOM]) {
      ctx.setTransform(scale, 0, 0, scale, .3, .7);
      labels.outlinedWorldText("Amélie", 55, 20, "#fff", 3);
      labels.outlinedWorldText("Amélie", 55, 20, "#fff", 3, "#111");
      labels.outlinedWorldSegments([{ text: "+2 ", color: "#fff" }, { text: "XP", color: "#abc" }], 55, 40, 3);
    }
    expect(paint).toHaveBeenCalledTimes(8);
    expect(recorder.finish().hud?.count).toBe(12);
  });

  it("promotes cached startup labels to GPU pages, with a one-sprite fallback for oversized text", () => {
    const { ctx, recorder } = recording();
    const target = new Proxy({
      measureText: (text: string) => ({ width: text.length * 9, actualBoundingBoxAscent: 8 }),
      isContextLost: () => false,
    } as Record<string, unknown>, { get: (obj, key: string) => obj[key] ?? (() => {}) });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => target }) });
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const labels = createCanvasPrimitives(ctx);
    recorder.begin(from);
    labels.outlinedWorldText("Town", 16, 32, "#fff", 3);
    expect(recorder.finish().hud).toBeUndefined();
    recorder.begin(from, false, true);
    setSpriteRecordingBackend("webgl");
    labels.outlinedWorldText("Town", 16, 32, "#fff", 3);
    labels.outlinedWorldText("A".repeat(70), 16, 32, "#fff", 3);
    expect(recorder.finish().batches.map(b => b.hudFirst)).toEqual([0, undefined]);
  });

  it("keeps important numbers at their minimum size through a pinch without caching transient scales", () => {
    vi.useFakeTimers();
    const previous = hudZoom();
    try {
      setCameraZoomPreference(.5);
      expect(hudZoom(FOCUS_ZOOM) * plateSize(10)).toBeCloseTo(11);
      expect(hudZoom(FOCUS_ZOOM) * plateSize(11)).toBeGreaterThanOrEqual(12);
      expect(hudZoom(DAMAGE_ZOOM) * 16).toBe(14);
      expect(hudZoom()).toBe(.5);
      expect(hudRasterScale(3 * FOCUS_ZOOM, 3)).toBe(3 * FOCUS_ZOOM);
      setCameraZoomPreference(1.55);
      expect(hudRasterScale(3.1, 2)).toBe(2);
      vi.advanceTimersByTime(300);
      expect(hudRasterScale(3.1, 2)).toBe(3.1);
    } finally {
      setCameraZoomPreference(previous);
    }
  });
});
