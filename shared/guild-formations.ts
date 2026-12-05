import { itemDefinition } from "./items";
import { isDagger } from "./dagger-skills";
import type { GuildFighter } from "./guild-war";

export const GUILD_FORMATION_SHAPES = ["line", "wedge", "crescent", "split", "box", "phalanx"] as const;
export type GuildFormationShape = typeof GUILD_FORMATION_SHAPES[number];
export const DEFAULT_GUILD_FORMATION_SHAPE: GuildFormationShape = "line";

export type GuildFormationShapeMeta = {
  id: GuildFormationShape;
  label: string;
  summary: string;
};

export const GUILD_FORMATION_SHAPE_LIST: readonly GuildFormationShapeMeta[] = Object.freeze([
  { id: "line", label: "Line", summary: "Wide wall. Front holds, ranged fires behind." },
  { id: "wedge", label: "Wedge", summary: "Spearhead. Tankiest leads the center tip." },
  { id: "crescent", label: "Crescent", summary: "Curved arc. Wings wrap around enemy flanks." },
  { id: "split", label: "Split", summary: "Two wings. Dodges center AoE and pinches." },
  { id: "box", label: "Box", summary: "Guard square. Melee surrounds the backline." },
  { id: "phalanx", label: "Phalanx", summary: "Tight block. Concentrated forward push." },
]);

export const GUILD_FORMATION_SHAPE_META: Readonly<Record<GuildFormationShape, GuildFormationShapeMeta>> = Object.freeze(
  Object.fromEntries(GUILD_FORMATION_SHAPE_LIST.map(entry => [entry.id, entry])) as Record<GuildFormationShape, GuildFormationShapeMeta>,
);

export function isGuildFormationShape(value: unknown): value is GuildFormationShape {
  return typeof value === "string" && (GUILD_FORMATION_SHAPES as readonly string[]).includes(value);
}

export function normalizeGuildFormationShape(value: unknown): GuildFormationShape {
  return isGuildFormationShape(value) ? value : DEFAULT_GUILD_FORMATION_SHAPE;
}

export type GuildRoleBucket = "front" | "flank" | "back";

/** Resolves a fighter's tactical role: explicit personal override first, otherwise auto-assigned by weapon type. */
export function guildFighterRole(fighter: Pick<GuildFighter, "formation" | "weaponItem" | "appearance">): GuildRoleBucket {
  if (fighter.formation === "vanguard") return "front";
  if (fighter.formation === "flank") return "flank";
  if (fighter.formation === "backline") return "back";
  const weapon = fighter.weaponItem ?? fighter.appearance?.rightHandItem ?? fighter.appearance?.leftHandItem;
  if (itemDefinition(weapon)?.weapon?.mode === "RANGED") return "back";
  if (isDagger(weapon)) return "flank";
  return "front";
}

function clampPos(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.round(Math.max(110, Math.min(410, x)) * 10) / 10,
    y: Math.round(Math.max(76, Math.min(564, y)) * 10) / 10,
  };
}

/** Deterministic stat-based order within a role bucket (never uses names/IDs so renames stay outcome-invariant). */
function sortBucketIndices(team: readonly GuildFighter[], indices: number[], role: GuildRoleBucket): number[] {
  return [...indices].sort((a, b) => {
    const fa = team[a], fb = team[b];
    if (role === "front") {
      const tankA = fa.fighter.maxHp * (1 + fa.fighter.armor / 100);
      const tankB = fb.fighter.maxHp * (1 + fb.fighter.armor / 100);
      if (Math.abs(tankB - tankA) > 1e-6) return tankB - tankA;
    } else if (role === "flank") {
      const speedA = fa.moveSpeed ?? 90, speedB = fb.moveSpeed ?? 90;
      if (Math.abs(speedB - speedA) > 1e-6) return speedB - speedA;
      if (Math.abs(fb.fighter.damage - fa.fighter.damage) > 1e-6) return fb.fighter.damage - fa.fighter.damage;
    } else {
      const dpsA = fa.fighter.damage / Math.max(0.05, fa.fighter.attackRate);
      const dpsB = fb.fighter.damage / Math.max(0.05, fb.fighter.attackRate);
      if (Math.abs(dpsB - dpsA) > 1e-6) return dpsB - dpsA;
    }
    return a - b;
  });
}

/** Orders indices from center outward (0, +1, -1, +2, -2...) so lead fighters occupy center slots symmetrically. */
function spreadY(count: number, centerY: number, step: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [centerY];
  const raw = Array.from({ length: count }, (_, i) => centerY + (i - (count - 1) / 2) * step);
  return raw.sort((a, b) => Math.abs(a - centerY) - Math.abs(b - centerY) || a - b);
}

/** Places a vertical wall of up to `maxRows` per column, stepping back by `colStep` for overflow. */
function placeWall(
  positions: { x: number; y: number }[],
  indices: number[],
  baseX: number,
  colStep: number,
  rowStep: number,
  maxRows = 6,
  centerY = 320,
) {
  if (!indices.length) return;
  const cols = Math.ceil(indices.length / maxRows);
  for (let c = 0; c < cols; c++) {
    const start = c * maxRows;
    const slice = indices.slice(start, start + maxRows);
    const ys = spreadY(slice.length, centerY, rowStep);
    const x = baseX - c * colStep;
    slice.forEach((memberIndex, k) => {
      positions[memberIndex] = clampPos(x, ys[k]);
    });
  }
}

/**
 * Deterministic, exact mirror-symmetric deployment positions for any team size (1..20)
 * in any of the 6 guild formation shapes (`line`, `wedge`, `crescent`, `split`, `box`, `phalanx`).
 * Left side (0) faces right around x=110..410; right side (1) mirrors identically at 1000 - x.
 */
export function guildShapePositions(
  team: readonly GuildFighter[],
  side: 0 | 1,
  shape: GuildFormationShape = DEFAULT_GUILD_FORMATION_SHAPE,
): { x: number; y: number }[] {
  const n = team.length;
  const positions = new Array<{ x: number; y: number }>(n);
  if (n === 0) return positions;

  const frontRaw: number[] = [];
  const flankRaw: number[] = [];
  const backRaw: number[] = [];
  team.forEach((member, i) => {
    const role = guildFighterRole(member);
    if (role === "front") frontRaw.push(i);
    else if (role === "flank") flankRaw.push(i);
    else backRaw.push(i);
  });
  const front = sortBucketIndices(team, frontRaw, "front");
  const flank = sortBucketIndices(team, flankRaw, "flank");
  const back = sortBucketIndices(team, backRaw, "back");
  const melee = [...front, ...flank];

  if (shape === "line") {
    // Wide vertical wall: Front in the center of the line, Flanks on the outer wings, Back directly behind.
    const frontRow = [...front];
    const lineAll = frontRow.length ? frontRow : [];
    placeWall(positions, lineAll, 344, 46, 68, 6, 320);
    // Flanks take the top/bottom wing slots slightly ahead/wide of the wall.
    const flankSlots = [
      { x: 332, y: 102 }, { x: 332, y: 538 },
      { x: 288, y: 122 }, { x: 288, y: 518 },
      { x: 244, y: 142 }, { x: 244, y: 498 },
    ];
    flank.forEach((idx, k) => {
      const slot = flankSlots[k % flankSlots.length];
      const depth = Math.floor(k / flankSlots.length);
      positions[idx] = clampPos(slot.x - depth * 44, slot.y);
    });
    const backBaseX = melee.length ? 236 : 310;
    placeWall(positions, back, backBaseX, 46, 68, 6, 320);
  } else if (shape === "wedge") {
    // Forward arrowhead (>): lead tank at tip (378, 320), melee steps back & wide along both diagonals.
    const outer = melee.length ? melee : back;
    const inner = melee.length ? back : [];
    outer.forEach((idx, k) => {
      if (k === 0) {
        positions[idx] = clampPos(380, 320);
      } else {
        const ring = Math.ceil(k / 2);
        const dir = k % 2 === 1 ? -1 : 1;
        const x = 380 - ring * 38;
        const y = 320 + dir * ring * 54;
        positions[idx] = clampPos(x, y);
      }
    });
    // Ranged tucked inside the triangle pocket.
    placeWall(positions, inner, 252, 44, 56, 4, 320);
  } else if (shape === "crescent") {
    // Sweeping concave arc `)`: wings push forward to wrap around enemy flanks while center sits back.
    const arcUnits = [...flank, ...front];
    const outer = arcUnits.length ? arcUnits : back;
    const inner = arcUnits.length ? back : [];
    const outerCount = outer.length;
    // Place wings first (flanks on the outer tips), then fronts toward the center of the arc.
    const arcOrder = outerCount <= 1 ? [0] : (() => {
      const uVals = Array.from({ length: outerCount }, (_, i) => -1 + (2 * i) / (outerCount - 1));
      // Sort outer tips first (|u| largest) so flankers take the forward tips!
      return uVals.sort((a, b) => Math.abs(b) - Math.abs(a) || a - b);
    })();
    outer.forEach((idx, k) => {
      const layer = Math.floor(k / 10);
      const u = arcOrder[k % arcOrder.length];
      const x = 286 + u * u * 92 - layer * 44;
      const y = 320 + u * 214;
      positions[idx] = clampPos(x, y);
    });
    const innerCount = inner.length;
    inner.forEach((idx, k) => {
      const col = Math.floor(k / 6);
      const colCount = Math.min(6, innerCount - col * 6);
      const local = k % 6;
      const u = colCount <= 1 ? 0 : -1 + (2 * local) / (colCount - 1);
      const x = 204 + u * u * 36 - col * 42;
      const y = 320 + u * 124;
      positions[idx] = clampPos(x, y);
    });
  } else if (shape === "split") {
    // Two distinct squads on the top (y=150) and bottom (y=490) lanes with an open center gap.
    const topFront: number[] = [];
    const botFront: number[] = [];
    const topBack: number[] = [];
    const botBack: number[] = [];
    melee.forEach((idx, k) => (k % 2 === 0 ? topFront : botFront).push(idx));
    back.forEach((idx, k) => (k % 2 === 0 ? topBack : botBack).push(idx));
    placeWall(positions, topFront, 348, 44, 54, 4, 152);
    placeWall(positions, botFront, 348, 44, 54, 4, 488);
    placeWall(positions, topBack, topFront.length ? 250 : 320, 44, 54, 4, 152);
    placeWall(positions, botBack, botFront.length ? 250 : 320, 44, 54, 4, 488);
  } else if (shape === "box") {
    // Defensive perimeter: Ranged locked in a compact center core, Melee guards front + top + bottom rails.
    const core = back.length ? back : [];
    const guards = melee.length ? melee : [];
    if (core.length) {
      placeWall(positions, core, 258, 44, 52, 4, 320);
    }
    const guardList = guards.length ? guards : back;
    if (guards.length) {
      // Perimeter slots: front wall first, then top & bottom rails, then rear guard.
      const perimeter: { x: number; y: number }[] = [
        { x: 348, y: 320 }, { x: 348, y: 262 }, { x: 348, y: 378 }, { x: 348, y: 204 }, { x: 348, y: 436 },
        { x: 296, y: 184 }, { x: 296, y: 456 },
        { x: 244, y: 184 }, { x: 244, y: 456 },
        { x: 192, y: 184 }, { x: 192, y: 456 },
        { x: 152, y: 240 }, { x: 152, y: 400 }, { x: 152, y: 320 },
        { x: 392, y: 290 }, { x: 392, y: 350 }, { x: 392, y: 230 }, { x: 392, y: 410 },
        { x: 296, y: 132 }, { x: 296, y: 508 },
      ];
      guardList.forEach((idx, k) => {
        const slot = perimeter[k % perimeter.length];
        positions[idx] = clampPos(slot.x, slot.y);
      });
    } else {
      placeWall(positions, guardList, 286, 46, 54, 4, 320);
    }
  } else {
    // Phalanx: dense, tight forward block centered on y=320 for maximum concentrated push.
    const ordered = [...front, ...flank, ...back];
    placeWall(positions, ordered, 368, 42, 50, 5, 320);
  }

  return side === 0
    ? positions
    : positions.map(pt => ({ x: Math.round((1000 - pt.x) * 10) / 10, y: pt.y }));
}

/**
 * Spacious Combat v7 battlefield coordinates: scales the canonical formation geometry outward
 * around arena center (500, 320) so 20v20 armies have generous breathing room between fighters.
 */
export function guildShapePositionsV7(
  team: readonly GuildFighter[],
  side: 0 | 1,
  shape: GuildFormationShape = DEFAULT_GUILD_FORMATION_SHAPE,
): { x: number; y: number }[] {
  const base = guildShapePositions(team, side, shape);
  return base.map(pt => ({
    x: Math.round((500 + (pt.x - 500) * 1.9) * 10) / 10,
    y: Math.round((320 + (pt.y - 320) * 2.0) * 10) / 10,
  }));
}
