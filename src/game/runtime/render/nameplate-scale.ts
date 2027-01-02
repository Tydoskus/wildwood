/** Overhead plates (name, power, health bar) over players and enemies, against their first size. */
export const NAMEPLATE_SCALE = 0.97;

const PLATE_FONT_FAMILY = '"Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';

/** A plate length at plate scale. */
export function plateSize(px: number) {
  return px * NAMEPLATE_SCALE;
}

/** Whole pixels, for bar edges that should land on the pixel grid. */
export function platePixels(px: number) {
  return Math.round(px * NAMEPLATE_SCALE);
}

/** The plates' bold rounded font at plate scale; drawn at this size, so the text stays sharp. */
export function plateFont(px: number) {
  return `900 ${+plateSize(px).toFixed(2)}px ${PLATE_FONT_FAMILY}`;
}

/** Outlines under this would stop reading as an outline: a 2.4px stroke shows 1.2px outside the glyph. */
export const PLATE_MIN_STROKE = 2.4;

/**
 * A plate text outline: the scaled stroke, its visible outline one pixel
 * thinner (canvas strokes half outside the glyph, so 2 off the width), never
 * thinner than PLATE_MIN_STROKE.
 */
export function plateStroke(px: number) {
  return Math.max(PLATE_MIN_STROKE, plateSize(px) - 2);
}
