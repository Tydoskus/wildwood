import { BOSS_CONE_HALF_ANGLE as HALF_ANGLE, BOSS_CONE_RANGE, DRAGON_CONE_WINDUP, TAU } from "../../constants";
import { clamp } from "../../math";
import { freezeCanvas, type FrozenImage } from "../render/frozen-canvas";
import type { BossCone, BossRainStrike, DragonBossState } from "../types";

type Jaws = readonly [number, number];
const FLAMES = 12, CELL = 48, HEIGHT = 72;
let fireSheet: FrozenImage | undefined;

/** Small looping tongues of pixel fire. The same strip powers the jet, its leading edge and the falling coals. */
function flames() {
  if (fireSheet) return fireSheet;
  const sheet = document.createElement("canvas");
  sheet.width = FLAMES * CELL + HEIGHT;
  sheet.height = HEIGHT;
  const ctx = sheet.getContext("2d")!;
  const pixels = ctx.createImageData(sheet.width, HEIGHT);
  const palette = [
    [172, 37, 18, 145], [216, 47, 9, 245], [255, 90, 12, 255],
    [255, 155, 19, 255], [255, 215, 61, 255], [255, 246, 160, 255], [255, 255, 224, 255],
  ];
  for (let frame = 0; frame < FLAMES; frame++) {
    const phase = TAU * frame / FLAMES;
    for (let y = 1; y < HEIGHT - 1; y++) {
      const height = (48 - y) / 12, tail = Math.max(0, height);
      const flow = tail * 3.2 - phase;
      const sway = tail * (.11 * Math.sin(flow) + .06 * Math.cos(2 * flow + phase));
      for (let x = 1; x < CELL - 1; x++) {
        const across = (x - 24) / 12 - sway;
        const ripple = Math.sin(9 * across + flow) + .55 * Math.sin(15 * across - 2 * flow);
        const heat = 1 - Math.hypot(across, height - tail * .63) + ripple * (.04 + tail * .055);
        if (heat <= 0) continue;
        const color = palette[Math.min(palette.length - 1, Math.floor(heat * palette.length))];
        pixels.data.set(color, 4 * (y * sheet.width + frame * CELL + x));
      }
    }
  }
  ctx.putImageData(pixels, 0, 0);
  // One soft pool of reflected firelight at the end of the strip, shared across sizes.
  const x = FLAMES * CELL, r = HEIGHT / 2;
  const light = ctx.createRadialGradient(x + r, r, 0, x + r, r, r);
  light.addColorStop(0, "#fff4a9");
  light.addColorStop(.28, "#ff9119ba");
  light.addColorStop(1, "#ff360000");
  ctx.fillStyle = light;
  ctx.fillRect(x, 0, HEIGHT, HEIGHT);
  fireSheet = sheet;
  freezeCanvas(sheet, bitmap => { fireSheet = bitmap; return true; });
  return sheet;
}

function light(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.drawImage(flames(), FLAMES * CELL, 0, HEIGHT, HEIGHT, x - r, y - r, 2 * r, 2 * r);
}

/** The hot core is at the origin, travelling down the local Y axis. */
function fire(ctx: CanvasRenderingContext2D, tick: number, radius: number, length: number) {
  ctx.drawImage(flames(), (tick % FLAMES) * CELL, 0, CELL, HEIGHT, -2 * radius, -4 * length, 4 * radius, 6 * length);
}

function sparks(ctx: CanvasRenderingContext2D, time: number, inward: boolean) {
  for (let i = 0; i < 12; i++) {
    const progress = (time * 2 + i * .39) % 1;
    const distance = inward ? 1 - progress : progress;
    const angle = i * 2.4 + time * 1.5;
    ctx.fillStyle = distance < .45 ? "#fff5b9" : "#ff9138";
    ctx.fillRect(Math.cos(angle) * distance * 60, (inward ? Math.sin(angle) * 56 : -100) * distance, 3, 5);
  }
}

export function drawDragonCharge(ctx: CanvasRenderingContext2D, windup: number, [x, y]: Jaws) {
  const elapsed = DRAGON_CONE_WINDUP - windup;
  const heat = elapsed / DRAGON_CONE_WINDUP;
  ctx.save();
  ctx.globalAlpha *= heat;
  // Each pulse runs up the breastplate, around the crook of the neck, and into the jaws.
  for (let i = 0; i < 4; i++) {
    const t = (elapsed * 2.4 + i * .25) % 1;
    const bend = Math.sin(t * Math.PI);
    light(ctx, x * t * t, 20 + (y - 20) * t - 26 * bend, 23 + 15 * bend);
  }
  ctx.translate(x, y);
  light(ctx, 0, 0, 23 + 32 * heat + Math.sin(elapsed * 48) * 4);
  sparks(ctx, elapsed, true);
  ctx.rotate(-elapsed * 4);
  ctx.strokeStyle = "#fff3a9";
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(0, 0, 6 + 38 * (1 - heat), 0, .45 + heat);
    ctx.stroke();
    ctx.rotate(TAU / 3);
  }
  ctx.restore();
}

/** The very front of the flames travels at the same speed as the damaging sweep. */
export function dragonWaveRadius(cone: BossCone, start: number) {
  return start + (BOSS_CONE_RANGE - start) * clamp(1 - cone.timer / cone.duration, 0, 1);
}

/** A short jet bridges the jaws and the departing wave, then breaks away from the mouth. */
export function drawDragonBreath(ctx: CanvasRenderingContext2D, cone: BossCone, start: number, [x, y]: Jaws) {
  const elapsed = cone.duration - cone.timer;
  if (elapsed >= .4) return;
  const front = dragonWaveRadius(cone, start);
  const dx = Math.abs(Math.cos(cone.angle)) * front - x, dy = Math.sin(cone.angle) * front - y;
  const distance = Math.hypot(dx, dy);
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha *= Math.min(1, (.4 - elapsed) * 6);
  light(ctx, 0, 0, 52);
  ctx.rotate(Math.atan2(dy, dx) - Math.PI / 2);
  const detach = clamp((elapsed - .22) / .18, 0, 1);
  for (let i = 13; i >= 0; i--) {
    const along = detach + (1 - detach) * i / 13;
    const width = 8 + along * (19 + 5 * Math.sin(along * 16 - elapsed * 34));
    ctx.save();
    ctx.translate(Math.sin(i * .66 - elapsed * 27) * along * 8, along * distance);
    fire(ctx, Math.floor(elapsed * 24) + i, width, Math.min(width, 4 + along * distance * .24));
    ctx.restore();
  }
  ctx.restore();
}

export function drawDragonRoar(ctx: CanvasRenderingContext2D, elapsed: number, [x, y]: Jaws) {
  ctx.save();
  ctx.translate(x, y);
  light(ctx, 0, 0, 50);
  sparks(ctx, elapsed, false);
  ctx.rotate(Math.PI);
  for (let i = 0; i < 8; i++) {
    const flight = (elapsed - .29 - i * .028) / .32;
    if (flight <= 0 || flight >= 1) continue;
    ctx.save();
    ctx.globalAlpha *= 1 - flight ** 3;
    ctx.rotate(((i * 5) % 8 - 3.5) * .14);
    ctx.translate(0, 270 * flight);
    fire(ctx, Math.floor(elapsed * 24) + i, 10, 16);
    ctx.restore();
  }
  ctx.restore();
}

function drawSweep(ctx: CanvasRenderingContext2D, cone: BossCone, start: number) {
  const charging = cone.windup > 0;
  const radius = charging ? 0 : dragonWaveRadius(cone, start);
  ctx.rotate(cone.angle);
  // Only tint the ground the wave has yet to cross. Leave both dodge boundaries visible.
  ctx.beginPath();
  ctx.arc(0, 0, BOSS_CONE_RANGE, -HALF_ANGLE, HALF_ANGLE);
  if (charging) ctx.lineTo(0, 0);
  else ctx.arc(0, 0, radius, HALF_ANGLE, -HALF_ANGLE, true);
  ctx.closePath();
  ctx.fillStyle = charging ? "#ff342a36" : "#ff342a24";
  ctx.fill();
  ctx.strokeStyle = "#802519ce";
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.strokeStyle = charging ? "#ff7552" : "#ffa343";
  ctx.lineWidth = 3;
  ctx.stroke();
  if (charging) {
    const progress = 1 - cone.windup / DRAGON_CONE_WINDUP;
    ctx.strokeStyle = "#ffd998";
    ctx.lineWidth = 3;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.rotate(side * HALF_ANGLE);
      const d = start + (BOSS_CONE_RANGE - start) * (1 - progress);
      ctx.beginPath();
      ctx.moveTo(d, 0);
      ctx.lineTo(d + 56 * progress, 0);
      ctx.stroke();
      ctx.restore();
    }
    return;
  }

  const elapsed = cone.duration - cone.timer;
  const tick = Math.floor(elapsed * 30);
  const width = 7 + .021 * radius;
  // A continuous hot front with two cooler, broken trails. The crest is centred on the live hit radius.
  ctx.beginPath();
  ctx.arc(0, 0, radius - width * 1.4, -HALF_ANGLE, HALF_ANGLE);
  ctx.lineWidth = width * 3;
  ctx.strokeStyle = "#dd340bcc";
  ctx.stroke();
  for (let i = 0; i < 25; i++) {
    const angle = (i / 12 - 1) * HALF_ANGLE;
    const curl = Math.sin(2.4 * i + elapsed * 18);
    ctx.save();
    ctx.rotate(angle);
    ctx.translate(radius, 0);
    ctx.rotate(-Math.PI / 2);
    if (i % 3 === 0) light(ctx, 0, -width, width * 4);
    const wake = (i * .618 + elapsed * 4) % 1;
    ctx.fillStyle = wake < .45 ? "#ffe88d" : "#ff791f";
    ctx.fillRect(curl * 6, -width * (2 + wake * 5), 3, 10 - wake * 7);
    ctx.rotate(curl * .19);
    fire(ctx, tick + i * 7, width, width * (1.15 + .52 * curl));
    ctx.translate(0, -width * (1.6 + .35 * curl));
    fire(ctx, tick + i * 5, width * .46, width * (.61 - curl * .4));
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, radius, -HALF_ANGLE, HALF_ANGLE);
  ctx.strokeStyle = "#fff6b3";
  ctx.lineWidth = width * .33;
  ctx.stroke();
}

function drawRain(ctx: CanvasRenderingContext2D, rain: readonly BossRainStrike[]) {
  // Mark all landing sites first, so a more distant warning never paints over a falling coal.
  for (const strike of rain) {
    const { x, y, r, timer } = strike;
    const fall = clamp(1 - timer / .46, 0, 1);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = fall > .6 ? "#ff581a5c" : "#c629161f";
    ctx.fill();
    ctx.strokeStyle = "#8b291a";
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = fall > .6 ? "#ffe584" : "#ff7959";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    const remaining = timer / strike.maxTimer;
    ctx.beginPath();
    ctx.arc(x, y, r * remaining, 0, TAU);
    ctx.strokeStyle = "#ffcf89ce";
    ctx.lineWidth = 2;
    ctx.stroke();
    if (fall > 0) light(ctx, x, y, r * fall);
  }
  for (const strike of rain) {
    const fall = clamp(1 - strike.timer / .46, 0, 1);
    if (fall <= 0) continue;
    const height = 305 * (1 - fall * fall);
    ctx.save();
    ctx.translate(strike.x + height * .2, strike.y - height);
    ctx.rotate(.2);
    ctx.globalAlpha *= Math.min(1, fall * 5);
    light(ctx, 0, 0, 42);
    fire(ctx, Math.floor(fall * 16), 12 + 6 * fall, 11 + 15 * fall);
    ctx.restore();
  }
}

export function drawDragonAttacks(ctx: CanvasRenderingContext2D, boss: DragonBossState, rain: readonly BossRainStrike[], x: number, y: number) {
  if (!boss.cone && !rain.length) return;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (boss.cone) {
    ctx.translate(x, y);
    drawSweep(ctx, boss.cone, boss.r);
  } else {
    ctx.translate(x - boss.x, y - boss.y);
    drawRain(ctx, rain);
  }
  ctx.restore();
}

/** Short ballistic arcs. The horizontal spread is constant while the vertical speed changes under gravity. */
function cinders(ctx: CanvasRenderingContext2D, age: number, width: number, count: number, seed: number) {
  for (let i = 0; i < count; i++) {
    const phase = (i + seed) * 2.39996;
    const t = age / (.35 + .21 * (.5 + .5 * Math.cos(phase * 3)));
    if (t >= 1) continue;
    const height = (30 + 21 * Math.sin(i * 1.72)) * width / 52;
    const x = Math.cos(phase) * width * t;
    const y = Math.sin(phase) * width * .45 * t - 4 * height * t * (1 - t);
    ctx.fillStyle = t < .25 ? "#fff3b1" : t < .58 ? "#ff9a39" : "#a84324";
    ctx.fillRect(x, y, 4 - t * 2, 7 - t * 4);
  }
}

export function drawDragonFall(ctx: CanvasRenderingContext2D, age: number) {
  if (age >= .56) return; // The last cinder has landed, even while the body is still fading.
  ctx.save();
  ctx.translate(0, 86);
  cinders(ctx, age, 150, 38, 0);
  const t = Math.min(1, age / .45);
  ctx.globalAlpha *= 1 - t;
  ctx.scale(1, .36);
  ctx.strokeStyle = "#ffd298";
  ctx.lineWidth = 12 - 9 * t;
  ctx.beginPath();
  ctx.arc(0, 0, 75 + 145 * (1 - (1 - t) ** 2), 0, TAU);
  ctx.stroke();
  ctx.restore();
}

/** Keep the actual strike until its timer crosses zero. Cancelling a cast never produces an impact. */
export function createDragonImpacts() {
  const pending = new Map<BossRainStrike, number>();
  let encounter: DragonBossState["encounter"];
  let previous = -Infinity;
  return (ctx: CanvasRenderingContext2D, boss: DragonBossState, rain: readonly BossRainStrike[], time: number, x: number, y: number) => {
    if (boss.dead || encounter !== boss.encounter || time < previous || time - previous > .65) pending.clear();
    previous = time;
    encounter = boss.encounter;
    if (boss.dead) return;
    for (const strike of rain) pending.set(strike, Infinity);
    for (const [strike, at] of pending) {
      if (strike.timer > 0) {
        if (!rain.includes(strike)) pending.delete(strike);
        continue;
      }
      const landed = at === Infinity ? time + strike.timer : at;
      const age = time - landed;
      if (age >= .65) { pending.delete(strike); continue; }
      if (at === Infinity) pending.set(strike, landed);
      const r = strike.r;
      ctx.save();
      ctx.translate(x + strike.x - boss.x, y + strike.y - boss.y);
      ctx.globalAlpha *= 1 - age / .65;
      ctx.beginPath();
      ctx.arc(0, 0, r * .87, 0, TAU);
      ctx.fillStyle = "#29151394";
      ctx.fill();
      if (age < .24) {
        const t = age / .24;
        light(ctx, 0, 0, r * 1.5 * (1 - t));
        ctx.beginPath();
        ctx.arc(0, 0, r * (1 - (1 - t) ** 3), 0, TAU);
        ctx.strokeStyle = t < .35 ? "#fff0a4" : "#ff933b";
        ctx.lineWidth = 12 - 11 * t;
        ctx.stroke();
      }
      cinders(ctx, age, r, 12, strike.maxTimer * 5);
      ctx.restore();
    }
  };
}
