import { FOREST_EDGE, townRandom, TOWN_WALK_AREA, type TownPropKind } from "./town";

/**
 * The forest round the Town, made a chunk at a time. A chunk comes from the world's seed and its own column and row
 * alone, with nothing but whole-number hashing and plain arithmetic, so every browser and the server make the same one.
 * Chunks are counted from the Town's 0, 0, and nothing of the forest's grows on the Town's own ground.
 */
export const CHUNK_SIZE = 1_280;
export const chunkOf = (value: number) => Math.floor(value / CHUNK_SIZE);

export type Point = { readonly x: number; readonly y: number };
export type ForestPropKind = TownPropKind | "pine" | "oldTree" | "runestone";
export type ForestProp = { kind: ForestPropKind; x: number; y: number; s: number; flip: boolean; variant: number };
export type Clearing = Point & { readonly r: number };
export type ForestLand = "meadow" | "broadleaf" | "pinewood" | "birchwood" | "oldGrowth";

// Streams of the one seed, so no two uses of a place draw the same numbers.
const NOISE = 1, STOP = 2, TREES = 5, COVER = 6;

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

// ---- Clearings ----

/** One clearing to each square of this many chunks, somewhere inside it. */
const STOP_SPAN = 3, STOP_SIZE = CHUNK_SIZE * STOP_SPAN;
/** Past the widest clearing and all it keeps clear. */
const CLEARING_REACH = 340;

/** The clearing of one square. */
export function clearingAt(seed: number, column: number, row: number): Clearing {
  const random = townRandom(seed, STOP, column, row);
  return {
    x: Math.round((column + .14 + random() * .72) * STOP_SIZE), y: Math.round((row + .14 + random() * .72) * STOP_SIZE),
    r: Math.round(150 + random() * 150),
  };
}

export type Rect = { left: number; top: number; right: number; bottom: number };
/** The clearings that can reach into a rectangle. */
function clearingsIn(seed: number, rect: Rect): Clearing[] {
  const clearings: Clearing[] = [];
  for (let row = Math.floor((rect.top - CLEARING_REACH) / STOP_SIZE); row <= Math.floor((rect.bottom + CLEARING_REACH) / STOP_SIZE); row++) {
    for (let column = Math.floor((rect.left - CLEARING_REACH) / STOP_SIZE); column <= Math.floor((rect.right + CLEARING_REACH) / STOP_SIZE); column++) {
      clearings.push(clearingAt(seed, column, row));
    }
  }
  return clearings;
}
const inClearing = (clearings: readonly Clearing[], x: number, y: number, pad: number) =>
  clearings.some(clearing => (x - clearing.x) ** 2 + (y - clearing.y) ** 2 < (clearing.r + pad) ** 2);

// ---- What stands in a chunk ----

/** A tree to each square this wide at most, so there is always a way between two trunks. */
const TREE_SPACING = 160, TREES_ACROSS = CHUNK_SIZE / TREE_SPACING;
const COVER_COUNT = 58;
const chunkRect = (column: number, row: number): Rect =>
  ({ left: column * CHUNK_SIZE, top: row * CHUNK_SIZE, right: (column + 1) * CHUNK_SIZE, bottom: (row + 1) * CHUNK_SIZE });
/** How far a point is from the Town's own ground; 0 on it. */
const townDistance = (x: number, y: number) => Math.hypot(
  Math.max(TOWN_WALK_AREA.left - x, 0, x - TOWN_WALK_AREA.right), Math.max(TOWN_WALK_AREA.top - y, 0, y - TOWN_WALK_AREA.bottom));
/** Trunks keep this far off the Town's ground, and the trees thicken over this much of the way out. */
const TOWN_CLEAR = 40, TOWN_THINNING = 1_400;
/** Whether any forest grows in a chunk: short of the world's end, and not all of it the Town's. */
function inForest(column: number, row: number) {
  const { left, top, right, bottom } = chunkRect(column, row);
  if (left < -FOREST_EDGE || top < -FOREST_EDGE || right > FOREST_EDGE || bottom > FOREST_EDGE) return false;
  return left < TOWN_WALK_AREA.left || top < TOWN_WALK_AREA.top || right > TOWN_WALK_AREA.right || bottom > TOWN_WALK_AREA.bottom;
}

/** One chunk's trees alone, which is all the full map draws of what stands in it. */
export function forestChunkTrees(seed: number, column: number, row: number): ForestProp[] {
  if (!inForest(column, row)) return [];
  const rect = chunkRect(column, row), random = townRandom(seed, TREES, column, row), trees: ForestProp[] = [];
  const clearings = clearingsIn(seed, rect);
  for (let down = 0; down < TREES_ACROSS; down++) for (let across = 0; across < TREES_ACROSS; across++) {
    // Every number is drawn whether or not the tree stands, so one tree never moves the next.
    const x = Math.round(rect.left + (across + .15 + random() * .7) * TREE_SPACING), y = Math.round(rect.top + (down + .15 + random() * .7) * TREE_SPACING);
    const chance = random(), pick = random(), s = .9 + random() * .2, flip = random() < .5, variant = Math.floor(random() * 1_000);
    const town = townDistance(x, y);
    if (town < TOWN_CLEAR) continue;
    const thicket = noise(seed, 4, x, y, 900), growth = (thicket < .32 ? .25 : thicket > .6 ? 1.3 : 1) * Math.min(1, .25 + .75 * town / TOWN_THINNING);
    // The thickest land first: finding which land this is takes the longest.
    if (chance > DENSITY.pinewood * growth) continue;
    const land = forestLandAt(seed, x, y);
    if (chance > DENSITY[land] * growth) continue;
    if (inClearing(clearings, x, y, 30)) continue;
    const kind = TREE_KINDS[land][Math.floor(pick * TREE_KINDS[land].length)];
    trees.push({ kind, x, y, s, flip, variant });
  }
  return trees;
}

/** Everything that stands or grows in a chunk: its trees, what covers the ground, and what its clearings hold. */
export function forestChunk(seed: number, column: number, row: number): ForestProp[] {
  const props = forestChunkTrees(seed, column, row);
  if (!inForest(column, row)) return props;
  const rect = chunkRect(column, row), random = townRandom(seed, COVER, column, row);
  const clearings = clearingsIn(seed, rect);
  for (let index = 0; index < COVER_COUNT; index++) {
    const x = Math.round(rect.left + random() * CHUNK_SIZE), y = Math.round(rect.top + random() * CHUNK_SIZE);
    const pick = random(), s = .9 + random() * .2, flip = random() < .5, variant = Math.floor(random() * 1_000);
    if (!townDistance(x, y)) continue;
    const kinds = COVER_KINDS[forestLandAt(seed, x, y)], kind = kinds[Math.floor(pick * kinds.length)];
    if (kind !== "grass" && kind !== "flower" && inClearing(clearings, x, y, 0)) continue;
    props.push({ kind, x, y, s, flip, variant });
  }
  for (const clearing of clearings) {
    if (chunkOf(clearing.x) !== column || chunkOf(clearing.y) !== row || townDistance(clearing.x, clearing.y) < clearing.r) continue;
    // Off the middle, which stays open.
    const at = townRandom(seed, STOP, clearing.x, clearing.y), look = at(), side = at() < .5 ? -1 : 1;
    const x = Math.round(clearing.x + side * clearing.r * .55), y = Math.round(clearing.y - clearing.r * .35);
    const kind: ForestPropKind = look < .2 ? "runestone" : look < .5 ? "stone" : look < .75 ? "log" : "stump";
    props.push({ kind, x, y, s: 1, flip: side < 0, variant: Math.floor(at() * 1_000) });
  }
  return props;
}
