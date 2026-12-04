import type { GuildReplayTimeline } from "./guild-replay-timeline";

export type GuildCameraMode = "auto" | "full" | "manual";

export interface GuildCameraViewport {
  width: number;
  height: number;
  safeTop: number;
}

export interface GuildCameraPose {
  /** World-space focus point mapped to the playable viewport center. */
  x: number;
  y: number;
  /** Uniform world-to-CSS-pixel zoom factor (same for X and Y — no stretching). */
  zoom: number;
  /** Screen-space center of the playable area (between top HUD and bottom controls). */
  screenCenterX: number;
  screenCenterY: number;
  /** Readable character scale derived from camera zoom. */
  actorScale: number;
}

export interface GuildCameraBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface CameraKey {
  cx: number;
  cy: number;
  spanX: number;
  spanY: number;
}

const KEY_STEP = 0.1;
const MIN_AUTO_SPAN_X = 420;
const MIN_AUTO_SPAN_Y = 300;
const AUTO_PAD_X = 135;
const AUTO_PAD_Y = 120;
const FULL_PAD_X = 110;
const FULL_PAD_Y = 105;
const RECENT_DEATH_SECONDS = 1.0;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function playableViewport(view: GuildCameraViewport) {
  const top = Math.min(82 + view.safeTop, view.height * 0.16);
  const bottom = Math.min(162, view.height * 0.27);
  const side = Math.min(24, view.width * 0.04);
  const fieldW = Math.max(120, view.width - side * 2);
  const fieldH = Math.max(120, view.height - top - bottom);
  return {
    fieldW,
    fieldH,
    screenCenterX: view.width / 2,
    screenCenterY: top + fieldH / 2,
  };
}

/**
 * Precomputed smooth battle camera:
 * - Samples active fighter bounds at 0.1s intervals once on replay open
 * - Applies multi-pass Gaussian smoothing so knockouts never cause stair-step camera jerks
 * - Interpolates linearly in O(1) at render time (100% scrub-safe and silky at any speed)
 * - Enforces uniform 1:1 world aspect ratio and supports drag-pan / pinch-wheel zoom
 */
export function createGuildReplayCamera(
  timeline: GuildReplayTimeline,
  fullBounds: GuildCameraBounds,
  stagger: (point: { x: number; y: number }, index: number) => { x: number; y: number },
  entranceDuration = 0,
) {
  let mode: GuildCameraMode = "auto";
  let manualX = (fullBounds.minX + fullBounds.maxX) / 2;
  let manualY = (fullBounds.minY + fullBounds.maxY) / 2;
  let manualZoom = 1;
  let lastPose: GuildCameraPose | null = null;

  const fullSpanX = Math.max(540, fullBounds.maxX - fullBounds.minX + FULL_PAD_X * 2);
  const fullSpanY = Math.max(340, fullBounds.maxY - fullBounds.minY + FULL_PAD_Y * 2);
  const fullCenterX = (fullBounds.minX + fullBounds.maxX) / 2;
  const fullCenterY = (fullBounds.minY + fullBounds.maxY) / 2;

  const maxTime = timeline.frames.length ? timeline.frames[timeline.frames.length - 1].time : 0;
  const keyCount = Math.max(2, Math.ceil(maxTime / KEY_STEP) + 1);

  // Build raw target boxes along the replay timeline.
  let keys: CameraKey[] = new Array(keyCount);
  for (let k = 0; k < keyCount; k++) {
    const t = Math.min(maxTime, k * KEY_STEP);
    if (entranceDuration > 0 && t < entranceDuration * 0.7) {
      keys[k] = { cx: fullCenterX, cy: fullCenterY, spanX: fullSpanX, spanY: fullSpanY };
      continue;
    }
    const sampled = timeline.sample(t);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let count = 0;
    for (let i = 0; i < sampled.length; i++) {
      const actor = sampled[i];
      const diedAt = timeline.deaths[i];
      if (actor.hp <= 0 && t - diedAt > RECENT_DEATH_SECONDS) continue;
      const p = stagger(actor, i);
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      count++;
    }
    keys[k] = count
      ? {
          cx: (minX + maxX) / 2,
          cy: (minY + maxY) / 2,
          spanX: Math.max(MIN_AUTO_SPAN_X, (maxX - minX) + AUTO_PAD_X * 2),
          spanY: Math.max(MIN_AUTO_SPAN_Y, (maxY - minY) + AUTO_PAD_Y * 2),
        }
      : { cx: fullCenterX, cy: fullCenterY, spanX: fullSpanX, spanY: fullSpanY };
  }

  // Multi-pass 1-2-1 low-pass filter eliminates sudden snaps when fighters fall.
  for (let pass = 0; pass < 10; pass++) {
    const next: CameraKey[] = new Array(keyCount);
    for (let k = 0; k < keyCount; k++) {
      const prev = keys[Math.max(0, k - 1)];
      const curr = keys[k];
      const after = keys[Math.min(keyCount - 1, k + 1)];
      next[k] = {
        cx: prev.cx * 0.25 + curr.cx * 0.5 + after.cx * 0.25,
        cy: prev.cy * 0.25 + curr.cy * 0.5 + after.cy * 0.25,
        spanX: prev.spanX * 0.25 + curr.spanX * 0.5 + after.spanX * 0.25,
        spanY: prev.spanY * 0.25 + curr.spanY * 0.5 + after.spanY * 0.25,
      };
    }
    keys = next;
  }

  function zoomLimits(fieldW: number, fieldH: number) {
    const fullZoom = Math.min(fieldW / fullSpanX, fieldH / fullSpanY);
    const minZoom = clamp(fullZoom * 0.8, 0.35, fullZoom);
    // Keep auto-zoom calm and readable (at most ~1.45x full overview).
    const maxAutoZoom = Math.min(fullZoom * 1.45, Math.min(fieldW / 320, fieldH / 240, 1.45));
    const maxManualZoom = Math.max(maxAutoZoom * 1.5, 1.85);
    return { fullZoom, minZoom, maxAutoZoom: Math.max(fullZoom, maxAutoZoom), maxManualZoom };
  }

  function makePose(x: number, y: number, zoom: number, screenCenterX: number, screenCenterY: number): GuildCameraPose {
    return {
      x,
      y,
      zoom,
      screenCenterX,
      screenCenterY,
      actorScale: clamp(zoom * 0.96, 0.74, 1.15),
    };
  }

  function sampleTrack(time: number): CameraKey {
    const exact = clamp(time, 0, maxTime) / KEY_STEP;
    const i0 = Math.min(keyCount - 1, Math.floor(exact));
    const i1 = Math.min(keyCount - 1, i0 + 1);
    const f = exact - i0;
    const a = keys[i0], b = keys[i1];
    return {
      cx: a.cx + (b.cx - a.cx) * f,
      cy: a.cy + (b.cy - a.cy) * f,
      spanX: a.spanX + (b.spanX - a.spanX) * f,
      spanY: a.spanY + (b.spanY - a.spanY) * f,
    };
  }

  function computePose(time: number, view: GuildCameraViewport): GuildCameraPose {
    const { fieldW, fieldH, screenCenterX, screenCenterY } = playableViewport(view);
    const { fullZoom, minZoom, maxAutoZoom, maxManualZoom } = zoomLimits(fieldW, fieldH);

    if (mode === "full") {
      lastPose = makePose(fullCenterX, fullCenterY, fullZoom, screenCenterX, screenCenterY);
      return lastPose;
    }

    if (mode === "manual") {
      manualZoom = clamp(manualZoom, minZoom, maxManualZoom);
      manualX = clamp(manualX, fullBounds.minX - 240, fullBounds.maxX + 240);
      manualY = clamp(manualY, fullBounds.minY - 220, fullBounds.maxY + 220);
      lastPose = makePose(manualX, manualY, manualZoom, screenCenterX, screenCenterY);
      return lastPose;
    }

    const key = sampleTrack(time);
    const zoom = clamp(Math.min(fieldW / key.spanX, fieldH / key.spanY), fullZoom, maxAutoZoom);
    lastPose = makePose(key.cx, key.cy, zoom, screenCenterX, screenCenterY);
    return lastPose;
  }

  function enterManual() {
    if (mode === "manual") return;
    if (lastPose) {
      manualX = lastPose.x;
      manualY = lastPose.y;
      manualZoom = lastPose.zoom;
    }
    mode = "manual";
  }

  function panByScreen(dx: number, dy: number) {
    enterManual();
    const z = Math.max(0.25, manualZoom);
    manualX -= dx / z;
    manualY -= dy / z;
  }

  function zoomAroundScreen(factor: number, screenX: number, screenY: number, view: GuildCameraViewport) {
    enterManual();
    const { fieldW, fieldH, screenCenterX, screenCenterY } = playableViewport(view);
    const { minZoom, maxManualZoom } = zoomLimits(fieldW, fieldH);
    const prevZoom = manualZoom;
    const nextZoom = clamp(prevZoom * factor, minZoom, maxManualZoom);
    if (Math.abs(nextZoom - prevZoom) < 1e-4) return;
    const worldX = manualX + (screenX - screenCenterX) / prevZoom;
    const worldY = manualY + (screenY - screenCenterY) / prevZoom;
    manualZoom = nextZoom;
    manualX = worldX - (screenX - screenCenterX) / nextZoom;
    manualY = worldY - (screenY - screenCenterY) / nextZoom;
  }

  function setMode(next: GuildCameraMode) {
    mode = next;
  }

  function toggleMode(): GuildCameraMode {
    mode = mode === "auto" ? "full" : "auto";
    return mode;
  }

  return {
    get mode() { return mode; },
    computePose,
    panByScreen,
    zoomAroundScreen,
    setMode,
    toggleMode,
  };
}

export function projectWorldPoint(pose: GuildCameraPose, point: { x: number; y: number }) {
  return {
    x: pose.screenCenterX + (point.x - pose.x) * pose.zoom,
    y: pose.screenCenterY + (point.y - pose.y) * pose.zoom,
  };
}
