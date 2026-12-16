import { formatCompactNumber } from "../../shared/compact-number";
import { ONBOARDING_MAP_ID } from "../../shared/onboarding";
import { isProceduralMap } from "../../shared/procedural-map-core";
import { MAP_IDS } from "../../shared/rules";
import { isSoulMap } from "../../shared/soul-dimension";
import { truePowerScore } from "../../shared/true-power";

const fightingMaps = new Set(MAP_IDS);

/** A duel can take place over a fighting map. The arena takes precedence. */
export function showsMapPower(mapId: string, inArena: boolean) {
  return !inArena && (fightingMaps.has(mapId) || isProceduralMap(mapId) || isSoulMap(mapId) || mapId === ONBOARDING_MAP_ID);
}

export function formatPlayerPower(mapPower: number, onMap = false) {
  return onMap ? formatCompactNumber(mapPower) : String(truePowerScore(mapPower));
}
