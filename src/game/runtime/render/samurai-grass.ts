import { gatewayClearings } from "../../../../shared/map-gateways";
import { mapRandom } from "../../../../shared/procedural-map-core";
import { SAMURAI_GARDEN_MAP_ID } from "../../../../shared/rules";
import { WORLD } from "../../constants";
import type { WorldPath } from "../../world";
import { bossForMap } from "../boss/boss-registry";

const WIDTH = 128, HEIGHT = 64, SCALE = 1.5;
const STRIDE_X = 86, STRIDE_Y = 44;
const POSES = 16, VARIANTS = 4, COLUMNS = 8;
const CELL_W = WIDTH * SCALE, CELL_H = HEIGHT * SCALE;

/** Bake the same roots for each bend. A passing gust exposes the light side of the leaves. */
function grassSheet() {
  const sheet = document.createElement("canvas");
  sheet.width = COLUMNS * CELL_W;
  sheet.height = VARIANTS * POSES / COLUMNS * CELL_H;
  const pen = sheet.getContext("2d");
  if (!pen) return null;
  for (let frame = 0; frame < VARIANTS * POSES; frame++) {
    const rand = mapRandom(710 + Math.floor(frame / POSES));
    const bend = (frame % POSES) / (POSES - 1);
    const lean = 1.35 * bend - .45;
    pen.setTransform(SCALE, 0, 0, SCALE, frame % COLUMNS * CELL_W, Math.floor(frame / COLUMNS) * CELL_H);
    pen.save();
    pen.translate(WIDTH / 2, HEIGHT / 2);
    pen.scale(1, .48);
    const wash = pen.createRadialGradient(0, 0, 0, 0, 0, 60);
    wash.addColorStop(0, `rgba(${53 + 120 * bend},${127 + 90 * bend},${63 + 32 * bend},.29)`);
    wash.addColorStop(1, "#579d4400");
    pen.fillStyle = wash;
    pen.fillRect(-60, -60, 120, 120);
    pen.restore();
    for (let clump = 0; clump < 18; clump++) {
      const y = 19 + rand() * 38;
      const x = 62 + (rand() - .5) * 87 * Math.sqrt(1 - ((y - 38) / 23) ** 2);
      const height = 7 + rand() * 8;
      const wind = lean + (rand() - .5) * .28;
      for (let i = -1; i <= 1; i++) {
        const root = x + i * 2;
        const length = height * (i ? .55 + rand() * .3 : 1);
        const tip = root + length * (wind + i * .45);
        const top = y - length * (1 - .33 * wind * wind);
        pen.fillStyle = i < 0 ? "#266e3e87" : i === 0 ? "#409346bf" : "#cde870";
        pen.globalAlpha = i === 1 ? .26 + .59 * bend * bend : .76;
        pen.beginPath();
        pen.moveTo(root - 1.4, y);
        pen.quadraticCurveTo(root - 1.5, y - length * .57, tip, top);
        pen.quadraticCurveTo(root + 1.8, y - length * .41, root + 1.4, y);
        pen.fill();
      }
    }
    pen.globalAlpha = 1;
  }
  return sheet;
}

/** One shared texture and one sprite per visible patch on all three renderers. */
export function createSamuraiGrass(paths: readonly WorldPath[]) {
  const sheet = grassSheet();
  if (!sheet) return () => {};
  const gates = gatewayClearings(SAMURAI_GARDEN_MAP_ID);
  const arena = bossForMap(SAMURAI_GARDEN_MAP_ID)!.spawn;
  const columns = Math.ceil(WORLD.w / STRIDE_X), rows = Math.ceil(WORLD.h / STRIDE_Y);
  function patch(index: number) {
    const rand = mapRandom(index + 6107);
    const x = (index % columns + .16 + rand() * .68) * STRIDE_X;
    const y = (Math.floor(index / columns) + .16 + rand() * .68) * STRIDE_Y;
    // Fade and narrow the grass at the verge, without painting over a turn or portal.
    let size = .86 + rand() * .24;
    for (const path of paths) {
      const dx = Math.max(path.x - x, x - path.x - path.w);
      const dy = Math.max(path.y - y, y - path.y - path.h);
      size = Math.min(size, Math.max(dx / (WIDTH / 2), dy / (HEIGHT / 2)));
    }
    if (size < .44 || Math.hypot(x - arena.x, y - arena.y) < 235 ||
        gates.some(gate => Math.hypot(x - gate.x, y - gate.y) < 148)) return null;
    const w = WIDTH * size, h = HEIGHT * size;
    return {
      x: x - w / 2, y: y - h / 2, w, h, opacity: Math.min(size, 1) * (.7 + rand() * .3),
      variant: Math.floor(rand() * VARIANTS) * POSES, density: rand(),
      wave: x * .011 + y * .004 + .84 * Math.sin(y * .016 + x * .003),
      ripple: x * .023 - y * .018 + rand() * .65,
    };
  }
  const patches = new Array<ReturnType<typeof patch> | undefined>(rows * columns);
  return (ctx: CanvasRenderingContext2D, camera: { x: number; y: number },
    view: { width: number; height: number }, time: number) => {
    const left = Math.max(0, Math.floor((camera.x - WIDTH) / STRIDE_X));
    const top = Math.max(0, Math.floor((camera.y - HEIGHT) / STRIDE_Y));
    const right = Math.min(columns, Math.ceil((camera.x + view.width + WIDTH) / STRIDE_X));
    const bottom = Math.min(rows, Math.ceil((camera.y + view.height + HEIGHT) / STRIDE_Y));
    // Thin out at wide zoom, fading individual patches instead of switching the whole field.
    const density = 480 * STRIDE_X * STRIDE_Y / (view.width * view.height);
    ctx.save();
    const alpha = ctx.globalAlpha;
    ctx.imageSmoothingEnabled = true;
    for (let row = top; row < bottom; row++) for (let col = left; col < right; col++) {
      const index = row * columns + col;
      const p = patches[index] === undefined ? (patches[index] = patch(index)) : patches[index];
      if (!p || p.density >= density || p.x + p.w <= camera.x || p.y + p.h <= camera.y ||
          p.x >= camera.x + view.width || p.y >= camera.y + view.height) continue;
      const gust = .5 + .36 * Math.sin(p.wave - time * 1.68) + .14 * Math.sin(p.ripple - time * 3.1);
      const frame = p.variant + Math.round(gust * (POSES - 1));
      ctx.globalAlpha = alpha * p.opacity * Math.min(1, (density - p.density) * 9);
      ctx.drawImage(sheet, frame % COLUMNS * CELL_W, Math.floor(frame / COLUMNS) * CELL_H, CELL_W, CELL_H,
        p.x - camera.x, p.y - camera.y, p.w, p.h);
    }
    ctx.restore();
  };
}
