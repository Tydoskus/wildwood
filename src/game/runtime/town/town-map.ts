import { MINING_NODES } from "../../../../shared/mining";
import { inTownInteriors, TOWN_DOORS, TOWN_INTERIOR_MARGIN, TOWN_WALK_AREA } from "../../../../shared/town";
import { WOOD_TREE_NODES } from "../../../../shared/woodcutting";
import { fishingScene } from "./fishing-scene";
import { miningScene } from "./mining-scene";
import { ORE_COLORS } from "./ore-rock-renderer";
import { LOG_COLORS } from "./wood-tree-renderer";
import type { createChangeSignature } from "../render/change-signature";
import { woodcuttingScene } from "./woodcutting-scene";

/**
 * The whole Town in one small picture, for the minimap and the World Map: everything inside the walls as the world
 * draws it. Bake it again (scripts/art/bake-town-map.mjs) whenever the Town's layout or art changes.
 */
export const TOWN_MAP_SOURCE = "assets/wildstat/town-map.webp";
/** World units to a pixel of the picture. */
export const TOWN_MAP_UNITS = 8;
/** The same picture, sharper, for the World Map's Town page: loaded when that page first opens. */
export const TOWN_MAP_LARGE_SOURCE = "assets/wildstat/town-map-large.webp";
export const TOWN_MAP_LARGE_UNITS = 4;
export const TOWN_MAP_AREA = Object.freeze({
  x: TOWN_WALK_AREA.left, y: TOWN_WALK_AREA.top, w: TOWN_WALK_AREA.right - TOWN_WALK_AREA.left, h: TOWN_WALK_AREA.bottom - TOWN_WALK_AREA.top,
});

/** Where someone shows on a map of the Town: where they stand, or at their building's door while they are in its room. */
export function townMapPoint(x: number, y: number): { x: number; y: number } {
  if (!inTownInteriors(x, y, TOWN_INTERIOR_MARGIN)) return { x, y };
  const offCentre = (door: (typeof TOWN_DOORS)[number]) => Math.hypot(x - (door.room.left + door.room.right) / 2, y - (door.room.top + door.room.bottom) / 2);
  return TOWN_DOORS.reduce((nearest, door) => offCentre(door) < offCentre(nearest) ? door : nearest).outside;
}

/** Ore rocks, trees and fishing spots: a mark each in its own colour, faded while a rock is bare or a tree felled. */
export function drawTownMapNodes(draw: CanvasRenderingContext2D, at: (x: number, y: number) => readonly [number, number], fishSize: number, nodeSize = 2) {
  const mark = (x: number, y: number, color: string, size: number, faded = false) => {
    const [px, py] = at(x, y), half = size / 2;
    draw.globalAlpha = faded ? .35 : 1;
    draw.fillStyle = "#101010"; draw.fillRect(px - half - 1, py - half - 1, size + 2, size + 2);
    draw.fillStyle = color; draw.fillRect(px - half, py - half, size, size);
  };
  for (const node of MINING_NODES) mark(node.x, node.y, ORE_COLORS[node.ore].light, nodeSize, miningScene.bare.has(node.id));
  for (const tree of WOOD_TREE_NODES) mark(tree.x, tree.y, LOG_COLORS[tree.log].face, nodeSize, woodcuttingScene.felled.has(tree.id));
  for (const spot of fishingScene.spots) mark(spot.x, spot.y, "#9fe3ff", fishSize);
  draw.globalAlpha = 1;
}

/** Adds all that `drawTownMapNodes` draws from. */
export function signTownMapNodes(inputs: ReturnType<typeof createChangeSignature>) {
  for (const node of MINING_NODES) inputs.add(Number(miningScene.bare.has(node.id)));
  for (const tree of WOOD_TREE_NODES) inputs.add(Number(woodcuttingScene.felled.has(tree.id)));
  inputs.add(fishingScene.spots.length);
  for (const spot of fishingScene.spots) inputs.add(spot.x).add(spot.y);
}
