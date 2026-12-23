import { FOREST_SIZE } from "../../shared/world-chunks";
import { ONBOARDING_MAP_ID, ONBOARDING_WORLD } from "../../shared/onboarding";
import { worldBoundsFor } from "../../shared/world-bounds";

/** The endless forest (shared/world-chunks.ts): a local test for now, which only this client knows of. */
export const FOREST_MAP_ID = "endless_forest";
export const isForestMap = (mapId: string): mapId is typeof FOREST_MAP_ID => mapId === FOREST_MAP_ID;

/** Maps the server has no part in: nothing done on them is sent to it. */
export const isClientOnlyMap = (mapId: string) => mapId === ONBOARDING_MAP_ID || isForestMap(mapId);

/** A map's size, the client's own maps included. */
export function clientWorldBounds(mapId: string): { width: number; height: number } {
  if (mapId === ONBOARDING_MAP_ID) return ONBOARDING_WORLD;
  return isForestMap(mapId) ? { width: FOREST_SIZE, height: FOREST_SIZE } : worldBoundsFor(mapId);
}
