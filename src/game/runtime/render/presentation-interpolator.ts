export type PresentationTransform = {
  x: number;
  y: number;
  zoom?: number;
};

type TransformSnapshot = {
  x: number;
  y: number;
  zoom?: number;
  olderX: number;
  olderY: number;
  olderZoom?: number;
  captureGeneration: number;
};

const DEFAULT_TELEPORT_DISTANCE = 160;

/**
 * Smooths fixed-step simulation transforms at the display's native refresh
 * rate. Simulation objects are only changed for the synchronous render call
 * and are always restored before gameplay continues.
 */
export function createPresentationInterpolator(options: {
  singletons: readonly PresentationTransform[];
  collections: readonly (readonly PresentationTransform[])[];
  teleportDistance?: number;
}) {
  const teleportDistance = Math.max(0, options.teleportDistance ?? DEFAULT_TELEPORT_DISTANCE);
  const teleportDistanceSquared = teleportDistance * teleportDistance;
  let previous = new WeakMap<PresentationTransform, TransformSnapshot>();
  let captureGeneration = 0;
  const restoreTransforms: PresentationTransform[] = [];
  const restoreX: number[] = [];
  const restoreY: number[] = [];
  const restoreZoom: Array<number | undefined> = [];

  function captureTransform(transform: PresentationTransform) {
    if (!Number.isFinite(transform.x) || !Number.isFinite(transform.y)) return;
    const snapshot = previous.get(transform);
    if (snapshot) {
      // Keep one more tick in the existing record. A pooled object coming
      // back after a gap must never inherit its last occupant's motion.
      const continuous = snapshot.captureGeneration === captureGeneration - 1;
      snapshot.olderX = continuous ? snapshot.x : transform.x;
      snapshot.olderY = continuous ? snapshot.y : transform.y;
      snapshot.olderZoom = continuous ? snapshot.zoom : transform.zoom;
      snapshot.x = transform.x;
      snapshot.y = transform.y;
      snapshot.zoom = Number.isFinite(transform.zoom) ? transform.zoom : undefined;
      snapshot.captureGeneration = captureGeneration;
      return;
    }
    previous.set(transform, {
      x: transform.x,
      y: transform.y,
      zoom: Number.isFinite(transform.zoom) ? transform.zoom : undefined,
      olderX: transform.x,
      olderY: transform.y,
      olderZoom: transform.zoom,
      captureGeneration,
    });
  }

  /** Capture current state immediately before each fixed simulation step. */
  function capture() {
    captureGeneration += 1;
    for (const transform of options.singletons) captureTransform(transform);
    for (const collection of options.collections) {
      for (const transform of collection) captureTransform(transform);
    }
  }

  /** Forget stale pre-transition state and anchor presentation to simulation. */
  function reset() {
    previous = new WeakMap<PresentationTransform, TransformSnapshot>();
    captureGeneration = 0;
    capture();
  }

  function render(alpha: number, draw: () => void) {
    // Zero is the last capture. Negative fractions move toward the capture
    // one tick earlier, positive fractions toward live simulation state.
    const earlier = Number.isFinite(alpha) && alpha < 0;
    const amount = Number.isFinite(alpha) ? Math.min(1, Math.abs(alpha)) : 1;
    let restoreCount = 0;

    function interpolateTransform(transform: PresentationTransform) {
      const before = previous.get(transform);
      if (
        !before
        || before.captureGeneration !== captureGeneration
        || !Number.isFinite(transform.x)
        || !Number.isFinite(transform.y)
      ) return;
      const currentX = transform.x;
      const currentY = transform.y;
      const currentZoom = transform.zoom;
      let dx = currentX - before.x;
      let dy = currentY - before.y;
      // Respawns, portals, and pooled particles must never streak across the map.
      if (dx * dx + dy * dy > teleportDistanceSquared) return;
      const endZoom = earlier ? before.olderZoom : currentZoom;
      if (earlier) {
        dx = before.olderX - before.x;
        dy = before.olderY - before.y;
        if (dx * dx + dy * dy > teleportDistanceSquared) return;
      }
      restoreTransforms[restoreCount] = transform;
      restoreX[restoreCount] = currentX;
      restoreY[restoreCount] = currentY;
      restoreZoom[restoreCount] = currentZoom;
      restoreCount += 1;
      transform.x = before.x + dx * amount;
      transform.y = before.y + dy * amount;
      if (before.zoom !== undefined && typeof currentZoom === "number" && typeof endZoom === "number" && Number.isFinite(endZoom)) {
        transform.zoom = before.zoom + (endZoom - before.zoom) * amount;
      }
    }

    for (const transform of options.singletons) interpolateTransform(transform);
    for (const collection of options.collections) {
      for (const transform of collection) interpolateTransform(transform);
    }

    try {
      draw();
    } finally {
      for (let index = restoreCount - 1; index >= 0; index -= 1) {
        const transform = restoreTransforms[index];
        transform.x = restoreX[index];
        transform.y = restoreY[index];
        if (restoreZoom[index] !== undefined) transform.zoom = restoreZoom[index];
      }
      restoreTransforms.length = 0;
      restoreX.length = 0;
      restoreY.length = 0;
      restoreZoom.length = 0;
    }
  }

  reset();
  return { capture, render, reset };
}
