import { CHUNK_SIZE, chunkOf, forestChunk, forestChunkTrees, type ForestProp, type ForestPropKind, type Rect } from "../../shared/world-chunks";
import { inTownInteriors, inTownWalkArea, isTownMap, TOWN_CENTER, TOWN_INTERIOR_MARGIN } from "../../shared/town";
import { atlasDecor, PROP_FRAMES } from "./town-world";
import { SOUL_ATLAS, type SoulFrame } from "./town-village";
import type { WorldDecor } from "./world";

const FOREST_SEED = 1;
/** Chunks kept round the player each way: past the edges of the widest screen. */
const ACROSS = 2, DOWN = 1;
/** Made chunks kept, so walking back and forth makes none again; the oldest go first. */
const KEPT_CHUNKS = 160;

type Look = { frames: readonly SoulFrame[]; s: number };
const LOOKS: Readonly<Record<ForestPropKind, Look>> = {
  ...PROP_FRAMES,
  tree: { frames: ["Tree_02_Green", "Tree_03_Green", "Tree_04_Green", "Tree_05_Green", "Tree_07_Green", "Tree_08_Green", "Tree_09_Green", "Tree_10_Green"], s: 1 },
  pine: { frames: ["Tree_17_Green", "Tree_18_Green", "Tree_19_Green", "Tree_19_Green", "Tree_16_Green"], s: 1.05 },
  oldTree: { frames: ["Tree_06_Green", "Tree_15_Green", "Tree_11_Green", "Tree_13_Green"], s: 1.08 },
  runestone: { frames: ["RuneStone_01"], s: 1 },
};

/** How wide each thing is where it meets the ground, in world units either side; nothing here is walked through. */
const FOOTPRINT: Partial<Record<ForestPropKind, number>> = {
  tree: 15, pine: 13, oldTree: 24, birch: 12, smallTree: 11, stone: 30, stoneSmall: 15, stump: 20, log: 22, runestone: 34,
};
type Solid = { x: number; y: number; r: number };
type Chunk = { decor: readonly WorldDecor[]; solids: readonly Solid[] };

const chunks = new Map<string, Chunk>();
function chunkAt(column: number, row: number): Chunk {
  const key = `${column}:${row}`;
  let chunk = chunks.get(key);
  if (chunk) {
    chunks.delete(key);
    chunks.set(key, chunk);
    return chunk;
  }
  const decor: WorldDecor[] = [], solids: Solid[] = [];
  for (const prop of forestChunk(FOREST_SEED, column, row)) {
    const look = LOOKS[prop.kind], frame = look.frames[prop.variant % look.frames.length], s = look.s * prop.s;
    decor.push(...atlasDecor(frame, prop.x, prop.y, s, prop.flip));
    const wide = FOOTPRINT[prop.kind];
    if (wide) solids.push({ x: prop.x, y: prop.y - wide * .3, r: Math.min(wide, SOUL_ATLAS.frames[frame].w * s / 2) });
  }
  chunk = { decor, solids };
  chunks.set(key, chunk);
  if (chunks.size > KEPT_CHUNKS) chunks.delete(chunks.keys().next().value!);
  return chunk;
}

/** Everything in the chunks round a point. */
export function forestWindowDecor(x: number, y: number): WorldDecor[] {
  const column = chunkOf(x), row = chunkOf(y), decor: WorldDecor[] = [];
  for (let down = -DOWN; down <= DOWN; down++) for (let across = -ACROSS; across <= ACROSS; across++) decor.push(...chunkAt(column + across, row + down).decor);
  return decor;
}

/** Everything in the chunks that can reach into a rectangle. */
export function forestDecorIn(rect: Rect, reach: number): WorldDecor[] {
  const decor: WorldDecor[] = [];
  for (let row = chunkOf(rect.top - reach); row <= chunkOf(rect.bottom + reach); row++) {
    for (let column = chunkOf(rect.left - reach); column <= chunkOf(rect.right + reach); column++) decor.push(...chunkAt(column, row).decor);
  }
  return decor;
}

/** Moves a circle out of every trunk and stone it overlaps. */
export function clearOfForest(circle: Solid) {
  const column = chunkOf(circle.x), row = chunkOf(circle.y), reach = 60;
  const left = chunkOf(circle.x - reach), right = chunkOf(circle.x + reach), top = chunkOf(circle.y - reach), bottom = chunkOf(circle.y + reach);
  for (let cy = Math.min(top, row); cy <= bottom; cy++) for (let cx = Math.min(left, column); cx <= right; cx++) {
    for (const solid of chunkAt(cx, cy).solids) {
      const dx = circle.x - solid.x, dy = circle.y - solid.y, apart = solid.r + circle.r;
      if (Math.abs(dx) >= apart || Math.abs(dy) >= apart) continue;
      const distance = Math.hypot(dx, dy);
      if (distance >= apart) continue;
      circle.x = solid.x + (distance ? dx / distance : 0) * apart;
      circle.y = solid.y + (distance ? dy / distance : 1) * apart;
    }
  }
}

/** The trees that can reach into a rectangle, for the ground and the maps. */
export function forestTreesIn(rect: Rect, reach: number) {
  const trees: ForestProp[] = [];
  for (let row = chunkOf(rect.top - reach); row <= chunkOf(rect.bottom + reach); row++) {
    for (let column = chunkOf(rect.left - reach); column <= chunkOf(rect.right + reach); column++) trees.push(...forestChunkTrees(FOREST_SEED, column, row));
  }
  return trees;
}
export { CHUNK_SIZE as FOREST_CHUNK };

/** What stands where a map's name does, out in the forest: how far east and north of the Town's fountain. Null in the Town. */
export function forestPlaceText(mapId: string, x: number, y: number) {
  if (!isTownMap(mapId) || inTownWalkArea(x, y) || inTownInteriors(x, y, TOWN_INTERIOR_MARGIN)) return null;
  return `X: ${Math.round((x - TOWN_CENTER.x) / 10)} Y: ${Math.round((TOWN_CENTER.y - y) / 10)}`;
}
