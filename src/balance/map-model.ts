import { defaultBalanceSettings, resolveMapBalance } from "../../shared/map-balance";
import type { BalanceSettings, MapBalanceSnapshot } from "../../shared/map-balance-types";
import { endlessStageNumber } from "../../shared/campaign-registry";
import { endlessSiteLane, generateMap, generatedBossStats, isProceduralMap, proceduralMapId, proceduralMapNumber, type ProceduralMapId } from "../../shared/procedural-maps";
import type { BalanceSimulationConfig } from "./simulator";
import { campaignMapTargetSeconds } from "../../shared/campaign-pacing";
import { BALANCE_LATE_BOSS_TARGET_DURATION_SHARE, BALANCE_LATE_BOSS_TARGET_MAX_SECONDS, MAP_DISPLAY_NAMES } from "../../shared/rules";
import type { RewardType } from "../game/enemies";
import { createGameBootstrap } from "../game/runtime/game-bootstrap";
import { BOSSES, BOSS_KINDS, type BossKind } from "../game/runtime/boss/boss-registry";
import { ADVANCED_LAVA_WASTES_MAP_ID, TUTORIAL_FOREST_MAP_ID, type CampaignMapId, type SpawnSite } from "../game/world";

export const BALANCE_MAP_IDS: readonly CampaignMapId[] = BOSS_KINDS.map(kind => BOSSES[kind].mapId);
export type BalanceMapId = CampaignMapId | ProceduralMapId;

type BossReward = { type: Exclude<RewardType, "speed" | "crit">; amount: number };

export type BossDefinition = {
  kind: BossKind;
  strongestHit?: number;
  name: string;
  hp: number;
  x: number;
  y: number;
  rewards: BossReward[];
};

export type BalanceMapDefinition = {
  balance?: MapBalanceSnapshot;
  id: BalanceMapId;
  name: string;
  arrival: { x: number; y: number };
  boss: BossDefinition | null;
};

function endlessIds(count: number) {
  return Array.from({ length: Math.max(0, Math.min(50, Math.floor(count))) }, (_, i) => proceduralMapId(i + 1));
}

export function balanceMapIds(endlessMaps = 0): BalanceMapId[] {
  return [...BALANCE_MAP_IDS, ...endlessIds(endlessMaps)];
}

export function balanceMapName(id: BalanceMapId) {
  const number = proceduralMapNumber(id);
  return number === null ? MAP_DISPLAY_NAMES[id] : `Endless ${endlessStageNumber(number)}`;
}

export function bossReadinessTargetSeconds(
  mapId: BalanceMapId,
  config: Pick<
    BalanceSimulationConfig,
    "bossTargetSeconds" | "targetDesertDurationSeconds" | "targetMapDurationMultiplier" | "targetMapDurationStepSeconds"
  >,
) {
  if (isProceduralMap(mapId)) return config.bossTargetSeconds;
  const progressionIndex = BALANCE_MAP_IDS.indexOf(mapId) - 1;
  const lavaProgressionIndex = BALANCE_MAP_IDS.indexOf(ADVANCED_LAVA_WASTES_MAP_ID) - 1;
  if (progressionIndex < lavaProgressionIndex) return config.bossTargetSeconds;
  const targetMapDuration = campaignMapTargetSeconds(progressionIndex + 1, config.targetDesertDurationSeconds, config.targetMapDurationMultiplier, config.targetMapDurationStepSeconds);
  return Math.max(
    config.bossTargetSeconds,
    Math.min(
      BALANCE_LATE_BOSS_TARGET_MAX_SECONDS,
      targetMapDuration * BALANCE_LATE_BOSS_TARGET_DURATION_SHARE,
    ),
  );
}

/** Use campaign order, names, positions and first-spawn rules from the game. */
export function createMapDefinitions(endlessMaps = 0, settings: BalanceSettings = defaultBalanceSettings()): BalanceMapDefinition[] {
  const bootstrap = createGameBootstrap();
  const maps: BalanceMapDefinition[] = BOSS_KINDS.map(kind => {
    const { mapId: id, name } = BOSSES[kind];
    const { x, y, maxHp } = bootstrap.bosses[kind];
    return {
      id, name: balanceMapName(id),
      arrival: id === TUTORIAL_FOREST_MAP_ID ? bootstrap.startSpawn : bootstrap.mapConfig[id].arrival,
      boss: { kind, name, hp: maxHp, x, y, rewards: [] },
    };
  });
  for (const id of endlessIds(endlessMaps)) {
    const generated = generateMap(id);
    const boss = generatedBossStats(generated);
    maps.push({
      id, name: balanceMapName(id), arrival: generated.arrival,
      boss: { kind: "aegisPrime", name: `${balanceMapName(id)} Warden`, hp: boss.hp, strongestHit: boss.damage, ...generated.boss, rewards: [] },
    });
  }
  return maps.map(map => resolveSimulationMap(map, settings));
}

/** Resolve the same map contract as the game without mutating runtime catalogs. */
export function resolveSimulationMap(map: BalanceMapDefinition, settings: BalanceSettings) {
  const balance = resolveMapBalance(map.id, settings, 0);
  const boss = balance.boss;
  return { ...map, balance,
    boss: map.boss && boss ? { ...map.boss, hp: boss.hp,
      strongestHit: Math.max(boss.damage, ...Object.values(boss.attacks)),
      rewards: [],
    } : map.boss,
  };
}

export function simulationSiteDefinition(map: BalanceMapDefinition, site: SpawnSite) {
  const base = map.balance?.enemies[site.type];
  if (!base) return site.definition;
  if (!isProceduralMap(map.id)) return base;
  let index = site.id;
  for (const camp of generateMap(map.id).camps) {
    if (index < camp.count) {
      const lane = endlessSiteLane(camp, index);
      return { ...base, ...map.balance!.lanes[lane], elite: false };
    }
    index -= camp.count;
  }
  throw new Error(`Unmapped simulation spawn ${map.id}:${site.id}`);
}
