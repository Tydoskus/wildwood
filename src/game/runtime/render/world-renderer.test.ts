import { afterEach, describe, expect, it, vi } from "vitest";
import { createPresizedTiles } from "./presized-tiles";
import { createWorldTileSources } from "./world-tile-sources";
import { nextStaticTileLimit, staticWorldTileRange, type WorldRendererOptions } from "./world-renderer";
import { createWorldTileCache, groundUploadMargin, STATIC_TILE_SIZE } from "./world-tile-cache";
import { setSpriteRecordingBackend } from "./gpu-fx-hint";
import { snapWorldRenderCoordinate } from "./render-space";

afterEach(() => {
  vi.unstubAllGlobals();
  setSpriteRecordingBackend(null);
});

it.each(["webgl", "webgpu"] as const)("keeps fractional motion shared with the ground on %s", backend => {
  setSpriteRecordingBackend(backend);
  for (let i = 0; i < 60; i++) {
    const x = 3.5 - i * .17;
    expect(snapWorldRenderCoordinate(x, .68, 2)).toBe(x);
  }
  setSpriteRecordingBackend(null);
  expect(snapWorldRenderCoordinate(1.25, 1, 2)).toBe(1.5);
});

// What the world looks like (snapping, tiles, the minimap) is checked by the world scene (tools/visual-check).
describe("building a main-thread map's tiles ahead of the camera", () => {
  it("meets on a single backing pixel at half-pixel zoom boundaries", () => {
    const camera = { x: 0, y: 0 };
    const draw = createPresizedTiles(camera, 640);
    const image = { width: 640, height: 640 } as HTMLCanvasElement;
    const rects: number[][] = [];
    const ctx = {
      save() {}, restore() {}, setTransform() {},
      drawImage(_image: unknown, ...rect: number[]) { rects.push(rect); },
    } as unknown as CanvasRenderingContext2D;
    for (let i = 0; i < 36; i++) {
      const scale = (.317 + i * .0536) * 2;
      camera.x = -(80.5 + i % 12) / scale;
      camera.y = -(42.5 + i % 17) / scale;
      rects.length = 0;
      draw(ctx, image, -1, -1, scale);
      draw(ctx, image, 0, 0, scale);
      const [[x, y, width, height], [left, top]] = rects;
      expect([x + width, y + height]).toEqual([left, top]);
      expect([left, top, width, height].every(Number.isInteger)).toBe(true);
    }
  });

  const world = { left: -100000, top: -100000, w: 100000, h: 100000 };

  it("excludes far edges at exact tile boundaries, including negative coordinates", () => {
    expect(staticWorldTileRange(-1280, -640, 640, 640, 0, world)).toEqual({ startX: -2, endX: -2, startY: -1, endY: -1 });
    expect(staticWorldTileRange(0, 0, 640, 640, 0, world)).toEqual({ startX: 0, endX: 0, startY: 0, endY: 0 });
  });

  it("keeps GPU neighbors inside the maximum visible columns at every zoom", () => {
    for (const span of [320, 639.99, 640, 640.01, 780, 844 / .68, 1280, 844 / .34, 3240]) {
      const margin = groundUploadMargin(span);
      const peak = Math.ceil(span / STATIC_TILE_SIZE) + 1;
      for (let x = -640; x < 640; x += 3.17) {
        const range = staticWorldTileRange(x - margin, 0, span + 2 * margin, 640, 0, world);
        expect(range.endX - range.startX + 1).toBeLessThanOrEqual(peak);
      }
    }
  });

  it("keeps painting ahead at a full cache, protects the viewport and reuses tiles on reversal", () => {
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) });
    const camera = { x: -423.5, y: -200, zoom: .68 };
    const view = { width: 390 / camera.zoom, height: 844 / camera.zoom };
    let paints = 0;
    const options = {
      camera, getMapId: () => "town", decor: [], paths: [], treeSpriteBounds: () => [],
      actorShadowSprite: { complete: true }, snowPine: { complete: true }, lavaPools: [],
      customStaticTiles: () => ({ world, ready: () => true, paint: () => { paints++; return true; } }),
    } as unknown as WorldRendererOptions;
    const cache = createWorldTileCache(options, createWorldTileSources(options), vi.fn(), () => true);
    let misses = 0, peak = 0, maxPaints = 0, tooMany = false;
    const draw = (start = false) => {
      const before = paints;
      const range = cache.prepareWindow(view, world);
      const budget = { remaining: start ? Infinity : 1 };
      const visible = [];
      for (let y = range.startY; y <= range.endY; y++) {
        for (let x = range.startX; x <= range.endX; x++) visible.push(cache.staticTile(x, y, budget));
      }
      if (!start) {
        misses += paints - before;
        cache.preload(budget);
        maxPaints = Math.max(maxPaints, paints - before);
      }
      const gpu = cache.groundWindow(view, range, world);
      if (visible.length + gpu.nearby.length > gpu.capacity) tooMany = true;
      for (const tile of visible) if (tile.width !== 640) misses++;
      peak = Math.max(peak, cache.size);
    };
    draw(true);
    for (let frame = 0; frame < 2500; frame++) {
      camera.x += 7.3;
      camera.y += Math.cos(frame / 80) * 3;
      draw();
    }
    expect(peak).toBe(16);
    expect(paints).toBeGreaterThan(peak * 4);
    expect(misses).toBe(0);
    expect(maxPaints).toBe(1);
    expect(tooMany).toBe(false);

    camera.x = 30 * 640 - view.width;
    for (let i = 0; i < 20; i++) draw();
    const warm = paints;
    for (let i = 0; i < 120; i++) {
      camera.x += i % 2 ? 10 : -10;
      draw();
    }
    expect(paints).toBe(warm);
    cache.invalidate();
    expect(cache.size).toBe(0);
    draw(true);
    expect(paints).toBeGreaterThan(warm);
  });

  it("retains a high-water static tile limit when zooming back in so outer tiles stay cached", () => {
    const zoomedOut = nextStaticTileLimit(12, 48, 12, 4, 64);
    expect(zoomedOut).toBe(52);
    // Zooming back in keeps the 52-tile cache instead of shrinking and evicting outer tiles.
    expect(nextStaticTileLimit(zoomedOut, 16, 12, 4, 64)).toBe(52);
    // Extreme viewports above the high-water cap still hold everything needed, then trim gracefully to the cap.
    const huge = nextStaticTileLimit(52, 72, 12, 4, 64);
    expect(huge).toBe(76);
    expect(nextStaticTileLimit(huge, 16, 12, 4, 64)).toBe(64);
  });
});

it("keeps authored ground, roads and camps in portal-sized scenes", () => {
  const sources = createWorldTileSources({
    treeSpriteBounds: () => [],
    snowPine: { naturalWidth: 0 },
  } as unknown as WorldRendererOptions);
  const layout = { paths: [], decor: [] };
  for (const id of [
    "ember_foundry", "crimson_keep", "sunken_reef", "storm_peak", "starfall_sanctum",
    "pyramid_valley", "copper_canyon", "mirror_glacier", "lantern_grove", "eclipse_vault",
  ] as const) {
    const preview = sources.sceneFor(id, layout, 768);
    expect(preview.expansionTerrain?.style).toBe(id);
    expect(preview.expansionTerrain?.camps.length).toBeGreaterThan(0);
    expect(preview.expansionTerrain).toEqual(sources.sceneFor(id, layout, 640).expansionTerrain);
  }
  expect(sources.sceneFor("town", layout, 768).expansionTerrain).toBeUndefined();
});
