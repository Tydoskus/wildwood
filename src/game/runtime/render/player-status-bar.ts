import { isCameraZooming } from "./camera-zoom-preference";

/** A player's health bar in label pixels: the channel's box, its frame's pad, the fill's width and colour. */
export type PlayerStatusBar = {
  x: number; y: number; width: number; height: number; pad: number; radius: number; fillWidth: number; fillColor: string;
  priority?: boolean;
};

/** The rounded rectangle canvas.ts's roundRect makes. */
function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const corner = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + corner, y);
  ctx.arcTo(x + width, y, x + width, y + height, corner);
  ctx.arcTo(x + width, y + height, x, y + height, corner);
  ctx.arcTo(x, y + height, x, y, corner);
  ctx.arcTo(x, y, x + width, y, corner);
  ctx.closePath();
}

/** The frame, the empty channel and the fill clipped to it, drawn under the context's transform. */
export function paintPlayerStatusBar(ctx: CanvasRenderingContext2D, bar: PlayerStatusBar) {
  const { x, y, width, height, pad, radius, fillWidth } = bar;
  ctx.fillStyle = "rgba(0,0,0,.88)";
  roundedRect(ctx, x - pad, y - pad, width + pad * 2, height + pad * 2, radius + pad);
  ctx.fill();
  ctx.fillStyle = "#000";
  roundedRect(ctx, x, y, width, height, radius);
  ctx.fill();
  if (fillWidth <= 0) return;
  ctx.save();
  // Clip to the channel so a part-full bar keeps the rounded left end
  // and stops square against the clip, instead of bulging at the join.
  roundedRect(ctx, x, y, width, height, radius);
  ctx.clip();
  ctx.fillStyle = bar.fillColor;
  ctx.fillRect(x, y, fillWidth, height);
  ctx.fillStyle = "rgba(255,255,255,.25)";
  ctx.fillRect(x, y, fillWidth, 1);
  ctx.restore();
}

/**
 * Each colour needs just two rows, full and empty. Split them on one device pixel
 * boundary as HP changes, without painting or uploading a new texture per hit.
 */
export function createPlayerStatusBars() {
  const bars = new Map<string, CanvasRenderingContext2D>();

  return function drawPlayerStatusBar(ctx: CanvasRenderingContext2D, bar: PlayerStatusBar) {
    const m = typeof ctx.getTransform === "function" ? ctx.getTransform() : null;
    if (!m || m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0)) return false;
    const outerWidth = bar.width + bar.pad * 2, outerHeight = bar.height + bar.pad * 2;
    const x = Math.round(m.a * (bar.x - bar.pad) + m.e), y = Math.round(m.d * (bar.y - bar.pad) + m.f);
    const width = Math.max(1, Math.round(m.a * outerWidth)), height = Math.max(1, Math.round(m.d * outerHeight));
    const key = `${bar.fillColor}|${bar.width}|${bar.height}|${bar.pad}|${bar.radius}|${Boolean(bar.priority)}`;
    let target = bars.get(key);
    const resize = target && (target.canvas.width !== width || target.canvas.height !== height * 2);
    if (!target || target.isContextLost?.() || (resize && !isCameraZooming())) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height * 2;
      target = canvas.getContext("2d") ?? undefined;
      if (!target || target.isContextLost?.()) return false;
      for (const row of [0, 1]) {
        target.setTransform(width / outerWidth, 0, 0, height / outerHeight, 0, row * height);
        paintPlayerStatusBar(target, { ...bar, x: bar.pad, y: bar.pad, fillWidth: row ? 0 : bar.width });
      }
      bars.set(key, target);
    }
    const source = target.canvas, sw = source.width, sh = source.height / 2;
    const split = bar.fillWidth <= 0 ? 0 : bar.fillWidth >= bar.width ? 1 : (bar.pad + bar.fillWidth) / outerWidth;
    const cut = Math.round(split * width), sourceCut = Math.round(split * sw);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = width !== sw || height !== sh;
    if (cut > 0) ctx.drawImage(source, 0, 0, sourceCut, sh, x, y, cut, height);
    if (cut < width) ctx.drawImage(source, sourceCut, sh, sw - sourceCut, sh, x + cut, y, width - cut, height);
    ctx.restore();
    return true;
  };
}
