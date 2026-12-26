import { afterEach, expect, it, vi } from "vitest";
import { TOWN_ARRIVAL, TOWN_DOORS } from "../../../../shared/town";
import { createWorldRenderer, type WorldRendererOptions } from "../render/world-renderer";
import type { StaticWorldLayerFrame } from "../render/world-gpu-types";
import { STATIC_TILE_SIZE } from "../render/world-tile-cache";
import { townTileSource } from "./town-ground-tiles";

vi.mock("../../../app/developer", () => ({ isDeveloperIdentity: () => false }));
afterEach(() => vi.unstubAllGlobals());

it("draws a complete room over black on the first frame through each door, even at wide zoom", () => {
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) });
  let ready = true;
  const source = townTileSource({ ready: () => ready, paint: () => true });
  const player = { ...TOWN_ARRIVAL }, camera = { x: player.x, y: player.y, zoom: .36 };
  const render = vi.fn((_frame: StaticWorldLayerFrame) => true);
  const world = createWorldRenderer({
    camera, player, ctx: {}, getMapId: () => "town", getGameTime: () => 0, isArenaScene: () => false,
    getViewport: () => ({ width: 420, height: 920 }), getDevicePixelRatio: () => 2,
    decor: [], paths: [], treeSpriteBounds: () => [], actorShadowSprite: { complete: true }, snowPine: { complete: true },
    lavaPools: [], staticWorldLayer: { active: () => true, render, invalidate: vi.fn() }, customStaticTiles: () => source(player),
  } as unknown as WorldRendererOptions);
  const draw = (point: { x: number; y: number }) => {
    Object.assign(player, point);
    camera.x = point.x - 210 / camera.zoom;
    camera.y = point.y - 460 / camera.zoom;
    world.drawStaticWorld();
    return render.mock.lastCall![0];
  };
  const outside = draw(TOWN_ARRIVAL);
  expect(outside.backgroundColor).not.toBe("#000");
  ready = false;
  expect(draw(TOWN_DOORS[0].inside)).toMatchObject({ backgroundColor: "#000", tiles: [] });
  ready = true;
  for (const { inside } of TOWN_DOORS) {
    const frame = draw(inside);
    expect(frame.backgroundColor).toBe("#000");
    expect(frame.tiles.length).toBeGreaterThan(0);
    expect(frame.tiles.length).toBeLessThanOrEqual(2);
    for (const tile of frame.tiles) expect(tile.source.width).toBe(STATIC_TILE_SIZE);
  }
  expect(draw(TOWN_ARRIVAL).backgroundColor).toBe(outside.backgroundColor);
});
