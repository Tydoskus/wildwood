import { clamp } from "../../math";
import { FRAME_DEADLINE_TOLERANCE_MS, MAX_RENDER_FPS } from "./render-budget";

const FRAME_MS = 1_000 / MAX_RENDER_FPS;
const REANCHOR_MS = 4 * FRAME_MS;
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
  let residual = 0;
  let lastWasLong = false;
  let lastCallback = -Infinity, twoBack = -Infinity, threeBack = -Infinity;

  function reset() {
    next = undefined;
    previousAlpha = undefined;
    residual = 0;
    lastWasLong = false;
    lastCallback = twoBack = threeBack = -Infinity;
  }

  function frameDue(now: number) {
    const pair = now - twoBack;
    // At 120 Hz, three intervals fit comfortably inside two 60 Hz slots.
    // Keep the wider window for a jittery 60 Hz stream only. Otherwise a
    // slightly delayed in-between refresh can steal the next draw.
    const fullInterval = FRAME_MS - FRAME_DEADLINE_TOLERANCE_MS;
    const fast = now - threeBack < 2 * fullInterval && now - lastCallback < fullInterval;
    const early = fast ? 2 * FRAME_DEADLINE_TOLERANCE_MS : EARLY_MS;
    threeBack = twoBack;
    twoBack = lastCallback;
    lastCallback = now;
    if (next === undefined || now - next >= REANCHOR_MS) next = now;
    if (now < next - early) {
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
    if (previous === undefined || elapsedMs >= REANCHOR_MS - FRAME_DEADLINE_TOLERANCE_MS) {
      residual = 0;
      lastWasLong = false;
      previousAlpha = alpha;
      return alpha;
    }
    // Count whole missed refreshes. A single 56/11 ms pair displays three
    // steps then one. For sustained long frames follow their actual duration.
    const long = elapsedMs >= 1.5 * FRAME_MS;
    const stride = long && lastWasLong ? elapsedMs / FRAME_MS
      : Math.max(1, Math.floor((elapsedMs + FRAME_DEADLINE_TOLERANCE_MS) / FRAME_MS));
    lastWasLong = long;
    // A late callback can run two ticks, then the very next one runs zero.
    // E.g. from 0.7 the next display position is -0.3 in the new window.
    // Clipping to zero would make a 1.3-tick stride followed by a short one.
    const expected = previous + stride - steps;
    const error = alpha - expected;
    // Correct only the part of the clock error that survived two refreshes.
    // A late/early pair cancels out. Sustained changes in refresh rate still
    // pull presentation toward real time, ignoring timestamp rounding.
    const shared = clamp(error, Math.min(0, residual), Math.max(0, residual));
    const tolerance = FRAME_DEADLINE_TOLERANCE_MS / FRAME_MS;
    const correction = (shared - clamp(shared, -tolerance, tolerance)) * .4;
    // A negative fraction selects the earlier pair of actual positions.
    // Never predict beyond the simulation, backtrack, or accumulate lag.
    const position = clamp(expected + correction,
      Math.max(alpha - 1, steps === 0 ? previous : -1), Math.min(1, alpha + .5));
    residual = alpha - position;
    previousAlpha = position;
    return position;
  }

  return { reset, frameDue, interpolate };
}
