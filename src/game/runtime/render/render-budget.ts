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

/** 3× renders crisp detail on desktop high-DPI displays while bounding 4× screens.
 * Touch / mobile devices default to 2× (High Resolution OFF) to prevent iOS/phone GPU memory
 * pressure on 3× displays, while still letting players opt in via Settings.
 * DOM text and controls still use the screen's native resolution. */
export function defaultHighResolutionCanvas(): boolean {
  if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) return false;
  if (typeof navigator !== "undefined") {
    const agent = navigator.userAgent ?? "";
    if (/iPad|iPhone|iPod|Android/i.test(agent) || (navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1)) {
      return false;
    }
  }
  return true;
}

let renderPixelRatioCap = 3;
export function setHighResolutionCanvas(on: boolean) { renderPixelRatioCap = on ? 3 : 2; }
export function canvasRenderPixelRatio(pixelRatio: number) {
  return Math.min(renderPixelRatioCap, Math.max(1, Number.isFinite(pixelRatio) ? pixelRatio : 1));
}
