import { afterEach, expect, it, vi } from "vitest";
import { cachedEnemyLayerPlan } from "./enemy-layer-cache";
import { healthBarFont, loadHealthBarFont } from "./health-bar-layout";
import { createPlayerStatusBars } from "./player-status-bar";
import { freezeCanvas } from "./frozen-canvas";
import { createCanvasPrimitives } from "../../canvas";

afterEach(() => { vi.unstubAllGlobals(); });

function canvasFixture() {
  const noop = () => {};
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const ctx = new Proxy({
    canvas, isContextLost: () => false,
    measureText: () => ({ width: 30, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 0 }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  } as Record<string, unknown>, { get: (target, key: string) => target[key] ?? noop });
  return canvas;
}

it("changes the cached font key after Nunito loads without changing either HP text size", async () => {
  const load = vi.fn(async () => [{}]);
  vi.stubGlobal("document", { fonts: { load } });
  const before = healthBarFont();
  await loadHealthBarFont();
  expect(load).toHaveBeenCalledOnce();
  expect(before).toContain("900 9.7px");
  expect(healthBarFont()).toBe('900 9.7px "Wildstat Chat", sans-serif');
  expect(healthBarFont(11)).toBe('900 11px "Wildstat Chat", sans-serif');
  expect(healthBarFont()).not.toBe(before);
});

it("draws HP directly if a label canvas cannot be allocated, then caches a successful retry", () => {
  const good = canvasFixture();
  const createElement = vi.fn().mockReturnValueOnce({ getContext: () => null }).mockReturnValue(good);
  vi.stubGlobal("document", { createElement });
  vi.stubGlobal("window", { devicePixelRatio: 2 });
  const ctx = canvasFixture().getContext();
  Object.assign(ctx, { getTransform: () => ({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }), font: healthBarFont(),
    textAlign: "center", textBaseline: "middle", fillText: vi.fn(), strokeText: vi.fn(), drawImage: vi.fn() });
  const { outlinedWorldText } = createCanvasPrimitives(ctx as unknown as CanvasRenderingContext2D);
  for (let frame = 0; frame < 3; frame++) outlinedWorldText("91 / 100", 45, 30, "#fff", 3);
  expect(createElement).toHaveBeenCalledTimes(2);
  expect(ctx.fillText).toHaveBeenCalledOnce();
  expect(ctx.strokeText).toHaveBeenCalledOnce();
  expect(ctx.drawImage).toHaveBeenCalledTimes(2);
  expect(ctx.drawImage).toHaveBeenCalledWith(good, expect.any(Number), expect.any(Number));
});

it("uses one small image per bar colour and joins both halves on a whole device pixel at every HP value", () => {
  const createElement = vi.fn(canvasFixture);
  vi.stubGlobal("document", { createElement });
  const drawImage = vi.fn();
  const ctx = { drawImage, getTransform: () => ({ a: 2, b: 0, c: 0, d: 2, e: 180.4, f: 120.6 }),
    save: vi.fn(), restore: vi.fn(), setTransform: vi.fn() } as unknown as CanvasRenderingContext2D;
  const draw = createPlayerStatusBars();
  for (const fillColor of ["#46cf5a", "#55a9c6"]) {
    for (let fillWidth = 0; fillWidth <= 78; fillWidth++) {
      drawImage.mockClear();
      expect(draw(ctx, { x: -39, y: -18, width: 78, height: 11, pad: 1, radius: 5.5, fillWidth, fillColor })).toBe(true);
      expect(drawImage).toHaveBeenCalledTimes(fillWidth && fillWidth < 78 ? 2 : 1);
      let edge = 100;
      for (const [source, , , sw, sh, x, y, width, height] of drawImage.mock.calls) {
        expect(source).toMatchObject({ width: 160, height: 52 });
        expect([x, y, sw, sh]).toEqual([edge, 83, width, height]);
        expect(Number.isInteger(width)).toBe(true);
        edge += width;
      }
      expect(edge).toBe(260);
    }
  }
  expect(createElement).toHaveBeenCalledTimes(2);
});

it("rebuilds a lost enemy composite, falling back to the individual layers if a new canvas is unavailable", () => {
  const createElement = vi.fn<() => ReturnType<typeof canvasFixture> | { getContext: () => null }>(canvasFixture);
  vi.stubGlobal("document", { createElement });
  const image = { complete: true, naturalWidth: 64, naturalHeight: 64 } as HTMLImageElement;
  const layers = [{ x: 0, y: 0, w: 32, h: 32, src: "archer", image }];
  const first = cachedEnemyLayerPlan(layers, 2);
  expect(first).toBeTruthy();
  const canvas = createElement.mock.results[0].value as ReturnType<typeof canvasFixture>;
  canvas.getContext().isContextLost = () => true;
  createElement.mockReturnValueOnce({ getContext: () => null });
  expect(cachedEnemyLayerPlan(layers, 2)).toBeNull();
  const rebuilt = cachedEnemyLayerPlan(layers, 2);
  expect(rebuilt).toBeTruthy();
  expect(rebuilt).not.toBe(first);
  expect(cachedEnemyLayerPlan(layers, 2)).toBe(rebuilt);
});

it("keeps the original canvas if the asynchronous bitmap is empty", async () => {
  const close = vi.fn(), install = vi.fn(() => true);
  vi.stubGlobal("createImageBitmap", async () => ({ width: 0, height: 0, close }));
  freezeCanvas({ width: 180, height: 171 } as HTMLCanvasElement, install);
  await Promise.resolve();
  expect(install).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});

it("rebuilds a missing player and accounts for all four pixels of each smooth frame on mobile", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("document", { createElement: canvasFixture });
  const { drawStartingPlayer } = await import("../../player-appearance");
  const leg = { complete: true, naturalWidth: 10, naturalHeight: 15 } as HTMLImageElement;
  const assets = { basicBackLeg: leg, basicFrontLeg: leg, equipment: { boots: { frontLeg: leg, backLeg: leg } } };
  const drawImage = vi.fn();
  const target = canvasFixture().getContext();
  target.drawImage = drawImage;
  function draw(index: number) {
    drawStartingPlayer(target as unknown as CanvasRenderingContext2D, assets,
      { x: 0, y: 0, facing: 0, gameTime: 0, smooth: true, feetItem: "boots", rightHandItem: "", helmetOpacity: index / 100 });
    return drawImage.mock.lastCall![0];
  }
  const first = draw(0);
  expect(first).toMatchObject({ width: 360, height: 342 });
  expect(draw(0)).toBe(first);
  first.width = 0;
  const replacement = draw(0);
  expect(replacement).not.toBe(first);
  for (let index = 1; index <= 64; index++) draw(index);
  expect(draw(0)).not.toBe(replacement);
});
