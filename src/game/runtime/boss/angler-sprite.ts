import { TAU, TIDEWYRM_SURGE_HALF_ANGLE, TIDEWYRM_SURGE_RANGE, TIDEWYRM_SURGE_WINDUP } from "../../constants";
import { clamp } from "../../math";
import { decodedImage } from "../render/decoded-image";
import type { TidewyrmBossState, TidewyrmWhirlpool } from "../types";
import type { BossPageArt } from "./boss-registry";
import { ANGLER_SCALE, createAnglerRig, ease, parts, type AnglerPose } from "./angler-rig";
import { fx } from "./angler-rig.json";

type Point = { x: number; y: number };
const unit = (value: number) => clamp(value, 0, 1);
const half = TIDEWYRM_SURGE_HALF_ANGLE;
const range = TIDEWYRM_SURGE_RANGE;
const drops = Array.from({ length: 24 }, (_, i) => {
  const a = i * 2.39996;
  return { x: Math.cos(a), y: Math.sin(a), speed: .53 + .47 * Math.sin(i * 4.2) ** 2, lift: .62 + .38 * Math.cos(i * 7.8) ** 2 };
});

export function createAnglerRenderer(ctx: CanvasRenderingContext2D, art: BossPageArt, boss: TidewyrmBossState,
  pools: TidewyrmWhirlpool[], player: Point, shadow: (x: number, y: number, width: number, alpha: number) => void) {
  const pose = createAnglerRig(boss, pools);
  const tracks = new Map<TidewyrmWhirlpool, number>();
  let frame: AnglerPose | null = null, image: CanvasImageSource | null = null;

  function prepare(t: number) {
    const page = art?.pages[1];
    image = page?.naturalWidth && art.ready() ? decodedImage(page) : null;
    frame = pose(t);
    if (!frame || frame.reset || boss.dead) tracks.clear();
    if (!frame || boss.dead) return;
    for (const [pool, at] of tracks) {
      if (!pools.includes(pool) && (pool.timer > 0 || t - at > .63)) tracks.delete(pool);
    }
    for (const pool of pools) tracks.set(pool, t + pool.timer);
  }
  function stamp(key: keyof typeof fx, x: number, y: number, w: number, h = w, rotation = 0, alpha = 1) {
    if (!image || alpha <= .003 || w <= 0 || h <= 0) return;
    const tile = fx[key];
    ctx.save();
    ctx.translate(x, y);
    if (rotation) ctx.rotate(rotation);
    ctx.globalAlpha *= unit(alpha);
    ctx.drawImage(image, tile.x, tile.y, tile.w, tile.h, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
  function spray(x: number, y: number, age: number, size: number, count: number) {
    if (age < 0 || age >= .66) return;
    for (let i = 0; i < count; i++) {
      const d = drops[i], p = age / (.65 * d.lift);
      if (p > 1) continue;
      const dx = d.x * size * d.speed * p, dy = d.y * size * d.speed * p * .52;
      const z = size * d.lift * p * (1 - p) * 3.8;
      stamp("drop", x + dx, y + dy - z, 4 + size * .049, 6 + size * .089, d.x * (1 - 2 * p), ease((1 - p) * 5));
    }
  }

  function wave(t: number) {
    const surge = boss.surge;
    if (!surge) return;
    const winding = surge.windup > 0;
    const progress = winding ? 0 : unit(1 - surge.timer / surge.duration);
    const radius = boss.r + (range - boss.r) * progress;
    const strength = 1 - unit(surge.windup / TIDEWYRM_SURGE_WINDUP);
    ctx.save();
    ctx.rotate(surge.angle);
    ctx.beginPath();
    ctx.arc(0, 0, range, -half, half);
    ctx.arc(0, 0, winding ? boss.r : radius - 42, half, -half, true);
    ctx.closePath();
    ctx.fillStyle = winding ? "rgba(14,134,193,.24)" : "rgba(0,133,170,.12)";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(203,252,255,.96)";
    ctx.stroke();
    if (winding) {
      for (let i = 0; i < 14; i++) {
        const a = half * (i / 6.5 - 1);
        const r = boss.r + (range - boss.r) * (1 - strength) ** 2;
        stamp("glint", Math.cos(a) * r, Math.sin(a) * r, 16, 27, a + Math.PI / 2, .9);
      }
    } else {
      // The crest is the moving damage band. Its full width is twice the reach of the sweep.
      const count = Math.ceil(radius * 2 * half / 68);
      const step = 2 * half / count;
      for (let i = 0; i < count; i++) {
        const a = -half + (i + .5) * step, c = Math.cos(a), s = Math.sin(a);
        const pulse = Math.sin(17 * t + i * 3.83);
        stamp("swell", c * (radius - 38), s * (radius - 38), step * radius * 1.1, 86 + pulse * 12, a + Math.PI / 2, .82);
        stamp("swell", c * radius, s * radius, step * radius * 1.08, 98 - pulse * 15, a + Math.PI / 2);
        const rise = (progress * 4 + i * .619) % 1;
        stamp("drop", c * (radius + 34 + 28 * rise), s * (radius + 34 + 28 * rise) - 22 * rise, 7, 15, a + Math.PI / 2, 1 - rise);
      }
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(range, radius + 42), -half, half);
      ctx.stroke();
    }
    ctx.restore();
  }

  function whirlpools(t: number, front: boolean) {
    for (const [pool, at] of tracks) {
      const x = pool.x - boss.x, y = pool.y - boss.y, r = pool.r;
      const age = t - at;
      if (age >= 0) {
        if (front) {
          const p = unit(age / .44);
          stamp("splash", x, y - 53 * Math.sin(Math.PI * p), r * (1.1 + p), r * 1.52 * Math.sin(Math.PI * p), 0, 1 - p * p);
          spray(x, y, age, r * 1.17, 9);
        } else stamp("ripple", x, y, r * (1.7 + age * 2), r * (1.02 + age), 0, 1 - age / .6);
        continue;
      }
      if (front) continue;
      const p = 1 - unit(-age / pool.maxTimer);
      // The full outline stays on the collision radius. The inner ring counts down to impact.
      stamp("vortex", x, y, r * 2, r * 2, -t * 2.8 + p, .5 + .4 * p);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.strokeStyle = "#0a6188"; ctx.lineWidth = 6; ctx.stroke();
      ctx.strokeStyle = "#c6fcff"; ctx.lineWidth = 3; ctx.stroke();
      const size = Math.max(3, 2 * r * (1 - p));
      stamp("ripple", x, y, size, size, t * 3);
      stamp("light", x, y, r * 2, r * 2, 0, ease((p - .74) / .26));
    }
  }

  function paintBody(f: AnglerPose, flash: number) {
    if (!image) return;
    for (const part of parts) {
      const joint = f.joints[part.index], rect = part.rect;
      const c = Math.cos(joint.angle + part.a) * ANGLER_SCALE, s = Math.sin(joint.angle + part.a) * ANGLER_SCALE;
      ctx.save();
      ctx.transform(c * part.sx, s * part.sx, -s * part.sy, c * part.sy, joint.x, joint.y);
      ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, part.ox, part.oy, rect.w, rect.h);
      if (flash > .02) {
        ctx.globalAlpha *= flash;
        ctx.drawImage(image, 1152 + rect.x / 3, rect.y / 3, Math.round(rect.w / 4), Math.round(rect.h / 4), part.ox, part.oy, rect.w, rect.h);
      }
      ctx.restore();
    }
  }
  function drawBody(t: number, x: number, y: number) {
    if (frame?.t !== t) prepare(t);
    if (!frame || !image) return null;
    const f = frame;
    ctx.save();
    ctx.translate(x, y);
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha *= f.alpha;
    const power = .46 + .14 * Math.sin(t * 3.6) + f.charge * .55;
    stamp("light", f.lampX, f.lampY, 167, 167, 0, power * f.active);
    paintBody(f, ease(1 - f.age / .135) * (.26 + f.strength * .42));
    stamp("light", f.lampX, f.lampY, 62 + 72 * f.charge, 62 + 72 * f.charge, 0, power * f.active * .8);
    stamp("glint", f.lampX - 6, f.lampY - 8, 27, 38, .25 * Math.sin(t), power * f.active);
    if (f.charge > .02) {
      for (let i = 0; i < 9; i++) {
        const p = (t * 1.8 + i * .271) % 1, a = i * 2.4 + p;
        stamp("bubble", f.lampX + Math.cos(a) * 95 * p, f.lampY + Math.sin(a) * 63 * p, 5 + 9 * p, 5 + 9 * p, 0, f.charge * (1 - p));
      }
    }
    ctx.restore();
    return y - 230;
  }

  function drawGround(t: number, x: number, y: number) {
    prepare(t);
    if (!frame || !image) return;
    const f = frame;
    shadow(x, y + 52, 365, .33 * f.alpha);
    ctx.save();
    ctx.translate(x, y);
    for (let i = 0; i < 2; i++) {
      const p = (t * .55 + .5 * i) % 1;
      stamp("ripple", 0, 51, 323 + 183 * p, 91 + 78 * p, 0, .46 * (1 - p) * f.alpha);
    }
    if (boss.dead) {
      const age = f.fall - .54;
      if (age > 0) stamp("ripple", 0, 52, 226 + age * 355, 96 + age * 151, 0, 1 - age / 1.4);
    } else {
      wave(t);
      whirlpools(t, false);
    }
    ctx.restore();
    if (boss.dead) drawBody(t, x, y);
  }
  function drawFront(t: number, x: number, y: number) {
    if (!image || !frame || frame.t !== t) return;
    ctx.save();
    ctx.translate(x, y);
    whirlpools(t, true);
    if (frame.age < .32 && !boss.dead) {
      const a = Math.atan2(player.y - boss.y, player.x - boss.x);
      const px = Math.cos(a) * 139, py = Math.sin(a) * 81;
      stamp("glint", px, py, 86, 72, a, ease(1 - frame.age / .18));
      spray(px, py, frame.age * 2, 48, 6);
    }
    if (boss.dead) {
      spray(-92, 54, frame.fall - .54, 139, 22);
      spray(96, 58, frame.fall - .62, 128, 18);
      for (let i = 0; i < 17; i++) {
        const p = (frame.fall - .92 - i * .056) / 1.07;
        if (p <= 0 || p >= 1) continue;
        const r = 7 + 13 * drops[i].speed;
        stamp("bubble", drops[i].x * 151 + 9 * Math.sin(7 * p), 50 - p * 213, r, r, 0, Math.sin(Math.PI * p) * frame.alpha);
      }
    }
    ctx.restore();
  }
  return { drawGround, drawBody, drawFront };
}
