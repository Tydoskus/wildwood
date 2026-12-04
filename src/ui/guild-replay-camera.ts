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

const SMOOTH_OFFSETS = [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9] as const;
const SMOOTH_WEIGHTS = [0.06, 0.12, 0.2, 0.24, 0.2, 0.12, 0.06] as const;
const MIN_AUTO_SPAN_X = 340;
const MIN_AUTO_SPAN_Y = 250;
const AUTO_PAD_X = 140;
const AUTO_PAD_Y = 120;
const FULL_PAD_X = 120;
const FULL_PAD_Y = 110;
const RECENT_DEATH_SECONDS = 0.85;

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

export function createGuildReplayCamera(
  timeline: GuildReplayTimeline,
  fullBounds: GuildCameraBounds,
  stagger: (point: { x: number; y: number }, index: number) => { x: number; y: number },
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

  function zoomLimits(fieldW: number, fieldH: number) {
    const fullZoom = Math.min(fieldW / fullSpanX, fieldH / fullSpanY);
    const minZoom = clamp(fullZoom * 0.8, 0.35, fullZoom);
    const maxZoom = Math.max(fullZoom * 1.25, Math.min(fieldW / 280, fieldH / 210, 1.55));
    return { fullZoom, minZoom, maxZoom };
  }

  const maxTime = timeline.frames.length ? timeline.frames[timeline.frames.length - 1].time : 60;

  function frameBoxAt(sampleTime: number): { cx: number; cy: number; spanX: number; spanY: number } {
    const t = clamp(sampleTime, 0, maxTime);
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
    if (!count) {
      return { cx: fullCenterX, cy: fullCenterY, spanX: fullSpanX, spanY: fullSpanY };
    }
    return {
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
      spanX: Math.max(MIN_AUTO_SPAN_X, (maxX - minX) + AUTO_PAD_X * 2),
      spanY: Math.max(MIN_AUTO_SPAN_Y, (maxY - minY) + AUTO_PAD_Y * 2),
    };
  }

  function makePose(x: number, y: number, zoom: number, screenCenterX: number, screenCenterY: number): GuildCameraPose {
    return {
      x,
      y,
      zoom,
      screenCenterX,
      screenCenterY,
      actorScale: clamp(zoom * 0.96, 0.62, 1.15),
    };
  }

  function computePose(time: number, view: GuildCameraViewport): GuildCameraPose {
    const { fieldW, fieldH, screenCenterX, screenCenterY } = playableViewport(view);
    const { fullZoom, minZoom, maxZoom } = zoomLimits(fieldW, fieldH);

    if (mode === "full") {
      lastPose = makePose(fullCenterX, fullCenterY, fullZoom, screenCenterX, screenCenterY);
      return lastPose;
    }

    if (mode === "manual") {
      manualZoom = clamp(manualZoom, minZoom, maxZoom * 1.4);
      manualX = clamp(manualX, fullBounds.minX - 240, fullBounds.maxX + 240);
      manualY = clamp(manualY, fullBounds.minY - 220, fullBounds.maxY + 220);
      lastPose = makePose(manualX, manualY, manualZoom, screenCenterX, screenCenterY);
      return lastPose;
    }

    // Scrub-safe Gaussian-weighted smoothing across a short time window around `time`.
    let cx = 0, cy = 0, targetZoom = 0;
    for (let k = 0; k < SMOOTH_OFFSETS.length; k++) {
      const box = frameBoxAt(time + SMOOTH_OFFSETS[k]);
      const sampleZoom = clamp(Math.min(fieldW / box.spanX, fieldH / box.spanY), fullZoom, maxZoom);
      const w = SMOOTH_WEIGHTS[k];
      cx += box.cx * w;
      cy += box.cy * w;
      targetZoom += sampleZoom * w;
    }
    lastPose = makePose(cx, cy, targetZoom, screenCenterX, screenCenterY);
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
    const { minZoom, maxZoom } = zoomLimits(fieldW, fieldH);
    const prevZoom = manualZoom;
    const nextZoom = clamp(prevZoom * factor, minZoom, maxZoom * 1.4);
    if (Math.abs(nextZoom - prevZoom) < 1e-4) return;
    // Keep the world point under the cursor/pinch anchored as we zoom.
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
