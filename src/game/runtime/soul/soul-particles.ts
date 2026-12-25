import { decodedImage } from "../render/decoded-image";
import { freezeEntry, type FrozenImage } from "../render/frozen-canvas";
import { TOWN_VILLAGE_EMITTERS, type SoulEmitter } from "../../town-village";
import type { Camera } from "../render/camera";
import { soulFrame } from "./soul-prop-renderer";
import { drawTownSnow } from "../town/town-snow";

type Particle = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; rotation: number; spin: number; phase: number };
type Running = { emitter: SoulEmitter; particles: Particle[]; owed: number };

const TINT_STEPS = 12;
/** Clear pixels kept round a puff's trimmed art, so its soft edge samples as it did from the whole frame. */
const TRIM_MARGIN = 2;
type Trim = { x: number; y: number; w: number; h: number };
const random = (range: readonly number[]) => range[0] + Math.random() * ((range[1] ?? range[0]) - range[0]);

/** A one-value curve's value at t (alpha, size), without the array `sample` makes: it runs per particle per frame. */
function sampleOne(keys: readonly (readonly number[])[], t: number) {
  if (!keys.length) return 1;
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const a = keys[i - 1], b = keys[i], f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * f;
    }
  }
  return keys[keys.length - 1][1];
}

/** A gradient's value at t, from Unity's keys ([time, ...values]). */
function sample(keys: readonly (readonly number[])[], t: number, width: number) {
  if (!keys.length) return new Array(width).fill(1);
  if (t <= keys[0][0]) return keys[0].slice(1);
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const a = keys[i - 1], b = keys[i], f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
      return a.slice(1).map((value, index) => value + (b[index + 1] - value) * f);
    }
  }
  return keys[keys.length - 1].slice(1);
}

/**
 * The village's particles, the pack's own (chimney smoke, campfire smoke and
 * sparks): each emitter runs Unity's settings (rate, lifetime, rise, size
 * over life, colour and alpha over life, spin, a little noise) while it is
 * near the camera. Drawn over the world, as Unity's higher sorting order put them.
 */
export function createSoulParticles(options: {
  ctx: CanvasRenderingContext2D;
  camera: Camera;
  image: () => HTMLImageElement | undefined;
  viewport: () => { width: number; height: number };
  time: () => number;
  active: () => boolean;
}) {
  const running = TOWN_VILLAGE_EMITTERS.map(emitter => ({ emitter, particles: [], owed: 0 } as Running));
  const tinted = new Map<string, FrozenImage>();
  const trims = new Map<string, Trim>();
  let lastTime = Number.NaN;

  /**
   * The part of a frame that has any colour, plus a margin: most of a smoke puff's square is clear, and a
   * canvas fills every pixel of the square it draws, rotated and blended, clear or not.
   */
  function trimOf(image: HTMLImageElement, frameName: string, frame: { x: number; y: number; w: number; h: number }): Trim {
    const known = trims.get(frameName);
    if (known) return known;
    let trim: Trim = { x: 0, y: 0, w: frame.w, h: frame.h };
    const probe = document.createElement("canvas");
    probe.width = frame.w; probe.height = frame.h;
    const context = probe.getContext("2d", { willReadFrequently: true });
    try {
      if (context) {
        context.drawImage(decodedImage(image), frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h);
        const alpha = context.getImageData(0, 0, frame.w, frame.h).data;
        let left = frame.w, top = frame.h, right = -1, bottom = -1;
        for (let y = 0; y < frame.h; y++) for (let x = 0; x < frame.w; x++) {
          if (!alpha[(y * frame.w + x) * 4 + 3]) continue;
          left = Math.min(left, x); right = Math.max(right, x);
          top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
        if (right >= 0) {
          left = Math.max(0, left - TRIM_MARGIN); top = Math.max(0, top - TRIM_MARGIN);
          right = Math.min(frame.w - 1, right + TRIM_MARGIN); bottom = Math.min(frame.h - 1, bottom + TRIM_MARGIN);
          trim = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
        }
      }
    } catch { /* unreadable art draws whole */ }
    trims.set(frameName, trim);
    return trim;
  }

  /** The emitter's sprite in one of a few steps of its colour, made once: a canvas cannot tint per draw. */
  function tintedSprite(emitter: SoulEmitter, image: HTMLImageElement, step: number) {
    const key = `${emitter.frame}:${step}:${emitter.color ? JSON.stringify(emitter.color.colors) : ""}`;
    const cached = tinted.get(key);
    if (cached) return cached;
    const frame = soulFrame(String(emitter.frame), "village");
    const trim = frame ? trimOf(image, String(emitter.frame), frame) : { x: 0, y: 0, w: 1, h: 1 };
    const canvas = document.createElement("canvas");
    canvas.width = trim.w; canvas.height = trim.h;
    const context = canvas.getContext("2d");
    if (context && frame) {
      const sx = frame.x + trim.x, sy = frame.y + trim.y;
      context.drawImage(decodedImage(image), sx, sy, trim.w, trim.h, 0, 0, trim.w, trim.h);
      const [r, g, b] = sample(emitter.color?.colors ?? [[0, 1, 1, 1]], step / (TINT_STEPS - 1), 3);
      const [sr, sg, sb] = sample(emitter.startColor.colors, 0, 3);
      context.globalCompositeOperation = "multiply";
      context.fillStyle = `rgb(${Math.round(r * sr * 255)},${Math.round(g * sg * 255)},${Math.round(b * sb * 255)})`;
      context.fillRect(0, 0, trim.w, trim.h);
      context.globalCompositeOperation = "destination-in";
      context.drawImage(decodedImage(image), sx, sy, trim.w, trim.h, 0, 0, trim.w, trim.h);
    }
    tinted.set(key, canvas);
    freezeEntry(tinted, key, canvas);
    return canvas;
  }

  function spawn(emitter: SoulEmitter): Particle {
    const angle = Math.random() * Math.PI * 2, radius = Math.sqrt(Math.random()) * emitter.shape.radius;
    const speed = random(emitter.speed);
    return {
      x: emitter.x + Math.cos(angle) * radius, y: emitter.y + Math.sin(angle) * radius,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      age: 0, life: Math.max(.05, random(emitter.lifetime)), size: random(emitter.size),
      rotation: random(emitter.rotation), spin: random(emitter.spin), phase: Math.random() * 100,
    };
  }

  return function drawSoulParticles() {
    if (!options.active()) { lastTime = Number.NaN; return; }
    const image = options.image();
    if (!image?.complete || image.naturalWidth <= 0) return;
    const now = options.time();
    const dt = Number.isFinite(lastTime) ? Math.max(0, Math.min(.1, now - lastTime)) : 0;
    lastTime = now;
    const { ctx, camera } = options;
    const view = options.viewport();
    drawTownSnow(ctx, decodedImage(image), camera, view, now);
    const left = camera.x - 400, right = camera.x + view.width / camera.zoom + 400;
    const top = camera.y - 600, bottom = camera.y + view.height / camera.zoom + 400;
    const viewLeft = camera.x, viewRight = camera.x + view.width / camera.zoom, viewTop = camera.y, viewBottom = camera.y + view.height / camera.zoom;
    for (const run of running) {
      const { emitter } = run;
      if (emitter.x < left || emitter.x > right || emitter.y < top || emitter.y > bottom) { run.particles.length = 0; run.owed = 0; continue; }
      run.owed += emitter.rate * dt;
      while (run.owed >= 1) { run.owed -= 1; if (run.particles.length < emitter.max) run.particles.push(spawn(emitter)); }
      const startAlpha = sampleOne(emitter.startColor.alphas, 0);
      ctx.save();
      if (emitter.additive) ctx.globalCompositeOperation = "lighter";
      for (let index = run.particles.length - 1; index >= 0; index--) {
        const p = run.particles[index];
        p.age += dt;
        if (p.age >= p.life) { run.particles.splice(index, 1); continue; }
        p.vy += emitter.gravity * dt;
        p.x += (p.vx + (emitter.noise ? Math.sin(p.phase + p.age * 3) * emitter.noise : 0)) * dt;
        p.y += p.vy * dt;
        p.rotation += p.spin * dt;
        const t = p.age / p.life;
        const alpha = startAlpha * (emitter.color ? sampleOne(emitter.color.alphas, t) : 1);
        const size = p.size * (emitter.sizeCurve ? sampleOne(emitter.sizeCurve, t) : 1);
        if (alpha <= .002 || size <= .5) continue;
        // Simulated near the view, so smoke drifts in already risen, but only drawn when it shows.
        if (p.x + size < viewLeft || p.x - size > viewRight || p.y + size < viewTop || p.y - size > viewBottom) continue;
        const sprite = tintedSprite(emitter, image, emitter.color ? Math.round(t * (TINT_STEPS - 1)) : 0);
        const frame = soulFrame(String(emitter.frame), "village");
        const trim = trims.get(String(emitter.frame));
        ctx.save();
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.translate(p.x - camera.x, p.y - camera.y);
        ctx.rotate(-p.rotation);
        if (frame && trim) {
          const unit = size / frame.w, unitY = size / frame.h;
          ctx.drawImage(sprite, -size / 2 + trim.x * unit, -size / 2 + trim.y * unitY, trim.w * unit, trim.h * unitY);
        } else ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
        ctx.restore();
      }
      ctx.restore();
    }
  };
}
