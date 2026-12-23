type Point = { x: number; y: number };

/**
 * Dragging, pinching and the mouse wheel on a map's canvas, while `active`. `move` keeps what was at `from` under
 * `to` (both in the canvas), zoomed by `factor`.
 */
export function installMapDrag(canvas: HTMLCanvasElement, active: () => boolean, move: (from: Point, to: Point, factor?: number) => void) {
  const pointers = new Map<number, Point>();
  const local = (event: MouseEvent): Point => {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  canvas.addEventListener("pointerdown", event => {
    if (!active()) return;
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
    } else move(from, to);
    pointers.set(event.pointerId, to);
  });
  for (const type of ["pointerup", "pointercancel"] as const) canvas.addEventListener(type, event => pointers.delete(event.pointerId));
  canvas.addEventListener("wheel", event => {
    if (!active()) return;
    event.preventDefault();
    const at = local(event);
    move(at, at, Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * .002));
  }, { passive: false });
  return { release: () => pointers.clear() };
}
