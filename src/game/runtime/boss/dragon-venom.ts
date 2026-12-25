import { light, oval } from "./winter-arena";
type Paint = CanvasRenderingContext2D;
const TAU = Math.PI * 2,
  FRAMES = 12,
  SIZE = 64;
let venom: HTMLCanvasElement | undefined;

/** A short loop of translucent venom with a bright core. Down is the direction of travel. */
function venomStrip() {
  if (venom) return venom;
  const sheet = document.createElement("canvas");
  sheet.width = SIZE * FRAMES;
  sheet.height = 96;
  const g = sheet.getContext("2d")!;
  for (let frame = 0; frame < FRAMES; frame++) {
    g.save();
    g.translate(SIZE * (frame + 0.5), 60);
    const phase = (frame * TAU) / FRAMES;
    light(g, 0, 0, 31, "#21fb55c0");
    for (let layer = 0; layer < 3; layer++) {
      const r = 16 - layer * 4;
      const drift = Math.sin(phase + layer) * 9;
      const length = 54 - 14 * layer;
      g.beginPath();
      g.moveTo(-r, 0);
      g.bezierCurveTo(-r, -18, drift - r * 0.3, -length * 0.65, drift, -length);
      g.bezierCurveTo(drift + 4, -length * 0.6, r, -19, r, 0);
      g.arc(0, 0, r, 0, Math.PI);
      g.fillStyle = ["#06ac4a9e", "#66fc2ed6", "#d0ff63"][layer];
      g.fill();
    }
    oval(g, -1, 1, 5, 6, "#f4ffdf");
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5 + phase;
      oval(g, Math.sin(a) * 17, -19 + Math.cos(a) * 14, 1.8, 2.8, "#aeff4edc");
    }
    g.restore();
  }
  return (venom = sheet);
}

export function venomDrop(g: Paint, tick: number, radius: number, length: number) {
  g.drawImage(venomStrip(), (tick % FRAMES) * SIZE, 0, SIZE, 96, -2 * radius, -3.75 * length, 4 * radius, 6 * length);
}
let glow: HTMLCanvasElement | undefined;
export function venomLight(g: Paint, x: number, y: number, radius: number) {
  if (!glow) {
    glow = document.createElement("canvas");
    glow.width = glow.height = 96;
    const p = glow.getContext("2d")!;
    light(p, 48, 48, 48, "#3dff4ece");
    light(p, 48, 48, 21, "#d5ff74c9");
  }
  g.drawImage(glow, x - radius, y - radius, radius * 2, radius * 2);
}

/** Drawn from the head joint, so the charge and the first droplets move with the jaws. */
export function chargeVenom(g: Paint, age: number, rain: boolean) {
  if (age < -1.05 || age > 0.14) return;
  const power = Math.min(1, (age + 1.05) / 0.68, (0.14 - age) / 0.41);
  g.save();
  g.globalAlpha *= power;
  venomLight(g, 0, 0, 18 + power * 28);
  for (let i = 0; i < 11; i++) {
    const d = 1 - (((age + 1.05) * 1.7 + i * 0.39) % 1);
    const a = i * 2.4 + age * 2;
    oval(g, Math.cos(a) * d * 33, Math.sin(a) * d * 27, 1.2, 1.5, i % 2 ? "#76ff46" : "#e1ff97");
  }
  if (rain)
    for (let i = -1; i <= 1; i++) {
      const f = (age + 0.92 - Math.abs(i) * 0.08) / 0.38;
      if (f <= 0 || f >= 1) continue;
      g.save();
      g.rotate(Math.PI + i * 0.39);
      g.translate(0, 188 * f);
      g.globalAlpha *= 1 - f ** 3;
      venomDrop(g, Math.floor(f * 18), 8, 12);
      g.restore();
    }
  g.restore();
}

/** The collapse shakes a little energy from the scales, then the body fades in place. */
export function venomFall(g: Paint, age: number) {
  if (age < 0 || age >= 1.4) return;
  const t = age / 1.4;
  g.save();
  g.translate(0, 86);
  g.globalAlpha *= (1 - t) ** 2;
  for (let i = 0; i < 26; i++) {
    const x = Math.sin(i * 2.4) * (76 + t * 74),
      y = Math.cos(i * 7) * 8 - (41 + (i % 8) * 11) * t;
    const r = 1 + (i % 3);
    oval(g, x, y, r, r, "#abff7b");
  }
  g.scale(1, 0.26);
  venomLight(g, 0, 0, 153 + 49 * t);
  g.restore();
}
