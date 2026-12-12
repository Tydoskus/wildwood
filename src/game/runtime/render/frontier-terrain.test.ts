import { describe, expect, it } from "vitest";
import type { FrontierMapId } from "../../frontier-layouts";
import { FRONTIER_THEMES } from "../../frontier-themes";
import { createWorldLayout, mapSpawnCamps, createSpawnSites } from "../../world";
import { paintExpansionTerrainTile } from "./expansion-terrain";
import { MAP_ENEMY_FAMILIES } from "../../enemy-sprite-layouts.mjs";
import { bossForMap } from "../boss/boss-registry";
import { cardForBoss } from "../../../../shared/cards";
import { valleyLandmarks } from "./pyramid-valley";

const maps = Object.keys(FRONTIER_THEMES) as FrontierMapId[];
const courtyard = { x: 2400, y: 2400 }, boss = { x: 4050, y: 4050 };

function brush(methods: Partial<CanvasRenderingContext2D>) {
  return new Proxy(methods, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as CanvasRenderingContext2D;
}

// Count canvas operations instead of timing a particular device. Include the whole
// world so a cheaper spawn tile can't hide an expensive arena or road junction.
function terrainWork(style: FrontierMapId | "starfall_sanctum") {
  const { paths, decor } = createWorldLayout(courtyard, style);
  const config = { style, courtyard, boss, camps: mapSpawnCamps(style) };
  let calls = 0, depth = 0, peak = 0;
  const count = () => { calls++; };
  const ctx = new Proxy({
    save() { depth++; },
    restore() { depth--; },
    createRadialGradient() { return { addColorStop: count }; },
  }, {
    get(target, key) { return Reflect.get(target, key) ?? count; },
  }) as unknown as CanvasRenderingContext2D;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const start = calls;
    paintExpansionTerrainTile(ctx, config, paths, x, y, 640);
    expect(depth).toBe(0);
    peak = Math.max(peak, calls - start);
  }
  return { calls, peak, props: decor.filter(item => item.type === "soulProp").length };
}

describe("maps 21–25", () => {
  it("brings each final approach through the centre of the arena", () => {
    for (const id of maps) {
      const { paths } = createWorldLayout(courtyard, id);
      expect(paths.some(p => p.w > p.h
        ? p.y + p.h / 2 === boss.y && p.x < boss.x - 660 && p.x + p.w >= boss.x
        : p.x + p.w / 2 === boss.x && p.y < boss.y - 660 && p.y + p.h >= boss.y), id).toBe(true);
    }
  });

  it("uses the same rail bend and junction cutout on both sides of a tile edge", () => {
    const style = "copper_canyon";
    // The inside of the bend is at x=640, between the two tiles.
    const paths = [{ x: 100, y: 120, w: 631, h: 182 }, { x: 549, y: 120, w: 182, h: 480 }];
    for (const tile of [0, 1]) {
      const events: string[] = [];
      const ctx = brush({
        fill() { events.push(String(this.fillStyle)); },
        clip() { events.push("cutout"); },
        arc(_x, _y, radius) { events.push("rail " + radius); },
      });
      paintExpansionTerrainTile(ctx, { style, courtyard, boss, camps: [] }, paths, tile, 0, 640);
      expect(events.slice(events.indexOf("#100e1c80"))).toEqual([
        "#100e1c80", FRONTIER_THEMES[style].path, "cutout", "rail 44", "rail 138",
      ]);
    }
  });

  it("keeps each grove lantern's full halo clear of every crossing", () => {
    const style = "lantern_grove";
    const { paths } = createWorldLayout(courtyard, style);
    const lights = new Set<string>();
    const ctx = brush({
      ellipse(x, y, rx, ry) {
        if (rx !== 42 || ry !== 42) return;
        lights.add(x + "," + y);
        for (const p of paths) {
          expect(x + rx <= p.x || x - rx >= p.x + p.w || y + ry <= p.y || y - ry >= p.y + p.h).toBe(true);
        }
      },
    });
    paintExpansionTerrainTile(ctx, { style, courtyard, boss, camps: [] }, paths, 0, 0, 4800);
    expect(lights.size).toBeGreaterThan(20);
  });

  it("keeps Sunscarab and its drop in the valley and only paints nearby pyramids", () => {
    expect(bossForMap("pyramid_valley")?.kind).toBe("sunscarab");
    expect(cardForBoss("pyramid_valley")?.id).toBe("sunscarab_card");
    let count = 0;
    const ctx = brush({ scale() { count++; } });
    valleyLandmarks(ctx, () => false);
    expect(count).toBe(0);
    valleyLandmarks(ctx, () => true);
    expect(count).toBeGreaterThanOrEqual(3);
  });

  it("gives each map a distinct route, camp distribution and enemy family", () => {
    const paths = maps.map(id => createWorldLayout(courtyard, id).paths);
    const camps = maps.map(id => mapSpawnCamps(id).map(({ x, y }) => [x, y]));
    expect(new Set(paths.map(route => JSON.stringify(route))).size).toBe(5);
    expect(new Set(camps.map(points => JSON.stringify(points))).size).toBe(5);
    expect(new Set(maps.map(id => MAP_ENEMY_FAMILIES[id])).size).toBe(5);
  });

  it("stays within Starfall's terrain work and actor counts", () => {
    const reference = terrainWork("starfall_sanctum");
    for (const id of maps) {
      const work = terrainWork(id);
      expect(work.calls, id).toBeGreaterThan(0);
      expect(work.calls, id).toBeLessThanOrEqual(reference.calls);
      expect(work.peak, id).toBeLessThanOrEqual(reference.peak);
      expect(work.props, id).toBeLessThanOrEqual(reference.props);
      expect(createSpawnSites(boss, id), id).toHaveLength(32);
    }
  });
});
