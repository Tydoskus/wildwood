import { SPIDER_ART_TOP } from "../../constants";
import type { SpiderBossState, SpiderVenomPool } from "../types";
import type { BossPageArt } from "./boss-registry";
import { decodedImage } from "../render/decoded-image";
import { point, smooth, unit, FALL_SETTLED, type Point, type ScorpionPose } from "./scorpion-rig";
import { createScorpionTimeline, flightProgress, type Flight } from "./scorpion-timeline";
import { sprites, effects as regions } from "./scorpion-rig.json";

const tau = Math.PI * 2;
// Stable variation without consuming gameplay random rolls.
const random = (i: number) => {
  const s = Math.sin(i * 32.721 + 865.1) * 42371.197;
  return s - Math.floor(s);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ring = (center: Point, angle: number, d: number) => ({
  x: center.x + Math.cos(angle) * d,
  y: center.y + Math.sin(angle) * d,
});
const origin = { x: 0, y: 0 };
type Shadow = (x: number, y: number, width: number, alpha: number) => void;

export function createScorpionRenderer(
  ctx: CanvasRenderingContext2D,
  art: BossPageArt,
  b: SpiderBossState,
  pools: SpiderVenomPool[],
  player: Point,
  webRange: number,
  shadow: Shadow,
) {
  const { update, strikes, flights, swings } = createScorpionTimeline(b, pools, player);
  let frame: ScorpionPose;
  let image: CanvasImageSource;
  let prepared = false;

  // The map loads only the combat page. Page zero is the intact idle pose for the card portrait.
  function prepare(time: number) {
    prepared = false;
    if (!art.ready()) return false;
    const page = art.pages[1];
    if (!page?.naturalWidth) return false;
    const pose = update(time);
    if (!pose) return false;
    image = decodedImage(page);
    frame = pose;
    prepared = true;
    return true;
  }

  function fx(name: keyof typeof regions, x: number, y: number, w: number, h = w, a = 0, alpha = 1) {
    if (!(alpha > 0.005 && w > 0.01 && h > 0.01)) return;
    const [sx, sy, sw, sh] = regions[name];
    ctx.save();
    ctx.globalAlpha *= unit(alpha);
    ctx.translate(x, y);
    if (a) ctx.rotate(a);
    ctx.drawImage(image, sx, sy, sw, sh, -w * 0.5, -h * 0.5, w, h);
    ctx.restore();
  }
  function between(name: keyof typeof regions, p: Point, q: Point, thickness: number, alpha = 1) {
    const x = q.x - p.x,
      y = q.y - p.y;
    fx(name, (p.x + q.x) / 2, (p.y + q.y) / 2, Math.hypot(x, y) * 1.55, thickness, Math.atan2(y, x), alpha);
  }
  function start(x: number, y: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.imageSmoothingEnabled = true;
  }
  function shatter(center: Point, time: number, seed: number, n: number, energy: number, poison = false) {
    if (time < 0 || time > 1.28) return;
    for (let i = 0; i < n; i++) {
      const j = i + seed * 71,
        angle = ((i + random(j) * 0.9) * tau) / n,
        speed = (0.43 + random(j + 3) * 0.87) * energy;
      const life = (poison ? 0.42 : 0.58) * (0.7 + random(j + 8) * 0.98);
      const f = time / life;
      if (f >= 1) continue;
      const d = speed * (1 - (1 - f) ** 2),
        h = 4 * f * (1 - f) * speed * 0.58;
      const x = center.x + Math.cos(angle) * d,
        y = center.y + Math.sin(angle) * d * 0.65 - h;
      const size = (4 + random(j + 78) * 11) * (0.56 + energy / 230) * (1 - f * 0.6);
      const opacity = 1 - smooth((f - 0.52) / 0.48);
      if (i % 3 === 0) {
        const v = Math.atan2(Math.sin(angle) * 0.65 * (1 - f) - 1.16 * (1 - 2 * f), Math.cos(angle) * (1 - f));
        fx(poison ? "spray" : "spark", x, y, size * 3.5, size * 1.48, v, opacity);
      } else fx(poison ? "drop" : "chip", x, y, size * 1.3, size, angle + f * (i % 2 ? 6 : -6), opacity);
    }
  }
  function sand(center: Point, time: number, n: number, speed: number) {
    if (time < 0 || time > 1.47) return;
    for (let i = 0; i < n; i++) {
      const a = (tau * (i + random(i) * 0.5)) / n,
        u = time / (0.66 + random(i + 1) * 0.8);
      if (u >= 1) continue;
      const p = ring(origin, a, speed * (0.38 + 0.94 * random(i + 2)) * (1 - (1 - u) ** 3));
      const w = speed * (0.18 + u * 0.84) * (0.5 + 0.72 * random(i + 4));
      fx("dust", center.x + p.x + u * 28, center.y + p.y * 0.4 - u * 37, w, w * 0.66, a * 0.2, 0.68 * (1 - u) ** 1.5);
    }
  }
  function shock() {
    const { slam: t, brace } = frame;
    if (t < 0 && brace > 0) {
      const charge = smooth(1 + t / 0.73);
      for (let i = 0; i < 26; i++) {
        const f = (charge * 1.48 + random(i)) % 1,
          a = (i * tau) / 26 + charge * 0.22;
        const p = ring(origin, a, b.r + (1 - f) * 60);
        fx("spark", p.x, p.y, 17, 6, a, brace * Math.sin(Math.PI * f));
      }
      const w = b.r * 2.172;
      fx("wave", 0, 0, w, w, t * 0.48, 0.5 * brace);
    }
    if (t < 0 || t > 2.5) return;

    fx("cracks", 0, 0, 485 + 54 * smooth(t / 0.25), 458 + 54 * smooth(t / 0.25), -0.18, 1 - smooth((t - 0.64) / 1.7));
    if (!b.web) return;
    const d = unit(1 - b.web.timer / b.web.duration);
    const radius = mix(b.r, webRange, d);
    const width = (radius * 1018) / 468;
    const fade = smooth((1 - d) * 7);
    fx("wave", 0, 0, width, width, 0.1 + d * 0.11, fade);
    for (let i = 0; i < 48; i++) {
      const a = ((i + random(i + 64)) * tau) / 48,
        u = (d * 2 + random(i)) % 1;
      const p = ring(origin, a, radius - 8 + random(i + 170) * 13 - 105 * u);
      const size = 30 + random(i + 929) * 60;
      if (i % 3) fx("dust", p.x, p.y, size, size * 0.71, a, fade * (1 - u) * 0.83);
      else fx("spark", p.x, p.y, 25 + 16 * u, 9, a, fade * (1 - u));
    }
  }
  function path(q: Flight, v: number) {
    const u = unit(v),
      arc = 4 * u * (1 - u);
    return { x: mix(q.from!.x, q.x, u) + arc * q.bend, y: mix(q.from!.y, q.y, u) - q.arc * arc };
  }
  function acidMarks() {
    for (const q of flights) {
      if (q.land === null) {
        const p = unit(1 - q.pool.timer / q.pool.maxTimer),
          w = (q.r * 248) / 106;
        fx("target", q.x, q.y, w, w, 0.6 * p + q.i * 0.64, 0.78 + 0.22 * p);
        const inner = (0.11 + 0.89 * (1 - p)) * w;
        fx("target", q.x, q.y, inner, inner, -p * 1.5, 0.7);
        if (q.from) {
          const u = flightProgress(q);
          shadow(q.x * u, q.y * u, 18 + 12 * u, 0.15 + 0.26 * u);
        }
      } else if (frame.t - q.land < 1.28) {
        const dt = frame.t - q.land;
        const v = unit(dt / 1.28),
          w = q.r * 2.7 * (0.36 + 0.64 * smooth(dt / 0.11));
        // Only the short landing flash is dangerous. Residue immediately loses its target outline.
        fx("acid", q.x, q.y, w, w * (0.92 - 0.42 * smooth(dt / 0.31)), 0, (1 - v) ** 2 * 0.88);
      }
    }
  }
  function drawGround(time: number, x: number, y: number) {
    if (!prepare(time)) return;
    const { alpha, fall, slam, left, right, brace } = frame;
    start(x, y);
    if (!b.dead) {
      shock();
      acidMarks();
    }
    if (fall >= 0.535) fx("cracks", 0, 20, 476, 397, 0.35, (1 - smooth((fall - 1.12) / 1.6)) * 0.8);
    shadow(0, -39, 335, 0.36 * alpha);
    shadow(0, -16, 242, 0.26 * alpha);
    for (const p of [left, right]) {
      shadow(p.x, 58, 108, alpha * (0.22 - 0.15 * brace));
      if (slam >= 0 && slam < 0.5) fx("amber", p.x, 56, 194, 96, 0, (1 - slam / 0.5) ** 2);
    }
    ctx.restore();
    // A dead boss has already left the depth queue.
    if (b.dead) drawBody(time, x, y);
  }
  function plates(flash: boolean, a: number) {
    if (a < 0.002) return;
    ctx.save();
    ctx.globalAlpha *= a;
    for (const s of sprites) {
      const p = frame.joints[s.id],
        c = p.c * frame.scale,
        d = p.s * frame.scale;
      ctx.save();
      ctx.transform(c, d, -d, c, p.x, p.y);
      if (flash) ctx.drawImage(image, 768 + s.sx / 2, s.sy / 2, s.w / 2, s.h / 2, s.ox, s.oy, s.w, s.h);
      else ctx.drawImage(image, s.sx, s.sy, s.w, s.h, s.ox, s.oy, s.w, s.h);
      ctx.restore();
    }
    ctx.restore();
  }
  function drawBody(time: number, x: number, y: number) {
    if ((!prepared || frame.t !== time) && !prepare(time)) return null;
    const { t, fall, age, alpha, heavy, brace, acid, active, eyes, tip, pulse, venom, joints } = frame;
    start(x, y);
    if (fall >= FALL_SETTLED) {
      if (alpha > 0) {
        ctx.globalAlpha *= alpha;
        ctx.drawImage(image, 768, 458, 384, 346, -200, -230, 400, 360);
      }
      ctx.restore();
      return y + SPIDER_ART_TOP;
    }
    plates(false, alpha);
    plates(true, alpha * (heavy ? 0.56 : 0.3) * (1 - unit(age / 0.115)) ** 2);
    for (const eye of eyes) {
      const w = 21 + 15 * brace + acid * 8 + 2 * Math.sin(t * 6);
      fx(acid > 0.35 ? "toxic" : "amber", eye.x, eye.y, w, w * 0.78, 0, (0.5 + 0.48 * (brace + acid)) * active);
      fx("flare", eye.x, eye.y, w * (0.75 + brace), w * 0.35, -0.12, active * (0.55 + 0.45 * brace));
    }
    if (brace > 0.02)
      for (const [id, side] of [
        ["palmL", 1],
        ["palmR", -1],
      ] as const) {
        const p = point(joints[id], 50 * side, 113);
        fx("amber", p.x, p.y, 84, 80, 0, brace * 0.84);
        fx("flare", p.x, p.y, 47, 42, t * 3, brace);
      }
    if (acid > 0.01) {
      // A bright pulse travels across the armored links and gathers at the barb.
      const chain = ["club", "linkA", "linkB", "linkC", "arch", "hook", "sting"];
      for (let i = 0; i < chain.length; i++) {
        const p = joints[chain[i]],
          k = Math.max(0, 1 - Math.abs((venom + 0.63) * 11 - i) * 0.57);
        fx("toxic", p.x, p.y, 47, 44, 0, acid * (k * 0.6 + 0.12));
      }
      for (let j = 0; j < 11; j++) {
        const u = (t * 1.76 + random(j)) % 1,
          p = ring(tip, j * 2.4 + u * 1.1, (1 - u) * 52);
        fx("drop", p.x, p.y, 4 + u * 3, 5 + u * 3, 0, acid * Math.sin(Math.PI * u));
      }
      fx("toxic", tip.x, tip.y, 92 + 10 * pulse, 85, 0, 0.91 * acid);
      fx("drop", tip.x, tip.y, acid * (22 + 5 * pulse), acid * (20 + 4 * pulse), 0, acid);
      fx("flare", tip.x, tip.y, 52 + 8 * pulse, 35, -0.4, acid);
    }
    ctx.restore();
    return y + SPIDER_ART_TOP;
  }
  function venomFlight() {
    for (const q of flights) {
      if (q.land === null) {
        if (!q.from) continue;
        const u = flightProgress(q);
        const p = path(q, u);
        for (let k = 6; k > 0; k--) {
          const back = path(q, u - 0.035 * k),
            next = path(q, u - 0.035 * (k - 1));
          between("spray", back, next, (8 - k) * 4.7, 1 - k * 0.12);
          if (k % 2) fx("drop", back.x + Math.sin(q.i + k) * 7, back.y + Math.cos(k) * 9, 11 - k, 11 - k, 0, 0.9 - k * 0.1);
        }
        fx("toxic", p.x, p.y, 74, 74, 0, 0.76);
        const w = 24 + 9 * Math.sin(u * Math.PI);
        fx("drop", p.x, p.y, w, w);
        fx("flare", p.x - 4, p.y - 4, 19, 15, -0.43, 0.94);
      } else if (frame.t - q.land < 1.08) {
        const dt = frame.t - q.land;
        const fade = (1 - unit(dt / 0.32)) ** 2;
        fx("toxic", q.x, q.y - 7, 204, 159, 0, fade);
        fx("flare", q.x, q.y - 6, 117, 142, 0.14, fade);
        shatter(q, dt, q.i + 9, 16, 62, true);
        for (let j = 0; j < 6; j++) {
          const m = random(q.i * 21 + j),
            u = dt / (0.43 + m * 0.58);
          if (u >= 1) continue;
          const p = ring(q, j * 2.4, 22 + 28 * m),
            w = (0.46 + m) * 12;
          fx("drop", p.x + Math.sin(u * 4 + j) * 6, p.y - u * 45, w, w, 0, (1 - u) * 0.82);
        }
      }
    }
  }
  function shellHits() {
    for (const hit of strikes) {
      const age = frame.t - hit.time,
        f = unit(age / 0.32);
      if (age < 0 || f === 1) continue;
      const w = hit.heavy ? 95 : 62;
      fx("amber", hit.x, hit.y, w * 1.6, w * 1.2, 0, (1 - f) ** 3);
      fx("flare", hit.x, hit.y, w, w * 0.74, hit.a + 0.42, (1 - f) ** 4);
      const amount = hit.heavy ? 12 : 7;
      for (let i = 0; i < amount; i++) {
        const a = hit.a + random(i + hit.time) * 3.84 - 1.92;
        const p = ring(hit, a, (1 - (1 - f) ** 2) * w * (0.4 + 0.72 * random(26 + i)));
        fx("spark", p.x, p.y + 21 * f * f, 24 * (1 - f) + 5, 9 * (1 - f), a, (1 - f) ** 1.5);
      }
    }
  }
  function drawFront(time: number, x: number, y: number) {
    if (!prepared || frame.t !== time) return;
    start(x, y);
    const { slam: t, fall } = frame;
    for (let i = 1; i < swings.length; i++) {
      const a = swings[i - 1],
        z = swings[i],
        force = 1 - (frame.t - a.t) / 0.113;
      for (const k of ["left", "right"] as const) {
        between("spark", a[k], z[k], 37 * force, force);
        fx("amber", z[k].x, z[k].y, 47, 49, 0, force * 0.51);
      }
    }
    if (t >= 0 && t < 1.44) {
      for (const side of [-1, 1]) {
        const center = { x: side * 61, y: 57 };
        sand(center, t, 10, 88);
        shatter(center, t, 3 + side, 21, 106);
        const fade = (1 - unit(t / 0.22)) ** 2;
        fx("flare", center.x, center.y, 233, 137, -0.35 * side, fade);
        fx("amber", center.x, center.y, 225, 127, 0, fade);
      }
    }
    if (!b.dead) venomFlight();
    shellHits();
    if (fall >= 0) {
      sand({ x: 0, y: 37 }, fall - 0.55, 28, 203);
      shatter({ x: 0, y: 39 }, fall - 0.55, 111, 33, 176);
      shatter({ x: -85, y: -50 }, fall - 0.8, 123, 16, 87);
      const progress = unit((fall - 0.7) / 1.8);
      for (let i = 0; i < 46; i++) {
        const u = (progress - random(i) * 0.51) * 2;
        if (u <= 0 || u >= 1) continue;
        const x = (random(i + 372) - 0.5) * 257 + 40 * u,
          y = 48 - random(i + 781) * 109 - u * (52 + 98 * random(i + 312));
        const size = 5 + random(i + 275) * 16;
        fx("spark", x, y, size, size * 0.65, -1.35 + u * 0.37, Math.sin(Math.PI * u));
        if (i % 4 === 0) fx("amber", x, y, 37, 38, 0, 0.66 * Math.sin(Math.PI * u));
      }
    }
    ctx.restore();
  }
  return { drawGround, drawBody, drawFront };
}
