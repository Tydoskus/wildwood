import type { FrontierMapId } from "../../frontier-layouts";
import { FRONTIER_THEMES } from "../../frontier-themes";
import type { WorldPath } from "../../world";
import { valleyLandmarks, wingedSun } from "./pyramid-valley";
import type { ExpansionTerrainConfig } from "./expansion-terrain";

type Brush = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const TAU = 2 * Math.PI;

function oval(ctx: Brush, color: string, x: number, y: number, w: number, h: number, angle = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, w, h, angle, 0, TAU);
  ctx.fill();
}

function polygon(ctx: Brush, sides: number, r: number, rotation = 0) {
  ctx.beginPath();
  ctx.moveTo(Math.cos(rotation) * r, Math.sin(rotation) * r);
  for (let i = 1; i < sides; i++) {
    const a = rotation + i * TAU / sides;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
}

// World cells overlap tile boundaries. The same cell paints identically on either side.
function groundCell(ctx: Brush, id: FrontierMapId, col: number, row: number, left: number, top: number, size: number) {
  let seed = Math.imul(col, 73856093) ^ Math.imul(row, 19349663);
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const cx = col * 240 + 60 + 120 * random(), cy = row * 240 + 60 + 120 * random();
  // Skip cells whose jitter moved the entire detail outside this tile.
  if (cx < left - 181 || cx > left + size + 181 || cy < top - 181 || cy > top + size + 181) return;
  const density = random();
  ctx.save();
  ctx.translate(cx, cy);
  switch (id) {
    case "pyramid_valley": {
      // Wind ripples meander across the sand, with an occasional buried block.
      ctx.rotate((random() - .5) * .6 - .18);
      if (density > .26) {
        const length = 48 + 80 * random();
        for (let i = 0; i < 3; i++) {
          const y = i * 16;
          ctx.strokeStyle = i === 0 ? "#edb96488" : "#89482955";
          ctx.lineWidth = i === 0 ? 5 : 3;
          ctx.beginPath();
          ctx.moveTo(-length + i * 22, y + 19);
          ctx.quadraticCurveTo(10, y - 22, length - i * 12, y + 8);
          ctx.stroke();
        }
      } else {
        const w = 24 + 38 * random();
        ctx.fillStyle = "#93532e";
        ctx.fillRect(-w / 2, -12, w, 28);
        ctx.fillStyle = "#ce9152";
        ctx.fillRect(-w / 2, -16, w, 21);
        ctx.fillStyle = "#ebbb75";
        ctx.fillRect(-w / 2, -16, w, 4);
      }
      ctx.fillStyle = "#81432380";
      for (let i = 0; i < 5; i++) ctx.fillRect(random() * 202 - 101, random() * 148 - 74, 3 + random() * 7, 4);
      break;
    }
    case "copper_canyon": {
      // Exposed strata with an offset lip on each successive ledge.
      ctx.rotate((random() - .5) * .7);
      ctx.scale(1, .58);
      if (density < .44) {
        for (let i = 0; i < 4; i++) oval(ctx, "#674030", 60 * random(), random() * 54, 8 + 16 * random(), 6);
        break;
      }
      const sides = 6 + Math.floor(3 * random());
      for (const color of ["#342023", "#68372a", "#8c5036", "#603229", "#75402e"]) {
        ctx.translate(0, -9);
        polygon(ctx, sides, 80 + random() * 20, .28);
        ctx.fillStyle = color;
        ctx.fill();
      }
      for (let i = 0; i < 5; i++) oval(ctx, "#ba7043", random() * 110 - 55, random() * 80 - 40, 3 + random() * 6, 3);
      break;
    }
    case "mirror_glacier": {
      ctx.rotate(random() * TAU);
      const r = 82 + random() * 72;
      polygon(ctx, 6, r);
      ctx.fillStyle = random() < .5 ? "#325875" : "#30526d";
      ctx.fill();
      ctx.strokeStyle = "#5987a0";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.clip();
      ctx.fillStyle = "#c6fcff13";
      ctx.fillRect(-62, -r, 38, r * 2);
      ctx.fillRect(-16, -r, 8, r * 2);
      ctx.strokeStyle = "#9ddce285";
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.lineTo(62, -19);
      ctx.lineTo(22, 14);
      ctx.lineTo(-19, 12);
      ctx.moveTo(62, -19);
      ctx.lineTo(38, -55);
      ctx.stroke();
      break;
    }
    case "lantern_grove": {
      ctx.rotate((random() - .5) * .64);
      oval(ctx, "#452a40", 0, 0, 115, 65, -.4);
      for (let i = 0; i < 4 + Math.floor(density * 13); i++) {
        const x = random() * 260 - 130;
        oval(ctx, i % 3 ? "#a5556688" : "#ee9b9caa", x, random() * 90 - 45 - x * .4, 6, 3, random() * Math.PI);
      }
      break;
    }
    case "eclipse_vault": {
      ctx.strokeStyle = "#403157";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 90 + random() * 90, 0, TAU);
      ctx.stroke();
      oval(ctx, "#332451", 0, 0, 37, 37);
      oval(ctx, "#1e1931", 10, -6, 35, 35);
      for (let i = 0; i < 12; i++) {
        const x = random() * 280 - 140, y = random() * 280 - 140;
        ctx.fillStyle = i === 0 ? "#ac88ce" : "#654f88";
        ctx.fillRect(x - 1, y - 4, 2, 8);
        ctx.fillRect(x - 4, y - 1, 8, 2);
      }
    }
  }
  ctx.restore();
}

function lantern(ctx: Brush, x: number, y: number) {
  oval(ctx, "#ff865620", x, y, 42, 42);
  ctx.fillStyle = "#271625";
  ctx.fillRect(x - 4, y, 8, 34);
  ctx.fillRect(x - 14, y + 30, 28, 6);
  oval(ctx, "#c54545", x, y, 15, 20);
  oval(ctx, "#ffbd70", x, y, 9, 17);
  ctx.fillStyle = "#512835";
  ctx.fillRect(x - 13, y - 21, 26, 5);
  ctx.fillRect(x - 13, y + 16, 26, 5);
}

// Every perpendicular pair in a route overlaps by one road-width square.
// A branch can meet two end-to-end segments, so combine their exits.
type Junction = { x: number; y: number; width: number; west: boolean; east: boolean; north: boolean; south: boolean };
function junctions(paths: readonly WorldPath[]) {
  const result: Junction[] = [];
  for (const h of paths) {
    if (h.w <= h.h) continue;
    for (const v of paths) {
      if (v.h <= v.w || v.w !== h.h || v.x < h.x || v.x + v.w > h.x + h.w ||
          h.y < v.y || h.y + h.h > v.y + v.h) continue;
      const x = v.x, y = h.y, width = v.w;
      let joint = result.find(j => j.x === x && j.y === y);
      if (!joint) {
        joint = { x, y, width, west: false, east: false, north: false, south: false };
        result.push(joint);
      }
      joint.west ||= h.x < x;
      joint.east ||= h.x + h.w > x + width;
      joint.north ||= v.y < y;
      joint.south ||= v.y + v.h > y + width;
    }
  }
  return result;
}

const railInset = 44;
function rails(ctx: Brush, length: number, width: number) {
  for (const y of [railInset, width - railInset]) {
    ctx.fillStyle = "#38252a";
    ctx.fillRect(0, y - 7, length, 14);
    ctx.fillStyle = "#d0a586";
    ctx.fillRect(0, y - 3, length, 6);
  }
}

function railJunction(ctx: Brush, j: Junction) {
  // Local origin is the inside corner. Flip the turn to meet the two open edges.
  const w = j.width;
  ctx.translate(j.west ? 0 : w, j.north ? 0 : w);
  ctx.scale(j.west ? 1 : -1, j.north ? 1 : -1);
  if (j.west && j.east || j.north && j.south) {
    if (j.north && j.south) ctx.transform(0, 1, 1, 0, 0, 0);
    rails(ctx, w, w);
    ctx.transform(0, 1, 1, 0, 0, 0);
    rails(ctx, railInset - 7, w);
    return;
  }
  for (const r of [railInset, w - railInset]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI / 2);
    ctx.strokeStyle = "#38252a";
    ctx.lineWidth = 14;
    ctx.stroke();
    ctx.strokeStyle = "#d0a586";
    ctx.lineWidth = 6;
    ctx.stroke();
  }
}

function junctionDetail(ctx: Brush, id: FrontierMapId, j: Junction) {
  ctx.save();
  ctx.translate(j.x, j.y);
  const r = j.width / 2;
  if (id === "copper_canyon") {
    railJunction(ctx, j);
  } else if (id === "pyramid_valley") {
    ctx.translate(r, r);
    polygon(ctx, 4, r * .71);
    ctx.fillStyle = "#27515e";
    ctx.fill();
    polygon(ctx, 4, r * .45);
    ctx.fillStyle = "#53cabb";
    ctx.fill();
    polygon(ctx, 4, r * .22);
    ctx.fillStyle = "#ffe183";
    ctx.fill();
  } else if (id === "lantern_grove") {
    oval(ctx, "#ab7680", r, r, 54, 54);
  } else {
    ctx.translate(r, r);
    ctx.strokeStyle = FRONTIER_THEMES[id].glow;
    ctx.lineWidth = 3;
    polygon(ctx, 4, r * .78);
    ctx.stroke();
    polygon(ctx, id === "mirror_glacier" ? 6 : 4, r * .34);
    ctx.stroke();
  }
  ctx.restore();
}

// Draw along the local X axis. Only visit the planks, sleepers or inlays in this tile.
function roadDetail(ctx: Brush, id: FrontierMapId, p: WorldPath, left: number, top: number, size: number) {
  const vertical = p.h > p.w;
  const w = Math.min(p.w, p.h), length = Math.max(p.h, p.w);
  const start = vertical ? top - p.y : left - p.x;
  ctx.save();
  ctx.translate(p.x, p.y);
  if (vertical) ctx.transform(0, 1, 1, 0, 0, 0);
  const step = id === "pyramid_valley" ? 96 : id === "copper_canyon" ? 52 : 94;
  for (let x = Math.max(0, Math.floor((start - 6) / step) * step); x < Math.min(length, start + size + 6); x += step) {
    const span = Math.min(step, length - x);
    if (id === "pyramid_valley") {
      ctx.fillStyle = "#986035";
      ctx.fillRect(x, 0, Math.min(4, span), w);
      if (span > 8) {
        ctx.fillStyle = "#ffdc85";
        ctx.fillRect(x + 4, 0, 4, w);
        ctx.fillStyle = x % 192 ? "#225369" : "#278f8b";
        ctx.fillRect(x + 4, 8, span - 8, 12);
        ctx.fillRect(x + 4, w - 20, span - 8, 12);
      }
    } else if (id === "copper_canyon") {
      ctx.fillStyle = "#36212a";
      ctx.fillRect(x, 23, Math.min(span, 19), w - 46);
      ctx.fillStyle = "#714531";
      if (span > 3) ctx.fillRect(x + 3, 23, Math.min(span - 3, 12), w - 46);
    } else if (id === "lantern_grove") {
      oval(ctx, "#ab7680", x + span / 2, w / 2, span * .42, 51, x % 188 ? -.25 : .25);
    } else {
      ctx.strokeStyle = id === "mirror_glacier" ? "#a6ddeb" : "#9779b4";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + span, w / 2);
      ctx.lineTo(x, w);
      if (id === "eclipse_vault") {
        ctx.moveTo(x + span, 0);
        ctx.lineTo(x, w / 2);
        ctx.lineTo(x + span, w);
      }
      ctx.stroke();
    }
  }
  if (id === "copper_canyon") {
    rails(ctx, length, w);
  } else if (id === "mirror_glacier" || id === "eclipse_vault") {
    ctx.fillStyle = FRONTIER_THEMES[id].glow + "55";
    ctx.fillRect(0, 5, length, 3);
    ctx.fillRect(0, w - 8, length, 3);
  }
  ctx.restore();
}

const lanternRadius = 42;
const curb = 6;

function roadsideLanterns(ctx: Brush, paths: readonly WorldPath[], config: ExpansionTerrainConfig,
  visible: (x: number, y: number, radius: number) => boolean) {
  for (const p of paths) {
    const vertical = p.h > p.w;
    for (let d = 0; d < Math.max(p.w, p.h); d += 376) {
      const offset = d % 752 ? Math.min(p.w, p.h) + lanternRadius + curb : -lanternRadius - curb;
      const x = p.x + (vertical ? offset : d), y = p.y + (vertical ? d : offset);
      if (!visible(x, y, lanternRadius)) continue;
      if (paths.some(q => x > q.x - lanternRadius - curb && x < q.x + q.w + lanternRadius + curb &&
          y > q.y - lanternRadius - curb && y < q.y + q.h + lanternRadius + curb)) continue;
      if (Math.hypot(x - config.courtyard.x, y - config.courtyard.y) < 310 + lanternRadius ||
          Math.hypot(x - config.boss.x, y - config.boss.y) < 670 + lanternRadius) continue;
      lantern(ctx, x, y);
    }
  }
}

function roads(ctx: Brush, id: FrontierMapId, paths: readonly WorldPath[], left: number, top: number, size: number) {
  const local = paths.filter(p => p.x + p.w >= left - curb && p.y + p.h >= top - curb &&
    p.x <= left + size + curb && p.y <= top + size + curb);
  if (!local.length) return;
  // One nonzero fill per layer keeps even the translucent outside corners at a single opacity.
  for (const pad of [curb, 0]) {
    ctx.fillStyle = pad ? "#100e1c80" : FRONTIER_THEMES[id].path;
    ctx.beginPath();
    for (const p of local) ctx.rect(p.x - pad, p.y - pad, p.w + 2 * pad, p.h + 2 * pad);
    ctx.fill();
  }
  const joints = junctions(local);
  if (joints.length) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, size, size);
    for (const j of joints) ctx.rect(j.x, j.y, j.width, j.width);
    ctx.clip("evenodd");
  }
  for (const p of local) roadDetail(ctx, id, p, left, top, size);
  if (joints.length) {
    ctx.restore();
    for (const j of joints) junctionDetail(ctx, id, j);
  }
}

const SIDES = { pyramid_valley: 8, copper_canyon: 6, mirror_glacier: 6, lantern_grove: 16, eclipse_vault: 12 };
function plaza(ctx: Brush, id: FrontierMapId, x: number, y: number, radius: number) {
  const { path, ground, glow } = FRONTIER_THEMES[id];
  const sides = SIDES[id];
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 9;
  polygon(ctx, sides, radius, Math.PI / sides);
  ctx.fillStyle = ground;
  ctx.strokeStyle = path;
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = glow + "66";
  polygon(ctx, sides, radius * .91, Math.PI / sides);
  ctx.stroke();
  if (id === "pyramid_valley") {
    wingedSun(ctx, radius);
    ctx.restore();
    return;
  }
  for (let i = 0; i < sides; i++) {
    ctx.rotate(TAU / sides);
    if (id === "lantern_grove") {
      oval(ctx, "#bb657844", radius * .48, 0, radius * .29, radius * .064);
    } else if (id === "mirror_glacier") {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(radius * .78, 0);
      ctx.moveTo(radius * .64, -radius * .14);
      ctx.lineTo(radius * .5, 0);
      ctx.lineTo(radius * .64, radius * .14);
      ctx.stroke();
    } else {
      ctx.fillStyle = path;
      ctx.fillRect(radius * .31, -4, radius * .44, 8);
      oval(ctx, glow + "99", radius * .8, 0, 8, 8);
    }
  }
  if (id === "eclipse_vault") {
    oval(ctx, "#aa84db", 0, 0, radius * .28, radius * .28);
    oval(ctx, "#100d1e", radius * .035, 0, radius * .266, radius * .266);
  }
  ctx.restore();
}

export function paintFrontierTile(ctx: Brush, id: FrontierMapId, config: ExpansionTerrainConfig,
  paths: readonly WorldPath[], left: number, top: number, size: number) {
  ctx.save();
  ctx.translate(-left, -top);
  ctx.fillStyle = FRONTIER_THEMES[id].ground;
  ctx.fillRect(left, top, size, size);
  for (let row = Math.floor((top - 181) / 240); row <= Math.floor((top + size + 181) / 240); row++) {
    for (let col = Math.floor((left - 181) / 240); col <= Math.floor((left + size + 181) / 240); col++) {
      groundCell(ctx, id, col, row, left, top, size);
    }
  }
  const visible = (x: number, y: number, r: number) =>
    x + r >= left && x - r <= left + size && y + r >= top && y - r <= top + size;
  for (const { x, y, radius } of config.camps) {
    if (!visible(x, y, radius)) continue;
    oval(ctx, FRONTIER_THEMES[id].glow + "12", x, y, radius * .68, radius * .6);
  }
  if (id === "pyramid_valley") valleyLandmarks(ctx, visible);
  roads(ctx, id, paths, left, top, size);
  if (id === "lantern_grove") roadsideLanterns(ctx, paths, config, visible);
  if (visible(config.courtyard.x, config.courtyard.y, 310)) plaza(ctx, id, config.courtyard.x, config.courtyard.y, 300);
  if (visible(config.boss.x, config.boss.y, 670)) plaza(ctx, id, config.boss.x, config.boss.y, 660);
  ctx.restore();
}
