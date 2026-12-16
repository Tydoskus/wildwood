import { isGpuSpriteRecording, withGpuPortalVortex } from "./gpu-fx-hint";
import { parseHexColor } from "./webgl-static-world-layer";

// Canvas uses the same spiral and arch opening as the shaders. Bake the color
// field once and rotate it behind a stationary mask. No per-frame pixel reads.
const SIZE = 144;
const FIELD = 224; // Covers the diagonal even with the vortex centre slightly below halfway.
const fields = new Map<string, HTMLCanvasElement>();
let mask: HTMLCanvasElement | undefined;
let scratch: CanvasRenderingContext2D | null = null;

function smooth(low: number, high: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

function bake(size: number, paint: (data: Uint8ClampedArray, offset: number, x: number, y: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    paint(image.data, (y * size + x) * 4, (x + .5 - size / 2) / SIZE, (y + .5 - size / 2) / SIZE);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function spiral(tint: string, night: boolean) {
  const cached = fields.get(tint);
  if (cached) return cached;
  const base = night ? [.58, .54, .72] : parseHexColor(tint);
  const deep = night ? [.03, .03, .06] : base.map(c => c * .14);
  const bright = night ? [.90, .88, .98] : base.map(c => c * .28 + .72);
  const field = bake(FIELD, (pixels, at, x, y) => {
    const r = 2 * Math.hypot(x, y);
    const twist = Math.atan2(y, x) + 4.2 / (r + .30);
    const wobble = .78 + .46 * Math.sin(x * 17 + y * 9) * Math.cos(y * 16);
    const arms = .5 + .325 * Math.sin(twist * 3 + wobble) + .175 * Math.sin(twist * 5 - r * 5);
    const wisp = Math.max(0, arms) ** 1.55;
    const core = smooth(.08, .54, r), rim = smooth(.60, .98, r) * .55;
    const light = (night ? wisp * .85 : .28 + wisp * .72) * core;
    const shine = night ? wisp ** 3 * core * .65 : wisp ** 2.8 * core * .85 + rim * .45;
    for (let i = 0; i < 3; i++) {
      pixels[at + i] = 255 * (deep[i] * (1 - light) + base[i] * (light + (night ? rim * .38 : 0)) + bright[i] * shine);
    }
    pixels[at + 3] = 255;
  });
  if (fields.size >= 4) fields.delete(fields.keys().next().value!);
  fields.set(tint, field);
  return field;
}

function canvasVortex(tint: string, night: boolean, time: number, phase: number) {
  if (!scratch) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    scratch = canvas.getContext("2d");
    if (!scratch) return null;
  }
  mask ??= bake(SIZE, (pixels, at, x, y) => {
    const arch = y < -.05 ? 1 - smooth(1.02, 1.18, 2 * Math.hypot(x, y + .05)) : 1;
    pixels[at + 3] = 255 * arch * smooth(0, .03, .5 - Math.abs(x)) * (1 - smooth(.38, .5, y));
  });
  const ctx = scratch;
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.save();
  ctx.translate(SIZE / 2, SIZE * .52);
  ctx.scale(1 / 1.04, 1 / .92);
  ctx.rotate(time * .85 - phase);
  ctx.drawImage(spiral(tint, night), -FIELD / 2, -FIELD / 2);
  ctx.restore();
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(mask, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  return ctx.canvas;
}

/** One doorway for world, reveal and guild portals. The stone arch draws last. */
export function drawPortalVortex(ctx: CanvasRenderingContext2D, x: number, baseY: number,
  archWidth: number, archHeight: number, tint: string, time: number, phase: number,
  intensity = 1, scale = 1, pulse = 1) {
  if (!(intensity > 0)) return;
  const night = tint === "#000000";
  const radius = Math.round(archWidth * .56), glowY = baseY + 6 * scale;
  const glow = ctx.createRadialGradient(x, glowY, 0, x, glowY, radius);
  glow.addColorStop(0, night ? "#7e6cc9" : tint);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  const opacity = ctx.globalAlpha * intensity;
  ctx.globalAlpha = opacity * (night ? .18 : .26) * pulse;
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, glowY, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = opacity;
  const width = Math.round(archWidth * .54), height = Math.round(archHeight * .82);
  const left = x - width / 2, top = baseY - height + 2 * scale;
  if (isGpuSpriteRecording()) {
    withGpuPortalVortex(night, phase, () => {
      ctx.fillStyle = night ? "#8878c8" : tint;
      ctx.fillRect(left, top, width, height);
    });
  } else {
    const image = canvasVortex(tint, night, time, phase);
    if (image) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(image, left, top, width, height);
    }
  }
  ctx.restore();
}
