/** Shared limits for every continuously animated game canvas. */
export const MAX_RENDER_FPS = 60;
// Allow sub-millisecond timestamp jitter without dropping a 60 Hz screen to 30.
export const FRAME_DEADLINE_TOLERANCE_MS = 1;

export function frameDeadlineReached(now: number, nextFrameAt: number) {
  return now + FRAME_DEADLINE_TOLERANCE_MS >= nextFrameAt;
}

const PRESENTATION_SLACK = .65;
/**
 * The next frame is due two thirds of a frame after this one: a 60 Hz screen draws every refresh even when one
 * comes a little early, and a faster screen skips whole refreshes evenly (every other one at 120 Hz).
 */
export function nextPresentationDeadline(now: number, _previousDeadline: number, fps = MAX_RENDER_FPS) {
  return now + (1_000 / Math.min(MAX_RENDER_FPS, Math.max(1, fps))) * PRESENTATION_SLACK;
}

/** 3× renders crisp detail on modern high-DPI / Retina displays while still bounding 4× screens.
 * Turning the High Resolution setting OFF lowers the cap to 2× for battery or fill-rate constrained phones.
 * DOM text and controls still use the screen's native resolution. */
let renderPixelRatioCap = 3;
export function setHighResolutionCanvas(on: boolean) { renderPixelRatioCap = on ? 3 : 2; }
export function canvasRenderPixelRatio(pixelRatio: number) {
  return Math.min(renderPixelRatioCap, Math.max(1, Number.isFinite(pixelRatio) ? pixelRatio : 1));
}
