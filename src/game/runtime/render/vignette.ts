/** A moving pinch retargets the visible radius, including mid-transition reversals. */
export function createVignetteRadius() {
  let from = 0, target = NaN, started = 0, limit = 0;
  return (radius: number, outer: number, nowMs: number) => {
    if (limit !== outer || !Number.isFinite(target)) {
      limit = outer;
      from = target = radius;
    }
    const remaining = Math.min(1, Math.max(0, 1 - (nowMs - started) / 1000));
    const value = target + (from - target) * remaining * remaining;
    if (radius !== target) {
      from = value;
      target = radius;
      started = nowMs;
    }
    return value;
  };
}

/** Rasterize the soft shading at low resolution. Panning only moves its compositor layer. */
export function createVignetteShade(sky: HTMLDivElement) {
  const surface = sky.ownerDocument.createElement("canvas");
  const paint = surface.getContext("2d");
  if (paint) {
    surface.style.cssText = "position:absolute;inset:0;width:100%;height:100%;image-rendering:auto;background:transparent";
    sky.append(surface);
  }
  let lastInner = NaN;
  return (width: number, height: number, inner: number, outer: number, resized: boolean) => {
    if (!resized && Math.abs(lastInner - inner) < .25) return;
    lastInner = inner;
    if (!paint) {
      sky.style.background = `radial-gradient(circle ${outer}px at ${width}px ${height}px, rgba(0,0,0,0) ${inner}px, rgba(0,0,0,.33) ${outer}px)`;
      return;
    }
    if (resized) {
      const scale = 384 / Math.max(width, height);
      surface.width = Math.max(1, Math.round(width * scale));
      surface.height = Math.max(1, Math.round(height * scale));
      paint.setTransform(surface.width / (2 * width), 0, 0, surface.height / (2 * height), 0, 0);
      paint.globalCompositeOperation = "copy";
    }
    const gradient = paint.createRadialGradient(width, height, inner, width, height, outer);
    gradient.addColorStop(0, "rgba(0,0,0,0)");
    gradient.addColorStop(1, "rgba(0,0,0,.33)");
    paint.fillStyle = gradient;
    paint.fillRect(0, 0, width * 2, height * 2);
  };
}
