import { canvasRenderPixelRatio } from "./runtime/render/render-budget";
import { freezeCanvas, frozenImageUsable, releaseFrozen, type FrozenImage } from "./runtime/render/frozen-canvas";
import { createCanvasAtlas } from "./runtime/render/canvas-atlas";
import { isGpuSpriteRecording } from "./runtime/render/gpu-fx-hint";
import { HUD_WRITER, type HudContext } from "./runtime/render/hud-instances";
import { hudRasterScale } from "./runtime/render/hud-scale";
import { createLabelRasterizer, type PlateLabelSprite } from "./runtime/render/plate-label-sprites";
import { paintTextRuns, textSpriteLayout, type TextSegment } from "./runtime/render/text-layout";

type TextSprite = {
  /** The text's canvas, then its frozen bitmap. */
  image: FrozenImage;
  /** Device pixels per text pixel it was drawn at, and its size in device pixels. */
  scale: number;
  pixelWidth: number;
  pixelHeight: number;
  logicalWidth: number;
  logicalHeight: number;
  textWidth: number;
  ascent: number;
  padding: number;
  pixels: number;
  atlasMiss: boolean;
};

export { textSpriteLayout, type TextSegment } from "./runtime/render/text-layout";

/** Device pixels per text pixel within this of a sprite's own scale count as one to one. */
const SCALE_MATCH = .01;
type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };

/**
 * Text is drawn from cached sprites, one sprite pixel to one screen pixel on whole pixels wherever the
 * sprite's scale is the drawing scale, so it is never resampled.
 */
export function createCanvasPrimitives(ctx: CanvasRenderingContext2D) {
  // Room for every label on a crowded screen: a wounded enemy's health numbers are a sprite each.
  const TEXT_CACHE_LIMIT = 512;
  const TEXT_CACHE_PIXEL_LIMIT = 4_000_000;
  const textSprites = new Map<string, TextSprite>();
  let cachedTextPixels = 0;
  // Pages are allocated on first use. Keep the cost of a mobile upload
  // bounded even when several players, chat lines or timers change together.
  const atlas = createCanvasAtlas({ pageSize: 512, maxPages: 4 });
  const buildLabel = createLabelRasterizer(atlas);
  const packed = new Map<string, PlateLabelSprite>();
  atlas.onReset(() => packed.clear());

  /** A reusable sprite, or null when drawn directly into the frame. */
  function textSprite(text: string, fillColor: string, strokeWidth: number | null, scale: number, x: number, y: number,
    segments: readonly TextSegment[] | undefined, m: Matrix | null, outline = "#000") {
    const font = ctx.font;
    const direction = ctx.direction;
    const key = `${scale}\u0000${font}\u0000${direction}\u0000${fillColor}\u0000${strokeWidth ?? "fill"}\u0000${outline}\u0000${text}`;
    const cached = textSprites.get(key);
    const write = isGpuSpriteRecording() && (ctx as HudContext)[HUD_WRITER];
    let atlasMiss = false;
    if (write && m && m.b === 0 && m.c === 0 && Math.abs(m.a - scale) < SCALE_MATCH && Math.abs(m.d - scale) < SCALE_MATCH) {
      atlas.resetIfFull();
      let label = packed.get(key);
      // Labels first seen during Canvas startup or a pinch can still join
      // the GPU batch. Avoid retrying a known oversized label every frame.
      if (!label && !cached?.atlasMiss) {
        label = buildLabel(text, segments ?? [{ text, color: fillColor }], font, strokeWidth, direction, scale, outline) ?? undefined;
        if (label) packed.set(key, label);
        else atlasMiss = true;
      }
      if (label) {
        const { left, top } = spriteOrigin(label, x, y);
        write(label.region, Math.round(m.a * left + m.e), Math.round(m.d * top + m.f));
        return null;
      }
    }
    if (cached) {
      if (atlasMiss) cached.atlasMiss = true;
      textSprites.delete(key);
      if (frozenImageUsable(cached.image)) {
        textSprites.set(key, cached);
        return cached;
      }
      cachedTextPixels -= cached.pixels;
      releaseFrozen(cached.image);
    }

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    const target = context && !context.isContextLost?.() ? context : null;
    if (target) {
      // WebKit can resolve different font metrics for a document canvas and a
      // detached canvas. Measure and render with this same context.
      target.font = font;
      target.direction = direction;
    }
    const measure = (value: string) => target?.measureText(value) ?? ctx.measureText(value);
    const metrics = measure(text);
    // Runs are laid side by side at their own widths, as one canvas would draw them.
    const segmentWidths = segments?.map(segment => measure(segment.text).width);
    const runWidth = segmentWidths?.reduce((sum, width) => sum + width, 0);
    const fontSize = Number.parseFloat(font.match(/([\d.]+)px/)?.[1] ?? "16");
    const { textWidth, ascent, padding, logicalWidth, logicalHeight } = textSpriteLayout(
      metrics, fontSize, strokeWidth, runWidth);
    canvas.width = Math.ceil(logicalWidth * scale);
    canvas.height = Math.ceil(logicalHeight * scale);
    // Resizing for the measured text is where allocation can fail.
    const paint = target && !target.isContextLost?.() ? target : ctx;
    if (paint === ctx) {
      const { left, top } = spriteOrigin({ textWidth, ascent, padding, logicalHeight }, x, y);
      ctx.save();
      ctx.translate(left, top);
    } else {
      paint.setTransform(scale, 0, 0, scale, 0, 0);
      paint.font = font;
      paint.direction = direction;
    }
    paintTextRuns(paint, segments ?? [{ text, color: fillColor }], segmentWidths, padding, padding + ascent, strokeWidth, outline);
    if (paint === ctx) {
      ctx.restore();
      return null;
    }
    const sprite: TextSprite = {
      image: canvas, scale, pixelWidth: canvas.width, pixelHeight: canvas.height, atlasMiss,
      logicalWidth, logicalHeight, textWidth, ascent, padding, pixels: canvas.width * canvas.height,
    };
    textSprites.set(key, sprite);
    // Most labels stay on screen for many frames, so even one-off numbers are worth a bitmap.
    freezeCanvas(canvas, bitmap => {
      if (textSprites.get(key) !== sprite) return false;
      sprite.image = bitmap;
      return true;
    });
    cachedTextPixels += sprite.pixels;
    while (textSprites.size > TEXT_CACHE_LIMIT || cachedTextPixels > TEXT_CACHE_PIXEL_LIMIT) {
      const oldestKey = textSprites.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = textSprites.get(oldestKey);
      textSprites.delete(oldestKey);
      if (oldest) { cachedTextPixels -= oldest.pixels; releaseFrozen(oldest.image); }
    }
    return sprite;
  }

  /** The sprite's top left for text drawn at (x, y) with the context's align and baseline, in text pixels. */
  function spriteOrigin(sprite: Pick<TextSprite, "padding" | "textWidth" | "logicalHeight" | "ascent">, x: number, y: number) {
    const direction = ctx.direction;
    const align = ctx.textAlign === "start"
      ? direction === "rtl" ? "right" : "left"
      : ctx.textAlign === "end"
        ? direction === "rtl" ? "left" : "right"
        : ctx.textAlign;
    const anchorX = align === "center"
      ? sprite.padding + sprite.textWidth / 2
      : align === "right"
        ? sprite.padding + sprite.textWidth
        : sprite.padding;
    const anchorY = ctx.textBaseline === "middle"
      ? sprite.logicalHeight / 2
      : ctx.textBaseline === "top" || ctx.textBaseline === "hanging"
        ? sprite.padding
        : ctx.textBaseline === "bottom" || ctx.textBaseline === "ideographic"
          ? sprite.logicalHeight - sprite.padding
          : sprite.padding + sprite.ascent;
    return { left: x - anchorX, top: y - anchorY };
  }

  /**
   * Draws the sprite under `m`, the target's device transform. At the sprite's own scale it is copied one
   * to one onto whole device pixels; otherwise it is scaled. Leaves `target` untransformed.
   */
  function blit(target: CanvasRenderingContext2D, m: Matrix, sprite: TextSprite, left: number, top: number) {
    if (m.b === 0 && m.c === 0 && Math.abs(m.a - sprite.scale) < SCALE_MATCH && Math.abs(m.d - sprite.scale) < SCALE_MATCH) {
      const x = Math.round(m.a * left + m.e), y = Math.round(m.d * top + m.f);
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.drawImage(sprite.image, x, y);
      return;
    }
    const width = sprite.pixelWidth / sprite.scale, height = sprite.pixelHeight / sprite.scale;
    target.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    const smoothing = target.imageSmoothingEnabled;
    target.imageSmoothingEnabled = true;
    target.drawImage(sprite.image, left, top, width, height);
    target.imageSmoothingEnabled = smoothing;
    target.setTransform(1, 0, 0, 1, 0, 0);
  }

  function drawText(text: string, x: number, y: number, fillColor: string, strokeWidth: number | null, segments?: readonly TextSegment[], outline?: string) {
    const pixelRatio = canvasRenderPixelRatio(window.devicePixelRatio || 1);
    const m = typeof ctx.getTransform === "function" ? ctx.getTransform() : null;
    const scale = m ? hudRasterScale(Math.hypot(m.a, m.b), pixelRatio) : pixelRatio;
    const sprite = textSprite(text, fillColor, strokeWidth, scale, x, y, segments, m, outline);
    if (!sprite) return;
    const { left, top } = spriteOrigin(sprite, x, y);
    if (!m) {
      const smoothing = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(sprite.image, left, top, sprite.pixelWidth / pixelRatio, sprite.pixelHeight / pixelRatio);
      ctx.imageSmoothingEnabled = smoothing;
      return;
    }
    blit(ctx, m, sprite, left, top);
    ctx.setTransform(m);
  }

  function pixelCircle(x: number, y: number, radius: number) {
    const step = 4;
    const radiusSquared = radius * radius;
    for (let offsetY = -radius; offsetY <= radius; offsetY += step) {
      const halfWidth = Math.sqrt(Math.max(0, radiusSquared - offsetY * offsetY));
      ctx.fillRect(
        Math.floor(x - halfWidth),
        Math.floor(y + offsetY),
        Math.ceil(halfWidth * 2),
        step,
      );
    }
  }

  function roundRect(x: number, y: number, width: number, height: number, radius: number) {
    const corner = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + corner, y);
    ctx.arcTo(x + width, y, x + width, y + height, corner);
    ctx.arcTo(x + width, y + height, x, y + height, corner);
    ctx.arcTo(x, y + height, x, y, corner);
    ctx.arcTo(x, y, x + width, y, corner);
    ctx.closePath();
  }

  function outlinedWorldText(
    text: string,
    x: number,
    y: number,
    fillColor: string,
    strokeWidth = ctx.lineWidth,
    outline = "#000",
  ) {
    drawText(text, x, y, fillColor, strokeWidth, undefined, outline);
  }

  /** Outlined text in several colours, drawn and cached as one sprite, aligned as one piece of text. */
  function outlinedWorldSegments(segments: readonly TextSegment[], x: number, y: number, strokeWidth = ctx.lineWidth) {
    let text = "", colors = "";
    for (const segment of segments) {
      text += segment.text;
      colors += `${segment.color}\u0001${segment.text.length}\u0001`;
    }
    drawText(text, x, y, colors, strokeWidth, segments);
  }

  function fillWorldText(text: string, x: number, y: number) {
    if (typeof ctx.fillStyle !== "string") {
      ctx.fillText(text, x, y);
      return;
    }
    drawText(text, x, y, ctx.fillStyle, null);
  }

  return { outlinedWorldText, outlinedWorldSegments, fillWorldText, pixelCircle, roundRect };
}

// World props and badges draw on the same context as actors. Keep one set of
// pages per context, including when a preview uses its own canvas.
const worldPrimitives = new WeakMap<CanvasRenderingContext2D, ReturnType<typeof createCanvasPrimitives>>();
export function worldTextFor(ctx: CanvasRenderingContext2D) {
  let primitives = worldPrimitives.get(ctx);
  if (!primitives) worldPrimitives.set(ctx, primitives = createCanvasPrimitives(ctx));
  return primitives;
}
