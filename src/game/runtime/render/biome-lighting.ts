import { generateMap, isProceduralMap } from "../../../../shared/procedural-maps";
import { isGuildCrossingMap } from "../../../../shared/guild-crossing";
import { isDungeonMap } from "../../../../shared/dungeon";
import { isGuildHallMap } from "../../../../shared/guild-hall";
import { parseHexColor } from "./webgl-static-world-layer";
import {
  ADVANCED_LAVA_WASTES_MAP_ID,
  BEGINNER_DESERT_MAP_ID,
  CLOCKWORK_RUINS_MAP_ID,
  CLOUDSPIRE_MAP_ID,
  CRYSTAL_HOLLOWS_MAP_ID,
  DUSKFALL_ORCHARD_MAP_ID,
  INFERNAL_DEPTHS_MAP_ID,
  INTERMEDIATE_SNOWLANDS_MAP_ID,
  ION_CITADEL_MAP_ID,
  EMBER_FOUNDRY_MAP_ID,
  CRIMSON_KEEP_MAP_ID,
  SUNKEN_REEF_MAP_ID,
  STORM_PEAK_MAP_ID,
  STARFALL_SANCTUM_MAP_ID,
  PYRAMID_VALLEY_MAP_ID, COPPER_CANYON_MAP_ID, MIRROR_GLACIER_MAP_ID, LANTERN_GROVE_MAP_ID, ECLIPSE_VAULT_MAP_ID,
  MOONFEN_MAP_ID,
  NEON_BASTION_MAP_ID,
  SAMURAI_GARDEN_MAP_ID,
  TUTORIAL_FOREST_MAP_ID,
  VERDANT_CATACOMBS_MAP_ID,
  WATER_REACH_MAP_ID,
  type MapId,
} from "../../world";

/**
 * Subtle per-biome atmospheric light tint [r, g, b, strength] applied in the WebGPU
 * sprite shader so stone portals, props, and actors naturally share each map's lighting
 * without distorting palette identity.
 */
export type BiomeGrade = readonly [number, number, number, number];

const NEUTRAL: BiomeGrade = [1, 1, 1, 0];

const BIOME_GRADES: Partial<Record<MapId, BiomeGrade>> = {
  town: [1.04, 1.01, 0.94, 0.08],
  endless_forest: [1.04, 1.01, 0.94, 0.08],
  home_exterior: [1.04, 1.01, 0.94, 0.08],
  first_steps: [1.03, 1.02, 0.95, 0.07],
  [TUTORIAL_FOREST_MAP_ID]: [1.02, 1.03, 0.94, 0.08],
  [BEGINNER_DESERT_MAP_ID]: [1.10, 1.02, 0.86, 0.14],
  [INTERMEDIATE_SNOWLANDS_MAP_ID]: [0.88, 0.97, 1.12, 0.14],
  [ADVANCED_LAVA_WASTES_MAP_ID]: [1.14, 0.90, 0.80, 0.16],
  [INFERNAL_DEPTHS_MAP_ID]: [0.80, 0.84, 1.12, 0.16],
  soul_dimension: [0.88, 0.82, 1.14, 0.15],
  [WATER_REACH_MAP_ID]: [1.06, 1.03, 0.92, 0.13],
  [SAMURAI_GARDEN_MAP_ID]: [1.08, 0.96, 1.01, 0.10],
  [CLOUDSPIRE_MAP_ID]: [0.92, 0.98, 1.10, 0.12],
  [MOONFEN_MAP_ID]: [0.85, 1.08, 1.02, 0.13],
  [CRYSTAL_HOLLOWS_MAP_ID]: [0.92, 0.90, 1.12, 0.13],
  [CLOCKWORK_RUINS_MAP_ID]: [1.08, 0.99, 0.88, 0.12],
  [DUSKFALL_ORCHARD_MAP_ID]: [1.09, 0.96, 0.86, 0.12],
  [NEON_BASTION_MAP_ID]: [0.88, 1.04, 1.12, 0.12],
  [VERDANT_CATACOMBS_MAP_ID]: [0.86, 1.08, 0.96, 0.13],
  [ION_CITADEL_MAP_ID]: [0.88, 1.02, 1.12, 0.12],
  [EMBER_FOUNDRY_MAP_ID]: [1.14, 0.94, 0.84, 0.14],
  [CRIMSON_KEEP_MAP_ID]: [1.10, 0.86, 0.94, 0.14],
  [SUNKEN_REEF_MAP_ID]: [0.84, 1.08, 1.12, 0.13],
  [STORM_PEAK_MAP_ID]: [0.88, 0.96, 1.14, 0.13],
  [STARFALL_SANCTUM_MAP_ID]: [0.92, 0.90, 1.16, 0.14],
  [PYRAMID_VALLEY_MAP_ID]: [1.08, 1.02, 0.91, 0.12],
  [COPPER_CANYON_MAP_ID]: [1.12, 0.96, 0.86, 0.14],
  [MIRROR_GLACIER_MAP_ID]: [0.87, 1.03, 1.13, 0.13],
  [LANTERN_GROVE_MAP_ID]: [1.12, 0.94, 1.02, 0.11],
  [ECLIPSE_VAULT_MAP_ID]: [0.98, 0.89, 1.15, 0.14],
};

export function biomeGradeForMap(mapId: MapId): BiomeGrade {
  if (isGuildHallMap(mapId)) return [1.04, 1.01, 0.95, 0.07];
  if (isGuildCrossingMap(mapId)) return [0.90, 0.94, 1.12, 0.11];
  if (isDungeonMap(mapId)) return [0.94, 0.90, 0.88, 0.14];
  const preset = BIOME_GRADES[mapId];
  if (preset) return preset;
  if (isProceduralMap(mapId)) {
    const [r, g, b] = parseHexColor(generateMap(mapId).palette.ground);
    // Lift around neutral 1.0 so procedural maps lend a gentle atmospheric bias without darkening sprites.
    const avg = (r + g + b) / 3 || 0.5;
    return [
      Math.max(0.84, Math.min(1.14, 1 + (r - avg) * 0.45)),
      Math.max(0.84, Math.min(1.14, 1 + (g - avg) * 0.45)),
      Math.max(0.84, Math.min(1.14, 1 + (b - avg) * 0.45)),
      0.11,
    ];
  }
  return NEUTRAL;
}
