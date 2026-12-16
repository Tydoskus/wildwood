import {
  CAMERA_ZOOM_LEVELS, canZoomCamera, cameraZoomPreference,
  scaleCameraZoom, setCameraZoomPreference, stepCameraZoom,
} from "../game/runtime/render/camera-zoom-preference";

/**
 * A + / 100% / − column beside the minimap, paired with continuous, natural
 * mouse-wheel, trackpad, and two-finger pinch zoom over the game canvas.
 */
export function installCameraZoomControl(doc: Document, canvas: HTMLElement | null, onZoom?: (zoom: number) => void) {
  const hud = doc.getElementById("hud");
  if (!hud || doc.getElementById("cameraZoomControl")) return;
  const row = doc.createElement("div");
  row.id = "cameraZoomControl"; row.className = "camera-zoom-control";
  row.innerHTML = `<button type="button" class="camera-zoom-button" data-zoom="1" aria-label="Zoom in">+</button>`
    + `<span class="camera-zoom-level" aria-live="polite" title="Reset zoom to 100%"></span>`
    + `<button type="button" class="camera-zoom-button" data-zoom="-1" aria-label="Zoom out">−</button>`;
  hud.append(row);
  const level = row.querySelector<HTMLElement>(".camera-zoom-level")!;
  const out = row.querySelector<HTMLButtonElement>('[data-zoom="-1"]')!;
  const inward = row.querySelector<HTMLButtonElement>('[data-zoom="1"]')!;
  let shownPct = -1;
  const render = () => {
    const zoom = cameraZoomPreference();
    onZoom?.(zoom);
    const pct = Math.round(zoom * 100);
    if (pct === shownPct) return;
    shownPct = pct;
    level.textContent = `${pct}%`;
    out.disabled = !canZoomCamera(-1);
    inward.disabled = !canZoomCamera(1);
  };
  const step = (direction: 1 | -1) => { stepCameraZoom(direction); render(); };
  out.addEventListener("click", () => step(-1));
  inward.addEventListener("click", () => step(1));
  level.addEventListener("click", () => { setCameraZoomPreference(1, true); render(); });

  // Continuous exponential zoom for smooth trackpads and mouse wheels (Ctrl kept for browser zoom).
  canvas?.addEventListener("wheel", (event) => {
    if (event.ctrlKey || event.deltaY === 0) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 28 : event.deltaMode === 2 ? 240 : 1;
    const delta = Math.max(-180, Math.min(180, event.deltaY * unit));
    scaleCameraZoom(Math.exp(-delta * 0.0014));
    render();
  }, { passive: false });

  // Two-finger pinch-to-zoom on touch screens (never interferes with single-finger movement).
  let lastPinchDist = 0;
  const touchDist = (touches: TouchList) => Math.hypot(
    touches[1].clientX - touches[0].clientX,
    touches[1].clientY - touches[0].clientY,
  );
  canvas?.addEventListener("touchstart", (event) => {
    if (event.touches.length === 2) lastPinchDist = touchDist(event.touches);
    else lastPinchDist = 0;
  }, { passive: true });
  canvas?.addEventListener("touchmove", (event) => {
    if (event.touches.length !== 2) { lastPinchDist = 0; return; }
    const dist = touchDist(event.touches);
    if (lastPinchDist > 12 && dist > 12) {
      event.preventDefault();
      scaleCameraZoom(dist / lastPinchDist);
      render();
    }
    lastPinchDist = dist;
  }, { passive: false });
  canvas?.addEventListener("touchend", (event) => {
    lastPinchDist = event.touches.length === 2 ? touchDist(event.touches) : 0;
  }, { passive: true });

  render();
  return { levels: CAMERA_ZOOM_LEVELS.length, render };
}
