import { dragonAttack, WORLD_BOSS } from "../../../../shared/world-boss";
import type { VenomMark } from "../../../../shared/dragon-field";
import { clamp } from "../../math";
import { venomDrop, venomLight } from "./dragon-venom";
import { oval } from "./winter-arena";

const TAU = Math.PI * 2;
type Paint = CanvasRenderingContext2D;
type Attack = ReturnType<typeof dragonAttack> & { age: number };

/** Keep the strike in view for its impact, including the exact second the server resolves it. */
export function raidWarning(time: number, round: number): Attack {
  const beat = Math.max(1, Math.floor((time - .9) / WORLD_BOSS.beat) + 1);
  const attack = dragonAttack(round, beat);
  return { ...attack, age: time - attack.impact };
}

// The four silhouettes are reused through the entire fight. Changing alpha
// and orientation each frame leaves the textures resident on a phone.
const masks = new Map<string, HTMLCanvasElement>();
function markTexture(mark: VenomMark) {
  const radius = mark.kind === "ring" ? mark.outer : mark.radius;
  const key = mark.kind + radius;
  let canvas = masks.get(key);
  if (canvas) return canvas;
  canvas = document.createElement("canvas");
  const half = Math.min(radius + 5, 256);
  canvas.width = canvas.height = 2 * half;
  const g = canvas.getContext("2d")!;
  g.translate(half, half);
  g.scale(half / (radius + 5), half / (radius + 5));
  g.beginPath();
  if (mark.kind === "breath") {
    g.moveTo(0, 0);
    g.arc(0, 0, radius, -mark.halfWidth, mark.halfWidth);
    g.closePath();
  } else {
    g.arc(0, 0, radius, 0, TAU);
    if (mark.kind === "ring" && mark.inner) {
      g.moveTo(mark.inner, 0);
      g.arc(0, 0, mark.inner, 0, TAU, true);
    }
  }
  g.fillStyle = "#43fb4e52";
  g.fill();
  g.lineWidth = 7;
  g.strokeStyle = "#042b25ba";
  g.stroke();
  g.lineWidth = 3.5;
  g.strokeStyle = "#97ff65";
  g.stroke();
  masks.set(key, canvas);
  return canvas;
}

export function drawWarnings(g: Paint, attack: Attack) {
  const { age } = attack;
  if (age < -2.8 || age >= .68) return;
  const progress = clamp(1 + age / 2.8, 0, 1);
  const fade = Math.min(1, progress * 7, 1 - age / .68);
  for (const mark of attack.marks) {
    const r = mark.kind === "ring" ? mark.outer : mark.radius;
    g.save();
    if (mark.kind === "breath") g.rotate(mark.angle);
    if (mark.kind === "pool") g.translate(mark.x, mark.y);
    g.globalAlpha *= fade * (.68 + .32 * progress);
    const extent = r + 5;
    const mask = markTexture(mark);
    g.drawImage(mask, -extent, -extent, 2 * extent, 2 * extent);
    if (age < 0 && mark.kind !== "ring") {
      const inner = progress * extent;
      g.globalAlpha *= .6;
      g.drawImage(mask, -inner, -inner, 2 * inner, 2 * inner);
    }
    // Travelling sparks converge precisely on the damaging edge.
    const radius = mark.kind === "ring" && mark.inner ? r - (r - mark.inner) * progress : r * progress;
    const count = mark.kind === "pool" ? 10 : 48;
    for (let i = 0; i < count; i++) {
      const a = mark.kind === "breath" ? mark.halfWidth * (2 * i / count - 1) : i * TAU / count;
      const dist = radius + Math.max(0, age) * (i % 4) * 17;
      oval(g, Math.cos(a) * dist, Math.sin(a) * dist, 2.6, 2.6, "#c8ff93");
    }
    g.restore();
  }
}

/** Projectiles start at the animated jaws. Their fronts meet the marks at age zero. */
export function drawVenom(g: Paint, attack: Attack, jaw: { x: number; y: number }, t: number) {
  const { age } = attack;
  if (age < -.64 || age > .86) return;
  const tick = Math.floor(t * 26);
  for (const m of attack.marks) {
    g.save();
    if (m.kind === "pool") {
      g.translate(m.x, m.y);
      if (age < 0) {
        const u = 1 + age / .64;
        venomLight(g, 0, 0, 17 + 41 * u);
        g.translate(0, -374 * (1 - u * u));
        venomDrop(g, tick, 17, 24);
      } else {
        g.globalAlpha *= (1 - age / .86) ** 2;
        venomLight(g, 0, 0, m.radius * 1.5);
        for (let i = 0; i < 9; i++) {
          const f = age / .86;
          oval(g, Math.cos(i * 2.4) * f * 92, Math.sin(i * 2.4) * f * 55 - 132 * f * (1 - f), 4, 5, "#cfff86");
        }
      }
    } else if (m.kind === "breath") {
      for (let i = 0; i < 46; i++) {
        const f = (age + .58 - (i % 8) * .065) / .58;
        if (f <= 0 || f >= 1.05) continue;
        const a = m.angle + Math.sin(i * 4.137) * m.halfWidth * .92;
        const dx = m.radius * Math.cos(a) - jaw.x, dy = m.radius * Math.sin(a) - jaw.y;
        g.save();
        g.globalAlpha *= Math.min(1, f * 8, (1.05 - f) * 6);
        g.translate(jaw.x + dx * f, jaw.y + dy * f - 72 * f * (1 - f));
        g.rotate(Math.atan2(dy, dx) - Math.PI / 2);
        venomDrop(g, tick + i, 8 + f * 13, 23);
        g.restore();
      }
    } else if (age >= 0) {
      const f = age / .86;
      g.globalAlpha *= (1 - f) ** 2;
      for (let i = 0; i < 58; i++) {
        const a = i * TAU / 58, r = m.inner + (m.outer - m.inner) * Math.sqrt(f);
        venomLight(g, r * Math.cos(a), r * Math.sin(a), 66);
      }
    }
    g.restore();
  }
}
