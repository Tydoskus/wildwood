import { describe, expect, it } from "vitest";
import { createPresizedTiles } from "./presized-tiles";
import { createWorldTileSources } from "./world-tile-sources";
import { nextStaticTileLimit, staticTilesToPreload, type WorldRendererOptions } from "./world-renderer";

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

  const ring = { startX: 0, startY: 0, endX: 2, endY: 2 };
  it("builds no more than its budget a frame, skipping tiles already built", () => {
    const built = new Set(["0:0", "1:0"]);
    expect(staticTilesToPreload(ring, (x, y) => built.has(`${x}:${y}`), 2, 40, 2)).toEqual([{ tileX: 2, tileY: 0 }, { tileX: 0, tileY: 1 }]);
  });

  it("never builds ahead into a full cache, where it would push out a tile in view", () => {
    expect(staticTilesToPreload(ring, () => false, 12, 12, 1)).toEqual([]);
    expect(staticTilesToPreload(ring, () => false, 11, 12, 3)).toEqual([{ tileX: 0, tileY: 0 }]);
  });

  it("stops once every tile in the ring is built", () => {
    expect(staticTilesToPreload(ring, () => true, 9, 40, 1)).toEqual([]);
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
