import { FRONTIER_THEMES } from "./frontier-themes";
import { generateMap, isProceduralMap } from "../../shared/procedural-maps";
import { isGuildHallMap } from "../../shared/guild-hall";
import { isGuildCrossingMap } from "../../shared/guild-crossing";
import { isDungeonMap } from "../../shared/dungeon";
import {
  ADVANCED_LAVA_WASTES_MAP_ID,
  BEGINNER_DESERT_MAP_ID,
  CLOUDSPIRE_MAP_ID,
  INFERNAL_DEPTHS_MAP_ID,
  INTERMEDIATE_SNOWLANDS_MAP_ID,
  SAMURAI_GARDEN_MAP_ID,
  TUTORIAL_FOREST_MAP_ID,
  WATER_REACH_MAP_ID,
  MOONFEN_MAP_ID,
  CRYSTAL_HOLLOWS_MAP_ID, CLOCKWORK_RUINS_MAP_ID, DUSKFALL_ORCHARD_MAP_ID, NEON_BASTION_MAP_ID, VERDANT_CATACOMBS_MAP_ID, ION_CITADEL_MAP_ID,
  EMBER_FOUNDRY_MAP_ID, CRIMSON_KEEP_MAP_ID, SUNKEN_REEF_MAP_ID, STORM_PEAK_MAP_ID, STARFALL_SANCTUM_MAP_ID,
  PYRAMID_VALLEY_MAP_ID, COPPER_CANYON_MAP_ID, MIRROR_GLACIER_MAP_ID, LANTERN_GROVE_MAP_ID, ECLIPSE_VAULT_MAP_ID,
  type MapId,
} from "./world";

export const PORTAL_ARCH_SOURCE = "assets/wildstat/stone-portal-arch.webp";

const PORTAL_DESTINATION_COLORS: Record<MapId, string> = {
  first_steps: "#61e87c",
  home_exterior: "#82e9ff",
  soul_dimension: "#c48cff",
  endless_forest: "#61e87c",
  town: "#ffd27a",
  [TUTORIAL_FOREST_MAP_ID]: "#61e87c",
  [BEGINNER_DESERT_MAP_ID]: "#ffd34d",
  [INTERMEDIATE_SNOWLANDS_MAP_ID]: "#8deeff",
  [ADVANCED_LAVA_WASTES_MAP_ID]: "#ff6258",
  [INFERNAL_DEPTHS_MAP_ID]: "#000000",
  [WATER_REACH_MAP_ID]: "#54e3e9",
  [SAMURAI_GARDEN_MAP_ID]: "#ff83bd",
  [CLOUDSPIRE_MAP_ID]: "#9fdfff",
  [MOONFEN_MAP_ID]: "#82f2c4",
  [CRYSTAL_HOLLOWS_MAP_ID]: "#c3a6ff", [CLOCKWORK_RUINS_MAP_ID]: "#e3b964", [DUSKFALL_ORCHARD_MAP_ID]: "#b8df82", [NEON_BASTION_MAP_ID]: "#56f7ff", [VERDANT_CATACOMBS_MAP_ID]: "#56f7ff", [ION_CITADEL_MAP_ID]: "#56f7ff",
  [EMBER_FOUNDRY_MAP_ID]: "#ff8c42", [CRIMSON_KEEP_MAP_ID]: "#f05478", [SUNKEN_REEF_MAP_ID]: "#4be8d8", [STORM_PEAK_MAP_ID]: "#7eb8ff", [STARFALL_SANCTUM_MAP_ID]: "#e8c46a",
  [PYRAMID_VALLEY_MAP_ID]: FRONTIER_THEMES.pyramid_valley.glow,
  [COPPER_CANYON_MAP_ID]: FRONTIER_THEMES.copper_canyon.glow,
  [MIRROR_GLACIER_MAP_ID]: FRONTIER_THEMES.mirror_glacier.glow,
  [LANTERN_GROVE_MAP_ID]: FRONTIER_THEMES.lantern_grove.glow,
  [ECLIPSE_VAULT_MAP_ID]: FRONTIER_THEMES.eclipse_vault.glow,
};

export function portalDestinationColor(destination: MapId) {
  if (isGuildHallMap(destination)) return "#ffcf6b";
  if (isGuildCrossingMap(destination)) return "#5fe3d6";
  if (isDungeonMap(destination)) return "#c98a4b";
  return isProceduralMap(destination) ? generateMap(destination).palette.path : PORTAL_DESTINATION_COLORS[destination];
}

/** White labels keep Night Forest and the pale Endless portals readable. */
export function portalDestinationTextColor(destination: MapId) {
  return destination === INFERNAL_DEPTHS_MAP_ID || isProceduralMap(destination) ? "#ffffff" : portalDestinationColor(destination);
}

/** Draws the shared pixel-arch marker used by both map sizes. */
export function drawPortalMapMarker(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  destination: MapId,
  unlocked: boolean,
  scale = 1,
) {
  const color = portalDestinationColor(destination);
  const unit = Math.max(1, Math.round(scale));
  context.fillStyle = "#132433";
  context.fillRect(x - 4 * unit, y - 5 * unit, 9 * unit, 8 * unit);
  context.fillStyle = unlocked ? color : "#89949b";
  context.fillRect(x - 3 * unit, y - 5 * unit, 7 * unit, 2 * unit);
  context.fillRect(x - 4 * unit, y - 3 * unit, 2 * unit, 6 * unit);
  context.fillRect(x + 3 * unit, y - 3 * unit, 2 * unit, 6 * unit);
  context.fillStyle = unlocked ? color : "#3f4a50";
  context.fillRect(x - 2 * unit, y - 3 * unit, 5 * unit, 6 * unit);
  if (!unlocked) return;
  context.fillStyle = "#efffff";
  context.fillRect(x, y - 2 * unit, unit, 4 * unit);
}
