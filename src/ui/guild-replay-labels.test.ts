import { expect, it, vi } from "vitest";
import { canvasVersion } from "../game/runtime/render/frozen-canvas";
import { createGuildReplayLabels } from "./guild-replay-labels";

it("reuses fitted replay labels, updates GPU content on HP changes and snaps at fractional DPR", () => {
  const paint = { setTransform: vi.fn(), strokeText: vi.fn(), fillText: vi.fn() };
  const canvas = { width: 0, height: 0, getContext: () => paint };
  const createElement = vi.fn(() => canvas);
  const labels = createGuildReplayLabels({ createElement } as unknown as Document);
  const drawImage = vi.fn(), ctx = { drawImage } as unknown as CanvasRenderingContext2D;
  const ratio = 2.625;
  const draw = (text: string) => labels.draw(ctx, "hp:0", text, 74.2, 45.8, 64, 10, 2, ratio);
  draw("100 / 100");
  const version = canvasVersion(canvas);
  draw("100 / 100");
  expect(canvasVersion(canvas)).toBe(version);
  draw("60 / 100");
  expect(canvasVersion(canvas)).toBeGreaterThan(version);
  expect(createElement).toHaveBeenCalledOnce();
  expect(paint.fillText).toHaveBeenCalledTimes(2);
  const [, x, y, w, h] = drawImage.mock.calls[0];
  for (const px of [x, y, w, h]) expect(px * ratio).toBeCloseTo(Math.round(px * ratio));
  labels.dispose();
  expect(canvas.width).toBe(0);
});
