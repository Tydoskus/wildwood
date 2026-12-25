import { afterEach, expect, it, vi } from "vitest";
import { createCanvasAtlas, PAGE_SETTLE_MS } from "./canvas-atlas";
import { canvasVersion, freezeCanvas, frozenCopyOf } from "./frozen-canvas";
import { setSpriteRecordingBackend } from "./gpu-fx-hint";

function createCanvas() {
  const context = {
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, translate() {}, clearRect() {},
  };
  return { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement;
}

afterEach(() => {
  setSpriteRecordingBackend(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each(["webgl", "webgpu"] as const)("keeps one texture source for settled pages and sprites on %s", async backend => {
  vi.useFakeTimers();
  const copy = vi.fn();
  vi.stubGlobal("createImageBitmap", copy);
  const atlas = createCanvasAtlas({ createCanvas });
  const region = atlas.allocate(128, 32)!;
  setSpriteRecordingBackend(backend);
  freezeCanvas(region.canvas, () => true);
  atlas.drawInto(region, () => {});
  const version = canvasVersion(region.canvas);
  setSpriteRecordingBackend(null);
  await vi.advanceTimersByTimeAsync(PAGE_SETTLE_MS + 1);
  expect(copy).not.toHaveBeenCalled();
  expect(frozenCopyOf(region.canvas)).toBe(region.canvas);
  setSpriteRecordingBackend(backend);
  atlas.drawInto(region, () => {});
  expect(canvasVersion(region.canvas)).toBeGreaterThan(version);
});

it("still gives Canvas 2D a frozen page and invalidates it on the next write", async () => {
  vi.useFakeTimers();
  const atlas = createCanvasAtlas({ createCanvas });
  const region = atlas.allocate(128, 32)!;
  const bitmap = { width: region.canvas.width, height: region.canvas.height, close: vi.fn() };
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
  atlas.drawInto(region, () => {});
  await vi.advanceTimersByTimeAsync(PAGE_SETTLE_MS);
  expect(frozenCopyOf(region.canvas)).toBe(bitmap);
  atlas.drawInto(region, () => {});
  expect(frozenCopyOf(region.canvas)).toBe(region.canvas);
  atlas.release();
});

it("limits iOS label uploads to 1 MiB each within the same total pixel budget", () => {
  vi.stubGlobal("navigator", { userAgent: "iPhone" });
  const atlas = createCanvasAtlas({ maxPages: 1, createCanvas });
  for (let i = 0; i < 4; i++) {
    const region = atlas.allocate(1024, 256)!;
    expect([region.canvas.width, region.canvas.height]).toEqual([1024, 256]);
  }
  expect(atlas.allocate(1, 1)).toBeNull();
  expect(atlas.resetIfFull()).toBe(true);
  expect(atlas.allocate(1024, 256)).toBeTruthy();
  const glyphs = createCanvasAtlas({ pageSize: 512, createCanvas });
  expect(glyphs.allocate(512, 512)).toBeTruthy();
});
