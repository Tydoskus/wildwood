import { chunkOf, type Point } from "../../../../shared/world-chunks";
import { ONBOARDING_MAP_ID } from "../../../../shared/onboarding";
import { TOWN_FEET_OFFSET } from "../../../../shared/town";
import { FOREST_MAP_ID, isForestMap } from "../../client-maps";
import { clearOfForest, forestFirstClearing, forestWindowDecor } from "../../endless-forest";
import type { MapId, WorldDecor } from "../../world";
import type { PlayerState } from "../types";

const FEET_RADIUS = 12;

/**
 * Where `?forest` in the address starts the endless forest: a clearing in its middle, or that many units from it with
 * `?forest=5000,-2000`. Null without it, and always outside a local test.
 */
export function forestTestStart(search: string, localTesting: boolean): Point | null {
  const asked = localTesting ? new URLSearchParams(search).get("forest") : null;
  if (asked === null) return null;
  const [east = 0, south = 0] = asked.split(",").map(part => Number(part) || 0);
  const start = forestFirstClearing();
  return { x: start.x + east, y: start.y + south };
}

/** Out of the test the way it was entered: the page again without `?forest`, back where the server has the player. */
export async function leaveForestTest() {
  location.assign(location.pathname);
  return true;
}

/** The endless forest on the client: brings chunks in round the player as they walk, and keeps them out of trunks and stones. */
export function createForestRuntime(deps: {
  start: Point | null;
  player: PlayerState;
  decor: WorldDecor[];
  currentMapId: () => MapId;
  loadMap: (mapId: MapId, x: number, y: number) => void;
  invalidateDepthOrder: () => void;
}) {
  const { player, decor } = deps;
  let { start } = deps, shown = "";
  return {
    update() {
      // A new character finishes the tutorial first.
      if (start && deps.currentMapId() !== ONBOARDING_MAP_ID) {
        const { x, y } = start;
        start = null;
        deps.loadMap(FOREST_MAP_ID, x, y);
      }
      if (!isForestMap(deps.currentMapId())) { shown = ""; return; }
      const key = `${chunkOf(player.x)}:${chunkOf(player.y)}`;
      if (key !== shown) {
        shown = key;
        decor.splice(0, decor.length, ...forestWindowDecor(player.x, player.y));
        deps.invalidateDepthOrder();
      }
      const feet = { x: player.x, y: player.y + TOWN_FEET_OFFSET, r: FEET_RADIUS };
      clearOfForest(feet);
      player.x = feet.x;
      player.y = feet.y - TOWN_FEET_OFFSET;
    },
  };
}
