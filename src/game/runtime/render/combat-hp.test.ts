import { afterEach, expect, it, vi } from "vitest";
import { beginSpriteTextFrame, drawHealthDigits } from "./outlined-glyphs";
import { createPlayerStatusBars } from "./player-status-bar";
import { setSpriteRecordingBackend } from "./gpu-fx-hint";
import { canvasVersion } from "./frozen-canvas";

afterEach(() => {
  setSpriteRecordingBackend(null);
  vi.unstubAllGlobals();
});

function canvas() {
  const surface = { width: 0, height: 0, getContext: () => context };
  const context = new Proxy({
    canvas: surface, isContextLost: () => false,
    measureText: (s: string) => ({ width: s.length * 6, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 1 }),
  } as Record<string, unknown>, { get: (obj, key: string) => obj[key] ?? (() => {}) });
  return surface;
}

function setup() {
  const createElement = vi.fn(canvas);
  vi.stubGlobal("document", { createElement });
  vi.stubGlobal("window", { devicePixelRatio: 2 });
  const drawImage = vi.fn();
  const ctx = { font: "900 10px Arial", globalAlpha: 1, drawImage, save: vi.fn(), restore: vi.fn(),
    setTransform: vi.fn(), getTransform: () => ({ a: 2, b: 0, c: 0, d: 2, e: 100, f: 200 }) } as unknown as CanvasRenderingContext2D;
  return { ctx, createElement, drawImage };
}

it("reuses the same two rows for a complete cycle of player health", () => {
  const { ctx, createElement, drawImage } = setup();
  const draw = createPlayerStatusBars();
  for (let fillWidth = 0; fillWidth <= 78; fillWidth++) {
    drawImage.mockClear();
    expect(draw(ctx, { x: -39, y: -18, width: 78, height: 11, pad: 1, radius: 5.5, fillWidth, fillColor: "#46cf5a" })).toBe(true);
    let edge = 20;
    for (const [source, , , , , x, y, w] of drawImage.mock.calls) {
      expect(source).toMatchObject({ width: 160, height: 52 });
      expect([x, y]).toEqual([edge, 162]);
      edge += w;
    }
    expect(edge).toBe(180);
  }
  expect(createElement).toHaveBeenCalledOnce();
});

it("reuses GPU digits through hundreds of different health totals with no further page uploads", () => {
  const { ctx, drawImage } = setup();
  const draw = (text: string) => drawHealthDigits(ctx, text, 0, 0, "#fff", 2);
  expect(draw("81 / 100")).toBe(false);
  setSpriteRecordingBackend("webgl");
  expect(draw("0123456789 / 1000")).toBe(true);
  const page = drawImage.mock.calls[0][0];
  const version = canvasVersion(page);
  for (let n = 999; n > 0; n--) {
    beginSpriteTextFrame();
    drawImage.mockClear();
    expect(draw(n + " / 1000")).toBe(true);
    expect(drawImage.mock.calls.every(([source]) => source === page)).toBe(true);
  }
  expect(canvasVersion(page)).toBe(version);
});
