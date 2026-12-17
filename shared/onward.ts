import { CAMPAIGN_ENDPOINT, CAMPAIGN_MAPS, endlessStageNumber } from "./campaign-registry";
import { proceduralMapId, proceduralMapNumber } from "./procedural-map-core";
import { MAP_DISPLAY_NAMES } from "./rules";

/**
 * Onward (the Warden II card): the player's own boss kill that opens the next map takes them straight there. The
 * server moves them in the kill report (map-travel.ts travelOnward); the client follows with a one-line cue.
 */

/** The map a boss opens, including the step from the last campaign map into Endless. */
export function nextMapAfter(mapId: string): string | null {
  const number = proceduralMapNumber(mapId);
  if (number !== null) return Number.isSafeInteger(number + 1) ? proceduralMapId(number + 1) : null;
  const index = CAMPAIGN_MAPS.findIndex(map => map.id === mapId);
  if (index < 0) return null;
  return CAMPAIGN_MAPS[index + 1]?.id ?? (mapId === CAMPAIGN_ENDPOINT.mapId ? proceduralMapId(1) : null);
}

/** "Warden II Card: On To Endless 26". */
export function onwardCueText(mapId: string) {
  const number = proceduralMapNumber(mapId);
  const name = number !== null ? `Endless ${endlessStageNumber(number)}` : (MAP_DISPLAY_NAMES[mapId] ?? mapId).replace(/ - \d+$/, "");
  return `Warden II Card: On To ${name}`;
}
