import { cameraZoomPreference, isCameraZooming } from "./camera-zoom-preference";
import { plateSize } from "./nameplate-scale";

/** A readable minimum for the local player, their target, and the two duelists.
 * Scale the entire stack together, including icons, gaps and bar geometry. */
export const FOCUS_ZOOM = 11 / plateSize(10);
export const DAMAGE_ZOOM = 14 / 16;
export const hudZoom = (minimum = 0) => Math.max(minimum, cameraZoomPreference());

/** Only cache known HUD scales. A wheel or pinch temporarily reuses a page
 * until the camera settles. Fixed-size labels can stay sharp throughout. */
export function hudRasterScale(drawScale: number, dpr: number) {
  if (Math.abs(drawScale - dpr) < .01) return dpr;
  if (Math.abs(drawScale - dpr * FOCUS_ZOOM) < .01) return dpr * FOCUS_ZOOM;
  if (Math.abs(drawScale - dpr * DAMAGE_ZOOM) < .01) return dpr * DAMAGE_ZOOM;
  const zoom = dpr * cameraZoomPreference();
  return !isCameraZooming() && Math.abs(drawScale - zoom) < .01 ? zoom : dpr;
}
