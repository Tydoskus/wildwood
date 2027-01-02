import { isCameraZooming } from "./camera-zoom-preference";
import { hudZoom } from "./hud-scale";
import { isGpuSpriteRecording } from "./gpu-fx-hint";

/**
 * Aligns a world-space render coordinate to a physical display pixel on Canvas 2D.
 * On either GPU backend (and during active zoom), returns exact float coordinates so ground tiles,
 * buildings, shadows, water, and actors share one continuous camera space without
 * independent ±1px rounding shifts between layers.
 */
export function snapWorldRenderCoordinate(value: number, zoom: number, devicePixelRatio: number) {
  if (isGpuSpriteRecording() || isCameraZooming()) return value;
  const scale = zoom * devicePixelRatio;
  if (!Number.isFinite(scale) || scale <= 0) return Math.round(value);
  return Math.round(value * scale) / scale;
}

/**
 * The context's transform when it draws `scale` device pixels per unit and does not rotate, else null:
 * there, a device-pixel position is known and an overlay can be put on whole pixels.
 */
export function transformAtScale(ctx: CanvasRenderingContext2D, scale: number): DOMMatrix | null {
  if (typeof ctx.getTransform !== "function") return null;
  const m = ctx.getTransform();
  if (!m || m.b !== 0 || m.c !== 0) return null;
  return Math.abs(m.a - scale) < .01 && Math.abs(m.d - scale) < .01 ? m : null;
}

/**
 * Fills a rectangle with its edges moved to the nearest whole device pixels, so it is never blurred
 * across two. Under a rotating transform it is filled as given.
 */
export function fillPixelRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  const m = typeof ctx.getTransform === "function" ? ctx.getTransform() : null;
  if (!m || m.b !== 0 || m.c !== 0) {
    ctx.fillRect(x, y, width, height);
    return;
  }
  const left = Math.round(m.a * x + m.e), right = Math.round(m.a * (x + width) + m.e);
  const top = Math.round(m.d * y + m.f), bottom = Math.round(m.d * (y + height) + m.f);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillRect(left, top, right - left, bottom - top);
  ctx.setTransform(m);
}

/**
 * Draws an overlay at a world-space render anchor while cancelling the outer
 * camera scale. The anchor still follows the world; its contents remain sized
 * in readable CSS pixels.
 */
export function drawScreenSpaceAt(
  ctx: CanvasRenderingContext2D,
  zoom: number,
  x: number,
  y: number,
  draw: () => void,
  minimumZoom = 0,
) {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  // Labels grow and shrink with the player's own zoom, so they keep their size next to the world.
  const labelScale = hudZoom(minimumZoom) / safeZoom;
  ctx.save();
  ctx.translate(x, y);
  // Keep settled labels on whole device pixels for crisp text, but glide smoothly while zooming.
  const m = typeof ctx.getTransform === "function" ? ctx.getTransform() : null;
  if (m && m.b === 0 && m.c === 0 && !isCameraZooming()) ctx.setTransform(m.a, 0, 0, m.d, Math.round(m.e), Math.round(m.f));
  ctx.scale(labelScale, labelScale);
  try {
    draw();
  } finally {
    ctx.restore();
  }
}
