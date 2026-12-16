import { isCameraZooming } from "./camera-zoom-preference";

type TileSource = HTMLCanvasElement | ImageBitmap;
type Presized = { canvas: HTMLCanvasElement; width: number; height: number };

/**
 * Ground tiles the 2D canvas draws, each copied once at the device pixels it covers: a software canvas
 * (Firefox) then copies a tile instead of re-sampling it every frame. A copy is only used where the tile
 * lands on whole device pixels, so it draws the same pixels as the scaled draw would.
 * Kept up to a pixel budget, a few screens' worth; the least recently drawn go first.
 * Only for tiles drawn at one pixel per world unit times the canvas scale (the world's ground tiles).
 */
export function createPresizedTiles(camera: { x: number; y: number }, size: number, screensKept = 5) {
  const kept = new Map<string, Presized>();
  const keys = new WeakMap<TileSource, number>();
  let nextKey = 0, pixels = 0;
  const sourceKey = (source: TileSource) => {
    let key = keys.get(source);
    if (key === undefined) keys.set(source, key = nextKey++);
    return key;
  };
  return function drawTile(ctx: CanvasRenderingContext2D, source: TileSource, column: number, row: number, scale: number) {
    // Project each grid line from its index. Adding a width to a fractional left
    // edge can round to the opposite pixel from the next tile during a pinch.
    const left = Math.round((column * size - camera.x) * scale);
    const right = Math.round(((column + 1) * size - camera.x) * scale);
    const top = Math.round((row * size - camera.y) * scale);
    const bottom = Math.round(((row + 1) * size - camera.y) * scale);
    const rw = right - left, rh = bottom - top;
    if (rw <= 0 || rh <= 0) return;
    const fits = rw === Math.round(scale * source.width) && rh === Math.round(scale * source.height);
    if (isCameraZooming() || !fits || source.width < 64 || (rw === source.width && rh === source.height)
      || typeof document === "undefined") {
      drawPixels(ctx, source, left, top, rw, rh);
      return;
    }
    const key = `${sourceKey(source)}|${rw}x${rh}|${ctx.imageSmoothingEnabled ? ctx.imageSmoothingQuality : "off"}`;
    let entry = kept.get(key);
    if (entry) kept.delete(key);
    else {
      const canvas = document.createElement("canvas");
      canvas.width = rw; canvas.height = rh;
      // Ground tiles are painted solid (the ground colour first), so the copy can be opaque: a straight copy to draw.
      const copy = canvas.getContext("2d", { alpha: false });
      if (!copy) return drawPixels(ctx, source, left, top, rw, rh);
      copy.imageSmoothingEnabled = ctx.imageSmoothingEnabled;
      copy.imageSmoothingQuality = ctx.imageSmoothingQuality;
      copy.drawImage(source, 0, 0, rw, rh);
      entry = { canvas, width: rw, height: rh };
      pixels += rw * rh;
    }
    kept.set(key, entry);
    const budget = screensKept * ctx.canvas.width * ctx.canvas.height;
    for (const [oldKey, old] of kept) {
      if (pixels <= budget || old === entry) break;
      kept.delete(oldKey);
      pixels -= old.width * old.height;
    }
    drawPixels(ctx, entry.canvas, left, top, rw, rh);
  };
}

// Dividing an integer edge by the zoom and applying the camera matrix again
// can reintroduce subpixel coverage. Copy directly into backing-store pixels.
function drawPixels(ctx: CanvasRenderingContext2D, image: TileSource, x: number, y: number, width: number, height: number) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(image, x, y, width, height);
  ctx.restore();
}
