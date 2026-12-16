import { afterEach, expect, it, vi } from "vitest";
import { createWorldLayout, SAMURAI_GARDEN_MAP_ID } from "../../world";
import { gatewayClearings } from "../../../../shared/map-gateways";
import { createSamuraiGrass } from "./samurai-grass";
import { createSpriteRecorder } from "./sprite-recorder";

afterEach(() => vi.unstubAllGlobals());

it("moves the blades, keeps their roots in the world, and shares one sheet at every zoom", () => {
  const pen = {
    setTransform() {}, save() {}, restore() {}, translate() {}, scale() {}, fillRect() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    beginPath() {}, moveTo() {}, quadraticCurveTo() {}, fill() {},
  };
  const sheet = { getContext: () => pen, width: 0, height: 0 };
  const createElement = vi.fn(() => sheet);
  vi.stubGlobal("document", { createElement });
  const { paths } = createWorldLayout({ x: 580, y: 770 }, SAMURAI_GARDEN_MAP_ID);
  const gates = gatewayClearings(SAMURAI_GARDEN_MAP_ID);
  const paint = createSamuraiGrass(paths);
  function capture(x: number, t: number, width = 960, height = 900) {
    const sprites: number[][] = [];
    paint({
      save() {}, restore() {}, globalAlpha: 1,
      drawImage(source: unknown, ...args: number[]) {
        if (source !== sheet) throw new Error("Unexpected grass texture");
        sprites.push(args);
      },
    } as unknown as CanvasRenderingContext2D, { x, y: 0 }, { width, height }, t);
    return sprites;
  }
  const first = capture(0, 0), later = capture(0, .7);
  expect(first.length).toBeGreaterThan(60);
  expect(later.map(s => s.slice(4))).toEqual(first.map(s => s.slice(4)));
  expect(later.filter((s, i) => s[0] !== first[i][0]).length).toBeGreaterThan(30);
  const pan = capture(19, .7);
  for (const s of later.filter(s => s[4] > 20)) {
    expect(pan.some(p => p[0] === s[0] && p[1] === s[1] && p[4] === s[4] - 19 && p[5] === s[5])).toBe(true);
  }
  const wide = capture(0, 1, 4800, 4800);
  expect(wide.length).toBeLessThan(600);
  expect(createElement).toHaveBeenCalledTimes(1);
  expect(sheet.width * sheet.height * 4).toBeLessThan(5 * 1024 ** 2);
  vi.unstubAllGlobals();
  // The GPU recorder has its own scratch canvases, independent of the grass sheet.
  const recorder = createSpriteRecorder(() => null);
  const canvas = { width: 960, height: 900 };
  recorder.begin({ canvas, getLineDash: () => [], getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) } as unknown as CanvasRenderingContext2D);
  paint(recorder.context, { x: 0, y: 0 }, canvas, 0);
  const recorded = recorder.finish();
  expect(recorded.batches).toHaveLength(1);
  expect(recorded.quads).toBe(first.length);
  for (const [sx, sy, sw, sh, x, y, w, h] of [...first, ...wide]) {
    expect(sx + sw <= sheet.width && sy + sh <= sheet.height).toBe(true);
    expect(paths.some(p => x < p.x + p.w && x + w > p.x + .001 && y < p.y + p.h && y + h > p.y + .001)).toBe(false);
    expect(gates.some(g => Math.hypot(g.x - (x + w / 2), g.y - (y + h / 2)) < 148)).toBe(false);
  }
});
