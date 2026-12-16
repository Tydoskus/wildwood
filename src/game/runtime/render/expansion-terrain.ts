import type { WorldPath } from "../../world";
import type { FrontierMapId } from "../../frontier-layouts";
import { FRONTIER_THEMES } from "../../frontier-themes";
import { paintFrontierTile } from "./frontier-terrain";

export type ExpansionTerrainStyleId = StoneStyle | FrontierMapId;
const isFrontier = (style: ExpansionTerrainStyleId): style is FrontierMapId => style in FRONTIER_THEMES;

/** Portal previews and cached ground use the same set of authored terrain styles. */
export function isExpansionTerrainStyle(mapId: string): mapId is ExpansionTerrainStyleId {
  return Object.prototype.hasOwnProperty.call(PALETTES, mapId)
    || Object.prototype.hasOwnProperty.call(FRONTIER_THEMES, mapId);
}

type StoneStyle =
  | "ember_foundry"
  | "crimson_keep"
  | "sunken_reef"
  | "storm_peak"
  | "starfall_sanctum";

export type ExpansionTerrainCampRing = {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
};

export type ExpansionTerrainConfig = {
  readonly style: ExpansionTerrainStyleId;
  readonly boss: { readonly x: number; readonly y: number };
  readonly courtyard: { readonly x: number; readonly y: number };
  readonly camps: readonly ExpansionTerrainCampRing[];
};

type TileContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

type BiomePalette = {
  base: string;
  patchDark: string;
  patchLight: string;
  patchAccent: string;
  pebbleA: string;
  pebbleB: string;
  vein: string;
  verge: string;
  roadBed: string;
  curb: string;
  stones: readonly [string, string, string, string];
  stoneHi: string;
  stoneShade: string;
  mortar: string;
  accent: string;
  accentSoft: string;
  accentBright: string;
  plazaCenter: string;
  campTint: string;
  stoneW: number;
  stoneH: number;
  veinStyle: "cracks" | "ribs" | "ripples" | "arcs" | "constellations";
};

const TAU = Math.PI * 2;

const PALETTES: Readonly<Record<StoneStyle, BiomePalette>> = {
  ember_foundry: {
    base: "#262226",
    patchDark: "#1c181d",
    patchLight: "#332c30",
    patchAccent: "#472920",
    pebbleA: "#3c353a",
    pebbleB: "#1a161a",
    vein: "rgba(255, 118, 42, 0.24)",
    verge: "rgba(14, 11, 14, 0.45)",
    roadBed: "#201c22",
    curb: "#50464b",
    stones: ["#3f383d", "#484044", "#373137", "#4f4445"],
    stoneHi: "rgba(255, 210, 170, 0.12)",
    stoneShade: "rgba(10, 8, 12, 0.36)",
    mortar: "#181418",
    accent: "#ff7e38",
    accentSoft: "rgba(255, 116, 40, 0.16)",
    accentBright: "#ffc56e",
    plazaCenter: "#2f282d",
    campTint: "rgba(255, 124, 52, 0.08)",
    stoneW: 68,
    stoneH: 48,
    veinStyle: "cracks",
  },
  crimson_keep: {
    base: "#281b25",
    patchDark: "#1d121b",
    patchLight: "#362432",
    patchAccent: "#481c2b",
    pebbleA: "#46313f",
    pebbleB: "#1a0f17",
    vein: "rgba(196, 44, 72, 0.22)",
    verge: "rgba(16, 8, 14, 0.48)",
    roadBed: "#221620",
    curb: "#5d4252",
    stones: ["#4a3846", "#533f4d", "#41313e", "#5b424d"],
    stoneHi: "rgba(255, 205, 220, 0.11)",
    stoneShade: "rgba(14, 6, 12, 0.38)",
    mortar: "#190e16",
    accent: "#d93b5c",
    accentSoft: "rgba(217, 59, 92, 0.17)",
    accentBright: "#ff88a0",
    plazaCenter: "#33222e",
    campTint: "rgba(217, 59, 92, 0.08)",
    stoneW: 60,
    stoneH: 44,
    veinStyle: "ribs",
  },
  sunken_reef: {
    base: "#173742",
    patchDark: "#102832",
    patchLight: "#214b57",
    patchAccent: "#18555c",
    pebbleA: "#2f6470",
    pebbleB: "#0f242c",
    vein: "rgba(88, 240, 224, 0.20)",
    verge: "rgba(7, 24, 32, 0.42)",
    roadBed: "#193a44",
    curb: "#5e8788",
    stones: ["#4e7578", "#578082", "#456a6f", "#618684"],
    stoneHi: "rgba(210, 255, 250, 0.14)",
    stoneShade: "rgba(8, 26, 34, 0.32)",
    mortar: "#143039",
    accent: "#4be8d8",
    accentSoft: "rgba(75, 232, 216, 0.15)",
    accentBright: "#b8fff6",
    plazaCenter: "#224a56",
    campTint: "rgba(75, 232, 216, 0.08)",
    stoneW: 64,
    stoneH: 46,
    veinStyle: "ripples",
  },
  storm_peak: {
    base: "#242c3b",
    patchDark: "#19202d",
    patchLight: "#313d50",
    patchAccent: "#2c3658",
    pebbleA: "#455269",
    pebbleB: "#171d29",
    vein: "rgba(128, 178, 255, 0.22)",
    verge: "rgba(10, 14, 24, 0.45)",
    roadBed: "#1f2736",
    curb: "#64728a",
    stones: ["#4a556a", "#525f75", "#414c60", "#5b677d"],
    stoneHi: "rgba(215, 235, 255, 0.14)",
    stoneShade: "rgba(10, 14, 24, 0.36)",
    mortar: "#171e2b",
    accent: "#7eb8ff",
    accentSoft: "rgba(126, 184, 255, 0.16)",
    accentBright: "#cfe6ff",
    plazaCenter: "#2d384b",
    campTint: "rgba(126, 184, 255, 0.08)",
    stoneW: 66,
    stoneH: 46,
    veinStyle: "arcs",
  },
  starfall_sanctum: {
    base: "#1a1930",
    patchDark: "#111022",
    patchLight: "#262445",
    patchAccent: "#302454",
    pebbleA: "#3c3966",
    pebbleB: "#121022",
    vein: "rgba(229, 193, 108, 0.20)",
    verge: "rgba(9, 8, 20, 0.50)",
    roadBed: "#1c1b35",
    curb: "#8c7648",
    stones: ["#333254", "#3b395f", "#2c2b4a", "#433e68"],
    stoneHi: "rgba(255, 232, 168, 0.14)",
    stoneShade: "rgba(8, 7, 18, 0.42)",
    mortar: "#141328",
    accent: "#e8c46a",
    accentSoft: "rgba(164, 134, 255, 0.17)",
    accentBright: "#fff0ba",
    plazaCenter: "#272546",
    campTint: "rgba(166, 138, 255, 0.08)",
    stoneW: 64,
    stoneH: 48,
    veinStyle: "constellations",
  },
};

/** Deterministic integer hash (0..1) keyed purely on world grid coordinates so adjacent tiles join seamlessly. */
function hash2(gx: number, gy: number, salt: number): number {
  let h = (Math.imul(gx | 0, 374761393) + Math.imul(gy | 0, 668265263) + Math.imul(salt | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function paintBiomeGround(
  ctx: TileContext,
  p: BiomePalette,
  originX: number,
  originY: number,
  tileSize: number,
) {
  ctx.fillStyle = p.base;
  ctx.fillRect(0, 0, tileSize, tileSize);

  // Layer 1: Large organic multi-tone ground patches (280px world grid, queried with 1-cell margin for seamless boundaries)
  const cell = 280;
  const minGX = Math.floor((originX - cell) / cell);
  const maxGX = Math.floor((originX + tileSize + cell) / cell);
  const minGY = Math.floor((originY - cell) / cell);
  const maxGY = Math.floor((originY + tileSize + cell) / cell);

  for (let gy = minGY; gy <= maxGY; gy++) {
    for (let gx = minGX; gx <= maxGX; gx++) {
      const r0 = hash2(gx, gy, 11);
      if (r0 < 0.22) continue;
      const cx = gx * cell + hash2(gx, gy, 13) * cell - originX;
      const cy = gy * cell + hash2(gx, gy, 17) * cell - originY;
      const rx = 110 + hash2(gx, gy, 19) * 140;
      const ry = 76 + hash2(gx, gy, 23) * 100;
      const rot = (hash2(gx, gy, 29) - 0.5) * 1.1;
      const tone = r0 < 0.56 ? p.patchDark : r0 < 0.86 ? p.patchLight : p.patchAccent;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
      grad.addColorStop(0, tone);
      grad.addColorStop(0.62, tone);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = r0 >= 0.86 ? 0.42 : 0.55;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  // Layer 2: Biome-specific geological ground markings (cracks, tide ripples, lightning fissures, star-veins)
  const veinCell = 220;
  const vMinX = Math.floor((originX - veinCell) / veinCell);
  const vMaxX = Math.floor((originX + tileSize + veinCell) / veinCell);
  const vMinY = Math.floor((originY - veinCell) / veinCell);
  const vMaxY = Math.floor((originY + tileSize + veinCell) / veinCell);

  ctx.save();
  ctx.strokeStyle = p.vein;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let gy = vMinY; gy <= vMaxY; gy++) {
    for (let gx = vMinX; gx <= vMaxX; gx++) {
      if (hash2(gx, gy, 41) < 0.52) continue;
      const x0 = gx * veinCell + hash2(gx, gy, 43) * veinCell - originX;
      const y0 = gy * veinCell + hash2(gx, gy, 47) * veinCell - originY;
      const ang = hash2(gx, gy, 53) * TAU;
      const len = 42 + hash2(gx, gy, 59) * 58;

      if (p.veinStyle === "ripples") {
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x0, y0, len * 0.65, len * 0.34, ang * 0.3, 0, TAU);
        ctx.stroke();
      } else if (p.veinStyle === "constellations") {
        const x1 = x0 + Math.cos(ang) * len;
        const y1 = y0 + Math.sin(ang) * len;
        const x2 = x1 + Math.cos(ang + 0.85) * (len * 0.65);
        const y2 = y1 + Math.sin(ang + 0.85) * (len * 0.65);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.fillStyle = p.accentBright;
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.arc(x0, y0, 2.4, 0, TAU);
        ctx.arc(x1, y1, 2.0, 0, TAU);
        ctx.arc(x2, y2, 1.8, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        const mx = x0 + Math.cos(ang) * (len * 0.5) + (hash2(gx, gy, 61) - 0.5) * 24;
        const my = y0 + Math.sin(ang) * (len * 0.5) + (hash2(gx, gy, 67) - 0.5) * 24;
        const x1 = x0 + Math.cos(ang) * len;
        const y1 = y0 + Math.sin(ang) * len;
        ctx.lineWidth = p.veinStyle === "arcs" ? 2.2 : 2.5;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(mx, my);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  // Layer 3: Tactile painted surface grain / scattered weathered cobble chips (96px grid)
  const grainCell = 96;
  const gMinX = Math.floor(originX / grainCell);
  const gMaxX = Math.floor((originX + tileSize) / grainCell);
  const gMinY = Math.floor(originY / grainCell);
  const gMaxY = Math.floor((originY + tileSize) / grainCell);

  for (let gy = gMinY; gy <= gMaxY; gy++) {
    for (let gx = gMinX; gx <= gMaxX; gx++) {
      for (let k = 0; k < 3; k++) {
        const px = gx * grainCell + hash2(gx, gy, 101 + k * 7) * grainCell - originX;
        const py = gy * grainCell + hash2(gx, gy, 103 + k * 7) * grainCell - originY;
        const w = 4 + hash2(gx, gy, 107 + k * 7) * 9;
        const h = 2.5 + hash2(gx, gy, 109 + k * 7) * 5;
        ctx.fillStyle = k === 0 ? p.pebbleA : p.pebbleB;
        ctx.globalAlpha = k === 0 ? 0.42 : 0.34;
        ctx.beginPath();
        ctx.ellipse(px, py, w * 0.5, h * 0.5, hash2(gx, gy, 113 + k * 7) * Math.PI, 0, TAU);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
}

function paintCampClearings(
  ctx: TileContext,
  p: BiomePalette,
  camps: readonly ExpansionTerrainCampRing[],
  originX: number,
  originY: number,
  tileSize: number,
) {
  for (const camp of camps) {
    const cx = camp.x - originX;
    const cy = camp.y - originY;
    const r = Math.min(340, camp.radius * 0.48);
    if (cx + r < -20 || cx - r > tileSize + 20 || cy + r < -20 || cy - r > tileSize + 20) continue;
    ctx.save();
    const grad = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
    grad.addColorStop(0, p.campTint);
    grad.addColorStop(0.75, "rgba(0,0,0,0.08)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = p.accentSoft;
    ctx.lineWidth = 3;
    ctx.setLineDash([18, 14]);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.86, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}

function paintFlagstoneRoad(
  ctx: TileContext,
  p: BiomePalette,
  path: WorldPath,
  originX: number,
  originY: number,
  tileSize: number,
) {
  const rx = path.x - originX;
  const ry = path.y - originY;
  const margin = 24;
  if (rx + path.w < -margin || rx > tileSize + margin || ry + path.h < -margin || ry > tileSize + margin) return;

  // Soft outer ground verge shadow
  ctx.save();
  ctx.fillStyle = p.verge;
  ctx.beginPath();
  ctx.roundRect(rx - 14, ry - 14, path.w + 28, path.h + 28, 22);
  ctx.fill();

  // Outer dressed curb border
  ctx.fillStyle = p.curb;
  ctx.beginPath();
  ctx.roundRect(rx - 4, ry - 4, path.w + 8, path.h + 8, 14);
  ctx.fill();

  // Clip inner road bed so individual flagstones stay razor crisp inside curbs
  ctx.beginPath();
  ctx.roundRect(rx + 4, ry + 4, Math.max(0, path.w - 8), Math.max(0, path.h - 8), 10);
  ctx.clip();

  ctx.fillStyle = p.mortar;
  ctx.fillRect(rx, ry, path.w, path.h);

  const sw = p.stoneW;
  const sh = p.stoneH;
  const visLeft = Math.max(path.x, originX - sw);
  const visRight = Math.min(path.x + path.w, originX + tileSize + sw);
  const visTop = Math.max(path.y, originY - sh);
  const visBottom = Math.min(path.y + path.h, originY + tileSize + sh);

  const rowStart = Math.floor(visTop / sh);
  const rowEnd = Math.floor(visBottom / sh);
  for (let row = rowStart; row <= rowEnd; row++) {
    const stagger = (row & 1) ? Math.floor(sw * 0.5) : 0;
    const colStart = Math.floor((visLeft - stagger) / sw);
    const colEnd = Math.floor((visRight - stagger) / sw);
    for (let col = colStart; col <= colEnd; col++) {
      const wx = col * sw + stagger;
      const wy = row * sh;
      const sx = wx - originX + 3;
      const sy = wy - originY + 3;
      const bw = sw - 6;
      const bh = sh - 6;
      const h = hash2(col, row, 211);
      ctx.fillStyle = p.stones[Math.floor(h * p.stones.length) % p.stones.length];
      ctx.beginPath();
      ctx.roundRect(sx, sy, bw, bh, 5);
      ctx.fill();

      // Top-left bevel highlight & bottom-right shadow edge
      ctx.fillStyle = p.stoneHi;
      ctx.fillRect(sx + 3, sy + 2, bw - 6, 3);
      ctx.fillStyle = p.stoneShade;
      ctx.fillRect(sx + 3, sy + bh - 4, bw - 6, 3);

      // Occasional weathered crack or inlaid accent stud
      if (h > 0.84) {
        ctx.strokeStyle = p.mortar;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx + bw * 0.25, sy + 2);
        ctx.lineTo(sx + bw * 0.45, sy + bh * 0.55);
        ctx.lineTo(sx + bw * 0.38, sy + bh - 2);
        ctx.stroke();
      } else if (h < 0.09) {
        ctx.fillStyle = p.accentSoft;
        ctx.beginPath();
        ctx.arc(sx + bw * 0.5, sy + bh * 0.5, 5, 0, TAU);
        ctx.fill();
      }
    }
  }

  // Subtle recessed biome trim inlay along the road interior border
  ctx.strokeStyle = p.accentSoft;
  ctx.lineWidth = 4;
  ctx.strokeRect(rx + 12, ry + 12, Math.max(0, path.w - 24), Math.max(0, path.h - 24));
  ctx.restore();
}

function paintSanctuaryPlaza(
  ctx: TileContext,
  p: BiomePalette,
  centerX: number,
  centerY: number,
  outerRadius: number,
  isBossArena: boolean,
  originX: number,
  originY: number,
  tileSize: number,
) {
  const cx = centerX - originX;
  const cy = centerY - originY;
  const pad = outerRadius + 36;
  if (cx + pad < 0 || cx - pad > tileSize || cy + pad < 0 || cy - pad > tileSize) return;

  ctx.save();
  // Soft outer rim shadow grounding the plaza into terrain
  ctx.fillStyle = p.verge;
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius + 18, 0, TAU);
  ctx.fill();

  // Dressed stone retaining ring
  ctx.fillStyle = p.curb;
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius + 5, 0, TAU);
  ctx.fill();

  // Main paved courtyard disc
  ctx.fillStyle = p.plazaCenter;
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius - 6, 0, TAU);
  ctx.fill();

  // Concentric stone paving rings & radial joints
  const rings = isBossArena ? [0.92, 0.72, 0.46, 0.22] : [0.88, 0.54, 0.26];
  ctx.strokeStyle = p.mortar;
  ctx.lineWidth = 3;
  for (const frac of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius * frac, 0, TAU);
    ctx.stroke();
  }

  const spokes = isBossArena ? 16 : 8;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * TAU;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (outerRadius * rings[rings.length - 1]), cy + Math.sin(a) * (outerRadius * rings[rings.length - 1]));
    ctx.lineTo(cx + Math.cos(a) * (outerRadius - 8), cy + Math.sin(a) * (outerRadius - 8));
    ctx.stroke();
  }

  // Subtle radial highlight across the plaza floor
  const sheen = ctx.createRadialGradient(cx, cy, outerRadius * 0.05, cx, cy, outerRadius * 0.92);
  sheen.addColorStop(0, p.accentSoft);
  sheen.addColorStop(0.55, "rgba(255,255,255,0.03)");
  sheen.addColorStop(1, "rgba(0,0,0,0.22)");
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius - 6, 0, TAU);
  ctx.fill();

  // Glowing carved rune ring & perimeter medallions
  ctx.strokeStyle = p.accent;
  ctx.globalAlpha = isBossArena ? 0.55 : 0.4;
  ctx.lineWidth = isBossArena ? 3.5 : 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius * (isBossArena ? 0.72 : 0.54), 0, TAU);
  ctx.stroke();

  if (isBossArena) {
    // 8 carved cardinal & diagonal plinths around the arena perimeter
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const mx = cx + Math.cos(a) * (outerRadius * 0.84);
      const my = cy + Math.sin(a) * (outerRadius * 0.84);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = p.curb;
      ctx.beginPath();
      ctx.arc(mx, my, 22, 0, TAU);
      ctx.fill();
      ctx.fillStyle = p.accent;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.arc(mx, my, 9, 0, TAU);
      ctx.fill();
    }

    // Inner boss crest geometric star
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = p.accentBright;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const r = i % 2 === 0 ? outerRadius * 0.22 : outerRadius * 0.11;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Paints Town-grade layered biome terrain, hand-fitted flagstone roads, portal courtyard,
 * grounded camp rings, and grand circular Boss Sanctuary directly into a 640×640 static tile
 * (runs in the background static-tile Web Worker — zero per-frame main-thread cost).
 */
export function paintExpansionTerrainTile(
  ctx: TileContext,
  config: ExpansionTerrainConfig,
  paths: readonly WorldPath[],
  tileX: number,
  tileY: number,
  tileSize: number,
) {
  const originX = tileX * tileSize;
  const originY = tileY * tileSize;
  if (isFrontier(config.style)) return paintFrontierTile(ctx, config.style, config, paths, originX, originY, tileSize);
  const palette = PALETTES[config.style];

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  paintBiomeGround(ctx, palette, originX, originY, tileSize);
  paintCampClearings(ctx, palette, config.camps, originX, originY, tileSize);

  for (const path of paths) {
    paintFlagstoneRoad(ctx, palette, path, originX, originY, tileSize);
  }

  paintSanctuaryPlaza(ctx, palette, config.courtyard.x, config.courtyard.y, 280, false, originX, originY, tileSize);
  paintSanctuaryPlaza(ctx, palette, config.boss.x, config.boss.y, 650, true, originX, originY, tileSize);
  ctx.restore();
}
