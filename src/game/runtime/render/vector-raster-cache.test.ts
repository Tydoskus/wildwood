import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ceilMipScale, createVectorRasterCache, type Effects, type VectorOp } from "./vector-raster-cache";

const NO_EFFECTS: Effects = { filter: "none", shadowBlur: 0, shadowColor: "rgba(0, 0, 0, 0)", shadowX: 0, shadowY: 0 };

function makeRectOp(scale: number, tx: number, ty: number): VectorOp {
  const m = [scale, 0, 0, scale, tx, ty] as const;
  return {
    type: "fill",
    path: [{ name: "rect", args: [0, 0, 40, 20], m }],
    rule: "nonzero",
    style: "#ffffff",
    m,
    alpha: 1,
    composite: "source-over",
    effects: NO_EFFECTS,
  };
}

function makeFakeCanvas() {
  const noop = () => {};
  const fakeCtx = {
    imageSmoothingEnabled: false,
    filter: "none",
    shadowBlur: 0,
    shadowColor: "",
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    fillStyle: "",
    save: noop,
    restore: noop,
    beginPath: noop,
    setTransform: noop,
    rect: noop,
    fill: noop,
  };
  return {
    width: 0,
    height: 0,
    getContext: () => fakeCtx,
  } as unknown as HTMLCanvasElement;
}

describe("vector-raster-cache MIP zoom independence", () => {
  const originalDocument = globalThis.document;

  beforeEach(() => {
    vi.stubGlobal("document", { createElement: () => makeFakeCanvas() });
  });

  afterEach(() => {
    if (originalDocument === undefined) {
      vi.unstubAllGlobals();
    } else {
      vi.stubGlobal("document", originalDocument);
    }
  });

  it("quantizes scales cleanly onto the {1, 1.5} * 2^k MIP ladder", () => {
    expect(ceilMipScale(0.5)).toBe(0.5);
    expect(ceilMipScale(0.75)).toBe(0.75);
    expect(ceilMipScale(1.0)).toBe(1);
    expect(ceilMipScale(1.2)).toBe(1.5);
    expect(ceilMipScale(1.5)).toBe(1.5);
    expect(ceilMipScale(1.75)).toBe(2);
    expect(ceilMipScale(2.0)).toBe(2);
    expect(ceilMipScale(2.5)).toBe(3);
    expect(ceilMipScale(3.0)).toBe(3);
  });

  it("reuses the cached 100% raster with zero misses across a continuous 100% -> 50% zoom-out", () => {
    const cache = createVectorRasterCache();
    // Seed at 100% zoom on a 2x Retina display (scale = 2.0).
    const initial = cache.raster([makeRectOp(2.0, 200, 150)], 1920, 1080);
    expect(initial && initial !== "too-big").toBe(true);
    expect(cache.stats.misses).toBe(1);
    expect(cache.stats.hits).toBe(0);

    // Sweep smoothly from 100% down to 50% (scale 2.0 -> 1.0) across 30 frames with drifting camera coords.
    for (let step = 1; step <= 30; step += 1) {
      const scale = 2.0 - (step / 30);
      const tx = 200 + step * 3.37;
      const ty = 150 - step * 1.91;
      const result = cache.raster([makeRectOp(scale, tx, ty)], 1920, 1080);
      expect(result && result !== "too-big").toBe(true);
      if (result && result !== "too-big") {
        // Exact device-pixel quad placement: rect is [0, 40] x [0, 20] padded by 1 MIP px on each side.
        const k = 2.0 / scale;
        expect(result.left).toBeCloseTo(tx - 1 / k, 4);
        expect(result.top).toBeCloseTo(ty - 1 / k, 4);
        expect(result.width).toBeCloseTo(82 / k, 4);
        expect(result.height).toBeCloseTo(42 / k, 4);
        expect(result.smooth).toBe(true);
      }
    }

    expect(cache.stats.misses).toBe(1);
    expect(cache.stats.hits).toBe(30);
  });

  it("keeps total misses tiny across full 50% <-> 150% continuous zoom sweeps", () => {
    const cache = createVectorRasterCache();
    // Sweep 100% -> 150% -> 50% -> 150% -> 50% (120 frames).
    const scales: number[] = [];
    for (let i = 0; i <= 30; i += 1) scales.push(2.0 + (i / 30));
    for (let i = 1; i <= 30; i += 1) scales.push(3.0 - 2.0 * (i / 30));
    for (let i = 1; i <= 30; i += 1) scales.push(1.0 + 2.0 * (i / 30));
    for (let i = 1; i <= 30; i += 1) scales.push(3.0 - 2.0 * (i / 30));

    for (let i = 0; i < scales.length; i += 1) {
      const result = cache.raster([makeRectOp(scales[i], 300 + i * 0.43, 220 + i * 0.27)], 1920, 1080);
      expect(result && result !== "too-big").toBe(true);
    }

    // Only 2 MIP tiers ever rasterized (2.0 and 3.0) across 121 continuous frames!
    expect(cache.stats.misses).toBeLessThanOrEqual(3);
    expect(cache.stats.hits).toBeGreaterThanOrEqual(118);
  });
});
