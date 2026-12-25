import { TOWN_CENTER } from "../../../../shared/town";
import { clamp } from "../../math";

export const LANDING = { x: TOWN_CENTER.x, y: TOWN_CENTER.y + 120 };
export const TOUCHDOWN = 3.65;
export const FLYOVER_SECONDS = 4.9;
const ease = (t: number) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };

/** Two wing beats across the roofs, banking back over the fountain for the descent. */
export function approach(t: number) {
  const pass = clamp(t / 2.42, 0, 1), dive = clamp((t - 2.18) / (TOUCHDOWN - 2.18), 0, 1);
  const bank = ease(pass);
  const impact = t - TOUCHDOWN;
  return {
    x: -680 + pass * 1490, y: -400 + pass * 940 - Math.sin(pass * Math.PI) * 84,
    angle: Math.PI / 2 + Math.atan2(940 - Math.PI * 84 * Math.cos(pass * Math.PI), 1490), shadow: ease(pass * 7) * (1 - ease((pass - .76) / .24)),
    span: 1.6 + bank * .58, flap: Math.sin(t * 6.35 + .7),
    dive, altitude: 545 * (1 - dive ** 1.65), impact,
    brace: dive * Math.sin(dive * Math.PI) * .68 - (impact > 0 ? .18 * Math.sin(Math.PI * clamp(impact * 3, 0, 1)) : 0),
  };
}

type Paint = CanvasRenderingContext2D;
function mask(w: number, h: number, trace: (g: Paint) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#07101c";
  ctx.beginPath();
  trace(ctx);
  ctx.closePath();
  ctx.fill();
  return canvas;
}

/** Two small opaque profiles share the same moving shoulder. The hooked
 * leading edge and scalloped membrane fold as the shadow crosses the snow. */
export function createFlyover() {
  const body = mask(160, 316, g => {
    g.moveTo(80, 9);
    g.lineTo(91, 14);
    g.lineTo(93, 29);
    g.lineTo(104, 13);
    g.lineTo(98, 40);
    g.lineTo(91, 50);
    g.quadraticCurveTo(92, 66, 106, 79);
    g.lineTo(126, 65);
    g.lineTo(132, 45);
    g.lineTo(136, 62);
    g.lineTo(145, 55);
    g.lineTo(139, 74);
    g.lineTo(115, 98);
    g.lineTo(108, 124);
    g.quadraticCurveTo(104, 153, 96, 164);
    g.lineTo(118, 181);
    g.lineTo(127, 177);
    g.lineTo(121, 195);
    g.lineTo(105, 198);
    g.lineTo(112, 190);
    g.lineTo(90, 181);
    g.quadraticCurveTo(83, 213, 60, 240);
    g.quadraticCurveTo(30, 276, 83, 311);
    g.quadraticCurveTo(8, 279, 45, 230);
    g.quadraticCurveTo(69, 196, 69, 181);
    g.lineTo(47, 192);
    g.lineTo(53, 200);
    g.lineTo(37, 196);
    g.lineTo(30, 178);
    g.lineTo(42, 183);
    g.lineTo(64, 164);
    g.quadraticCurveTo(50, 140, 51, 104);
    g.lineTo(24, 78);
    g.lineTo(18, 57);
    g.lineTo(27, 63);
    g.lineTo(32, 46);
    g.lineTo(34, 67);
    g.lineTo(55, 79);
    g.quadraticCurveTo(67, 64, 69, 49);
    g.lineTo(61, 41);
    g.lineTo(54, 15);
    g.lineTo(68, 29);
    g.lineTo(69, 15);
  });
  const wing = mask(190, 215, g => {
    g.moveTo(0, 84);
    g.quadraticCurveTo(28, 64, 61, 24);
    g.lineTo(54, 9);
    g.lineTo(76, 18);
    g.quadraticCurveTo(123, 21, 180, 62);
    g.lineTo(151, 57);
    g.quadraticCurveTo(153, 81, 188, 134);
    g.quadraticCurveTo(152, 106, 142, 111);
    g.quadraticCurveTo(131, 128, 143, 166);
    g.quadraticCurveTo(119, 135, 94, 138);
    g.quadraticCurveTo(84, 151, 92, 185);
    g.quadraticCurveTo(69, 154, 47, 155);
    g.quadraticCurveTo(28, 154, 25, 183);
    g.quadraticCurveTo(17, 150, 0, 121);
  });
  return (ctx: Paint, time: number) => {
    const p = approach(time);
    if (p.shadow <= 0) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.scale(p.span, p.span);
    ctx.globalAlpha *= .40 * p.shadow;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.translate(26, -108);
      ctx.rotate(.09 * p.flap);
      ctx.scale(.84 + .16 * p.flap, .84 + .05 * p.flap);
      ctx.drawImage(wing, 0, 0);
      ctx.restore();
    }
    ctx.drawImage(body, -80, -124);
    ctx.restore();
  };
}
