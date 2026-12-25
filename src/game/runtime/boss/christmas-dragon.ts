import { chargeVenom, venomFall } from "./dragon-venom";
import { createDragonRig } from "./dragon-rig";

type Context = CanvasRenderingContext2D;
const CELL = 336;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
};

/** Reuse the Dragon joints and art. Convert the scales and inner light once, leaving the original sprite untouched. */
function greenFrames(sheet: CanvasImageSource) {
  const poses = new Map<number, HTMLCanvasElement>();
  for (const f of [1, 2, 3, 7, 11]) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = CELL;
    const g = tile.getContext("2d")!;
    g.drawImage(sheet, (f % 4) * CELL, Math.floor(f / 4) * CELL, CELL, CELL, 0, 0, CELL, CELL);
    const pixels = g.getImageData(0, 0, CELL, CELL);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i],
        green = data[i + 1],
        b = data[i + 2];
      // Remove the nearly transparent red compression fringe before changing the palette.
      const alpha = data[i + 3];
      if (alpha < 18) {
        data[i + 3] = 0;
        continue;
      }
      if (r <= green || r <= b) continue;
      const shade = Math.min(green, b),
        value = r - shade;
      const x = Math.abs(((i / 4) % CELL) - CELL / 2),
        y = Math.floor(i / (4 * CELL)) - CELL / 2;
      // The eyes, chest and throat share the same vivid lime core as the projectiles.
      const luminous = (f === 1 && x < 30 && y < 24) || (f === 2 && y > 4 && x < 21) || (f === 7 && x < 24);
      const energy = luminous ? ease(((green - b) / (r - b) - 0.18) / 0.32) : 0;
      const shine = Math.max(0, r - 169);
      data[i] = shade + value * (0.1 + 0.35 * energy) + shine * 0.88;
      data[i + 1] = shade + value * (0.92 + 0.1 * energy);
      data[i + 2] = shade + value * (0.39 - 0.32 * energy) + shine * 0.19;
    }
    g.putImageData(pixels, 0, 0);
    poses.set(f, tile);
  }
  return poses;
}

/** The brim is fixed to the head. Only the soft tip and pom follow the motion. */
function santaHat(g: Context, time: number, drop: number) {
  const sway = 3 * Math.sin(time * 3.93) + drop;
  const outline = "#1d101c";
  g.lineJoin = "round";
  g.lineWidth = 3.8;
  const felt = g.createLinearGradient(-23, -30, 23, -6);
  felt.addColorStop(0, "#ff5042");
  felt.addColorStop(0.46, "#d51923");
  felt.addColorStop(1, "#740f22");
  g.fillStyle = felt;
  g.strokeStyle = outline;
  g.beginPath();
  g.moveTo(-29, 0);
  g.bezierCurveTo(-27, -25, -8, -50, 10, -45);
  g.quadraticCurveTo(30, -44, 44, -21 + sway);
  g.lineTo(36, -15 + sway);
  g.lineTo(20, -23);
  g.lineTo(28, 0);
  g.closePath();
  g.stroke();
  g.fill();
  g.fillStyle = "#ff69556b";
  g.beginPath();
  g.moveTo(-24, -8);
  g.quadraticCurveTo(-11, -50, 16, -41);
  g.quadraticCurveTo(0, -37, 7, -27);
  g.lineTo(-4, -13);
  g.lineTo(7, -17);
  g.lineTo(4, -7);
  g.fill();
  g.fillStyle = "#7c1027";
  g.beginPath();
  g.moveTo(16, -31);
  g.lineTo(33, -22 + sway);
  g.lineTo(19, -24);
  g.lineTo(24, -8);
  g.lineTo(2, -4);
  g.lineTo(18, -14);
  g.lineTo(13, -14);
  g.fill();
  function fur(x: number, y: number, r: number) {
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, Math.PI * 2);
  }
  g.beginPath();
  for (let j = -3; j <= 3; j++) fur(j * 8, j * j * 0.46 - 2, 8.5);
  fur(42, -13 + sway, 10);
  g.lineWidth = 4;
  g.strokeStyle = outline;
  g.stroke();
  g.fillStyle = "#bfc5d5";
  g.fill();
  g.beginPath();
  for (let j = -3; j <= 3; j++) fur(j * 8 - 1, j * j * 0.46 - 4, 6.6);
  fur(40, -15 + sway, 7.8);
  g.fillStyle = "#fffbea";
  g.fill();
  for (let i = 0; i < 19; i++) {
    const x = ((i * 17) % 55) - 28;
    g.fillStyle = i % 3 ? "#dbcfc5" : "#ffffff";
    g.fillRect(x, x * x * 0.007 + (i % 3) - 3, 2, 1.5);
  }
  g.fillStyle = "#fff";
  g.fillRect(37, -19 + sway, 5, 3);
}

/** The hinge stays attached to the animated head. Only the inside of the open jaws comes from the breath cell. */
function openJaws(g: Context, tile: HTMLCanvasElement, amount: number) {
  if (amount <= 0) return;
  g.save();
  g.translate(0, 29);
  const length = 5 + 24 * amount;
  g.globalAlpha *= clamp(amount * 4);
  g.beginPath();
  g.moveTo(-12, 0);
  g.quadraticCurveTo(0, 4, 12, 0);
  g.bezierCurveTo(12, length * 0.48, 6, length, 0, length);
  g.bezierCurveTo(-6, length, -12, length * 0.48, -12, 0);
  g.closePath();
  g.lineWidth = 3.5;
  g.strokeStyle = "#1f1716";
  g.stroke();
  g.clip();
  g.drawImage(tile, 149, 156, 38, 49, -12, -1, 24, length + 2);
  g.restore();
}

export const DRAGON_X = 360,
  DRAGON_Y = 212,
  DRAGON_SCALE = 1.41;
export function createChristmasDragon(ctx: Context, sheet: CanvasImageSource) {
  const poses = greenFrames(sheet);
  let time = 0,
    spread = 0,
    lift = 0,
    opening = 0,
    fall = 0,
    age = 0,
    roar = false;
  let jawMatrix: DOMMatrix;
  const hats = new Map<number, HTMLCanvasElement>();
  const jaws = new Map<number, HTMLCanvasElement>();
  function mouth(amount: number) {
    const key = Math.round(amount * 10);
    if (!key) return;
    let image = jaws.get(key);
    if (!image) {
      image = document.createElement("canvas");
      image.width = 36; image.height = 46;
      const paint = image.getContext("2d")!;
      paint.translate(18, -24);
      openJaws(paint, poses.get(7)!, key / 10);
      jaws.set(key, image);
    }
    ctx.drawImage(image, -18, 24);
  }
  function hat(y: number, offset: number) {
    // Match the resolution of the scales beneath the hat, including the white trim.
    const key = Math.round(offset + 2.5 * (1 - fall) * Math.sin(time * 3.93));
    let tile = hats.get(key);
    if (!tile) {
      tile = document.createElement("canvas");
      tile.width = 100;
      tile.height = 80;
      const paint = tile.getContext("2d")!;
      paint.translate(40, 55);
      santaHat(paint, 0, key);
      hats.set(key, tile);
    }
    ctx.save();
    ctx.translate(0, y);
    ctx.rotate(-0.07 - 0.16 * fall);
    ctx.drawImage(tile, -40, -55);
    ctx.restore();
  }
  function pose(frame: number) {
    ctx.save();
    if (frame === 3) {
      // Both mirrored wing sprites have their own shoulder pivot in the rig.
      ctx.translate(-63, 34 + fall * 42);
      ctx.rotate(spread);
      ctx.translate(63, -34);
    }
    if (frame === 2) ctx.translate(0, lift + fall * 115);
    ctx.drawImage(poses.get(frame)!, -CELL / 2, -CELL / 2);
    if (frame === 2) {
      mouth(opening);
      hat(-18, 4 * opening + fall * 3);
      ctx.translate(0, 32 + 10 * opening);
      jawMatrix = ctx.getTransform();
      chargeVenom(ctx, age, roar);
    }
    ctx.restore();
  }
  const rig = createDragonRig(ctx, pose);
  return (t: number, impact: number, dead: number, fighting: boolean, rain: boolean, wingLift = 0, hitAge = 1) => {
    time = t;
    age = fighting ? impact : -3;
    roar = rain;
    const charge = ease((age + 1.15) / 0.8) * (1 - ease((age - 0.17) / 0.58));
    opening = ease((age + 1.03) / 0.54) * (1 - ease((age - 0.13) / 0.41));
    fall = dead < 0 ? 0 : ease((dead - 0.17) / 0.31);
    spread = wingLift + charge * 0.39 + fall * 0.42;
    lift = (rain ? -5 : -3) * charge + 8 * Math.sin(Math.PI * clamp((age + 0.31) / 0.55));
    const root = ctx.getTransform();
    ctx.save();
    ctx.translate(DRAGON_X, DRAGON_Y);
    ctx.scale(DRAGON_SCALE, DRAGON_SCALE);
    if (dead >= 0.48) {
      ctx.globalAlpha *= 1 - ease((dead - 1.1) / 3.2);
      ctx.drawImage(poses.get(11)!, -CELL / 2, -CELL / 2);
      hat(32, 4);
      venomFall(ctx, dead - 0.48);
    } else {
      const recoil = dead >= 0 ? dead : fighting && charge === 0 ? hitAge : 1;
      rig(t, recoil, null);
    }
    ctx.restore();
    // Rebase from the head's local space to the arena. This includes recoil, tilt and the display scale.
    if (dead >= 0 || !fighting) return { x: DRAGON_X, y: DRAGON_Y };
    return { x: (jawMatrix.e - root.e) / root.a, y: (jawMatrix.f - root.f) / root.d };
  };
}
