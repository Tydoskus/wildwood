import { ONBOARDING_MAP_ID, ONBOARDING_ART_OFFSET } from "../../shared/onboarding";
import { isProceduralMap, type ProceduralMapId } from "../../shared/procedural-maps";
import { isSoulMap, type SoulMapId } from "../../shared/soul-dimension";
import { isGuildHallMap, type GuildHallMapId } from "../../shared/guild-hall";
import { isGuildCrossingMap, type GuildCrossingMapId } from "../../shared/guild-crossing";
import { townWorldLayout } from "./town-world";
import { isTownMap, TOWN_BENCH_POSITION, type TownMapId } from "../../shared/town";
import type { SchoolBuilding } from "../../shared/weapon-mastery";
import { generatedMapContent } from "./procedural-maps";
import { createIonCitadelLayout } from "./ion-layout";
import { createFrontierLayout } from "./frontier-layouts";
import {
  createEmberFoundryLayout,
  createCrimsonKeepLayout,
  createSunkenReefLayout,
  createStormPeakLayout,
  createStarfallSanctumLayout,
} from "./late-campaign-layouts";
import { createVerdantCatacombsLayout } from "./verdant-layout";
import { createNeonBastionLayout } from "./neon-layout";
import { HOME_EXTERIOR_MAP_ID, HOME_BENCH_POSITION, HOME_QUEST_BOARD_POSITION, HOME_RESEARCH_POSITION, HOME_ART_OFFSET, HOME_WORLD_WIDTH, HOME_WORLD_HEIGHT } from "../../shared/home";
import { createExpansionLayout } from "./expansion-layouts";
import { WORLD } from "./constants";
import { CAMPS, ENEMY_TYPES, type EnemyKind } from "./enemies";
import { savedMapDesign } from "./map-design";
import { MAP_EDITOR_GAMEPLAY_OVERRIDES } from "../../shared/map-editor-overrides";
import { evenCampSpacing, isNearRegionSpawns, regionSpawnPoints } from "./region-scatter";
import { gatewayClearings, gatewayLandings, PORTAL_EXIT_SPREAD } from "../../shared/map-gateways";
import { PLAYER_SPAWN } from "../../shared/rules";

export type WorldPath = { x: number; y: number; w: number; h: number };
type WorldDecorPlacement = { x: number; y: number; color?: string };
export type WorldDecor = WorldDecorPlacement & (
  | { type: "tree"; s: number; variant: number }
  | { type: "grass"; variant: number }
  | { type: "petal"; variant: number }
  | { type: "cherryPetal"; variant: number }
  | { type: "cactus"; s: number; variant: number }
  | { type: "rock"; s: number; variant: number }
  | { type: "desertGrass"; variant: number }
  | { type: "snowPine"; s: number }
  | { type: "snowTuft"; variant: number }
  | { type: "station"; s: number; label: "Cooking Fire" | "Slot Upgrades" | "Tech Research" | "Quest Board" | "Ox" | "Smith" | "Card Seller" | "Weapon Seller" | "Armor Seller" | "Trade Chrysanthemum" | SchoolBuilding }
  | { type: "lavaPool"; s: number; variant: number }
  | { type: "lavaRock"; s: number; variant: number }
  | { type: "charredTree"; s: number; variant: number }
  | { type: "coral"; s: number; variant: number }
  | { type: "shell"; s: number; variant: number }
  | { type: "cloud"; s: number; variant: number }
  | { type: "gear"; s: number; variant: number }
  | { type: "pumpkin"; s: number; variant: number }
  | { type: "skyShard"; s: number; variant: number }
  | { type: "glowMushroom"; s: number; variant: number }
  | { type: "lilyPad"; s: number; variant: number }
  /** An ore rock in the Copper Hills (shared/mining.ts): the pack's stone `frame` with its vein's ore in it. */
  | { type: "oreRock"; s: number; node: number; frame: string; flip?: boolean }
  /** A tree in Timberwood (shared/woodcutting.ts): the pack's tree `frame`, a stump while felled. */
  | { type: "woodTree"; s: number; node: number; frame: string; flip?: boolean }
  /** The Starter Chest by the forest spawn (shared/starter-chest.ts), drawn only while the player has not opened it. */
  | { type: "starterChest"; s: number }
  /** A Soul Dimension sprite from its atlas (town-village.ts): village pieces and the wilds' props. */
  /** `sheet: "village"` is the baked demo village's; `dy` draws it that far from its depth point (a house's parts share one depth). */
  | { type: "soulProp"; s: number; frame: string; flip?: boolean; sheet?: "village" | "hall" | "market"; dy?: number;
    /** A guild hall's crest point: the guild's badge, this many units square, centred there. */
    crest?: number;
    /** The Town square's painted signpost (town-signpost.ts), its plank labelled this; it has no sprite. */
    signpost?: string;
    /** Lies flat: drawn with the ground, under everyone, never sorted against them (garden beds, bridges, grass). */
    ground?: boolean;
    /** A shadow: drawn with the ground, every shadow faded together so overlapping ones do not stack darker. */
    shadow?: boolean;
    /** A village door (its index in SOUL_DOORS): drawn as `openFrame` while it stands open. */
    door?: number; openFrame?: string;
    /** The pack's own clips: sprite frames on a loop (fires, the fountain), or a spin in degrees a second (the windmill). */
    anim?: { frames: readonly number[]; times: readonly number[]; length: number }; spin?: number }
);
export type SpawnSite = {
  definition?: import("./enemies").EnemyDefinition;
  id: number;
  x: number;
  y: number;
  campName: string;
  groupAggro?: boolean;
  type: EnemyKind;
  leashRange: number;
  alive: boolean;
  respawnAt: number;
};

type Point = { x: number; y: number };
export const TUTORIAL_FOREST_MAP_ID = "tutorial_forest";
export const BEGINNER_DESERT_MAP_ID = "beginner_desert";
export const INTERMEDIATE_SNOWLANDS_MAP_ID = "intermediate_snowlands";
export const ADVANCED_LAVA_WASTES_MAP_ID = "advanced_lava_wastes";
export const INFERNAL_DEPTHS_MAP_ID = "infernal_depths";
export const WATER_REACH_MAP_ID = "water_reach";
export const SAMURAI_GARDEN_MAP_ID = "samurai_garden";
export const CLOUDSPIRE_MAP_ID = "cloudspire";
export const MOONFEN_MAP_ID = "moonfen";
export const CRYSTAL_HOLLOWS_MAP_ID = "crystal_hollows";
export const CLOCKWORK_RUINS_MAP_ID = "clockwork_ruins";
export const DUSKFALL_ORCHARD_MAP_ID = "duskfall_orchard";
export const NEON_BASTION_MAP_ID = "neon_bastion";
export const VERDANT_CATACOMBS_MAP_ID = "verdant_catacombs";
export const ION_CITADEL_MAP_ID = "ion_citadel";
export const EMBER_FOUNDRY_MAP_ID = "ember_foundry";
export const CRIMSON_KEEP_MAP_ID = "crimson_keep";
export const SUNKEN_REEF_MAP_ID = "sunken_reef";
export const STORM_PEAK_MAP_ID = "storm_peak";
export const STARFALL_SANCTUM_MAP_ID = "starfall_sanctum";
export const PYRAMID_VALLEY_MAP_ID = "pyramid_valley";
export const COPPER_CANYON_MAP_ID = "copper_canyon";
export const MIRROR_GLACIER_MAP_ID = "mirror_glacier";
export const LANTERN_GROVE_MAP_ID = "lantern_grove";
export const ECLIPSE_VAULT_MAP_ID = "eclipse_vault";
/** The Slot Upgrades station, in the Town's smithy (Home, which held it before the Town, is retired). */
export const SLOT_UPGRADES_POSITION = TOWN_BENCH_POSITION;
export type MapId =
  | typeof ONBOARDING_MAP_ID
  | SoulMapId
  | ProceduralMapId
  | GuildHallMapId
  | GuildCrossingMapId
  | TownMapId
  | typeof HOME_EXTERIOR_MAP_ID
  | typeof TUTORIAL_FOREST_MAP_ID
  | typeof BEGINNER_DESERT_MAP_ID
  | typeof INTERMEDIATE_SNOWLANDS_MAP_ID
  | typeof ADVANCED_LAVA_WASTES_MAP_ID
  | typeof INFERNAL_DEPTHS_MAP_ID
  | typeof WATER_REACH_MAP_ID
  | typeof SAMURAI_GARDEN_MAP_ID
  | typeof CLOUDSPIRE_MAP_ID
  | typeof MOONFEN_MAP_ID
  | typeof CRYSTAL_HOLLOWS_MAP_ID | typeof CLOCKWORK_RUINS_MAP_ID | typeof DUSKFALL_ORCHARD_MAP_ID | typeof NEON_BASTION_MAP_ID | typeof VERDANT_CATACOMBS_MAP_ID | typeof ION_CITADEL_MAP_ID
  | typeof EMBER_FOUNDRY_MAP_ID | typeof CRIMSON_KEEP_MAP_ID | typeof SUNKEN_REEF_MAP_ID | typeof STORM_PEAK_MAP_ID | typeof STARFALL_SANCTUM_MAP_ID
  | typeof PYRAMID_VALLEY_MAP_ID | typeof COPPER_CANYON_MAP_ID | typeof MIRROR_GLACIER_MAP_ID | typeof LANTERN_GROVE_MAP_ID | typeof ECLIPSE_VAULT_MAP_ID;

import {
  DESERT_CAMPS, SNOW_CAMPS, LAVA_CAMPS, INFERNAL_CAMPS, WATER_CAMPS, SAMURAI_CAMPS, CLOUDSPIRE_CAMPS, MOONFEN_CAMPS,
  CRYSTAL_HOLLOWS_CAMPS, CLOCKWORK_RUINS_CAMPS, DUSKFALL_ORCHARD_CAMPS, NEON_BASTION_CAMPS, VERDANT_CATACOMBS_CAMPS, ION_CITADEL_CAMPS,
  EMBER_FOUNDRY_CAMPS, CRIMSON_KEEP_CAMPS, SUNKEN_REEF_CAMPS, STORM_PEAK_CAMPS, STARFALL_SANCTUM_CAMPS,
  PYRAMID_VALLEY_CAMPS, COPPER_CANYON_CAMPS, MIRROR_GLACIER_CAMPS, LANTERN_GROVE_CAMPS, ECLIPSE_VAULT_CAMPS,
  type SpawnCamp,
} from "../../shared/enemy-camps";
export type { SpawnCamp } from "../../shared/enemy-camps";

/**
 * Regions may not touch, and keep at least this far apart. Every map is laid out by
 * pushing its centres apart until this and the arrival and boss clearances hold.
 */
const CAMP_CLEARANCE = 20;

function assertCampContracts(camps: readonly SpawnCamp[]) {
  for (const camp of camps) {
    if (!camp.types.length) throw new Error(`${camp.name} has no enemy type.`);
    const rewardTypes = new Set(camp.types.map((type) => ENEMY_TYPES[type].reward.type));
    if (rewardTypes.size !== 1) {
      throw new Error(`${camp.name} mixes reward types: ${[...rewardTypes].join(", ")}.`);
    }
  }
  for (let left = 0; left < camps.length; left += 1) {
    for (let right = left + 1; right < camps.length; right += 1) {
      const first = camps[left];
      const second = camps[right];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      if (distance < first.radius + second.radius + CAMP_CLEARANCE) {
        throw new Error(`${first.name} overlaps ${second.name}.`);
      }
    }
  }
}

/** Decor keeps clear of where enemies actually spawn, not of whole regions: those cover half a map. */
function isNearSpawnCamp(camps: readonly SpawnCamp[], x: number, y: number, padding: number) {
  return isNearRegionSpawns(camps, x, y, padding);
}

/** Near the portals or the arrival in the middle of a campaign map; layouts keep that clear, and the corner too. */
function nearGateways(mapId: MapId, x: number, y: number, radius: number) {
  return gatewayClearings(mapId).some(spot => Math.hypot(x - spot.x, y - spot.y) < radius);
}

function seededUnit(index: number, salt: number) {
  const value = Math.sin(index * 91.713 + salt * 37.119) * 43758.5453;
  return value - Math.floor(value);
}

function stableStringSeed(value: string) {
  let seed = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    seed ^= value.charCodeAt(index);
    seed = Math.imul(seed, 16_777_619);
  }
  return seed >>> 0;
}

function seededCampTypes(camp: SpawnCamp, campIndex: number, mapSeed: number) {
  const types = Array.from({ length: camp.count }, (_, index) => camp.types[index % camp.types.length]);
  if (!mapSeed || types.length < 2) return types;
  for (let index = types.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(seededUnit(index + campIndex * 31, mapSeed + 97) * (index + 1));
    [types[index], types[swapIndex]] = [types[swapIndex], types[index]];
  }
  return types;
}

function createDesertLayout() {
  const decor: WorldDecor[] = [];
  const paths: WorldPath[] = [
    { x: 280, y: 360, w: 3900, h: 150 },
    { x: 1040, y: 430, w: 150, h: 3300 },
    { x: 1050, y: 2380, w: 3000, h: 150 },
    { x: 1960, y: 2380, w: 150, h: 1350 },
  ];
  const isOnRoad = (x: number, y: number, margin = 0) => paths.some((path) =>
    x > path.x - margin && x < path.x + path.w + margin &&
    y > path.y - margin && y < path.y + path.h + margin);

  for (let index = 0; index < 78; index += 1) {
    const x = 90 + seededUnit(index, 1) * (WORLD.w - 180);
    const y = 90 + seededUnit(index, 2) * (WORLD.h - 180);
    if (isOnRoad(x, y, 55) || Math.hypot(x - 360, y - 680) < 340 || nearGateways(BEGINNER_DESERT_MAP_ID, x, y, 340) || isNearSpawnCamp(DESERT_CAMPS, x, y, 70)) continue;
    decor.push({
      type: "cactus",
      x: Math.round(x),
      y: Math.round(y),
      s: .72 + seededUnit(index, 3) * .52,
      variant: index % 4,
    });
  }

  for (let index = 0; index < 125; index += 1) {
    const x = 50 + seededUnit(index, 4) * (WORLD.w - 100);
    const y = 50 + seededUnit(index, 5) * (WORLD.h - 100);
    if (isOnRoad(x, y, 18) || isNearSpawnCamp(DESERT_CAMPS, x, y, 45)) continue;
    decor.push({
      type: "rock",
      x: Math.round(x),
      y: Math.round(y),
      s: .55 + seededUnit(index, 6) * .7,
      variant: index % 3,
    });
  }

  for (let index = 0; index < 310; index += 1) {
    decor.push({
      type: "desertGrass",
      x: Math.round(30 + seededUnit(index, 7) * (WORLD.w - 60)),
      y: Math.round(30 + seededUnit(index, 8) * (WORLD.h - 60)),
      variant: index % 3,
    });
  }

  return { decor, paths };
}

function createSnowLayout() {
  const decor: WorldDecor[] = [

  ];
  const paths: WorldPath[] = [
    { x: 300, y: 600, w: 3800, h: 150 },
    { x: 970, y: 600, w: 150, h: 3150 },
    { x: 1080, y: 2300, w: 2980, h: 150 },
    { x: 2000, y: 2420, w: 150, h: 1250 },
  ];
  const isOnRoad = (x: number, y: number, margin = 0) => paths.some((path) =>
    x > path.x - margin && x < path.x + path.w + margin &&
    y > path.y - margin && y < path.y + path.h + margin);
  for (let index = 0; index < 58; index += 1) {
    const x = 100 + seededUnit(index, 21) * (WORLD.w - 200);
    const y = 100 + seededUnit(index, 22) * (WORLD.h - 200);
    if (isOnRoad(x, y, 70) || Math.hypot(x - 360, y - 770) < 360 || nearGateways(INTERMEDIATE_SNOWLANDS_MAP_ID, x, y, 360) || isNearSpawnCamp(SNOW_CAMPS, x, y, 70)) continue;
    decor.push({ type: "snowPine", x: Math.round(x), y: Math.round(y), s: .62 + seededUnit(index, 23) * .48 });
  }
  for (let index = 0; index < 400; index += 1) {
    const x = 26 + seededUnit(index, 24) * (WORLD.w - 52);
    const y = 26 + seededUnit(index, 25) * (WORLD.h - 52);
    if (!isOnRoad(x, y, 10) && !isNearSpawnCamp(SNOW_CAMPS, x, y, 20)) decor.push({ type: "snowTuft", x: Math.round(x), y: Math.round(y), variant: index % 4 });
  }
  return { decor, paths };
}

function createLavaLayout() {
  const decor: WorldDecor[] = [];
  const paths: WorldPath[] = [
    { x: 300, y: 600, w: 3800, h: 150 },
    { x: 980, y: 600, w: 150, h: 3160 },
    { x: 1090, y: 2300, w: 2970, h: 150 },
    { x: 2000, y: 2420, w: 150, h: 1250 },
    { x: 2980, y: 700, w: 150, h: 1420 },
  ];
  const isOnRoad = (x: number, y: number, margin = 0) => paths.some((path) =>
    x > path.x - margin && x < path.x + path.w + margin &&
    y > path.y - margin && y < path.y + path.h + margin);
  const isNearArrival = (x: number, y: number) => Math.hypot(x - 580, y - 770) < 380 || nearGateways(ADVANCED_LAVA_WASTES_MAP_ID, x, y, 380);
  const isNearMagmalisk = (x: number, y: number) => Math.hypot(x - 4050, y - 4050) < 640;

  for (let index = 0; index < 24; index += 1) {
    const x = 180 + seededUnit(index, 31) * (WORLD.w - 360);
    const y = 180 + seededUnit(index, 32) * (WORLD.h - 360);
    if (isOnRoad(x, y, 150) || isNearArrival(x, y) || isNearMagmalisk(x, y) || isNearSpawnCamp(LAVA_CAMPS, x, y, 95)) continue;
    decor.push({
      type: "lavaPool",
      x: Math.round(x),
      y: Math.round(y),
      s: .62 + seededUnit(index, 33) * .68,
      variant: index % 3,
    });
  }
  const lavaRocks: Extract<WorldDecor, { type: "lavaRock" }>[] = [];
  const lavaRockTarget = 72 * 7;
  for (let index = 0; lavaRocks.length < lavaRockTarget && index < 20_000; index += 1) {
    const x = 90 + seededUnit(index, 34) * (WORLD.w - 180);
    const y = 90 + seededUnit(index, 35) * (WORLD.h - 180);
    const s = .48 + seededUnit(index, 36) * .62;
    const radius = 75 * s;
    if (isOnRoad(x, y, 60) || isNearArrival(x, y) || isNearMagmalisk(x, y) || isNearSpawnCamp(LAVA_CAMPS, x, y, 65)) continue;
    if (lavaRocks.some((rock) => Math.hypot(x - rock.x, y - rock.y) < radius + 75 * rock.s + 6)) continue;
    if (decor.some((item) => item.type === "lavaPool" && Math.hypot(x - item.x, y - item.y) < radius + 150 * item.s + 12)) continue;
    lavaRocks.push({
      type: "lavaRock",
      x: Math.round(x),
      y: Math.round(y),
      s,
      variant: lavaRocks.length % 3,
    });
  }
  decor.push(...lavaRocks);
  for (let index = 0; index < 48; index += 1) {
    const x = 100 + seededUnit(index, 37) * (WORLD.w - 200);
    const y = 100 + seededUnit(index, 38) * (WORLD.h - 200);
    if (isOnRoad(x, y, 80) || isNearArrival(x, y) || isNearMagmalisk(x, y) || isNearSpawnCamp(LAVA_CAMPS, x, y, 75)) continue;
    const s = .72 + seededUnit(index, 39) * .62;
    if (lavaRocks.some((rock) => Math.hypot(x - rock.x, y - rock.y) < 75 * rock.s + 48 * s + 8)) continue;
    decor.push({
      type: "charredTree",
      x: Math.round(x),
      y: Math.round(y),
      s,
      variant: index % 2,
    });
  }
  return { decor, paths };
}

function createNightForestLayout() {
  const decor: WorldDecor[] = [];
  const paths: WorldPath[] = [
    { x: 300, y: 640, w: 900, h: 130 },
    { x: 1040, y: 640, w: 130, h: 850 },
    { x: 1040, y: 1120, w: 1880, h: 130 },
    { x: 2740, y: 1120, w: 130, h: 1360 },
    { x: 2740, y: 2350, w: 1390, h: 130 },
    { x: 3980, y: 2350, w: 130, h: 420 },
    { x: 1810, y: 2350, w: 1060, h: 130 },
    { x: 1810, y: 2350, w: 130, h: 1430 },
    { x: 1810, y: 3570, w: 1320, h: 130 },
    { x: 2990, y: 3570, w: 130, h: 500 },
  ];
  const isOnPath = (x: number, y: number, margin = 0) => paths.some((path) =>
    x > path.x - margin && x < path.x + path.w + margin &&
    y > path.y - margin && y < path.y + path.h + margin);
  const isNearArrival = (x: number, y: number) => Math.hypot(x - 580, y - 770) < 330 || nearGateways(INFERNAL_DEPTHS_MAP_ID, x, y, 330);
  const isNearGloomroot = (x: number, y: number) => Math.hypot(x - 4050, y - 4050) < 660;
  const placed: { x: number; y: number; radius: number }[] = [];
  const placeTrees = (target: number, salt: number) => {
    let count = 0;
    for (let index = 0; count < target && index < 5_000; index += 1) {
      const x = 85 + seededUnit(index, salt) * (WORLD.w - 170);
      const y = 100 + seededUnit(index, salt + 1) * (WORLD.h - 200);
      const s = .68 + seededUnit(index, salt + 2) * .5;
      const radius = 47 * s;
      if (isOnPath(x, y, 62) || isNearArrival(x, y) || isNearSpawnCamp(INFERNAL_CAMPS, x, y, 120) || isNearGloomroot(x, y)) continue;
      if (placed.some((tree) => Math.hypot(x - tree.x, y - tree.y) < radius + tree.radius + 18)) continue;
      placed.push({ x, y, radius });
      decor.push({ type: "tree", x: Math.round(x), y: Math.round(y), s, variant: (index + count) % 16 });
      count += 1;
    }
  };

  placeTrees(166, 51);
  return { decor, paths };
}

function createWaterLayout() {
  const decor: WorldDecor[] = [];
  // Broad sandbars create a readable route while the open blue ground still
  // feels like shallow water instead of a recolored land map.
  const paths: WorldPath[] = [
    { x: 300, y: 640, w: 920, h: 150 },
    { x: 1040, y: 640, w: 150, h: 850 },
    { x: 1040, y: 1120, w: 1900, h: 150 },
    { x: 2760, y: 1120, w: 150, h: 1380 },
    { x: 2760, y: 2350, w: 1370, h: 150 },
    { x: 3980, y: 2350, w: 150, h: 430 },
    { x: 1810, y: 2350, w: 1100, h: 150 },
    { x: 1810, y: 2350, w: 150, h: 1450 },
    { x: 1810, y: 3570, w: 1330, h: 150 },
    { x: 2990, y: 3570, w: 150, h: 520 },
    { x: 2990, y: 3940, w: 1120, h: 150 },
  ];
  const isOnPath = (x: number, y: number, margin = 0) => paths.some((path) =>
    x > path.x - margin && x < path.x + path.w + margin &&
    y > path.y - margin && y < path.y + path.h + margin);
  const isNearArrival = (x: number, y: number) => Math.hypot(x - 580, y - 770) < 330 || nearGateways(WATER_REACH_MAP_ID, x, y, 330);
  const isNearWaterBoss = (x: number, y: number) => Math.hypot(x - 4050, y - 4050) < 700;

  for (let index = 0; index < 130; index += 1) {
    const x = 70 + seededUnit(index, 61) * (WORLD.w - 140);
    const y = 70 + seededUnit(index, 62) * (WORLD.h - 140);
    if (isOnPath(x, y, 42) || isNearArrival(x, y) || isNearSpawnCamp(WATER_CAMPS, x, y, 105) || isNearWaterBoss(x, y)) continue;
    decor.push({
      type: "coral",
      x: Math.round(x),
      y: Math.round(y),
      s: .55 + seededUnit(index, 63) * .72,
      variant: index % 5,
    });
  }
  for (let index = 0; index < 220; index += 1) {
    const x = 45 + seededUnit(index, 64) * (WORLD.w - 90);
    const y = 45 + seededUnit(index, 65) * (WORLD.h - 90);
    if (!isOnPath(x, y, 6) || isNearArrival(x, y) || isNearSpawnCamp(WATER_CAMPS, x, y, 30) || isNearWaterBoss(x, y)) continue;
    decor.push({
      type: "shell",
      x: Math.round(x),
      y: Math.round(y),
      s: .52 + seededUnit(index, 66) * .55,
      variant: index % 4,
    });
  }
  return { decor, paths };
}

function createSamuraiGardenLayout() {
  const decor: WorldDecor[] = [];
  // The path follows the same readable progression route as Water Reach, but
  // wider intersections and a central crossroad make it feel like a formal
  // garden instead of another wilderness corridor.
  const paths: WorldPath[] = [
    { x: 300, y: 640, w: 920, h: 150 },
    { x: 1040, y: 640, w: 150, h: 850 },
    { x: 1040, y: 1120, w: 1900, h: 150 },
    { x: 2760, y: 1120, w: 150, h: 1380 },
    { x: 2760, y: 2350, w: 1370, h: 150 },
    { x: 3980, y: 2350, w: 150, h: 430 },
    { x: 1810, y: 2350, w: 1100, h: 150 },
    { x: 1810, y: 2350, w: 150, h: 1450 },
    { x: 1810, y: 3570, w: 1330, h: 150 },
    { x: 2990, y: 3570, w: 150, h: 520 },
    { x: 2300, y: 1650, w: 150, h: 850 },
    { x: 2300, y: 1650, w: 610, h: 150 },
  ];
  const isOnPath = (x: number, y: number, margin = 0) => paths.some((path) =>
    x > path.x - margin && x < path.x + path.w + margin &&
    y > path.y - margin && y < path.y + path.h + margin);
  const isNearArrival = (x: number, y: number) => Math.hypot(x - 580, y - 770) < 350 || nearGateways(SAMURAI_GARDEN_MAP_ID, x, y, 350);
  const placedTrees: { x: number; y: number; radius: number }[] = [];

  // The cherry artwork reads far wider than the trunk it stands on, so these
  // are sparser and stand further off the path than the old painted trees.
  for (let index = 0; placedTrees.length < 86 && index < 8_000; index += 1) {
    const x = 80 + seededUnit(index, 71) * (WORLD.w - 160);
    const y = 95 + seededUnit(index, 72) * (WORLD.h - 190);
    const s = .7 + seededUnit(index, 73) * .48;
    const radius = 62 * s;
    if (isOnPath(x, y, 132) || isNearArrival(x, y) || isNearSpawnCamp(SAMURAI_CAMPS, x, y, 132)) continue;
    if (placedTrees.some((tree) => Math.hypot(x - tree.x, y - tree.y) < radius + tree.radius + 26)) continue;
    placedTrees.push({ x, y, radius });
    decor.push({ type: "tree", x: Math.round(x), y: Math.round(y), s, variant: placedTrees.length % 16 });
  }

  for (let index = 0; index < 360; index += 1) {
    const x = 35 + seededUnit(index, 74) * (WORLD.w - 70);
    const y = 35 + seededUnit(index, 75) * (WORLD.h - 70);
    if (isNearArrival(x, y) || (!isOnPath(x, y, 18) && seededUnit(index, 76) > .42)) continue;
    decor.push({
      type: "cherryPetal",
      x: Math.round(x),
      y: Math.round(y),
      variant: index % 4,
    });
  }
  return { decor, paths };
}

function createCloudspireLayout() {
  const decor: WorldDecor[] = [];
  // A stepped causeway climbs through five sky courts before reaching the
  // Tempest Kirin's storm platform in the southeast.
  const paths: WorldPath[] = [
    { x: 300, y: 640, w: 920, h: 150 },
    { x: 1040, y: 640, w: 150, h: 980 },
    { x: 1040, y: 1450, w: 2050, h: 150 },
    { x: 2920, y: 1450, w: 150, h: 980 },
    { x: 1980, y: 2280, w: 1090, h: 150 },
    { x: 1980, y: 2280, w: 150, h: 1450 },
    { x: 1980, y: 3570, w: 1250, h: 150 },
    { x: 3060, y: 3570, w: 150, h: 520 },
    { x: 3060, y: 3940, w: 1050, h: 150 },
    { x: 2920, y: 2280, w: 1160, h: 150 },
  ];
  const isOnPath = (x: number, y: number, margin = 0) => paths.some((path) =>
    x > path.x - margin && x < path.x + path.w + margin &&
    y > path.y - margin && y < path.y + path.h + margin);
  const isNearArrival = (x: number, y: number) => Math.hypot(x - 580, y - 770) < 350 || nearGateways(CLOUDSPIRE_MAP_ID, x, y, 350);
  const isNearBoss = (x: number, y: number) => Math.hypot(x - 4050, y - 4050) < 720;

  for (let index = 0; index < 190; index += 1) {
    const x = 55 + seededUnit(index, 81) * (WORLD.w - 110);
    const y = 55 + seededUnit(index, 82) * (WORLD.h - 110);
    if (isOnPath(x, y, 20) || isNearArrival(x, y) || isNearBoss(x, y) || isNearSpawnCamp(CLOUDSPIRE_CAMPS, x, y, 70)) continue;
    decor.push({
      type: "cloud",
      x: Math.round(x),
      y: Math.round(y),
      s: .55 + seededUnit(index, 83) * .85,
      variant: index % 4,
    });
  }
  for (let index = 0; index < 125; index += 1) {
    const x = 45 + seededUnit(index, 84) * (WORLD.w - 90);
    const y = 45 + seededUnit(index, 85) * (WORLD.h - 90);
    if (isOnPath(x, y, 30) || isNearArrival(x, y) || isNearBoss(x, y) || isNearSpawnCamp(CLOUDSPIRE_CAMPS, x, y, 55)) continue;
    decor.push({
      type: "skyShard",
      x: Math.round(x),
      y: Math.round(y),
      s: .62 + seededUnit(index, 86) * .72,
      variant: index % 3,
    });
  }
  return { decor, paths };
}

function createMoonfenLayout() {
  const decor: WorldDecor[] = [];
  // Raised stone walks wind through the flooded marsh toward Miremaw's pool.
  const paths: WorldPath[] = [
    { x: 300, y: 640, w: 1260, h: 150 },
    { x: 1390, y: 640, w: 150, h: 980 },
    { x: 1390, y: 1470, w: 1760, h: 150 },
    { x: 2980, y: 1470, w: 150, h: 1010 },
    { x: 1810, y: 2320, w: 1320, h: 150 },
    { x: 1810, y: 2320, w: 150, h: 1450 },
    { x: 1810, y: 3620, w: 1400, h: 150 },
    { x: 3040, y: 3620, w: 150, h: 470 },
    { x: 3040, y: 3940, w: 1070, h: 150 },
    { x: 2980, y: 2320, w: 1110, h: 150 },
  ];
  const isOnPath = (x: number, y: number, margin = 0) => paths.some((path) =>
    x > path.x - margin && x < path.x + path.w + margin &&
    y > path.y - margin && y < path.y + path.h + margin);
  const isNearArrival = (x: number, y: number) => Math.hypot(x - 580, y - 770) < 350 || nearGateways(MOONFEN_MAP_ID, x, y, 350);
  const isNearBoss = (x: number, y: number) => Math.hypot(x - 4050, y - 4050) < 720;

  for (let index = 0; index < 190; index += 1) {
    const x = 55 + seededUnit(index, 91) * (WORLD.w - 110);
    const y = 55 + seededUnit(index, 92) * (WORLD.h - 110);
    if (isOnPath(x, y, 20) || isNearArrival(x, y) || isNearBoss(x, y) || isNearSpawnCamp(MOONFEN_CAMPS, x, y, 70)) continue;
    decor.push({
      type: "glowMushroom",
      x: Math.round(x),
      y: Math.round(y),
      s: .62 + seededUnit(index, 93) * .8,
      variant: index % 4,
    });
  }
  for (let index = 0; index < 145; index += 1) {
    const x = 45 + seededUnit(index, 94) * (WORLD.w - 90);
    const y = 45 + seededUnit(index, 95) * (WORLD.h - 90);
    if (isOnPath(x, y, 28) || isNearArrival(x, y) || isNearBoss(x, y) || isNearSpawnCamp(MOONFEN_CAMPS, x, y, 55)) continue;
    decor.push({
      type: "lilyPad",
      x: Math.round(x),
      y: Math.round(y),
      s: .65 + seededUnit(index, 96) * .78,
      variant: index % 3,
    });
  }
  return { decor, paths };
}
function createCrystalHollowsLayout() {
  const decor: WorldDecor[] = [];
  // A connected mining loop with five broad galleries and a southeast boss
  // chamber. The return branch avoids retracing the entire progression route.
  const paths: WorldPath[] = [
    { x: 300, y: 640, w: 1280, h: 180 },
    { x: 1400, y: 640, w: 180, h: 2780 },
    { x: 980, y: 1360, w: 600, h: 180 },
    { x: 980, y: 1360, w: 180, h: 2060 },
    { x: 1400, y: 920, w: 1780, h: 180 },
    { x: 3000, y: 920, w: 180, h: 1600 },
    { x: 1400, y: 2340, w: 2520, h: 180 },
    { x: 3740, y: 2340, w: 180, h: 660 },
    { x: 980, y: 3240, w: 1800, h: 180 },
    { x: 2500, y: 3240, w: 180, h: 800 },
    { x: 2500, y: 3860, w: 1640, h: 180 },
    { x: 3960, y: 3860, w: 180, h: 370 },
    { x: 2500, y: 2820, w: 1420, h: 180 },
    { x: 2500, y: 2820, w: 180, h: 600 },
  ];
  const isOnPath = (x: number, y: number, margin = 0) => paths.some((path) =>
    x > path.x - margin && x < path.x + path.w + margin &&
    y > path.y - margin && y < path.y + path.h + margin);
  const isNearArrival = (x: number, y: number) => Math.hypot(x - 580, y - 770) < 350 || nearGateways(CRYSTAL_HOLLOWS_MAP_ID, x, y, 350);
  const isNearBoss = (x: number, y: number) => Math.hypot(x - 4050, y - 4050) < 720;

  for (let index = 0; index < 210; index += 1) {
    const x = 90 + seededUnit(index, 111) * (WORLD.w - 180);
    const y = 130 + seededUnit(index, 112) * (WORLD.h - 260);
    if (isOnPath(x, y, 95) || isNearArrival(x, y) || isNearBoss(x, y) || isNearSpawnCamp(CRYSTAL_HOLLOWS_CAMPS, x, y, 100)) continue;
    // Clustered, differently sized facets read as geodes. Existing procedural
    // shards remain individually movable, scalable, and tintable in the editor.
    decor.push({ type: "rock", x: Math.round(x), y: Math.round(y + 4), s: 1.1, variant: index % 4 });
    for (let facet = 0; facet < 3; facet += 1) {
      decor.push({
        type: "skyShard", x: Math.round(x + (facet - 1) * 17), y: Math.round(y + (facet === 1 ? -5 : 3)),
        s: facet === 1 ? 1.9 + seededUnit(index, 113) * 1.25 : 1 + seededUnit(index + facet, 114) * .7,
        variant: index % 3,
      });
    }
  }
  for (let index = 0; index < 160; index += 1) {
    const x = 45 + seededUnit(index, 115) * (WORLD.w - 90);
    const y = 45 + seededUnit(index, 116) * (WORLD.h - 90);
    if (isOnPath(x, y, 25) || isNearArrival(x, y) || isNearBoss(x, y) || isNearSpawnCamp(CRYSTAL_HOLLOWS_CAMPS, x, y, 55)) continue;
    decor.push({
      type: "rock", x: Math.round(x), y: Math.round(y),
      s: .55 + seededUnit(index, 117) * .8, variant: index % 4,
    });
  }
  return { decor, paths };
}
function createClockworkRuinsLayout() { return createExpansionLayout(false, CLOCKWORK_RUINS_CAMPS); }
function createDuskfallOrchardLayout() { return createExpansionLayout(true, DUSKFALL_ORCHARD_CAMPS); }

export function createWorldLayout(playerSpawn: Point, mapId: MapId = TUTORIAL_FOREST_MAP_ID) {
  if (mapId === ONBOARDING_MAP_ID) return {
    paths: [{ x: 450, y: 380, w: 100, h: 390 }, { x: 415, y: 660, w: 170, h: 130 }].map(path => ({ ...path, x: path.x + ONBOARDING_ART_OFFSET.x, y: path.y + ONBOARDING_ART_OFFSET.y })),
    decor: [
      ...[100, 900].flatMap(x => [170, 420, 760, 1010].map((y, variant) => ({ type: "tree" as const, x, y, s: 1, variant }))),
      ...[220, 780].flatMap(x => [240, 600, 940].map((y, variant) => ({ type: "grass" as const, x, y, variant }))),
      { type: "rock" as const, x: 760, y: 850, s: .75, variant: 0 },
    ].map(item => ({ ...item, x: item.x + ONBOARDING_ART_OFFSET.x, y: item.y + ONBOARDING_ART_OFFSET.y })),
  };
  if (mapId === HOME_EXTERIOR_MAP_ID) return {
    paths: [{ x: 230, y: 344, w: 540, h: 275 }, { x: 400, y: 530, w: 200, h: 140 }, { x: 450, y: 650, w: 100, h: 225 }].map(path => ({ ...path, x: path.x + HOME_ART_OFFSET.x, y: path.y + HOME_ART_OFFSET.y })),
    decor: [
      { type: "station", ...HOME_BENCH_POSITION, s: 1, label: "Slot Upgrades" },
      { type: "station", ...HOME_RESEARCH_POSITION, s: 1, label: "Tech Research" },
      { type: "station", ...HOME_QUEST_BOARD_POSITION, s: 1, label: "Quest Board" },
      ...[100, HOME_WORLD_WIDTH - 100].flatMap(x => [180, 420, 720, 940, HOME_WORLD_HEIGHT - 100].map((y, variant) => ({ type: "tree", x, y, s: 1, variant }))),
    ] as WorldDecor[],
  };
  if (isProceduralMap(mapId)) { const content = generatedMapContent(mapId); return { paths: content.map.paths, decor: content.decor }; }
  if (isTownMap(mapId)) return townWorldLayout(playerSpawn.x, playerSpawn.y);
  // The Soul Dimension is Tutorial Forest's dark mirror: its paths and trees, in the dark (map-design.ts).
  if (isSoulMap(mapId)) return createWorldLayout(playerSpawn, TUTORIAL_FOREST_MAP_ID);
  // A guild hall's decor follows its upgrades (guild-hall-runtime.ts); its ground is baked art.
  if (isGuildHallMap(mapId) || isGuildCrossingMap(mapId)) return { decor: [], paths: [] };
  return clearOfGateways(authoredWorldLayout(playerSpawn, mapId), mapId);
}

/** Ground cover a portal can stand on; anything else is lifted from around the portals and the arrival. */
const FLAT_DECOR = new Set<WorldDecor["type"]>(["grass", "petal", "cherryPetal", "desertGrass", "snowTuft", "shell"]);
/** How far standing decor keeps from a portal's gate or the arrival; a lava pool also keeps its own reach. */
export const GATEWAY_DECOR_CLEARANCE = 150;
export function gatewayDecorReach(item: WorldDecor) {
  return GATEWAY_DECOR_CLEARANCE + (item.type === "lavaPool" ? 150 * item.s : 0);
}
function clearOfGateways<T extends { decor: WorldDecor[]; paths: WorldPath[] }>(layout: T, mapId: MapId): T {
  const clearings = gatewayClearings(mapId), landings = gatewayLandings(mapId);
  if (!clearings.length) return layout;
  // Every point a traveller can land on keeps the same reach as the gates.
  return { ...layout, decor: layout.decor.filter(item => FLAT_DECOR.has(item.type)
    || clearings.every(spot => Math.hypot(item.x - spot.x, item.y - spot.y) >= gatewayDecorReach(item))
      && landings.every(spot => Math.hypot(item.x - spot.x, item.y - spot.y) >= gatewayDecorReach(item) + PORTAL_EXIT_SPREAD)) };
}

type AuthoredMapId = typeof BEGINNER_DESERT_MAP_ID | typeof INTERMEDIATE_SNOWLANDS_MAP_ID | typeof ADVANCED_LAVA_WASTES_MAP_ID
  | typeof INFERNAL_DEPTHS_MAP_ID | typeof WATER_REACH_MAP_ID | typeof SAMURAI_GARDEN_MAP_ID | typeof CLOUDSPIRE_MAP_ID
  | typeof MOONFEN_MAP_ID | typeof CRYSTAL_HOLLOWS_MAP_ID | typeof CLOCKWORK_RUINS_MAP_ID | typeof ION_CITADEL_MAP_ID
  | typeof VERDANT_CATACOMBS_MAP_ID | typeof NEON_BASTION_MAP_ID | typeof DUSKFALL_ORCHARD_MAP_ID
  | typeof EMBER_FOUNDRY_MAP_ID | typeof CRIMSON_KEEP_MAP_ID | typeof SUNKEN_REEF_MAP_ID | typeof STORM_PEAK_MAP_ID | typeof STARFALL_SANCTUM_MAP_ID
  | typeof PYRAMID_VALLEY_MAP_ID | typeof COPPER_CANYON_MAP_ID | typeof MIRROR_GLACIER_MAP_ID | typeof LANTERN_GROVE_MAP_ID | typeof ECLIPSE_VAULT_MAP_ID;

/** Each campaign map's built-in camps and layout, used when no saved design replaces them; the Forest uses CAMPS. */
const AUTHORED_MAPS: Record<AuthoredMapId, { camps: readonly SpawnCamp[]; layout: () => { decor: WorldDecor[]; paths: WorldPath[] } }> = {
  [BEGINNER_DESERT_MAP_ID]: { camps: DESERT_CAMPS, layout: createDesertLayout },
  [INTERMEDIATE_SNOWLANDS_MAP_ID]: { camps: SNOW_CAMPS, layout: createSnowLayout },
  [ADVANCED_LAVA_WASTES_MAP_ID]: { camps: LAVA_CAMPS, layout: createLavaLayout },
  [INFERNAL_DEPTHS_MAP_ID]: { camps: INFERNAL_CAMPS, layout: createNightForestLayout },
  [WATER_REACH_MAP_ID]: { camps: WATER_CAMPS, layout: createWaterLayout },
  [SAMURAI_GARDEN_MAP_ID]: { camps: SAMURAI_CAMPS, layout: createSamuraiGardenLayout },
  [CLOUDSPIRE_MAP_ID]: { camps: CLOUDSPIRE_CAMPS, layout: createCloudspireLayout },
  [MOONFEN_MAP_ID]: { camps: MOONFEN_CAMPS, layout: createMoonfenLayout },
  [CRYSTAL_HOLLOWS_MAP_ID]: { camps: CRYSTAL_HOLLOWS_CAMPS, layout: createCrystalHollowsLayout },
  [CLOCKWORK_RUINS_MAP_ID]: { camps: CLOCKWORK_RUINS_CAMPS, layout: createClockworkRuinsLayout },
  [ION_CITADEL_MAP_ID]: { camps: ION_CITADEL_CAMPS, layout: () => createIonCitadelLayout(ION_CITADEL_CAMPS) },
  [VERDANT_CATACOMBS_MAP_ID]: { camps: VERDANT_CATACOMBS_CAMPS, layout: () => createVerdantCatacombsLayout(VERDANT_CATACOMBS_CAMPS) },
  [NEON_BASTION_MAP_ID]: { camps: NEON_BASTION_CAMPS, layout: () => createNeonBastionLayout(NEON_BASTION_CAMPS) },
  [DUSKFALL_ORCHARD_MAP_ID]: { camps: DUSKFALL_ORCHARD_CAMPS, layout: createDuskfallOrchardLayout },
  [EMBER_FOUNDRY_MAP_ID]: { camps: EMBER_FOUNDRY_CAMPS, layout: () => createEmberFoundryLayout(EMBER_FOUNDRY_CAMPS) },
  [CRIMSON_KEEP_MAP_ID]: { camps: CRIMSON_KEEP_CAMPS, layout: () => createCrimsonKeepLayout(CRIMSON_KEEP_CAMPS) },
  [SUNKEN_REEF_MAP_ID]: { camps: SUNKEN_REEF_CAMPS, layout: () => createSunkenReefLayout(SUNKEN_REEF_CAMPS) },
  [STORM_PEAK_MAP_ID]: { camps: STORM_PEAK_CAMPS, layout: () => createStormPeakLayout(STORM_PEAK_CAMPS) },
  [STARFALL_SANCTUM_MAP_ID]: { camps: STARFALL_SANCTUM_CAMPS, layout: () => createStarfallSanctumLayout(STARFALL_SANCTUM_CAMPS) },
  [PYRAMID_VALLEY_MAP_ID]: { camps: PYRAMID_VALLEY_CAMPS, layout: () => createFrontierLayout("pyramid_valley", PYRAMID_VALLEY_CAMPS) },
  [COPPER_CANYON_MAP_ID]: { camps: COPPER_CANYON_CAMPS, layout: () => createFrontierLayout("copper_canyon", COPPER_CANYON_CAMPS) },
  [MIRROR_GLACIER_MAP_ID]: { camps: MIRROR_GLACIER_CAMPS, layout: () => createFrontierLayout("mirror_glacier", MIRROR_GLACIER_CAMPS) },
  [LANTERN_GROVE_MAP_ID]: { camps: LANTERN_GROVE_CAMPS, layout: () => createFrontierLayout("lantern_grove", LANTERN_GROVE_CAMPS) },
  [ECLIPSE_VAULT_MAP_ID]: { camps: ECLIPSE_VAULT_CAMPS, layout: () => createFrontierLayout("eclipse_vault", ECLIPSE_VAULT_CAMPS) },
};

function authoredWorldLayout(playerSpawn: Point, mapId: MapId) {
  const saved = savedMapDesign(mapId);
  if (saved) {
    return {
      decor: saved.decor.filter(item => item.type !== "station").map((item) => ({ ...item })),
      paths: saved.paths.map((path) => ({ ...path })),
    };
  }
  const authored = AUTHORED_MAPS[mapId as AuthoredMapId];
  if (authored) return authored.layout();
  const decor: WorldDecor[] = [];
  const paths: WorldPath[] = [];
  const centerX = WORLD.w / 2;
  const centerY = WORLD.h / 2;

  paths.push({ x: centerX - 105, y: 0, w: 210, h: WORLD.h });
  paths.push({ x: 0, y: centerY - 105, w: WORLD.w, h: 210 });
  paths.push({ x: 760, y: 840, w: 1640, h: 120 });
  paths.push({ x: 2400, y: 700, w: 1570, h: 120 });
  paths.push({ x: 780, y: 2790, w: 1620, h: 120 });
  paths.push({ x: 2400, y: 2720, w: 1430, h: 120 });
  paths.push({ x: 1500, y: 3950, w: 2100, h: 120 });

  const isOnRoad = (x: number, y: number, margin = 0) => paths.some((path) =>
    x > path.x - margin && x < path.x + path.w + margin &&
    y > path.y - margin && y < path.y + path.h + margin);

  const groveCenters: Point[] = [
    { x: 740, y: 620 }, { x: 1310, y: 520 }, { x: 1990, y: 500 },
    { x: 2860, y: 500 }, { x: 3720, y: 610 }, { x: 4360, y: 930 },
    { x: 560, y: 1390 }, { x: 1190, y: 2250 }, { x: 4100, y: 2360 },
    { x: 620, y: 3020 }, { x: 1390, y: 3650 }, { x: 2640, y: 3670 },
    { x: 4210, y: 3430 }, { x: 780, y: 4320 }, { x: 2440, y: 4380 },
  ];
  const treeOffsets = [
    { x: -118, y: -54 }, { x: 104, y: -66 }, { x: -72, y: 86 }, { x: 126, y: 104 },
  ];
  let treeVariant = 0;
  for (let groveIndex = 0; groveIndex < groveCenters.length; groveIndex += 1) {
    const center = groveCenters[groveIndex];
    for (let offsetIndex = 0; offsetIndex < treeOffsets.length; offsetIndex += 1) {
      const offset = treeOffsets[(offsetIndex + groveIndex) % treeOffsets.length];
      const x = center.x + offset.x;
      const y = center.y + offset.y;
      if (isOnRoad(x, y, 78)) continue;
      if (Math.hypot(x - playerSpawn.x, y - playerSpawn.y) < 430) continue;
      if (isNearSpawnCamp(CAMPS, x, y, 75)) continue;
      decor.push({
        type: "tree",
        x: Math.round(x),
        y: Math.round(y),
        s: [0.82, 0.94, 1.06, 0.88][(groveIndex + offsetIndex) % 4],
        variant: treeVariant++ % 16,
      });
    }
  }

  for (let index = 0; index < 430; index += 1) {
    const x = 24 + seededUnit(index, 101) * (WORLD.w - 48);
    const y = 24 + seededUnit(index, 102) * (WORLD.h - 48);
    if (!isOnRoad(x, y, 8)) decor.push({ type: "grass", x, y, variant: index % 4 });
  }

  for (let index = 0; index < 115; index += 1) {
    const x = 24 + seededUnit(index, 103) * (WORLD.w - 48);
    const y = 24 + seededUnit(index, 104) * (WORLD.h - 48);
    if (!isOnRoad(x, y, 8)) decor.push({ type: "petal", x, y, variant: index % 3 });
  }
  return { decor, paths };
}

/**
 * Where no enemy of a campaign map may spawn: its arrival, its portals, in the forest where new
 * characters start, and the edge of every other region (so two camps' enemies stand apart). Regions
 * overlap some of these; since every map holds eight enemies a stat, their points are drawn
 * around them rather than hoping the draw misses (tests/scenarios/maps.test.ts holds the rules).
 */
const NEIGHBOUR_REGION_GAP = 80;
/** No enemy spawns this close to a map's boss (tests/scenarios/maps.test.ts holds every map to 900). */
const BOSS_ARENA_CLEARANCE = 920;
/** The forest's starter camps (Spitters, Brambles) are the nearest to PLAYER_SPAWN; others keep this far from it. */
const FOREST_STARTER_KINDS = new Set<string>(["Spitter", "Bramble"]);
const FOREST_START_CLEARANCE = 1_250;
const campaignKeepClear = new Map<string, readonly { x: number; y: number; r: number }[]>();
function keepClearFor(mapId: string) {
  let spots = campaignKeepClear.get(mapId);
  if (!spots) {
    const clearings = gatewayClearings(mapId);
    // The boss's arena too: an even camp grows round what it skips, so it is told where the boss stands.
    const boss = savedMapDesign(mapId as MapId)?.gameplay.boss ?? MAP_EDITOR_GAMEPLAY_OVERRIDES[mapId]?.boss ?? { x: 4050, y: 4050 };
    spots = [...clearings.slice(0, -1).map(spot => ({ ...spot, r: 440 })), ...clearings.slice(-1).map(spot => ({ ...spot, r: 480 })),
      ...(mapId === TUTORIAL_FOREST_MAP_ID ? [{ ...PLAYER_SPAWN, r: 480 }] : []), { x: boss.x, y: boss.y, r: BOSS_ARENA_CLEARANCE }];
    campaignKeepClear.set(mapId, spots);
  }
  return spots;
}

export function mapSpawnCamps(mapId: MapId = TUTORIAL_FOREST_MAP_ID): readonly SpawnCamp[] {
  // The Soul Dimension fills the forest's camps with each player's own (soul-dimension-runtime.ts).
  if (mapId === HOME_EXTERIOR_MAP_ID || mapId === ONBOARDING_MAP_ID || isSoulMap(mapId) || isGuildHallMap(mapId) || isGuildCrossingMap(mapId) || isTownMap(mapId)) return [];
  if (isProceduralMap(mapId)) return generatedMapContent(mapId).camps;
  // Every camp's enemies the same distance apart, as far as the map's camps allow (region-scatter.ts).
  const camps = evenCampSpacing(authoredSpawnCamps(mapId));
  return camps.map(camp => ({ ...camp, types: [...camp.types], keepClear: [...keepClearFor(mapId),
    // A new character's first fights are the forest's easiest: every other camp grows away from the start.
    ...(mapId === TUTORIAL_FOREST_MAP_ID && !camp.types.some(type => FOREST_STARTER_KINDS.has(type)) ? [{ ...PLAYER_SPAWN, r: FOREST_START_CLEARANCE }] : []),
    ...camps.filter(other => other !== camp).map(other => ({ x: other.x, y: other.y, r: other.radius + NEIGHBOUR_REGION_GAP }))] }));
}

function authoredSpawnCamps(mapId: MapId): readonly SpawnCamp[] {
  const saved = savedMapDesign(mapId);
  if (saved?.spawnCamps.length) return saved.spawnCamps;
  return AUTHORED_MAPS[mapId as AuthoredMapId]?.camps ?? CAMPS;
}

/** `_boss` is unused: regions are laid out clear of the boss, so nothing is pushed from it. */
export function createSpawnSites(_boss: Point, mapId: MapId = TUTORIAL_FOREST_MAP_ID): SpawnSite[] {
  if (isProceduralMap(mapId)) return generatedMapContent(mapId).sites;
  if (mapId === HOME_EXTERIOR_MAP_ID || mapId === ONBOARDING_MAP_ID || isSoulMap(mapId) || isGuildHallMap(mapId) || isGuildCrossingMap(mapId) || isTownMap(mapId)) return [];
  const sites: SpawnSite[] = [];
  const camps = mapSpawnCamps(mapId);
  assertCampContracts(camps);
  // Keep the opening forest approachable; later maps retain one stable group.
  // Preserve the Desert's existing archer region.
  const groupCamp = mapId === TUTORIAL_FOREST_MAP_ID ? undefined : camps.find((camp) => camp.types.includes("Dune Archer"))
    ?? camps[stableStringSeed(`wildwood-group-aggro:${mapId}`) % camps.length];
  // Tutorial remains deliberately readable. Later maps use a fixed map seed:
  // layouts gain variety, but every client still derives identical sites.
  // This seed is part of the existing world layout, independent of the game's display name.
  const mapSeed = mapId === TUTORIAL_FOREST_MAP_ID ? 0 : stableStringSeed(`wildwood-spawns-v2:${mapId}`);
  let id = 0;
  for (let campIndex = 0; campIndex < camps.length; campIndex += 1) {
    const camp = camps[campIndex];
    const campTypes = seededCampTypes(camp, campIndex, mapSeed);
    // Anywhere in the region. Regions are laid out clear of the arrival and
    // of the boss's arena (tests/scenarios/maps.test.ts holds every map to it), so nothing
    // has to be pushed out of either here.
    const points = regionSpawnPoints(camp, WORLD.w, WORLD.h);
    for (let index = 0; index < camp.count; index += 1) {
      const { x, y } = points[index];
      const type = campTypes[index];
      sites.push({
        id: id++, x, y, campName: camp.name, type,
        groupAggro: camp === groupCamp,
        leashRange: Math.max(camp === groupCamp ? 900 : 420, camp.radius * 0.9),
        alive: false, respawnAt: 0,
      });
    }
  }
  return sites;
}
