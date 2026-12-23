import { DUNGEON_DOOR_MAP_ID, dungeonMapIdFor, DUNGEON_NAME } from "../../../shared/dungeon";
import { NO_KING } from "../../coop/services/dungeon-service";
import type { CoopAccess } from "../../game/runtime/coop-access";
import { createDungeonRuntime } from "../../game/runtime/dungeon/dungeon-runtime";
import type { MapId } from "../../game/world";
import { createDungeonWindow } from "../../ui/dungeon-window";

/** The cave and the window at its door, where the player picks the King's rank. */
export function createDungeon(deps: Omit<Parameters<typeof createDungeonRuntime>[0], "source"> & {
  source: () => CoopAccess["client"];
  /** Repeats pay Starshards once Endless is open. */
  endlessOpen: () => boolean;
  travel: (mapId: MapId) => Promise<boolean>;
  clearInput: () => void;
}) {
  const runtime = createDungeonRuntime(deps);
  const sheet = createDungeonWindow({
    state: () => ({ record: deps.source()?.kingRecord?.() ?? NO_KING, relic: deps.source()?.dungeonRelic?.()?.level ?? 0, endless: deps.endlessOpen() }),
    nowMs: () => deps.source()?.serverNowMs?.() ?? Date.now(),
    async enter(rank) {
      const source = deps.source(), identity = source?.localIdentity?.();
      if (!identity || deps.currentMapId() !== DUNGEON_DOOR_MAP_ID || !await source?.pickKingRank?.(rank)) return false;
      return deps.travel(dungeonMapIdFor(identity) as MapId);
    },
    clearInput: deps.clearInput,
  });
  return {
    ...runtime,
    update(dt: number) { runtime.update(dt); sheet.refresh(); },
    /** Whether the door opens its window rather than being walked through. */
    hasWindow: () => Boolean(deps.source()?.localIdentity?.()),
    openWindow: sheet.open, closeWindow: sheet.close,
    mapName: () => { const rank = runtime.rank(); return rank ? `${DUNGEON_NAME} · Rank ${rank}` : null; },
  };
}
