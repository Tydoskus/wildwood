import { afterEach, expect, it, vi } from "vitest";
import { createShrunkImages } from "./shrunk-image";
import { setSpriteRecordingBackend } from "./gpu-fx-hint";

afterEach(() => {
  setSpriteRecordingBackend(null);
  vi.unstubAllGlobals();
});

it("uploads only the native nature frame on WebGL, sharing it across scale changes", () => {
  const drawImage = vi.fn();
  const createElement = vi.fn(() => ({ getContext: () => ({ drawImage }) }));
  vi.stubGlobal("document", { createElement });
  setSpriteRecordingBackend("webgl");
  const cache = createShrunkImages();
  const sheet = { width: 2048, height: 908 } as ImageBitmap;
  const frame = { x: 100, y: 50, w: 44, h: 38 };
  const crop = cache(sheet, 44, 38, false, frame, "crop");
  expect(crop).toMatchObject({ width: 44, height: 38 });
  expect(drawImage).toHaveBeenCalledWith(sheet, 100, 50, 44, 38, 0, 0, 44, 38);
  expect(cache(sheet, 120, 90, false, frame, "crop")).toBe(crop);
  expect(createElement).toHaveBeenCalledOnce();
  expect(cache(sheet, 44, 38, false, { ...frame, x: 144 }, "crop")).not.toBe(crop);
  setSpriteRecordingBackend("webgpu");
  expect(cache(sheet, 44, 38, false, frame, "crop")).toBeNull();
  setSpriteRecordingBackend(null);
  expect(cache(sheet, 44, 38, false, frame)).toBeNull();
  expect(cache(sheet, 88, 76, false, frame, "grow")).toMatchObject({ width: 88, height: 76 });
});
