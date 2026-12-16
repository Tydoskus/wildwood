/**
 * The player's own camera zoom, on top of the framing the camera picks for
 * the screen and attack range: continuous from 50% out to 175% in, with
 * 100% by default. Wheel, trackpad, and pinch gestures zoom smoothly in
 * multiplicative (log) space; + / − buttons nudge by 5% increments.
 */
export const CAMERA_ZOOM_MIN = .5;
export const CAMERA_ZOOM_MAX = 1.75;
export const CAMERA_ZOOM_STEP = .05;
export const CAMERA_ZOOM_LEVELS: readonly number[] = Object.freeze(
  Array.from({ length: 1 + Math.round((CAMERA_ZOOM_MAX - CAMERA_ZOOM_MIN) / CAMERA_ZOOM_STEP) },
    (_, index) => Math.round((CAMERA_ZOOM_MIN + index * CAMERA_ZOOM_STEP) * 100) / 100),
);
const STORAGE_KEY = "wildstat.cameraZoomPercent";
const OLD_STORAGE_KEY = "wildstat.cameraZoomStep";

const clampZoom = (value: number) => Math.max(CAMERA_ZOOM_MIN, Math.min(CAMERA_ZOOM_MAX, value));
const roundZoom = (value: number) => Math.round(clampZoom(value) * 1000) / 1000;

let currentZoom = 1;
let lastZoomChangeAt = -Infinity;
let persistTimer: ReturnType<typeof setTimeout> | undefined;
/** Hold off 1:1 text/plate re-rasterization briefly while actively zooming so wheel/pinch stays 60 FPS. */
const ZOOM_SETTLE_MS = 220;
const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

try {
  const percent = Number(globalThis.localStorage?.getItem(STORAGE_KEY) ?? Number.NaN);
  const oldStep = Number(globalThis.localStorage?.getItem(OLD_STORAGE_KEY) ?? Number.NaN);
  const saved = Number.isFinite(percent) ? percent / 100 : Number.isInteger(oldStep) ? .7 + oldStep * CAMERA_ZOOM_STEP : Number.NaN;
  if (Number.isFinite(saved)) currentZoom = roundZoom(saved);
} catch { /* Private windows and blocked storage keep 100%. */ }

function writeStorage(value: number) {
  try {
    const pct = Math.round(value * 1000) / 10;
    globalThis.localStorage?.setItem(STORAGE_KEY, String(pct));
  } catch { /* Not remembered, still applied. */ }
}

function scheduleWrite(value: number) {
  if (persistTimer !== undefined) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = undefined;
    writeStorage(value);
  }, 150);
}

/** 1 is the camera's own framing; above zooms in, below zooms out. */
export function cameraZoomPreference() {
  return currentZoom;
}

/** True while the player is actively zooming (wheel/pinch/button) so sprite atlases wait to re-rasterize. */
export function isCameraZooming() {
  return nowMs() - lastZoomChangeAt < ZOOM_SETTLE_MS;
}

/** Sets a continuous zoom level within the camera limits. */
export function setCameraZoomPreference(value: number, immediate = false) {
  if (!Number.isFinite(value)) return currentZoom;
  const next = roundZoom(value);
  if (next !== currentZoom) {
    currentZoom = next;
    lastZoomChangeAt = nowMs();
  }
  if (immediate) {
    if (persistTimer !== undefined) { clearTimeout(persistTimer); persistTimer = undefined; }
    writeStorage(currentZoom);
  } else {
    scheduleWrite(currentZoom);
  }
  return currentZoom;
}

/** Smoothly multiplies the current zoom (best practice for wheel, trackpad, and pinch). */
export function scaleCameraZoom(factor: number) {
  if (!Number.isFinite(factor) || factor <= 0) return currentZoom;
  return setCameraZoomPreference(currentZoom * factor, false);
}

/** Moves one 5% step in (+1) or out (-1) for +/- button presses, stopping at either end. */
export function stepCameraZoom(direction: 1 | -1) {
  const snapped = Math.round((currentZoom + direction * CAMERA_ZOOM_STEP) * 20) / 20;
  return setCameraZoomPreference(snapped, true);
}

export function canZoomCamera(direction: 1 | -1) {
  return direction > 0 ? currentZoom < CAMERA_ZOOM_MAX - 1e-4 : currentZoom > CAMERA_ZOOM_MIN + 1e-4;
}

/** Tests only: back to 100%. */
export function resetCameraZoomPreference() {
  if (persistTimer !== undefined) { clearTimeout(persistTimer); persistTimer = undefined; }
  currentZoom = 1;
  lastZoomChangeAt = -Infinity;
}
