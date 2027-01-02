import { plateSize } from "./nameplate-scale";

// base.css registers the bundled Nunito as Wildstat Chat. Keep the fallback
// under its own font key so numbers painted during loading never stick.
let healthFamily = '"Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
export async function loadHealthBarFont() {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  try {
    const faces = await document.fonts.load('900 11px "Wildstat Chat"', "0123456789 /");
    if (faces.length) healthFamily = '"Wildstat Chat", sans-serif';
  } catch { /* Continue with the system font when the font file is unavailable. */ }
}

export function healthBarFont(px = plateSize(10)) {
  return `900 ${+px.toFixed(2)}px ${healthFamily}`;
}

/** Same outline to type ratio as the combat preview's 4px stroke on 14px numbers. */
export const HEALTH_BAR_TEXT_STROKE = plateSize(10) * 4 / 14;

/** Reserve both columns from the capacity, so losing HP never resizes the
 * plate. Allow six pixels per digit at plate scale plus the slash and ends.
 * Long suffixes and scientific exponents can exceed an ordinary bar. */
export function healthBarWidth(minimum: number, label: string) {
  const capacityLength = label.length - label.lastIndexOf(" ") - 1;
  return Math.max(minimum, 12 * capacityLength + 18);
}

// Text sprites center their safe glyph bounds directly. Keep this named
// offset explicit so future raster padding changes cannot silently move labels.
export const HEALTH_BAR_TEXT_OPTICAL_OFFSET_Y = 0;

/**
 * The exact middle of the bar, unrounded.
 *
 * Rounding would put the digits half a pixel below centre on an odd bar
 * height. The canvas is drawn at
 * device-pixel scale, so a .5 here lands on a real pixel rather than blurring.
 */
export function healthBarTextY(barY: number, barHeight: number) {
  return barY + barHeight / 2 + HEALTH_BAR_TEXT_OPTICAL_OFFSET_Y;
}
