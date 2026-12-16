import { describe, expect, it } from "vitest";
import { createSpriteRecorder, SPRITE_VERTEX_FLOATS } from "./sprite-recorder";
import { planSpriteRuns } from "./webgpu-sprite-pass";

function start(stencil = true) {
  const recorder = createSpriteRecorder(() => null);
  recorder.begin({
    canvas: { width: 1080, height: 1920 },
    getTransform: () => ({ a: 1.5, b: 0, c: 0, d: 1.5, e: .25, f: .75 }),
    getLineDash: () => [],
  } as unknown as CanvasRenderingContext2D, stencil);
  return recorder;
}

describe("solid GPU shapes", () => {
  it.each([true, false])("batches equal ellipses and fractional bars with stencil %s", stencil => {
    const recorder = start(stencil);
    const ctx = recorder.context;
    for (let i = 0; i < 100; i++) {
      ctx.beginPath();
      ctx.ellipse(50 + i, 25, 34, 9, 0, 0, 2 * Math.PI);
      ctx.fill();
    }
    for (let i = 0; i < 100; i++) ctx.fillRect(20, 20 + i, 37, 4);
    const result = recorder.finish();
    expect(result.quads).toBe(200);
    expect(result.batches.map(batch => [batch.shape, batch.count])).toEqual([
      [{ kind: "ellipse", rx: 51, ry: 13.5 }, 100],
      [{ kind: "rect", rx: 27.75, ry: 3 }, 100],
    ]);
    expect(result.batches.every(batch => !batch.source && !batch.stencil)).toBe(true);
    expect(planSpriteRuns(result.batches)).toHaveLength(1);
  });

  it("preserves the path transform, soft edge and premultiplied alpha", () => {
    const recorder = start();
    const ctx = recorder.context;
    ctx.beginPath();
    ctx.ellipse(20, 10, 4, 2, Math.PI / 2, 0, -2 * Math.PI, true);
    ctx.resetTransform();
    ctx.fillStyle = "#ff0000";
    ctx.globalAlpha = .5;
    ctx.fill();
    const { vertices, batches } = recorder.finish();
    expect(batches[0].shape).toEqual({ kind: "ellipse", rx: 6, ry: 3 });
    expect([...vertices.slice(0, SPRITE_VERTEX_FLOATS)]).toEqual([33.75, 9.25, -6.5, -3.5, .5, 0, 0, .5]);
  });

  it("keeps clipped arcs, skewed ellipses and strokes on the general path", () => {
    const recorder = start();
    const ctx = recorder.context;
    ctx.beginPath();
    ctx.ellipse(20, 10, 4, 2, 0, 0, Math.PI);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(20, 10, 4, 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.transform(1, .4, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.ellipse(20, 10, 4, 2, 0, 0, Math.PI * 2);
    ctx.fill();
    const { batches } = recorder.finish();
    expect(batches.length).toBeGreaterThan(0);
    expect(batches.every(batch => batch.stencil && !batch.shape)).toBe(true);
  });

  it("keeps negative dimensions, subpixel width, culling and ordinary sprites separate", () => {
    const recorder = start();
    const ctx = recorder.context;
    ctx.fillRect(30, 20, -.25, -6);
    ctx.fillRect(-100, -100, 10, 10);
    ctx.resetTransform();
    ctx.fillRect(20, 20, 1, 10);
    const result = recorder.finish();
    expect(result.quads).toBe(2);
    expect(result.batches[0].shape).toEqual({ kind: "rect", rx: .1875, ry: 4.5 });
    expect(result.batches[1].shape).toBeUndefined();
  });
});
