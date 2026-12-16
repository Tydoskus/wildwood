import { MAP_IDS } from "../../../../shared/rules";
import { PRESTIGE_PERK_MAX_RANK, prestigePerkRank, type PrestigePerkRanks } from "../../../../shared/prestige-perks";
import type { EnemyKind, RewardType } from "../../enemies";
import type { MapId } from "../../world";
import { farmStatGroup } from "./auto-farm-priority";

export type AutoQuestItem = {
  mapId: string;
  stat: RewardType | null;
  enemy: string;
  count: number;
  target: number;
};

export type AutoQuestFarm = {
  start: (groups: readonly string[], remember?: boolean) => boolean;
  stop: (reason?: string) => void;
  setQuestMode: (enabled: boolean, onOverride?: () => void) => void;
  pauseForQuestTravel: (reason?: string) => void;
  state: () => { active: boolean };
};

/**
 * Chooses the best unlocked campaign map to run next among the active open quests:
 * - Stay on the current map if it already has an active open quest.
 * - Otherwise, pick the unlocked map with the most active open quests (ties go to the earliest campaign map).
 * Returns the map and the unique Auto Farm group keys for every active open quest on that map.
 */
export function pickAutoQuestBatch(
  items: readonly AutoQuestItem[],
  currentMapId: string,
  mapUnlocked: (mapId: MapId) => boolean,
): { mapId: MapId; groups: string[] } | null {
  const open = items.filter(item => item.count < item.target && mapUnlocked(item.mapId as MapId));
  if (!open.length) return null;

  const byMap = new Map<string, AutoQuestItem[]>();
  for (const item of open) {
    const list = byMap.get(item.mapId);
    if (list) list.push(item);
    else byMap.set(item.mapId, [item]);
  }

  let chosenMap: string | null = byMap.has(currentMapId) ? currentMapId : null;
  if (!chosenMap) {
    let bestCount = -1;
    let bestIndex = Infinity;
    for (const [mapId, list] of byMap) {
      const idx = MAP_IDS.indexOf(mapId as (typeof MAP_IDS)[number]);
      const order = idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
      if (list.length > bestCount || (list.length === bestCount && order < bestIndex)) {
        bestCount = list.length;
        bestIndex = order;
        chosenMap = mapId;
      }
    }
  }
  if (!chosenMap) return null;

  const groups: string[] = [];
  for (const item of byMap.get(chosenMap) ?? []) {
    const key = item.stat ? farmStatGroup(item.stat) : (item.enemy as EnemyKind);
    if (key && !groups.includes(key)) groups.push(key);
  }
  return groups.length ? { mapId: chosenMap as MapId, groups } : null;
}

/** Whether the Quick Quests prestige perk is maxed (5/5) and active in play. */
export function autoQuestUnlockedFor(perks: Partial<PrestigePerkRanks> | null | undefined): boolean {
  return prestigePerkRank(perks, "questReduction") >= PRESTIGE_PERK_MAX_RANK;
}

/**
 * Automatically travels between unlocked campaign maps and runs Auto Farm on each
 * active weekly quest's target stat/enemy until every open quest is finished.
 */
export function createAutoQuestController(deps: {
  unlocked: () => boolean;
  activeQuests: () => readonly AutoQuestItem[];
  currentMapId: () => MapId;
  mapUnlocked: (mapId: MapId) => boolean;
  travelTo: (mapId: MapId) => Promise<boolean>;
  isTraveling: () => boolean;
  isBusy: () => boolean;
  autoFarm: AutoQuestFarm;
  showMessage?: (text: string, color?: string) => void;
}) {
  let active = false;
  let travelPending = false;
  let retryDelay = 0;
  let lastMap = "";
  let lastGroupSig = "";

  function stop(message?: string, color?: string, stopFarm = true) {
    if (!active) return;
    active = false;
    travelPending = false;
    retryDelay = 0;
    lastMap = "";
    lastGroupSig = "";
    deps.autoFarm.setQuestMode(false);
    if (stopFarm) deps.autoFarm.stop(message ?? "Auto Quests stopped");
    if (message) deps.showMessage?.(message, color);
  }

  function start() {
    if (!deps.unlocked()) return false;
    const quests = deps.activeQuests();
    if (!quests.length) {
      deps.showMessage?.("All quests complete!", "#8ef08e");
      return false;
    }
    const batch = pickAutoQuestBatch(quests, deps.currentMapId(), deps.mapUnlocked);
    if (!batch) {
      deps.showMessage?.("Unlock a quest map to run Auto Quests.", "#ffd38a");
      return false;
    }
    active = true;
    travelPending = false;
    retryDelay = 0;
    lastMap = "";
    lastGroupSig = "";
    deps.autoFarm.setQuestMode(true, () => {
      // Player manually took over Auto Farm or stopped it: disengage Auto Quests cleanly.
      stop(undefined, undefined, false);
    });
    return true;
  }

  function toggle() {
    if (active) { stop("Auto Quests stopped"); return false; }
    return start();
  }

  /** A player-chosen trip takes priority. Our own trips set travelPending
   * before entering the same teleport or portal code. */
  function travelStarted() {
    if (!travelPending) stop("Auto Quests stopped");
  }

  function update(dt: number) {
    if (!active) return;
    if (!deps.unlocked()) {
      stop("Auto Quests stopped", "#ffd38a");
      return;
    }
    if (retryDelay > 0) {
      retryDelay = Math.max(0, retryDelay - dt);
      return;
    }
    if (travelPending || deps.isTraveling() || deps.isBusy()) return;

    const quests = deps.activeQuests();
    if (!quests.length) {
      stop("All quests complete!", "#8ef08e");
      return;
    }
    const current = deps.currentMapId();
    const batch = pickAutoQuestBatch(quests, current, deps.mapUnlocked);
    if (!batch) {
      stop("Unlock the remaining quest maps to continue.", "#ffd38a");
      return;
    }

    if (current !== batch.mapId) {
      lastMap = "";
      lastGroupSig = "";
      deps.autoFarm.pauseForQuestTravel("Travelling to quest map");
      travelPending = true;
      void deps.travelTo(batch.mapId).then(ok => {
        travelPending = false;
        if (!ok && active) retryDelay = 2;
      }, () => {
        travelPending = false;
        if (active) retryDelay = 2;
      });
      return;
    }

    const groupSig = [...batch.groups].sort().join(",");
    if (!deps.autoFarm.state().active || lastMap !== current || lastGroupSig !== groupSig) {
      const started = deps.autoFarm.start(batch.groups, false);
      if (started) {
        lastMap = current;
        lastGroupSig = groupSig;
      } else {
        retryDelay = 1;
      }
    }
  }

  return {
    start,
    stop: (reason?: string) => stop(reason),
    toggle,
    travelStarted,
    isActive: () => active,
    unlocked: deps.unlocked,
    update,
  };
}
