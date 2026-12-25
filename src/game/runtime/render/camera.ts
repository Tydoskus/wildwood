import { ONBOARDING_MAP_ID, ONBOARDING_WORLD } from "../../../../shared/onboarding";
import { worldBoundsFor } from "../../../../shared/world-bounds";
import { ATTACK_RANGE_ZOOM_REFERENCE, BASE_ATTACK_RANGE, MIN_CAMERA_ZOOM, WORLD } from "../../constants";
import { cameraZoomPreference } from "./camera-zoom-preference";
import { clamp } from "../../math";

/** A part of the world the camera keeps to. */
export type CameraRegion = { left: number; top: number; right: number; bottom: number };
/**
 * `keepTo`, when set, names the part of the world the camera stays inside for a player at (x, y) (a guild hall's
 * outdoors or its great hall), or null for the whole world.
 */
// One projection scales the whole village. Actors stay anchored at their feet.
export const TOWN_SCALE = 1.25;
export type Camera = { x: number; y: number; zoom: number; town?: boolean; keepTo?: (x: number, y: number) => CameraRegion | null };

/** Keep projection and the movement bounds on the same map through teleports. */
export function setCameraMap(camera: Camera, mapId: string) {
  camera.town = mapId === "town";
  const { left, top, right, bottom } = worldBoundsFor(mapId);
  const lesson = mapId === ONBOARDING_MAP_ID ? ONBOARDING_WORLD : null;
  Object.assign(WORLD, { left, top, w: lesson?.width ?? right, h: lesson?.height ?? bottom });
}

type CameraPlayer = { x: number; y: number; attackRange: number };
type Viewport = { width: number; height: number };

const BASE_CAMERA_ZOOM = .85;
export const MOBILE_CAMERA_ZOOM_MULTIPLIER = .93;
// Representative phone gameplay canvas after the fixed bottom toolbar is
// removed from a 390×844 home-screen viewport.
export const MOBILE_CAMERA_REFERENCE_VIEWPORT = { width: 390, height: 780 } as const;
const MOBILE_CAMERA_MAX_SHORT_SIDE = 600;
/** Phones narrower than this zoom out in proportion, so they are not cramped. */
export const NARROW_PHONE_WIDTH = 360;
const MOBILE_CAMERA_MAX_AREA = 450_000;
const MAX_CAMERA_ZOOM = 2;
/**
 * Zoom before the viewport multiplier. Range above the base comes only from
 * the attack-range research, which extends the reach without moving the
 * camera, so the curve stops at the base range.
 */
function attackRangeZoom(attackRange: number) {
  return (1 - (Math.min(attackRange, BASE_ATTACK_RANGE) / ATTACK_RANGE_ZOOM_REFERENCE - 1) * .5) * BASE_CAMERA_ZOOM;
}

export function createCamera(): Camera {
  return { x: 0, y: 0, zoom: 1 };
}

function isPhoneViewport(viewport: Viewport) {
  const width = Math.max(1, viewport.width);
  const height = Math.max(1, viewport.height);
  return Math.min(width, height) <= MOBILE_CAMERA_MAX_SHORT_SIDE
    && width * height <= MOBILE_CAMERA_MAX_AREA;
}

/**
 * Uses a common phone viewport as the world-area anchor. Phones retain a
 * predictable 7% zoom-out, while larger screens scale from the largest square
 * that fits their viewport. Extra width or height reveals more map instead of
 * zooming beyond the equivalent square framing.
 */
export function targetCameraZoom(attackRange: number, viewport: Viewport) {
  const width = Math.max(1, viewport.width);
  const height = Math.max(1, viewport.height);
  const squareViewportArea = Math.min(width, height) ** 2;
  const referenceArea = MOBILE_CAMERA_REFERENCE_VIEWPORT.width * MOBILE_CAMERA_REFERENCE_VIEWPORT.height;
  // Below 360px (Samsung screen zoom leaves some phones near 330) the phone
  // framing zooms out with the width, so the view is not cramped. Ordinary
  // small phones, 375px included, keep the fixed framing.
  const viewportMultiplier = isPhoneViewport(viewport)
    ? MOBILE_CAMERA_ZOOM_MULTIPLIER * Math.min(1, width / NARROW_PHONE_WIDTH)
    : MOBILE_CAMERA_ZOOM_MULTIPLIER * Math.sqrt(squareViewportArea / referenceArea);
  // The player's own zoom rides on top of the framing, within ±30% (camera-zoom-preference.ts).
  return clamp(attackRangeZoom(attackRange) * viewportMultiplier, MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM) * cameraZoomPreference();
}

function targetPosition(
  camera: Camera,
  player: CameraPlayer,
  viewport: Viewport,
  duelCenter: { x: number; y: number } | null,
) {
  const visibleW = viewport.width / camera.zoom;
  const visibleH = viewport.height / camera.zoom;
  const region = camera.keepTo?.(player.x, player.y) ?? { left: WORLD.left, top: WORLD.top, right: WORLD.w, bottom: WORLD.h };
  const regionW = region.right - region.left, regionH = region.bottom - region.top;
  return {
    x: duelCenter
      ? duelCenter.x - visibleW / 2
      : visibleW >= regionW ? region.left + (regionW - visibleW) / 2
        : clamp(player.x - visibleW / 2, region.left, region.right - visibleW),
    y: duelCenter
      ? duelCenter.y - visibleH / 2
      : visibleH >= regionH ? region.top + (regionH - visibleH) / 2
        : clamp(player.y - visibleH / 2, region.top, region.bottom - visibleH),
  };
}

/** The zoom that keeps the whole view inside the region the camera keeps to, so nothing past it is ever drawn. */
function zoomForRegion(camera: Camera, player: CameraPlayer, viewport: Viewport, zoom: number) {
  const region = camera.keepTo?.(player.x, player.y);
  if (!region) return zoom;
  return Math.max(zoom, viewport.width / (region.right - region.left), viewport.height / (region.bottom - region.top));
}

export function updateCamera(
  camera: Camera,
  player: CameraPlayer,
  viewport: Viewport,
  duelCenter: { x: number; y: number } | null,
  dt: number,
) {
  const safeDt = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
  const prevZoom = camera.zoom;
  const targetZoom = zoomForRegion(camera, player, viewport, targetCameraZoom(player.attackRange, viewport) * (camera.town && !duelCenter ? TOWN_SCALE : 1));
  // Exponential damping in log-zoom space gives constant, natural visual speed at every zoom level.
  const zoomFollow = 1 - Math.exp(-11 * safeDt);
  if (prevZoom > 0 && targetZoom > 0) {
    camera.zoom *= Math.pow(targetZoom / prevZoom, zoomFollow);
    if (Math.abs(camera.zoom - targetZoom) <= targetZoom * 0.0005) camera.zoom = targetZoom;
  } else {
    camera.zoom = targetZoom;
  }
  // Keep the current focus anchor pinned on the same screen pixel as zoom changes
  // (camera.x/y stores the top-left corner, so unadjusted zoom drifts toward top-left/bottom-right).
  if (prevZoom > 0 && camera.zoom > 0 && camera.zoom !== prevZoom) {
    const halfZoomDelta = (1 / prevZoom - 1 / camera.zoom) / 2;
    camera.x += viewport.width * halfZoomDelta;
    camera.y += viewport.height * halfZoomDelta;
  }
  const target = targetPosition(camera, player, viewport, duelCenter);
  const follow = 1 - Math.exp(-10 * safeDt);
  camera.x += (target.x - camera.x) * follow;
  camera.y += (target.y - camera.y) * follow;
  if (Math.abs(target.x - camera.x) < 0.05) camera.x = target.x;
  if (Math.abs(target.y - camera.y) < 0.05) camera.y = target.y;
  // Clamp immediately when zoom expands near world edges so the camera never bounces past bounds.
  const region = camera.keepTo?.(player.x, player.y) ?? { left: WORLD.left, top: WORLD.top, right: WORLD.w, bottom: WORLD.h };
  if (!duelCenter) {
    const visibleW = viewport.width / camera.zoom;
    const visibleH = viewport.height / camera.zoom;
    const regionW = region.right - region.left, regionH = region.bottom - region.top;
    camera.x = visibleW >= regionW ? region.left + (regionW - visibleW) / 2
      : clamp(camera.x, region.left, region.right - visibleW);
    camera.y = visibleH >= regionH ? region.top + (regionH - visibleH) / 2
      : clamp(camera.y, region.top, region.bottom - visibleH);
  }
}

export function snapCameraToPlayer(camera: Camera, player: CameraPlayer, viewport: Viewport) {
  camera.zoom = zoomForRegion(camera, player, viewport, targetCameraZoom(player.attackRange, viewport) * (camera.town ? TOWN_SCALE : 1));
  const target = targetPosition(camera, player, viewport, null);
  camera.x = target.x;
  camera.y = target.y;
}
