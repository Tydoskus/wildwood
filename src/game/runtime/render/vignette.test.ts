import { expect, it } from "vitest";
import { createVignetteRadius } from "./vignette";

it("eases over a second without stepping or jumping when a pinch reverses", () => {
  const radius = createVignetteRadius();
  expect(radius(100, 400, 0)).toBe(100);
  expect(radius(200, 400, 100)).toBe(100);
  expect(radius(200, 400, 600)).toBe(175);
  expect(radius(80, 400, 600)).toBe(175);
  expect(radius(80, 400, 1100)).toBeCloseTo(103.75);
  expect(radius(80, 400, 1600)).toBe(80);
  expect(radius(90, 200, 1610)).toBe(90);
});
