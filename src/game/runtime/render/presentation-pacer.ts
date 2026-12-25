import { clamp } from "../../math";
import { FRAME_DEADLINE_TOLERANCE_MS, MAX_RENDER_FPS } from "./render-budget";

const FRAME_MS = 1_000 / MAX_RENDER_FPS;
// Less than half a frame so a 120 Hz display still skips the intervening refresh.
const EARLY_MS = FRAME_MS * 0.4;

/**
 * WebKit can deliver two successive refreshes 25 ms then 8 ms apart. Keep
 * the next deadline on the original 60 Hz schedule so the late callback
 * doesn't also throw away the short one. Only used during full-rate play.
 */
export function createPresentationPacer() {
  let next: number | undefined;
  let previousAlpha: number | undefined;
  let lastCallback = -Infinity, twoBack = -Infinity;

  function reset() {
    next = undefined;
    previousAlpha = undefined;
    lastCallback = twoBack = -Infinity;
  }

  function frameDue(now: number) {
    const pair = now - twoBack;
    twoBack = lastCallback;
    lastCallback = now;
    if (next === undefined || now - next >= 4 * FRAME_MS) next = now;
    if (now < next - EARLY_MS) {
      // A late initial callback can leave the deadline between two real
      // refreshes indefinitely. Two callbacks spanning 33 ms (e.g. 25 + 8)
      // are a full 60 Hz pair. At 90/120 Hz the pair is only 22/17 ms.
      if (Math.abs(pair - 2 * FRAME_MS) > 3 || now - twoBack < 4) return false;
      next = now;
    }
    // WebKit can round a missed refresh from 33.333 ms to 33 ms. Count
    // that slot too, or a 120 Hz screen gets a pair of catch-up draws.
    const missed = Math.max(0, Math.floor((now - next + FRAME_DEADLINE_TOLERANCE_MS) / FRAME_MS));
    next += (1 + missed) * FRAME_MS;
    return true;
  }

  function interpolate(alpha: number, steps: number, elapsedMs: number): number {
    const previous = previousAlpha;
    if (previous !== undefined && elapsedMs <= 0) return previous;
    if (previous !== undefined && elapsedMs < 2 * FRAME_MS - FRAME_DEADLINE_TOLERANCE_MS) {
      // Each simulation step moves the interpolation window forward by one.
      // Aim for one step of motion per refresh, bleeding off timing error
      // gradually. Stay within half a tick of the clock and inside the two
      // real snapshots, even when a draw spans zero or two updates.
      const expected = previous + 1 - steps;
      const correction = clamp((expected - alpha) * 0.8, -0.5, 0.5);
      alpha = clamp(alpha + correction, steps === 0 ? previous : 0, 1);
    }
    previousAlpha = alpha;
    return alpha;
  }

  return { reset, frameDue, interpolate };
}
