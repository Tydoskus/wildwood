import { ROOTBOUND_CROWN } from "./items";
import { TOWN_CENTER, TOWN_FEET_OFFSET, TOWN_MAP_ID } from "./town";

/**
 * The Rootbound Hollow: a cave just outside the Town. Each player has a cave of their own, named after them;
 * the server runs its enemies, so more players can stand in one.
 */
export const DUNGEON_NAME = "Rootbound Hollow";
export const DUNGEON_MAP_PREFIX = "dungeon_root_";
export type DungeonMapId = `dungeon_root_${string}`;
export const isDungeonMap = (mapId: unknown): mapId is DungeonMapId => typeof mapId === "string" && /^dungeon_root_[0-9a-f]{16}$/.test(mapId);
/** The cave of the player with this identity (hex, with or without 0x). */
export const dungeonMapIdFor = (identityHex: string): DungeonMapId =>
  `${DUNGEON_MAP_PREFIX}${identityHex.replace(/^0x/, "").toLowerCase().slice(0, 16)}`;

export type Point = { x: number; y: number };
/** From an actor's point to its feet, as in the Town. */
export const DUNGEON_FEET = TOWN_FEET_OFFSET;

/** The cave mouth outside the Town's east fence, by the river: where it stands, how near opens it, and where leaving puts a player. */
export const DUNGEON_DOOR_MAP_ID = TOWN_MAP_ID;
export const DUNGEON_DOOR = Object.freeze({ x: TOWN_CENTER.x + 1_175, y: TOWN_CENTER.y + 270, reach: 46, serverReach: 180 });
export const DUNGEON_DOOR_OUTSIDE = Object.freeze({ x: DUNGEON_DOOR.x, y: DUNGEON_DOOR.y + 88 });
/** The ground kept clear for the mouth and the way up to it. */
export const DUNGEON_DOOR_CLEARING = Object.freeze({ left: DUNGEON_DOOR.x - 135, right: DUNGEON_DOOR.x + 135, top: DUNGEON_DOOR.y - 210, bottom: DUNGEON_DOOR.y + 120 });

export const DUNGEON_WORLD = Object.freeze({ width: 2_400, height: 3_600 });
export const DUNGEON_ARRIVAL = Object.freeze({ x: 1_200, y: 3_090 });
/** The way back out, at the south end. */
export const DUNGEON_EXIT = Object.freeze({ x: 1_200, y: 3_352, width: 132, height: 132, depth: 3_352 });

/** Open floor: everything within `r` of the line between two points. */
export type CaveSpace = { x1: number; y1: number; x2: number; y2: number; r: number };
const ENTRANCE: CaveSpace = { x1: 1_060, y1: 3_160, x2: 1_340, y2: 3_160, r: 240 };
const TUNNEL: CaveSpace = { x1: 1_200, y1: 3_000, x2: 1_090, y2: 2_500, r: 112 };
const PACK_ROOM: CaveSpace = { x1: 960, y1: 2_230, x2: 1_360, y2: 2_230, r: 380 };
/** The tunnel to the boss as far as the roots across it, and past them. */
const ROOT_TUNNEL_SHUT: CaveSpace = { x1: 1_270, y1: 1_900, x2: 1_262, y2: 1_838, r: 112 };
const ROOT_TUNNEL: CaveSpace = { x1: 1_270, y1: 1_900, x2: 1_200, y2: 1_420, r: 112 };
const BOSS_ROOM: CaveSpace = { x1: 960, y1: 930, x2: 1_440, y2: 930, r: 520 };
export const CAVE_SPACES: readonly CaveSpace[] = [ENTRANCE, TUNNEL, PACK_ROOM, ROOT_TUNNEL, BOSS_ROOM];
const SHUT_SPACES: readonly CaveSpace[] = [ENTRANCE, TUNNEL, PACK_ROOM, ROOT_TUNNEL_SHUT];
/** Where the roots block the tunnel until the pack is dead. */
export const DUNGEON_ROOT_GATE = Object.freeze({ x: 1_244, y: 1_716 });
/** Deeper into the cave: still shut. */
export const DUNGEON_DEEPER = Object.freeze({ x: 1_200, y: 418 });

const nearestOn = (space: CaveSpace, x: number, y: number) => {
  const dx = space.x2 - space.x1, dy = space.y2 - space.y1, length = dx * dx + dy * dy;
  const at = length ? Math.max(0, Math.min(1, ((x - space.x1) * dx + (y - space.y1) * dy) / length)) : 0;
  return { x: space.x1 + dx * at, y: space.y1 + dy * at };
};

/** How far a point is outside the cave's floor (negative inside). */
export function caveDistance(x: number, y: number, spaces: readonly CaveSpace[] = CAVE_SPACES) {
  let best = Infinity;
  for (const space of spaces) {
    const near = nearestOn(space, x, y);
    best = Math.min(best, Math.hypot(x - near.x, y - near.y) - space.r);
  }
  return best;
}

/** The nearest point an actor of radius `r` can stand on. `open`: the roots to the boss are gone. */
export function keepInCave(x: number, y: number, r: number, open: boolean): Point {
  let gap = Infinity, result = { x, y };
  for (const space of open ? CAVE_SPACES : SHUT_SPACES) {
    const near = nearestOn(space, x, y), distance = Math.hypot(x - near.x, y - near.y), room = space.r - r;
    if (distance <= room) return { x, y };
    if (distance - room < gap) {
      gap = distance - room;
      result = { x: near.x + (x - near.x) / distance * room, y: near.y + (y - near.y) / distance * room };
    }
  }
  return result;
}

export type DungeonFoeKind = "Rootling" | "Barkback" | "Sporecap" | "Rootbound King";
export type DungeonAttackKind = "lunge" | "slam" | "spore" | "roots" | "crush" | "chase" | "star" | "starTurned";
/**
 * An attack, marked on the floor for `windup` seconds before it lands. `lane`: a strip from the foe; `circle`: a
 * round of `size` at the aim (`own`: round the foe itself).
 */
export type DungeonAttack = {
  shape: "lane" | "circle"; windup: number; size: number; length: number; own?: boolean;
  /** Seconds the foe stands still after it lands, open to be hit. */
  rest: number;
  /** Share of the foe's damage. */
  power: number;
  /** The foe itself ends at the aim. */
  moves?: boolean;
};
export const DUNGEON_ATTACKS: Readonly<Record<DungeonAttackKind, DungeonAttack>> = Object.freeze({
  lunge: { shape: "lane", windup: .8, size: 36, length: 250, rest: 1.1, power: 1, moves: true },
  slam: { shape: "circle", windup: 1.15, size: 150, length: 0, own: true, rest: 1.3, power: 1.6 },
  spore: { shape: "circle", windup: 1.1, size: 88, length: 0, rest: 1.5, power: .9 },
  roots: { shape: "lane", windup: 1.15, size: 46, length: 980, rest: 1, power: 1 },
  crush: { shape: "circle", windup: 1.3, size: 176, length: 0, rest: 1.7, power: 1.5, moves: true },
  chase: { shape: "circle", windup: .85, size: 84, length: 0, rest: 1.2, power: .7 },
  star: { shape: "lane", windup: 1, size: 38, length: 460, rest: 1.4, power: .9 },
  starTurned: { shape: "lane", windup: 1, size: 38, length: 460, rest: 1.4, power: .9 },
});

export type DungeonFoeDefinition = {
  kind: DungeonFoeKind;
  /** Body size against its art's own size, and its radius for hits and spacing. */
  radius: number;
  speed: number;
  /** How near a player it wants to stand, and how near it starts an attack. */
  keep: number; range: number;
  /** Seconds between its attacks, at least. */
  pause: number;
  /** Health, in seconds of the player's own damage, and the share of their health a plain hit takes past armor. */
  seconds: number; bite: number;
  /** What its kill pays for, against the strongest enemy of the player's map. */
  worth: number;
  boss?: boolean;
};
export const DUNGEON_FOES: Readonly<Record<DungeonFoeKind, DungeonFoeDefinition>> = Object.freeze({
  Rootling: { kind: "Rootling", radius: 19, speed: 172, keep: 120, range: 190, pause: 1.1, seconds: 4, bite: .07, worth: .8 },
  Barkback: { kind: "Barkback", radius: 30, speed: 112, keep: 64, range: 104, pause: 1.6, seconds: 9, bite: .07, worth: 2 },
  Sporecap: { kind: "Sporecap", radius: 20, speed: 138, keep: 300, range: 430, pause: 1.6, seconds: 3.5, bite: .07, worth: .7 },
  "Rootbound King": { kind: "Rootbound King", radius: 62, speed: 104, keep: 150, range: 900, pause: .7, seconds: 90, bite: .14, worth: 0, boss: true },
});

/** Who stands where when a run starts. The first five are the pack; the boss is last. */
export const DUNGEON_SPAWNS: readonly { kind: DungeonFoeKind; x: number; y: number }[] = Object.freeze([
  { kind: "Rootling", x: 1_010, y: 2_250 },
  { kind: "Rootling", x: 1_300, y: 2_270 },
  { kind: "Barkback", x: 1_165, y: 2_160 },
  { kind: "Sporecap", x: 1_020, y: 2_030 },
  { kind: "Sporecap", x: 1_370, y: 2_060 },
  { kind: "Rootbound King", x: 1_200, y: 860 },
]);
export const DUNGEON_BOSS_INDEX = DUNGEON_SPAWNS.length - 1;
/** How near a player wakes the pack or the boss, and how far everyone must be for them to go back and heal. */
export const DUNGEON_WAKE = Object.freeze({ pack: 430, boss: 470 });
export const DUNGEON_LEASH = Object.freeze({ pack: 860, boss: 800 });

/** The boss's loot, as the Map Guide lists it. */
export const DUNGEON_LOOK = ROOTBOUND_CROWN;
export const DUNGEON_LOOT = Object.freeze({
  /** Gold and ore every kill pays. */
  gold: 12, ore: 2,
  /** One kill in this many drops the crown. */
  lookOneIn: 8,
});
/** A run left alone this long starts over. */
export const DUNGEON_RUN_KEPT_MS = 15 * 60_000;
