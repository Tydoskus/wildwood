import { HOME_EXTERIOR_MAP_ID, HOME_WORLD_HEIGHT, HOME_WORLD_WIDTH } from "./home";
import { PLAYER_RADIUS, WORLD_HEIGHT, WORLD_WIDTH } from "./rules";
import { inTownInteriors, TOWN_MAP_ID, TOWN_WALK_AREA, TOWN_WORLD } from "./town";
import { GUILD_HALL_INDOORS_LEFT, GUILD_HALL_WORLD, isGuildHallMap } from "./guild-hall";
import { GUILD_CROSSING_WORLD, isGuildCrossingMap } from "./guild-crossing";
import { DRAGON_MAP, DRAGON_FIELD } from "./dragon-field";
import { DUNGEON_WORLD, isDungeonMap } from "./dungeon";

/** A map's edges. All but the Town start at 0, 0. */
export type WorldBounds = { left: number; top: number; right: number; bottom: number };
const sized = (width: number, height: number): WorldBounds => Object.freeze({ left: 0, top: 0, right: width, bottom: height });
const CAMPAIGN_BOUNDS = sized(WORLD_WIDTH, WORLD_HEIGHT), HOME_BOUNDS = sized(HOME_WORLD_WIDTH, HOME_WORLD_HEIGHT);
const HALL_BOUNDS = sized(GUILD_HALL_WORLD.width, GUILD_HALL_WORLD.height), CROSSING_BOUNDS = sized(GUILD_CROSSING_WORLD.width, GUILD_CROSSING_WORLD.height);
const DRAGON_BOUNDS = sized(DRAGON_FIELD.width, DRAGON_FIELD.height);
const CAVE_BOUNDS = sized(DUNGEON_WORLD.width, DUNGEON_WORLD.height);

/**
 * How big a map's world is, for the server's movement clamp and anything that
 * samples positions. Home, the Town and guild halls have their own sizes; every
 * campaign and Endless map, and the Soul Dimension, share the classic 4800 square.
 */
export function worldBoundsFor(mapId: string | null | undefined): WorldBounds {
  if (mapId === HOME_EXTERIOR_MAP_ID) return HOME_BOUNDS;
  if (mapId === TOWN_MAP_ID) return TOWN_WORLD;
  if (isGuildHallMap(mapId)) return HALL_BOUNDS;
  if (isGuildCrossingMap(mapId)) return CROSSING_BOUNDS;
  if (mapId === DRAGON_MAP) return DRAGON_BOUNDS;
  if (isDungeonMap(mapId)) return CAVE_BOUNDS;
  return CAMPAIGN_BOUNDS;
}
/** A player's position held inside their map. */
export function keepInWorld(mapId: string | null | undefined, x: number, y: number) {
  const { left, top, right, bottom } = worldBoundsFor(mapId);
  return { x: Math.max(left + PLAYER_RADIUS, Math.min(right - PLAYER_RADIUS, x)), y: Math.max(top + PLAYER_RADIUS, Math.min(bottom - PLAYER_RADIUS, y)) };
}
/** Whether a player could stand at a position on their map: a number, and inside it. */
export function inWorld(mapId: string | null | undefined, x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const kept = keepInWorld(mapId, x, y);
  return kept.x === x && kept.y === y;
}
/** The part of a map its players crowd in, which its minimap markers are gathered over: all of it, but in the Town only the Town. */
export const crowdedArea = (mapId: string): WorldBounds => mapId === TOWN_MAP_ID ? TOWN_WALK_AREA : worldBoundsFor(mapId);
/** Whether a map's positions need the wide (32-bit) motion format: only the Town's do. */
export const wideMotionMap = (mapId: string | null | undefined) => mapId === TOWN_MAP_ID;

/**
 * Whether a point is indoors: behind a door, in the rooms a map keeps far from
 * its open ground (the Town's houses, a guild hall's great hall). Maps
 * without doors are all outdoors. Someone on the other side of a door went
 * through it, so they are not walked across the dark between.
 */
export function indoors(mapId: string | null | undefined, x: number, y: number) {
  if (mapId === TOWN_MAP_ID) return inTownInteriors(x, y);
  if (isGuildHallMap(mapId)) return x >= GUILD_HALL_INDOORS_LEFT;
  return false;
}
