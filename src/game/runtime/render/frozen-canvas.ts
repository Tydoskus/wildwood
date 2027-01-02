import { isGpuSpriteRecording } from "./gpu-fx-hint";

/**
 * Finished cache canvases copied once into ImageBitmaps. Firefox kept many cache canvases on the GPU while the
 * game canvas drew on the CPU, and copied each one back on every single draw; a bitmap is copied once.
 * Where createImageBitmap is missing, everything keeps drawing the canvas.
 */
export type FrozenImage = HTMLCanvasElement | ImageBitmap;

function isBitmap(image: unknown): image is ImageBitmap {
  return typeof (image as ImageBitmap | null)?.close === "function";
}

/** A closed bitmap has zero dimensions. A lost canvas may still report its original size. */
export function frozenImageUsable(image: FrozenImage) {
  if (!(image.width > 0 && image.height > 0)) return false;
  if (isBitmap(image)) return true;
  const context = image.getContext("2d");
  return Boolean(context && !context.isContextLost?.());
}

/**
 * Copies a canvas that will not change again into a bitmap. `install` puts the bitmap where the canvas was and
 * returns false when the cache let the canvas go meanwhile; the bitmap is then closed.
 */
export function freezeCanvas(canvas: HTMLCanvasElement, install: (bitmap: ImageBitmap) => boolean) {
  // The sprite pass already caches this canvas as a texture. Switching the
  // source to a bitmap would upload the same pixels again on the next draw.
  if (isGpuSpriteRecording()) return;
  if (typeof createImageBitmap !== "function" || !(canvas.width > 0) || !(canvas.height > 0)) return;
  createImageBitmap(canvas).then(bitmap => {
    if (!bitmap.width || !bitmap.height || bitmap.width !== canvas.width || bitmap.height !== canvas.height || !install(bitmap)) bitmap.close();
  }, () => {});
}

type Entries<K> = { get(key: K): FrozenImage | undefined; set(key: K, value: FrozenImage): unknown };

/** freezeCanvas for a cache entry: the bitmap takes the canvas's place while the key still holds that canvas. */
export function freezeEntry<K>(cache: Entries<K>, key: K, canvas: HTMLCanvasElement) {
  freezeCanvas(canvas, bitmap => {
    if (cache.get(key) !== canvas) return false;
    cache.set(key, bitmap);
    return true;
  });
}

/** Closes a bitmap once the frame being drawn is done: the GPU draws a frame's pictures at its end, and one closed before that stops GPU drawing. */
function closeAfterFrame(bitmap: ImageBitmap) {
  queueMicrotask(() => bitmap.close());
}

/** Gives an evicted entry back: a bitmap is closed, a canvas is left to the collector. */
export function releaseFrozen(image: unknown) {
  if (isBitmap(image)) closeAfterFrame(image);
}

/** Bitmaps of canvases that stay in use as canvases too (shared pages, sources the WebGL layer keys on). */
const copies = new WeakMap<object, ImageBitmap>();
const versions = new WeakMap<object, number>();

/** Says a canvas drawn as a source was drawn over again, so the WebGL world uploads it again. */
export function markCanvasChanged(canvas: object) {
  versions.set(canvas, (versions.get(canvas) ?? 0) + 1);
}

/** How many times a kept canvas has been thawed to change: the WebGL world uploads it again when this moves. */
export function canvasVersion(canvas: object) {
  return versions.get(canvas) ?? 0;
}

/** What to draw for a canvas: its frozen copy once there is one, the canvas until then. */
export function frozenCopyOf<T extends CanvasImageSource>(canvas: T): T | ImageBitmap {
  const bitmap = copies.get(canvas);
  if (bitmap && bitmap.width && bitmap.height) return bitmap;
  if (bitmap) copies.delete(canvas);
  return canvas;
}

/** Makes a bitmap copy of a canvas that is kept as it is; thawCopy() before drawing into the canvas again. */
export function freezeCopy(canvas: HTMLCanvasElement) {
  if (copies.has(canvas)) return;
  const version = versions.get(canvas) ?? 0;
  freezeCanvas(canvas, bitmap => {
    if ((versions.get(canvas) ?? 0) !== version || copies.has(canvas)) return false;
    copies.set(canvas, bitmap);
    return true;
  });
}

/** Drops a canvas's copy because the canvas is about to change; a copy still being made is dropped when it lands. */
export function thawCopy(canvas: HTMLCanvasElement) {
  versions.set(canvas, (versions.get(canvas) ?? 0) + 1);
  const copy = copies.get(canvas);
  if (copy) closeAfterFrame(copy);
  copies.delete(canvas);
}
