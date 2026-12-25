import { describe, expect, it, vi } from "vitest";
import { TOWN_ARRIVAL, TOWN_CENTER, TOWN_DOORS, TOWN_FEET_OFFSET, TOWN_HILLS, inTownVillage } from "../../../../shared/town";
import { TOWN_VILLAGE_DECOR, TOWN_VILLAGE_SCENE } from "../../town-village";
import winter from "../../town-winter-scene.json";
import { drawTownSnow, winterTreeOpacity } from "./town-snow";

describe("Town Square in winter", () => {
  it("keeps the winter frames on one sheet, clear of the original sprites and working doors", () => {
    for (const [x, y, w, h] of Object.values(winter.frames)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(1467);
      expect(x + w).toBeLessThanOrEqual(2048);
      expect(y + h).toBeLessThanOrEqual(2048);
    }
    for (const i of [...winter.omit, ...Object.keys(winter.replacements).map(Number)]) {
      expect(TOWN_VILLAGE_SCENE.props[i][4] & 4).toBe(0);
      expect(TOWN_VILLAGE_SCENE.animations).not.toHaveProperty(String(i));
    }
    const props = TOWN_VILLAGE_DECOR.filter((p) => p.type === "soulProp");
    for (const p of props) {
      expect(TOWN_VILLAGE_SCENE.frames).toHaveProperty(p.frame);
      if (p.frame in winter.frames) expect(inTownVillage(p.x, p.y)).toBe(true);
    }
    expect(props.filter((p) => p.openFrame)).toHaveLength(TOWN_DOORS.length);
    expect(props.filter((p) => p.frame === "YuleTree")).toHaveLength(1);
  });

  it("fades the holiday tree behind a player and stays solid on arrival", () => {
    const tree = TOWN_VILLAGE_DECOR.find((p) => p.type === "soulProp" && p.frame === "YuleTree")!;
    const opacity = (x: number, y: number) => winterTreeOpacity({ x, y }, tree, 220, 382);
    expect(opacity(tree.x, tree.y - TOWN_FEET_OFFSET - 50)).toBeLessThan(0.4);
    expect(opacity(tree.x + 200, tree.y - 100)).toBe(1);
    expect(opacity(TOWN_ARRIVAL.x, TOWN_ARRIVAL.y)).toBe(1);
  });

  it("moves flakes over the square, bounds the draw count, and skips interiors and the countryside", () => {
    const draw = vi.fn();
    const ctx = { drawImage: draw, globalAlpha: 0.9 } as unknown as CanvasRenderingContext2D;
    function weather(x: number, y: number, zoom = 1, time = 0) {
      draw.mockClear();
      drawTownSnow(ctx, {} as CanvasImageSource, { x, y, zoom }, { width: 400, height: 780 }, time);
      expect(ctx.globalAlpha).toBe(0.9);
      return draw.mock.calls.slice();
    }
    const first = weather(TOWN_CENTER.x, TOWN_CENTER.y);
    expect(first.length).toBeGreaterThan(5);
    expect(weather(TOWN_CENTER.x, TOWN_CENTER.y, 1, 1)).not.toEqual(first);
    expect(weather(TOWN_CENTER.x - 1200, TOWN_CENTER.y - 900, 0.15).length).toBeLessThanOrEqual(144);
    expect(weather(TOWN_HILLS.left, TOWN_HILLS.top)).toHaveLength(0);
    expect(weather(TOWN_DOORS[0].inside.x, TOWN_DOORS[0].inside.y)).toHaveLength(0);
  });
});
