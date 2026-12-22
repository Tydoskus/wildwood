import { DUNGEON_DOOR_MAP_ID, dungeonMapIdFor, DUNGEON_NAME } from "../../../shared/dungeon";
import { dungeonDepths } from "../../../shared/dungeon-depth";
import { NO_RELIC } from "../../coop/services/dungeon-service";
import type { CoopAccess } from "../../game/runtime/coop-access";
import { createDungeonRuntime } from "../../game/runtime/dungeon/dungeon-runtime";
import type { MapId } from "../../game/world";
import { createDungeonWindow } from "../../ui/dungeon-window";

/** The cave and the window at its door, which opens once the player has depths to choose from. */
export function createDungeon(deps: Omit<Parameters<typeof createDungeonRuntime>[0], "source"> & {
  source: () => CoopAccess["client"];
  /** The furthest Endless map open to this player, 0 before Endless. */
  openEndless: () => number;
  travel: (mapId: MapId) => Promise<boolean>;
  clearInput: () => void;
}) {
  const runtime = createDungeonRuntime(deps);
  const relic = () => deps.source()?.dungeonRelic?.() ?? NO_RELIC;
  const depths = () => dungeonDepths(deps.openEndless(), relic().deepest);
  const sheet = createDungeonWindow({
    state: () => { const open = depths(); return open && { depths: open, relic: relic() }; },
    nowMs: () => deps.source()?.serverNowMs?.() ?? Date.now(),
    async enter(depth) {
      const source = deps.source(), identity = source?.localIdentity?.();
      if (!identity || deps.currentMapId() !== DUNGEON_DOOR_MAP_ID || !await source?.pickDungeonDepth?.(depth)) return false;
      return deps.travel(dungeonMapIdFor(identity) as MapId);
    },
    clearInput: deps.clearInput,
  });
  return {
    ...runtime,
    update(dt: number) { runtime.update(dt); sheet.refresh(); },
    /** Whether the door opens its window rather than being walked through. */
    hasWindow: () => depths() !== null,
    openWindow: sheet.open, closeWindow: sheet.close,
    mapName: () => { const depth = runtime.depth(); return depth ? `${DUNGEON_NAME} · Depth ${depth}` : null; },
  };
}
