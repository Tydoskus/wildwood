import { afterEach, expect, it, vi } from "vitest";
import { createSpriteRecorder } from "../render/sprite-recorder";
import { planSpriteRuns } from "../render/webgpu-sprite-pass";
import { createWorldRenderer, type WorldRendererOptions } from "../render/world-renderer";
import { drawGlassPane, drawGlassShard } from "./guild-crossing-glass";
import { CROSSING_GLASS_COLORS, CROSSING_VICTORY_COLORS } from "./guild-crossing-scene";

afterEach(() => vi.unstubAllGlobals());

function canvasFactory() {
  const noop = () => {};
  const paint = {
    save: noop, restore: noop, scale: noop, translate: noop, setTransform: noop,
    fillRect: noop, beginPath: noop, roundRect: noop, fill: noop, stroke: noop, clip: noop,
    moveTo: noop, lineTo: noop, closePath: noop, createLinearGradient: () => ({ addColorStop: noop }),
  };
  return vi.fn(() => ({ width: 0, height: 0, getContext: () => paint }));
}

it("reuses two sheets across moving glass, safe flashes, cracking and bursts without stencil paths", () => {
  const createElement = canvasFactory();
  vi.stubGlobal("document", { createElement });
  const recorder = createSpriteRecorder(() => null);
  const ctx = recorder.context;
  const sheets = new Set();
  for (const stencil of [true, false]) {
    recorder.begin({
      canvas: { width: 1080, height: 1920 }, getLineDash: () => [],
      getTransform: () => ({ a: 1.5, b: 0, c: 0, d: 1.5, e: .25, f: .75 }),
    } as unknown as CanvasRenderingContext2D, stencil);
    ctx.globalAlpha = .8;
    for (const [index, surface] of (["idle", "next", "step", "safe", "flash"] as const).entries()) {
      drawGlassPane(ctx, 50, 30 + index * 140, index, surface, stencil ? .3 : .7);
      expect(ctx.globalAlpha).toBe(.8);
    }
    ctx.translate(100, 100);
    for (const colors of [CROSSING_GLASS_COLORS, CROSSING_VICTORY_COLORS]) {
      for (let i = 0; i < 40; i++) {
        ctx.rotate(.2);
        drawGlassShard(ctx, 6 + i % 11, colors[i % colors.length]);
      }
    }
    drawGlassShard(ctx, 7);
    const frame = recorder.finish();
    expect(frame.batches.map(batch => batch.count)).toEqual([11, 81]);
    expect(planSpriteRuns(frame.batches)).toHaveLength(1);
    expect(recorder.rasterStats.misses).toBe(0);
    for (const batch of frame.batches) sheets.add(batch.source);
    expect(sheets.has(null)).toBe(false);
    expect(sheets.size).toBe(2);
  }
});

it("skips covered terrain on arrival and during play while retaining the GPU frame", async () => {
  vi.stubGlobal("document", { createElement: canvasFactory() });
  const render = vi.fn(() => true);
  const active = vi.fn(() => true);
  const customStaticTiles = vi.fn();
  const renderer = createWorldRenderer({
    camera: { x: 600, y: 1200, zoom: .8 }, getMapId: () => "guild_crossing_7",
    actorShadowSprite: { complete: true }, snowPine: { complete: true }, lavaPools: [],
    getViewport: () => ({ width: 390, height: 844 }), getDevicePixelRatio: () => 2,
    getGameTime: () => 12, staticWorldLayer: { active, render }, customStaticTiles,
  } as unknown as WorldRendererOptions);
  await renderer.warmStaticWorld();
  expect(render).not.toHaveBeenCalled();
  expect(renderer.drawStaticWorld()).toBe(true);
  expect(render).toHaveBeenCalledWith(expect.objectContaining({ tiles: [], time: 12, zoom: .8 }));
  active.mockReturnValue(false);
  expect(renderer.drawStaticWorld()).toBe(false);
  expect(render).toHaveBeenCalledOnce();
  expect(customStaticTiles).not.toHaveBeenCalled();
});
