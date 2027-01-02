import { paintTextRuns, textSpriteLayout, type TextSegment } from "./text-layout";
import type { AtlasRegion, CanvasAtlas } from "./canvas-atlas";
import { frozenCopyOf } from "./frozen-canvas";
import { HUD_WRITER, type HudContext } from "./hud-instances";

/** An outlined label on an atlas page, drawn as canvas.ts draws a text sprite. Sizes in text pixels unless named pixel. */
export type PlateLabelSprite = {
  region: AtlasRegion; logicalHeight: number; padding: number; textWidth: number; ascent: number;
};

/**
 * Rasterize each stable label once, preserving shaping, direction and colour runs.
 * Enemy names and rewards share a page with the bars. Other labels share a smaller atlas.
 */
export function createLabelRasterizer(atlas: CanvasAtlas) {
  let measure: CanvasRenderingContext2D | null | undefined;
  return function build(text: string, segments: readonly TextSegment[], font: string, strokeWidth: number | null,
    direction: CanvasDirection, labelScale: number, outline = "#000"): PlateLabelSprite | null {
    if (measure === undefined) measure = document.createElement("canvas").getContext("2d");
    if (!measure) return null;
    measure.font = font;
    measure.direction = direction;
    const metrics = measure.measureText(text);
    const widths = segments.length > 1 ? segments.map(segment => measure!.measureText(segment.text).width) : null;
    const fontSize = Number.parseFloat(font.match(/([\d.]+)px/)?.[1] ?? "16");
    const { textWidth, ascent, padding, logicalWidth, logicalHeight } = textSpriteLayout(
      metrics, fontSize, strokeWidth, widths?.reduce((sum, width) => sum + width, 0));
    const pixelWidth = Math.ceil(logicalWidth * labelScale), pixelHeight = Math.ceil(logicalHeight * labelScale);
    const region = atlas.allocate(pixelWidth, pixelHeight);
    const drawn = region && atlas.drawInto(region, target => {
      target.transform(labelScale, 0, 0, labelScale, 0, 0);
      target.font = font;
      target.direction = direction;
      paintTextRuns(target, segments, widths, padding, padding + ascent, strokeWidth, outline);
    });
    if (!region || !drawn) return null;
    return { region, logicalHeight, padding, textWidth, ascent };
  };
}

export function createPlateLabelSprites(atlas: CanvasAtlas) {
  const names = new Map<string, PlateLabelSprite | null>();
  const runs = new Map<readonly TextSegment[], PlateLabelSprite | null>();
  let scale = 0;
  const build = createLabelRasterizer(atlas);
  atlas.onReset(() => { names.clear(); runs.clear(); });

  function atScale(next: number) {
    if (next === scale) return;
    scale = next;
    names.clear();
    runs.clear();
  }

  return {
    /** A one-colour name at `labelScale` device pixels per text pixel, or null without room on the pages. */
    name(text: string, color: string, font: string, strokeWidth: number, labelScale: number, direction: CanvasDirection) {
      atScale(labelScale);
      let sprite = names.get(text);
      if (sprite === undefined) names.set(text, sprite = build(text, [{ text, color }], font, strokeWidth, direction, labelScale));
      return sprite;
    },
    /** Runs in several colours (a reward), keyed by the runs' own array. */
    segments(segments: readonly TextSegment[], font: string, strokeWidth: number, labelScale: number, direction: CanvasDirection) {
      atScale(labelScale);
      let sprite = runs.get(segments);
      if (sprite === undefined) {
        runs.set(segments, sprite = build(segments.map(segment => segment.text).join(""), segments, font, strokeWidth, direction, labelScale));
      }
      return sprite;
    },
  };
}

/**
 * Draws a label centred on x with its alphabetic baseline at y, placed by `grid` (the transform at the label's
 * scale) on the whole device pixels canvas.ts's blit picks. The context must be untransformed.
 */
export function drawPlateLabel(ctx: CanvasRenderingContext2D, grid: { a: number; d: number; e: number; f: number }, sprite: PlateLabelSprite, x: number, y: number) {
  const left = Math.round(grid.a * (x - (sprite.padding + sprite.textWidth / 2)) + grid.e);
  const top = Math.round(grid.d * (y - (sprite.padding + sprite.ascent)) + grid.f);
  const region = sprite.region;
  if (!region.canvas.width) return;
  const write = (ctx as HudContext)[HUD_WRITER];
  if (write) return write(region, left, top);
  ctx.drawImage(frozenCopyOf(region.canvas), region.x, region.y, region.width, region.height, left, top, region.width, region.height);
}
