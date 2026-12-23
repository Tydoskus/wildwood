type Point = { x: number; y: number };

/** How long a let-go drag glides, roughly: its speed falls to about a third over this much time. */
const GLIDE_MS = 170;
/** Speeds in canvas pixels to a millisecond: too slow to glide, and as fast as a glide starts. */
const STILL = .08, FASTEST = 3;
/** The end of a drag its speed is taken from. A finger that rested this long before letting go does not glide. */
const RECENT_MS = 80;

/**
 * Dragging, pinching and the mouse wheel on a map's canvas, while `active`. `move` keeps what was at `from` under
 * `to` (both in the canvas), zoomed by `factor`. A drag let go of while it moves glides on a little; any touch stops it.
 */
export function installMapDrag(canvas: HTMLCanvasElement, active: () => boolean, move: (from: Point, to: Point, factor?: number) => void) {
  const pointers = new Map<number, Point>();
  /** Where the one finger or mouse has lately been. */
  let trail: (Point & { at: number })[] = [];
  let glide = 0;
  const local = (event: MouseEvent): Point => {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  function stop() {
    cancelAnimationFrame(glide);
    glide = 0;
    trail = [];
  }
  function glideFrom(letGoAt: number) {
    const recent = trail.filter(point => letGoAt - point.at <= RECENT_MS), first = recent[0], last = recent[recent.length - 1];
    stop();
    if (recent.length < 2 || last.at <= first.at) return;
    let vx = (last.x - first.x) / (last.at - first.at), vy = (last.y - first.y) / (last.at - first.at);
    const slowed = Math.min(1, FASTEST / Math.max(.001, Math.hypot(vx, vy)));
    vx *= slowed; vy *= slowed;
    if (Math.hypot(vx, vy) < STILL) return;
    let before = performance.now();
    const step = (now: number) => {
      const elapsed = Math.max(0, Math.min(50, now - before)), left = Math.exp(-elapsed / GLIDE_MS), distance = GLIDE_MS * (1 - left);
      before = now;
      if (!active()) { stop(); return; }
      move({ x: 0, y: 0 }, { x: vx * distance, y: vy * distance });
      vx *= left; vy *= left;
      glide = Math.hypot(vx, vy) < STILL / 4 ? 0 : requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  }
  canvas.addEventListener("pointerdown", event => {
    if (!active()) return;
    stop();
    pointers.set(event.pointerId, local(event));
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    const from = pointers.get(event.pointerId);
    if (!active() || !from) return;
    const to = local(event);
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const between = (point: Point) => ({ x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 });
      const apart = (point: Point) => Math.max(20, Math.hypot(point.x - other.x, point.y - other.y));
      move(between(from), between(to), apart(to) / apart(from));
      trail = [];
    } else {
      move(from, to);
      trail = [...trail.filter(point => event.timeStamp - point.at <= RECENT_MS), { ...to, at: event.timeStamp }];
    }
    pointers.set(event.pointerId, to);
  });
  canvas.addEventListener("pointerup", event => {
    if (pointers.delete(event.pointerId) && !pointers.size) glideFrom(event.timeStamp);
  });
  canvas.addEventListener("pointercancel", event => { if (pointers.delete(event.pointerId)) stop(); });
  canvas.addEventListener("wheel", event => {
    if (!active()) return;
    event.preventDefault();
    stop();
    const at = local(event);
    move(at, at, Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * .002));
  }, { passive: false });
  return {
    stop,
    release() { pointers.clear(); stop(); },
  };
}
