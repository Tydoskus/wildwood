import { GUILD_CROSSING_TILE_H as h, GUILD_CROSSING_TILE_W as w } from "../../../../shared/guild-crossing";
import { CROSSING_GLASS_COLORS, CROSSING_VICTORY_COLORS } from "./guild-crossing-scene";

const STONE_INK = "#13182a";
const GLASS_DEPTH = 15;
const PAD = 4;
const SCALE = 2;
const CELL_W = w + PAD * 2;
const CELL_H = h + GLASS_DEPTH + PAD * 2;
const COLS = 3;
const SURFACES = ["idle", "next", "step", "safe", "flash"] as const;
type Surface = typeof SURFACES[number];
const PULSE = SURFACES.length;
const REFLECTIONS = 6;
const FIRST_REFLECTION = PULSE + 1;

/** Deterministic pseudo-random float in `[0, 1)` for subtle per-slab crystal reflections and shard drift. */
export function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function paintSurface(ctx: CanvasRenderingContext2D, surface: Surface) {
  const x = PAD, y = PAD;
  const isFlashSafe = surface === "flash";
  const isSafe = surface === "safe" || isFlashSafe;
  const isStepping = surface === "step";
  const isFrontier = surface === "next" || isStepping;
  // Thick 2.5D beveled crystal underside hanging in deep space
  const frontTop = y + h - 4;
  const frontGrad = ctx.createLinearGradient(x, frontTop, x, frontTop + GLASS_DEPTH);
  if (isSafe) {
    frontGrad.addColorStop(0, isFlashSafe ? "rgba(140, 255, 192, 0.90)" : "rgba(46, 186, 114, 0.84)");
    frontGrad.addColorStop(1, "rgba(16, 86, 56, 0.95)");
  } else if (isStepping) {
    frontGrad.addColorStop(0, "rgba(255, 220, 102, 0.88)");
    frontGrad.addColorStop(1, "rgba(148, 92, 24, 0.95)");
  } else if (isFrontier) {
    frontGrad.addColorStop(0, "rgba(124, 232, 248, 0.66)");
    frontGrad.addColorStop(1, "rgba(38, 106, 152, 0.92)");
  } else {
    frontGrad.addColorStop(0, "rgba(120, 174, 224, 0.50)");
    frontGrad.addColorStop(1, "rgba(36, 58, 98, 0.84)");
  }
  ctx.fillStyle = frontGrad;
  ctx.beginPath();
  ctx.roundRect(x, frontTop, w, GLASS_DEPTH + 4, [0, 0, 11, 11]);
  ctx.fill();
  ctx.strokeStyle = STONE_INK;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Main translucent crystal top surface (stars & nebula softly shine right through!)
  const topGrad = ctx.createLinearGradient(x, y, x + w * 0.65, y + h);
  if (isSafe) {
    topGrad.addColorStop(0, isFlashSafe ? "rgba(176, 255, 208, 0.80)" : "rgba(88, 238, 156, 0.52)");
    topGrad.addColorStop(1, isFlashSafe ? "rgba(92, 238, 148, 0.64)" : "rgba(32, 168, 98, 0.36)");
  } else if (isStepping) {
    topGrad.addColorStop(0, "rgba(255, 238, 154, 0.60)");
    topGrad.addColorStop(1, "rgba(255, 180, 68, 0.36)");
  } else if (isFrontier) {
    topGrad.addColorStop(0, "rgba(182, 248, 255, 0.38)");
    topGrad.addColorStop(1, "rgba(94, 202, 238, 0.24)");
  } else {
    topGrad.addColorStop(0, "rgba(168, 214, 252, 0.26)");
    topGrad.addColorStop(1, "rgba(92, 140, 196, 0.15)");
  }
  ctx.fillStyle = topGrad;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill();

  // Luminous inner crystal bevel + clean chunky cel-shaded dark ink border
  ctx.strokeStyle = isSafe
    ? (isFlashSafe ? "#d4ffe4" : "rgba(148, 255, 194, 0.88)")
    : isStepping
      ? "#ffe57f"
      : isFrontier
        ? "rgba(182, 252, 255, 0.70)"
        : "rgba(186, 224, 255, 0.42)";
  ctx.lineWidth = isFrontier || isSafe ? 3 : 2;
  ctx.beginPath(); ctx.roundRect(x + 2, y + 2, w - 4, h - 4, 8); ctx.stroke();

  ctx.strokeStyle = STONE_INK;
  ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.stroke();
}

/** A transparent second pass lets the active pair pulse continuously without new gradient textures. */
function paintPulse(ctx: CanvasRenderingContext2D) {
  const top = ctx.createLinearGradient(PAD, PAD, PAD + w * .65, PAD + h);
  top.addColorStop(0, "rgba(182, 248, 255, .22)");
  top.addColorStop(1, "rgba(94, 202, 238, .13)");
  ctx.fillStyle = top;
  ctx.beginPath();
  ctx.roundRect(PAD + 2, PAD + 2, w - 4, h - 4, 8);
  ctx.fill();
  ctx.strokeStyle = "rgba(182, 252, 255, .92)";
  ctx.lineWidth = 3;
  ctx.stroke();
}

function paintReflection(ctx: CanvasRenderingContext2D, seed: number) {
  const x = PAD, y = PAD, frontTop = y + h - 4;
  // Vertical crystal refraction highlights along the 3D glass edge
  ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
  ctx.fillRect(x + 18 + Math.round(hash01(seed) * 16), frontTop + 3, 14, GLASS_DEPTH - 3);
  ctx.fillRect(x + w - 44 + Math.round(hash01(seed + 5) * 12), frontTop + 3, 8, GLASS_DEPTH - 3);

  // Clip the reflections to the inside of the bevel.
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 8); ctx.clip();
  const shift = (hash01(seed + 9) - 0.5) * 28;
  ctx.fillStyle = "rgba(255, 255, 255, 0.23)";
  ctx.beginPath();
  ctx.moveTo(x - 14 + shift, y + h * 0.72);
  ctx.lineTo(x + w * 0.44 + shift, y - 10);
  ctx.lineTo(x + w * 0.60 + shift, y - 10);
  ctx.lineTo(x + w * 0.02 + shift, y + h + 10);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(255, 255, 255, 0.10)";
  ctx.beginPath();
  ctx.moveTo(x + w * 0.67 + shift, y - 10);
  ctx.lineTo(x + w * 0.75 + shift, y - 10);
  ctx.lineTo(x + w * 0.18 + shift, y + h + 10);
  ctx.lineTo(x + w * 0.10 + shift, y + h + 10);
  ctx.closePath();
  ctx.fill();

  // A second small scratch distinguishes each reflection.
  ctx.strokeStyle = "rgba(225, 245, 255, 0.22)";
  ctx.lineWidth = 1.5;
  const sx1 = x + 18 + hash01(seed + 11) * (w - 50);
  const sy1 = y + 16 + hash01(seed + 12) * (h - 36);
  ctx.beginPath();
  ctx.moveTo(sx1, sy1);
  ctx.lineTo(sx1 + 16, sy1 + (hash01(seed + 13) > 0.5 ? 7 : -7));
  ctx.stroke();
  ctx.restore();
}

function paintLayer(ctx: CanvasRenderingContext2D, index: number) {
  if (index < PULSE) paintSurface(ctx, SURFACES[index]);
  else if (index === PULSE) paintPulse(ctx);
  else paintReflection(ctx, (index - FIRST_REFLECTION) * 19 + 3);
}

// One fixed sheet for every guild, position and zoom. Transparent padding
// keeps adjacent cells separate when the camera moves fractionally.
let glass: HTMLCanvasElement | undefined;
function glassSheet() {
  if (glass || typeof document === "undefined") return glass;
  const canvas = document.createElement("canvas");
  canvas.width = CELL_W * SCALE * COLS;
  canvas.height = CELL_H * SCALE * Math.ceil((FIRST_REFLECTION + REFLECTIONS) / COLS);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(SCALE, SCALE);
  for (let i = 0; i < FIRST_REFLECTION + REFLECTIONS; i++) {
    ctx.save();
    ctx.translate(i % COLS * CELL_W, Math.floor(i / COLS) * CELL_H);
    paintLayer(ctx, i);
    ctx.restore();
  }
  glass = canvas;
  return canvas;
}

export function drawGlassPane(ctx: CanvasRenderingContext2D, x: number, y: number, seed: number, surface: Surface, pulse: number) {
  const sheet = glassSheet();
  const alpha = ctx.globalAlpha;
  const variant = Math.floor(hash01(seed) * REFLECTIONS);
  function layer(index: number) {
    const col = index % COLS, row = Math.floor(index / COLS);
    if (sheet) {
      ctx.drawImage(sheet, col * CELL_W * SCALE, row * CELL_H * SCALE, CELL_W * SCALE, CELL_H * SCALE,
        x - PAD, y - PAD, CELL_W, CELL_H);
    } else {
      ctx.save();
      ctx.translate(x - PAD, y - PAD);
      paintLayer(ctx, index);
      ctx.restore();
    }
  }
  ctx.imageSmoothingEnabled = true;
  layer(SURFACES.indexOf(surface));
  if (surface === "next") {
    ctx.globalAlpha = alpha * pulse;
    layer(PULSE);
  }
  ctx.globalAlpha = surface === "idle" ? alpha * .6 : alpha;
  layer(FIRST_REFLECTION + variant);
  ctx.globalAlpha = alpha;
}

const DRIFT = "rgba(176, 232, 255, 0.36)";
const SHARD_COLORS: readonly string[] = [DRIFT, ...CROSSING_GLASS_COLORS, ...CROSSING_VICTORY_COLORS];
const SHARD_RADII = [6, 10, 15];
const SHARD_CELL = 40;
let shards: HTMLCanvasElement | undefined;

function paintShard(ctx: CanvasRenderingContext2D, size: number, color: string) {
  const drift = color === DRIFT;
  ctx.fillStyle = color;
  ctx.strokeStyle = STONE_INK;
  ctx.lineWidth = drift ? 1.8 : 2;
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * .72, size * (drift ? .4 : .35));
  ctx.lineTo(-size * (drift ? .56 : .58), size * (drift ? .7 : .82));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/** One texture for the whole burst. Three sizes keep the ink width similar as fragments scale. */
function shardSheet() {
  if (shards || typeof document === "undefined") return shards;
  const canvas = document.createElement("canvas");
  canvas.width = SHARD_COLORS.length * SHARD_CELL * SCALE;
  canvas.height = SHARD_RADII.length * SHARD_CELL * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  SHARD_COLORS.forEach((color, col) => SHARD_RADII.forEach((size, row) => {
    ctx.setTransform(SCALE, 0, 0, SCALE, (col + .5) * SHARD_CELL * SCALE, (row + .5) * SHARD_CELL * SCALE);
    paintShard(ctx, size, color);
  }));
  shards = canvas;
  return canvas;
}

export function drawGlassShard(ctx: CanvasRenderingContext2D, size: number, color = DRIFT) {
  const col = SHARD_COLORS.indexOf(color);
  const sheet = shardSheet();
  if (!sheet || col < 0) return paintShard(ctx, size, color);
  const row = size < 8 ? 0 : size < 12.5 ? 1 : 2;
  const dest = SHARD_CELL * size / SHARD_RADII[row];
  const cell = SHARD_CELL * SCALE;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(sheet, col * cell, row * cell, cell, cell, -dest / 2, -dest / 2, dest, dest);
}
