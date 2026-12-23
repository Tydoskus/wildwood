import { townRandom, type TownPropKind } from "./town";

/**
 * The endless forest, made a chunk at a time. A chunk comes from the world's seed and its own column and row alone,
 * with nothing but whole-number hashing and plain arithmetic, so every browser and the server make the same one.
 */
export const CHUNK_SIZE = 1_280;
/** Chunks along each side: as far as a position still fits the player updates' widest form (tenths of a unit in 32 bits). */
export const WORLD_CHUNKS = 335_000;
export const FOREST_SIZE = CHUNK_SIZE * WORLD_CHUNKS;
/** Where the forest starts: the middle, as positions are never negative. */
export const FOREST_START = Object.freeze({ x: FOREST_SIZE / 2, y: FOREST_SIZE / 2 });
export const chunkOf = (value: number) => Math.floor(value / CHUNK_SIZE);

export type Point = { readonly x: number; readonly y: number };
export type ForestPropKind = TownPropKind | "pine" | "oldTree" | "runestone";
export type ForestProp = { kind: ForestPropKind; x: number; y: number; s: number; flip: boolean; variant: number };
/** A trail between two clearings, as the points it bends through. */
export type Trail = readonly Point[];
export type Clearing = Point & { readonly r: number };
export type ForestLand = "meadow" | "broadleaf" | "pinewood" | "birchwood" | "oldGrowth";

export const TRAIL_HALF_WIDTH = 34;

// Streams of the one seed, so no two uses of a place draw the same numbers.
const NOISE = 1, STOP = 2, TRAIL_EAST = 3, TRAIL_SOUTH = 4, TREES = 5, COVER = 6, CROSSING = 7;

const noiseAt = (seed: number, stream: number, column: number, row: number) => townRandom(seed, NOISE, stream, column, row)();
const ease = (t: number) => t * t * (3 - 2 * t);
/** Smooth noise from 0 to 1 whose hills are about `size` units across. */
function noise(seed: number, stream: number, x: number, y: number, size: number) {
  const column = Math.floor(x / size), row = Math.floor(y / size);
  const tx = ease(x / size - column), ty = ease(y / size - row);
  const top = noiseAt(seed, stream, column, row) * (1 - tx) + noiseAt(seed, stream, column + 1, row) * tx;
  const bottom = noiseAt(seed, stream, column, row + 1) * (1 - tx) + noiseAt(seed, stream, column + 1, row + 1) * tx;
  return top * (1 - ty) + bottom * ty;
}

/** What grows round a point. */
export function forestLandAt(seed: number, atX: number, atY: number): ForestLand {
  // Looked up a little way off, a way that itself wanders, so no border runs straight.
  const x = atX + (noise(seed, 5, atX, atY, 2_100) - .5) * 3_600, y = atY + (noise(seed, 6, atX, atY, 2_100) - .5) * 3_600;
  const open = noise(seed, 1, x, y, 7_300), wood = noise(seed, 2, x, y, 9_700), age = noise(seed, 3, x, y, 8_300);
  if (open < .3) return "meadow";
  if (age > .7) return "oldGrowth";
  return wood < .4 ? "pinewood" : wood > .64 ? "birchwood" : "broadleaf";
}

/** The share of tree spots that hold a tree, by land, before thickets and glades. */
const DENSITY: Readonly<Record<ForestLand, number>> = { meadow: .1, broadleaf: .66, pinewood: .78, birchwood: .6, oldGrowth: .55 };
const TREE_KINDS: Readonly<Record<ForestLand, readonly ForestPropKind[]>> = {
  meadow: ["tree", "smallTree", "smallTree", "birch"],
  broadleaf: ["tree", "tree", "tree", "tree", "smallTree", "birch"],
  pinewood: ["pine", "pine", "pine", "pine", "pine", "smallTree"],
  birchwood: ["birch", "birch", "birch", "smallTree", "tree"],
  oldGrowth: ["oldTree", "oldTree", "tree", "pine", "stump"],
};
const COVER_KINDS: Readonly<Record<ForestLand, readonly ForestPropKind[]>> = {
  meadow: ["grass", "grass", "grass", "grass", "grass", "flower", "flower", "flower", "bush", "stoneSmall"],
  broadleaf: ["grass", "grass", "grass", "grass", "bush", "bush", "flower", "mushroom", "stoneSmall", "log"],
  pinewood: ["grass", "grass", "grass", "mushroom", "mushroom", "stoneSmall", "stoneSmall", "stone", "stump", "bush"],
  birchwood: ["grass", "grass", "grass", "grass", "flower", "flower", "bush", "mushroom", "stoneSmall"],
  oldGrowth: ["grass", "grass", "bush", "bush", "mushroom", "mushroom", "mushroom", "log", "stump", "stone"],
};

// ---- Clearings and the trails between them ----

/** One clearing to each square of this many chunks, somewhere inside it. */
const STOP_SPAN = 3, STOP_SIZE = CHUNK_SIZE * STOP_SPAN;
/** The share of neighbouring clearings a trail joins, and the points along one. */
const TRAIL_CHANCE = .64, TRAIL_STEPS = 16;
/** The most a trail turns off its axis as it crosses a clearing, as a slope: never enough for two to run side by side. */
const TRAIL_TURN = .55;

/** The clearing of one square of the trails' grid. */
export function clearingAt(seed: number, column: number, row: number): Clearing {
  const random = townRandom(seed, STOP, column, row);
  return {
    x: Math.round((column + .14 + random() * .72) * STOP_SIZE), y: Math.round((row + .14 + random() * .72) * STOP_SIZE),
    r: Math.round(150 + random() * 150),
  };
}
/** The clearing of the square a point is in. */
export const clearingNear = (seed: number, x: number, y: number) => clearingAt(seed, Math.floor(x / STOP_SIZE), Math.floor(y / STOP_SIZE));

/** The way trails cross a clearing, as a slope off the axis: one number for in and out, so they run on through it without a corner. */
const crossing = (seed: number, stream: number, column: number, row: number) => (townRandom(seed, CROSSING, stream, column, row)() - .5) * 2 * TRAIL_TURN;

/** The trail from a clearing to the next one east or south. */
function trailFrom(seed: number, from: Clearing, column: number, row: number, east: boolean): Trail {
  const nextColumn = east ? column + 1 : column, nextRow = east ? row : row + 1, to = clearingAt(seed, nextColumn, nextRow);
  const stream = east ? TRAIL_EAST : TRAIL_SOUTH, leave = crossing(seed, stream, column, row), arrive = crossing(seed, stream, nextColumn, nextRow);
  const dx = to.x - from.x, dy = to.y - from.y, pull = east ? dx : dy, points: Point[] = [];
  for (let step = 0; step <= TRAIL_STEPS; step++) {
    // A cubic through both clearings, along each one's crossing.
    const t = step / TRAIL_STEPS, out = t * (1 - t) * (1 - t) * pull, back = -t * t * (1 - t) * pull, along = t * t * (3 - 2 * t);
    const straight = out + back, sideways = out * leave + back * arrive;
    points.push({ x: from.x + dx * along + (east ? straight : sideways), y: from.y + dy * along + (east ? sideways : straight) });
  }
  return points;
}

export type Rect = { left: number; top: number; right: number; bottom: number };
/** The clearings and trails that can reach into a rectangle. */
export function forestWaysIn(seed: number, rect: Rect): { clearings: Clearing[]; trails: Trail[] } {
  const clearings: Clearing[] = [], trails: Trail[] = [];
  for (let row = Math.floor(rect.top / STOP_SIZE) - 1; row <= Math.floor(rect.bottom / STOP_SIZE) + 1; row++) {
    for (let column = Math.floor(rect.left / STOP_SIZE) - 1; column <= Math.floor(rect.right / STOP_SIZE) + 1; column++) {
      const here = clearingAt(seed, column, row);
      clearings.push(here);
      if (townRandom(seed, TRAIL_EAST, column, row)() < TRAIL_CHANCE) trails.push(trailFrom(seed, here, column, row, true));
      if (townRandom(seed, TRAIL_SOUTH, column, row)() < TRAIL_CHANCE) trails.push(trailFrom(seed, here, column, row, false));
    }
  }
  return { clearings, trails };
}

function trailDistanceSquared(trails: readonly Trail[], x: number, y: number) {
  let nearest = Infinity;
  for (const trail of trails) for (let index = 1; index < trail.length; index++) {
    const from = trail[index - 1], dx = trail[index].x - from.x, dy = trail[index].y - from.y;
    const along = Math.max(0, Math.min(1, ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy)));
    const awayX = x - from.x - dx * along, awayY = y - from.y - dy * along;
    nearest = Math.min(nearest, awayX * awayX + awayY * awayY);
  }
  return nearest;
}

// ---- What stands in a chunk ----

/** A tree to each square this wide at most, so there is always a way between two trunks. */
const TREE_SPACING = 160, TREES_ACROSS = CHUNK_SIZE / TREE_SPACING;
const COVER_COUNT = 58;
/** How far off a trail trees stand; those below it further, as they reach up over it. */
const TREE_CLEARANCE = TRAIL_HALF_WIDTH + 34;

const chunkRect = (column: number, row: number): Rect =>
  ({ left: column * CHUNK_SIZE, top: row * CHUNK_SIZE, right: (column + 1) * CHUNK_SIZE, bottom: (row + 1) * CHUNK_SIZE });
const inForest = (column: number, row: number) => column >= 0 && row >= 0 && column < WORLD_CHUNKS && row < WORLD_CHUNKS;

function trailsNear(trails: readonly Trail[], rect: Rect, pad: number) {
  return trails.filter(trail => trail.some(point => point.x > rect.left - pad - STOP_SIZE / TRAIL_STEPS * 2 && point.x < rect.right + pad + STOP_SIZE / TRAIL_STEPS * 2
    && point.y > rect.top - pad - STOP_SIZE / TRAIL_STEPS * 2 && point.y < rect.bottom + pad + STOP_SIZE / TRAIL_STEPS * 2));
}

/** One chunk's trees alone, which is all the full map draws of what stands in it. */
export function forestChunkTrees(seed: number, column: number, row: number): ForestProp[] {
  if (!inForest(column, row)) return [];
  const rect = chunkRect(column, row), random = townRandom(seed, TREES, column, row), trees: ForestProp[] = [];
  const ways = forestWaysIn(seed, rect), trails = trailsNear(ways.trails, rect, 240);
  for (let down = 0; down < TREES_ACROSS; down++) for (let across = 0; across < TREES_ACROSS; across++) {
    // Every number is drawn whether or not the tree stands, so one tree never moves the next.
    const x = Math.round(rect.left + (across + .15 + random() * .7) * TREE_SPACING), y = Math.round(rect.top + (down + .15 + random() * .7) * TREE_SPACING);
    const chance = random(), pick = random(), s = .9 + random() * .2, flip = random() < .5, variant = Math.floor(random() * 1_000);
    const thicket = noise(seed, 4, x, y, 900), growth = thicket < .32 ? .25 : thicket > .6 ? 1.3 : 1;
    // The thickest land first: finding which land this is takes the longest.
    if (chance > DENSITY.pinewood * growth) continue;
    const land = forestLandAt(seed, x, y);
    if (chance > DENSITY[land] * growth) continue;
    if (ways.clearings.some(clearing => (x - clearing.x) ** 2 + (y - clearing.y) ** 2 < (clearing.r + 30) ** 2)) continue;
    const kind = TREE_KINDS[land][Math.floor(pick * TREE_KINDS[land].length)];
    const reach = kind === "stump" ? 0 : kind === "smallTree" ? 60 : 160;
    let clear = true;
    for (let up = 0; clear && up <= reach; up += 40) clear = trailDistanceSquared(trails, x, y - up) >= TREE_CLEARANCE ** 2;
    if (clear) trees.push({ kind, x, y, s, flip, variant });
  }
  return trees;
}

/** Everything that stands or grows in a chunk: its trees, what covers the ground, and what its clearings hold. */
export function forestChunk(seed: number, column: number, row: number): ForestProp[] {
  const props = forestChunkTrees(seed, column, row);
  if (!inForest(column, row)) return props;
  const rect = chunkRect(column, row), random = townRandom(seed, COVER, column, row);
  const ways = forestWaysIn(seed, rect), trails = trailsNear(ways.trails, rect, 60);
  for (let index = 0; index < COVER_COUNT; index++) {
    const x = Math.round(rect.left + random() * CHUNK_SIZE), y = Math.round(rect.top + random() * CHUNK_SIZE);
    const pick = random(), s = .9 + random() * .2, flip = random() < .5, variant = Math.floor(random() * 1_000);
    const kinds = COVER_KINDS[forestLandAt(seed, x, y)], kind = kinds[Math.floor(pick * kinds.length)];
    const low = kind === "grass" || kind === "flower";
    if (trailDistanceSquared(trails, x, y) < (TRAIL_HALF_WIDTH + (low ? 16 : 44)) ** 2) continue;
    if (!low && ways.clearings.some(clearing => (x - clearing.x) ** 2 + (y - clearing.y) ** 2 < clearing.r ** 2)) continue;
    props.push({ kind, x, y, s, flip, variant });
  }
  for (const clearing of ways.clearings) {
    if (chunkOf(clearing.x) !== column || chunkOf(clearing.y) !== row) continue;
    // Off the middle, where the trails meet, so it never stands in the way.
    const at = townRandom(seed, STOP, clearing.x, clearing.y), look = at(), side = at() < .5 ? -1 : 1;
    const x = Math.round(clearing.x + side * clearing.r * .55), y = Math.round(clearing.y - clearing.r * .35);
    const kind: ForestPropKind = look < .2 ? "runestone" : look < .5 ? "stone" : look < .75 ? "log" : "stump";
    if (trailDistanceSquared(trails, x, y) > (TRAIL_HALF_WIDTH + 40) ** 2) props.push({ kind, x, y, s: 1, flip: side < 0, variant: Math.floor(at() * 1_000) });
  }
  return props;
}
