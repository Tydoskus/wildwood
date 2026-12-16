import { upgradeSlotForItem } from "../../shared/slot-upgrades";
import { BALANCE_MAP_IDS, balanceMapIds, bossReadinessTargetSeconds, createMapDefinitions, simulationSiteDefinition,
  type BalanceMapDefinition, type BalanceMapId, type BossDefinition } from "./map-model";
export { BALANCE_MAP_IDS, balanceMapIds, bossReadinessTargetSeconds, balanceMapName, createMapDefinitions,
  type BalanceMapDefinition, type BalanceMapId, type BossDefinition } from "./map-model";
import { validateBalanceSettings } from "../../shared/map-balance";
import type { BalanceSettings } from "../../shared/map-balance-types";
import { campaignMapTargetSeconds, CAMPAIGN_ENTRY_TARGET_SECONDS } from "../../shared/campaign-pacing";
import { compareKillBudget, killTargets, normalizeKillBudget, DEFAULT_KILL_BUDGET, type KillBudgetConfig, type BossReadinessComparison } from "./kill-budget";
import { proceduralMapNumber } from "../../shared/procedural-maps";
import { BOSS_REGEN_FRACTION_PER_SECOND, bossHitsToDefeat } from "../../shared/boss-regeneration";
import { simulationTravelSeconds } from "./gameplay-model";
import { mapGoldFactor, rollBossGold, rollKillGold } from "../../shared/gold";
import { luckMultiplier } from "../../shared/luck-research";
import { SMITH_VISIT_SECONDS, nextSmithPurchase, type MasteryPointsBySchool } from "./smith-purchases";
import { armorMoveSpeedFactor } from "../../shared/armor-class-perks";
import { bootMoveSpeedFactor, hasBootStat, weaponRatings } from "../../shared/items";
import { TAILWIND_SECONDS, TAILWIND_SPEED_BONUS, duelMasteryFold, hasTechnique } from "../../shared/mastery-techniques";
import {
  masteryAttackRange, masteryInPlay, masteryLevel, masteryPointsForReport, weaponSchool,
} from "../../shared/weapon-mastery";
import { REGULAR_ENEMY_RESPAWN_SECONDS } from "../game/runtime/enemies/regular-enemy-respawn";
import { ONBOARDING_DAMAGE_REWARD, ONBOARDING_REGEN_REWARD } from "../../shared/onboarding";
import { weaponKind } from "../../shared/equip-best";
import { criticalDamageMultiplier } from "../../shared/critical-damage";
import { BALANCE_TARGET_MAP_DURATION_STEP_SECONDS } from "../../shared/rules";
import { isUpgradeableItem, itemUpgradeDurationMs, MAX_ITEM_UPGRADE_LEVEL } from "../../shared/items";
import { BOSS_TARGET_SECONDS } from "../../shared/progression";
import { ATTACK_WINDUP_SECONDS } from "../game/attack-timeline";
import { BOSS_DAMAGE_PROFILES } from "../game/boss-damage";
import { damageAfterArmor } from "../game/combat";
import { addAttackSpeedRating, cleanRating } from "../../shared/stat-rating";
import { ENEMY_TYPES, type EnemyKind, type EnemyDefinition, type RewardType } from "../game/enemies";
import { buildDiagnostics, numericQuantile, quantile, timelineForTrials } from "./simulation-report";
export { DEATHS_PER_HOUR_WARNING } from "./simulation-report";
import { ADVANCED_LAVA_WASTES_MAP_ID, createSpawnSites } from "../game/world";
import { BASIC_PAPER_HAT, ITEM_DEFINITIONS, STARTER_STONE, type ItemId } from "../../shared/items";
import { effectivePlayerPowerStats, playerPowerForStats, type PlayerPowerStats } from "../../shared/player-power";
import { FARM_PUSHES } from "../game/runtime/auto-farm/auto-farm-brain";
import {
  DEATH_SCREEN_SECONDS,
  DIED_TO_CAMP_SECONDS,
  bossAttacker,
  fightParticipants,
  participantAttackers,
  resolveFight,
  standingPoint,
} from "./death-model";
import { LATE_MAP_DAMAGE_TIER, lateMapReferenceBuild, type LateDamageMap } from "../../shared/incoming-damage";
import {
  RESEARCH_DEFINITIONS,
  POWER_RESEARCH_IDS,
  createEmptyResearchRanks,
  researchDurationMs,
  researchIsAvailable,
  researchStatRewardMultiplier,
  type ResearchId,
  type ResearchRanks,
} from "../../shared/research";
import { BALANCE_TARGET_DESERT_DURATION_SECONDS, BALANCE_TARGET_MAP_DURATION_MULTIPLIER, BALANCE_TARGET_MAP_POWER_MULTIPLIER, BALANCE_TARGET_POWER_ARC_BLEND, BOSS_RESPAWN_SECONDS, BOSS_REWARD_CLAIM_BITS, DEFAULT_ATTACK_INTERVAL, DEFAULT_ATTACK_RANGE, MIN_ATTACK_INTERVAL, PLAYER_BASE_HP, PLAYER_BASE_DAMAGE, PLAYER_BASE_REGEN, PLAYER_PROJECTILE_SPEED } from "../../shared/rules";

export type { MasteryPointsBySchool } from "./smith-purchases";
/** The Lab's player model: bump it when what the simulated player does changes, so cached Lab results are rebuilt. */
export const LAB_PLAYER_MODEL = "smith-4";
export type GuidedFarmingStrategy = "natural" | "efficient" | "dps-first" | "boss-rush";
export type FarmingStrategy = GuidedFarmingStrategy | "mixed" | "boss-farm";
export type ResearchPlan = "off" | "balanced" | "damage-first";

export type MapAdjustment = {
  hp: number;
  bossHp: number;
  damage: number;
  reward: number;
  bossReward: number;
};

export type BalanceSimulationConfig = {
  balanceSettings?: BalanceSettings;
  durationSeconds: number;
  trials: number;
  strategy: FarmingStrategy;
  researchPlan: ResearchPlan;
  steadyEquipmentUpgrades: boolean;
  stopAfterCampaign: boolean;
  endlessMaps: number;
  killBudget: KillBudgetConfig;
  bossTargetSeconds: number;
  targetDesertDurationSeconds: number;
  targetMapDurationMultiplier: number;
  targetMapDurationStepSeconds: number;
  targetMapPowerMultiplier: number;
  targetPowerArcBlend: number;
  futureSpeedupReserveMultiplier: number;
  requiredClears: number;
  respawnSeconds: number;
  itemUpgradeLevel: number;
  itemUpgradeLevels?: Record<string, number>;
  equipmentStrengthMultiplier: number;
  pathingMultiplier: number;
  seed: number;
  mapAdjustments: Record<BalanceMapId, MapAdjustment>;
};

export type PersistentStats = {
  damage: number;
  maxHp: number;
  attackRate: number;
  armor: number;
  regen: number;
  /** The run's crit damage rating (shared/stat-rating.ts). */
  critRating?: number;
};

type EquippedItems = {
  head: string;
  chest: string;
  weapon: string;
  /** Graded boots from the Smith; Black Boots stay the bootsEquipped flag. */
  feet?: string;
};

export type SimulationStateSnapshot = {
  stats: PersistentStats;
  research: ResearchRanks;
  equipped: EquippedItems;
  bootsEquipped: boolean;
  itemUpgradeLevel: number;
  itemUpgradeLevels?: Record<string, number>;
  equipmentStrengthMultiplier: number;
  /**
   * The rest of a run's state, so a simulation resumed from a snapshot carries
   * on the same run: gear it owns, and research and an upgrade still ticking
   * (seconds left, since each run's clock starts at 0).
   */
  ownedItems?: string[];
  activeResearch?: { id: ResearchId; remainingSeconds: number } | null;
  activeUpgrade?: { itemId: string; level: number; remainingSeconds: number } | null;
  bossRewardClaims?: number;
  /** Gold held, and each school's Mastery points: what buys and opens the Smith's grades. */
  gold?: number;
  masteryPoints?: MasteryPointsBySchool;
};

/** Offline audit input; never accepts or changes a live player save. */
export type ExistingPlayerSimulation = SimulationStateSnapshot & {
  mapIndex: number;
  ownedItems: string[];
  bossRewardClaims: number;
  // Favorable sensitivity scenario, not a proven maximum or evidence of cheating.
  ignoreBossSurvival?: boolean;
  highestUnlockedMapIndex?: number;
  farmBossMapIndex?: number;
};

type ActiveResearch = {
  id: ResearchId;
  completesAt: number;
};

type MutableSimulationState = {
  time: number;
  mapIndex: number;
  /** Health below the maximum: regeneration closes it, hits open it; a reward to max health leaves it as it is. */
  missingHealth: number;
  stats: PersistentStats;
  research: ResearchRanks;
  equipped: EquippedItems;
  ownedItems: Set<string>;
  lastCombatAt?: number;
  bootsEquipped: boolean;
  itemUpgradeLevel: number;
  itemUpgradeLevels?: Record<string, number>;
  equipmentStrengthMultiplier: number;
  activeResearch: ActiveResearch | null;
  steadyEquipmentUpgrades: boolean;
  activeUpgrade: { itemId: string; completesAt: number; level: number } | null;
  bossRewardClaims: number;
  gold: number;
  masteryPoints: MasteryPointsBySchool;
  /** When the last regular kill landed: Tailwind's window. */
  lastKillAt?: number;
};

type SiteState = ReturnType<typeof createSpawnSites>[number] & {
  availableAt: number;
  kills: number;
  balanceKey: string;
};

type HistoryPoint = {
  timeSeconds: number;
  power: number;
  dps: number;
  mapIndex: number;
};

export type TrialMapRecord = {
  readiness: BossReadinessComparison | null;
  modeledBossHp: number | null;
  mapId: BalanceMapId;
  enteredAtSeconds: number;
  exitedAtSeconds: number | null;
  entryPower: number;
  exitPower: number;
  entryBossTtkSeconds: number | null;
  exitBossTtkSeconds: number | null;
  bossFightSeconds: number | null;
  bossRewardPowerGain: number | null;
  repeatBossKills: number;
  repeatBossPowerGain: number;
  regularKills: number;
  fullClears: number;
  /** Deaths while farming the map's camps, and at its boss. Their time is timeBudget.deathSeconds. */
  farmDeaths: number;
  bossDeaths: number;
  /** Times the defeat limit sent the player back a map, and the time spent farming there (inside this map's time). */
  fallbacks: number;
  fallbackSeconds: number;
  timeBudget: MapTimeBudget;
  repeatTimeBudget: MapTimeBudget;
  statInvestments: Record<ProgressionStat, TrialStatInvestment>;
  curveProgress: CurveProgress | null;
  momentum: MomentumMetric | null;
  entryState: SimulationStateSnapshot;
  exitState: SimulationStateSnapshot;
};

export type TrialResult = {
  millionPowerAtSeconds: number | null;
  finalState: SimulationStateSnapshot;
  samples: Array<{ timeSeconds: number; power: number; dps: number; mapIndex: number }>;
  maps: TrialMapRecord[];
  finalPower: number;
  finalDps: number;
  primaryStrategy: GuidedFarmingStrategy | "boss-farm";
};

export type TimelinePoint = {
  timeSeconds: number;
  powerP10: number;
  powerMedian: number;
  powerP90: number;
  dpsMedian: number;
};

export type StrategyTimeline = {
  strategy: GuidedFarmingStrategy;
  timeline: TimelinePoint[];
};

export type BalanceSimulationProgress = {
  config: BalanceSimulationConfig;
  completedTrials: number;
  totalTrials: number;
  timeline: TimelinePoint[];
};

export type MapTimeBudget = {
  regularCombatSeconds: number;
  bossCombatSeconds: number;
  travelSeconds: number;
  respawnWaitSeconds: number;
  lootRetargetSeconds: number;
  /** Lost to deaths: the fight cut short, the death screen, and the walk back from the map's arrival. */
  deathSeconds: number;
};

export const PROGRESSION_STAT_IDS = ["damage", "health", "armor", "regeneration", "attackSpeed", "critDamage"] as const;
export type ProgressionStat = typeof PROGRESSION_STAT_IDS[number];

type TrialStatInvestment = {
  investmentSeconds: number;
  combatSeconds: number;
  rewardPowerGain: number;
  rewardEvents: number;
};

export type StatProgressionMetric = {
  stat: ProgressionStat;
  investmentSecondsMedian: number;
  combatSecondsMedian: number;
  investmentSharePercent: number;
  rewardPowerGainMedian: number;
  rewardGrowthSharePercent: number;
  rewardEventsMedian: number;
  secondsPerOnePercentPower: number | null;
  entryValueMedian: number;
  exitValueMedian: number;
  growthMultiplier: number | null;
  effectiveDoublingSecondsMedian: number | null;
};

export type PowerComponents = {
  damage: number;
  health: number;
  armor: number;
  regeneration: number;
  total: number;
  equipment: number;
  equipmentSharePercent: number;
};

export type CurveProgress = {
  p25: number;
  p50: number;
  p75: number;
};

export type MomentumMetric = {
  meaningfulGainPercent: number;
  meaningfulGainCount: number;
  longestGainGapSeconds: number;
  longestGainGapSharePercent: number;
  largestSingleJumpPercent: number;
  largestSingleJumpGrowthSharePercent: number;
};

export type ProgressionHeadroom = {
  reserveMultiplier: number;
  reservePass: boolean;
  uniformSafeMultiplier: number;
  projectedDurationAtReserveSeconds: number;
  combatSafeMultiplier: number | null;
  farmingSafeMultiplier: number | null;
  movementSafeMultiplier: number | null;
};

export type MapSummary = {
  mapId: BalanceMapId;
  name: string;
  hasBoss: boolean;
  reachedPercent: number;
  completedPercent: number;
  durationCensoredPercent: number;
  enteredAtMedianSeconds: number | null;
  durationP10Seconds: number | null;
  durationMedianSeconds: number | null;
  durationP90Seconds: number | null;
  entryPowerMedian: number | null;
  exitPowerMedian: number | null;
  /** Gold held, and the weapon's school's Mastery level, on arrival. */
  entryGoldMedian: number | null;
  entryMasteryLevelMedian: number | null;
  exitStatsMedian: Omit<PersistentStats, "attackRate"> | null;
  exitStatsP90: Omit<PersistentStats, "attackRate"> | null;
  exitEffectiveStatsMedian: PlayerPowerStats | null;
  bossTtkAtEntryMedianSeconds: number | null;
  bossTtkAtExitMedianSeconds: number | null;
  bossFightMedianSeconds: number | null;
  bossRewardPowerGainMedian: number | null;
  bossRewardGrowthSharePercent: number | null;
  bossFirstClearPowerPerMinuteMedian: number | null;
  bossRepeatPermanentPowerPerMinuteMedian: number | null;
  bestRegularPowerPerMinuteMedian: number | null;
  bossFirstClearEfficiencyRatioMedian: number | null;
  bossRepeatEfficiencyRatioMedian: number | null;
  repeatBossKillsMedian: number | null;
  repeatBossPowerGainMedian: number | null;
  regularKillsMedian: number | null;
  fullClearsMedian: number | null;
  /** Median deaths per run on this map (farming + boss), and each part's own median. */
  deathsMedian: number | null;
  farmDeathsMedian: number | null;
  bossDeathsMedian: number | null;
  /** Median seconds lost to deaths, and deaths per hour spent on the map. */
  deathSecondsMedian: number | null;
  deathsPerHourMedian: number | null;
  /** Median times the defeat limit sent the player back a map, and the time spent farming there. */
  fallbacksMedian: number | null;
  fallbackSecondsMedian: number | null;
  timeBudgetMedian: MapTimeBudget | null;
  repeatTimeBudgetMedian: MapTimeBudget | null;
  statProgression: StatProgressionMetric[];
  momentum: MomentumMetric | null;
  futureHeadroom: ProgressionHeadroom | null;
  entryPowerComponentsMedian: PowerComponents | null;
  exitPowerComponentsMedian: PowerComponents | null;
  curveProgress: CurveProgress | null;
  targetCurveProgress: CurveProgress | null;
  durationVsPrevious: number | null;
  targetDurationSeconds: number | null;
  durationVsTarget: number | null;
  powerGrowthMultiplier: number | null;
  targetPowerGrowthMultiplier: number | null;
};

export type EnemyBalanceMetric = {
  label?: string;
  enemy: EnemyKind;
  elite: boolean;
  spawnCount: number;
  hp: number;
  rewardType: RewardType;
  rewardAmount: number;
  timeToKillSeconds: number;
  powerGain: number;
  combatPowerPerMinute: number;
  damageAfterArmor: number;
  incomingDamagePerSecond: number;
  hitPercentOfHealth: number;
  referenceHitPercentOfHealth: number | null;
  survivalSeconds: number | null;
  hitsToDefeatPlayer: number;
  fullClearCombatSeconds: number;
  fullClearCombatSharePercent: number;
  ttkVsMapMedian: number;
  efficiencyVsMapMedian: number;
  powerGainPercentOfEntry: number;
  combatSecondsPerOnePercentPower: number | null;
};

export type TargetCurvePoint = {
  timeSeconds: number;
  power: number;
};

export type BalanceSimulationResult = {
  millionPower: { medianSeconds: number | null; reachedPercent: number };
  bossReadiness: Partial<Record<BalanceMapId, BossReadinessComparison>>;
  config: BalanceSimulationConfig;
  timeline: TimelinePoint[];
  maps: MapSummary[];
  enemyMetrics: Record<BalanceMapId, EnemyBalanceMetric[]>;
  diagnostics: string[];
  finalPower: { p10: number; median: number; p90: number };
  finalDps: { p10: number; median: number; p90: number };
  /** Whole-run deaths, medians across runs. */
  deaths: { totalMedian: number; farmMedian: number; bossMedian: number; secondsMedian: number };
  simulatedCampaigns: number;
  strategyMix: Record<GuidedFarmingStrategy | "boss-farm", number>;
  strategyTimelines?: StrategyTimeline[];
  strategyComparisonTrials?: number;
  /** The representative run's state on reaching each map: the arrival build the scorecard checks. */
  arrivalStates?: Partial<Record<BalanceMapId, SimulationStateSnapshot>>;
};

/** Deaths in a window that end the modelled Auto Farm's stay on a map. */
const AUTO_FARM_DEFEAT_LIMIT = 5;
const AUTO_FARM_DEFEAT_WINDOW_MS = 180_000;
const SAMPLE_COUNT = 180;
const MAP_TRANSITION_SECONDS = 6;
const LOOT_AND_RETARGET_SECONDS = .3;
const DEFAULT_CAMPAIGN_DURATION_SECONDS = 1.5 * CAMPAIGN_ENTRY_TARGET_SECONDS;
const PROJECTILE_TRAVEL_SECONDS = DEFAULT_ATTACK_RANGE / PLAYER_PROJECTILE_SPEED * .5;
const FIRST_HIT_SECONDS = ATTACK_WINDUP_SECONDS + PROJECTILE_TRAVEL_SECONDS;

export function targetPowerAtMapProgress(
  entryPower: number,
  growthMultiplier: number,
  progress: number,
  arcBlend = BALANCE_TARGET_POWER_ARC_BLEND,
) {
  const start = Math.max(1, entryPower);
  const growth = Math.max(1, growthMultiplier);
  const position = Math.max(0, Math.min(1, progress));
  const blend = Math.max(0, Math.min(1, arcBlend));
  if (position === 0) return start;
  if (position === 1) return start * growth;
  const geometric = start * growth ** position;
  const logarithmicArc = start * (1 + (growth - 1) * position);
  return geometric ** (1 - blend) * logarithmicArc ** blend;
}

export function targetCurveProgress(
  growthMultiplier: number,
  arcBlend = BALANCE_TARGET_POWER_ARC_BLEND,
): CurveProgress {
  const normalized = (progress: number) => {
    const power = targetPowerAtMapProgress(1, growthMultiplier, progress, arcBlend);
    return Math.log(power) / Math.log(Math.max(1 + Number.EPSILON, growthMultiplier));
  };
  return { p25: normalized(.25), p50: normalized(.5), p75: normalized(.75) };
}

export function buildStackedLogTargetCurve(
  maps: readonly Pick<MapSummary, "enteredAtMedianSeconds" | "entryPowerMedian" | "targetDurationSeconds" | "targetPowerGrowthMultiplier">[],
  samplesPerMap = 16,
  arcBlend = BALANCE_TARGET_POWER_ARC_BLEND,
): TargetCurvePoint[] {
  const first = maps.find((map) =>
    map.enteredAtMedianSeconds !== null &&
    map.entryPowerMedian !== null &&
    map.targetDurationSeconds !== null &&
    map.targetPowerGrowthMultiplier !== null);
  if (!first) return [];
  let targetTime = first.enteredAtMedianSeconds!;
  let targetPower = first.entryPowerMedian!;
  const points: TargetCurvePoint[] = [{ timeSeconds: targetTime, power: targetPower }];
  const startIndex = maps.indexOf(first);
  for (const map of maps.slice(startIndex)) {
    if (map.targetDurationSeconds === null || map.targetPowerGrowthMultiplier === null) continue;
    const steps = Math.max(2, Math.floor(samplesPerMap));
    for (let step = 1; step <= steps; step += 1) {
      const progress = step / steps;
      points.push({
        timeSeconds: targetTime + map.targetDurationSeconds * progress,
        power: targetPowerAtMapProgress(targetPower, map.targetPowerGrowthMultiplier, progress, arcBlend),
      });
    }
    targetTime += map.targetDurationSeconds;
    targetPower *= map.targetPowerGrowthMultiplier;
  }
  return points;
}

const balancedResearchOrder: ResearchId[] = [
  "foraging", "warcraft", "moveSpeed", "vitality", "precision",
  "regeneration", "prosperity", "criticalChance", "criticalDamage",
];
const damageResearchOrder: ResearchId[] = [
  "foraging", "warcraft", "prosperity", "criticalChance", "criticalDamage",
  "moveSpeed", "vitality", "precision", "regeneration",
];

function defaultMapAdjustments(endlessMaps = 0): Record<BalanceMapId, MapAdjustment> {
  return Object.fromEntries(balanceMapIds(endlessMaps).map((id) => [id, {
    hp: 1,
    bossHp: 1,
    damage: 1,
    reward: 1,
    bossReward: 1,
  }])) as Record<BalanceMapId, MapAdjustment>;
}

export function defaultBalanceSimulationConfig(): BalanceSimulationConfig {
  return {
    durationSeconds: DEFAULT_CAMPAIGN_DURATION_SECONDS,
    trials: 5,
    strategy: "mixed",
    researchPlan: "balanced",
    steadyEquipmentUpgrades: true,
    stopAfterCampaign: false,
    endlessMaps: 0,
    killBudget: { ...DEFAULT_KILL_BUDGET },
    bossTargetSeconds: BOSS_TARGET_SECONDS,
    targetDesertDurationSeconds: BALANCE_TARGET_DESERT_DURATION_SECONDS,
    targetMapDurationMultiplier: BALANCE_TARGET_MAP_DURATION_MULTIPLIER,
    targetMapDurationStepSeconds: BALANCE_TARGET_MAP_DURATION_STEP_SECONDS,
    targetMapPowerMultiplier: BALANCE_TARGET_MAP_POWER_MULTIPLIER,
    targetPowerArcBlend: BALANCE_TARGET_POWER_ARC_BLEND,
    futureSpeedupReserveMultiplier: 1.25,
    requiredClears: 1,
    respawnSeconds: REGULAR_ENEMY_RESPAWN_SECONDS,
    itemUpgradeLevel: 0,
    equipmentStrengthMultiplier: 1,
    pathingMultiplier: 1.15,
    seed: 1_337,
    mapAdjustments: defaultMapAdjustments(),
  };
}

function normalizeConfig(config: Partial<BalanceSimulationConfig>): BalanceSimulationConfig {
  const defaults = defaultBalanceSimulationConfig();
  const strategy = config.strategy ?? defaults.strategy;
  const researchPlan = config.researchPlan ?? defaults.researchPlan;
  const endlessMaps = Math.round(finiteRange(config.endlessMaps, 0, 0, 50));
  const adjustments = defaultMapAdjustments(endlessMaps);
  for (const id of balanceMapIds(endlessMaps)) {
    const next = config.mapAdjustments?.[id];
    if (!next) continue;
    adjustments[id] = {
      hp: finiteRange(next.hp, 1, 1e-15, 100),
      bossHp: finiteRange(next.bossHp, 1, 1e-15, 100),
      damage: finiteRange(next.damage, 1, 0, 100),
      reward: finiteRange(next.reward, 1, 0, 100),
      bossReward: finiteRange(next.bossReward, 1, 0, 100),
    };
  }
  return {
    balanceSettings: config.balanceSettings ? validateBalanceSettings(config.balanceSettings) : undefined,
    durationSeconds: finiteRange(config.durationSeconds, defaults.durationSeconds, 60, 30 * 24 * 60 * 60),
    trials: Math.round(finiteRange(config.trials, defaults.trials, 1, 250)),
    strategy: strategy === "natural" || strategy === "efficient" || strategy === "dps-first" || strategy === "boss-rush" || strategy === "boss-farm" || strategy === "mixed"
      ? strategy
      : "efficient",
    steadyEquipmentUpgrades: config.steadyEquipmentUpgrades ?? defaults.steadyEquipmentUpgrades,
    stopAfterCampaign: config.stopAfterCampaign ?? defaults.stopAfterCampaign,
    endlessMaps,
    killBudget: normalizeKillBudget(config.killBudget),
    targetMapDurationStepSeconds: finiteRange(config.targetMapDurationStepSeconds, defaults.targetMapDurationStepSeconds, 0, 86400),
    researchPlan: researchPlan === "balanced" || researchPlan === "damage-first" ? researchPlan : "off",
    bossTargetSeconds: finiteRange(config.bossTargetSeconds, defaults.bossTargetSeconds, 1, 24 * 60 * 60),
    targetDesertDurationSeconds: finiteRange(
      config.targetDesertDurationSeconds,
      defaults.targetDesertDurationSeconds,
      60,
      30 * 24 * 60 * 60,
    ),
    targetMapDurationMultiplier: finiteRange(
      config.targetMapDurationMultiplier,
      defaults.targetMapDurationMultiplier,
      1,
      10,
    ),
    targetMapPowerMultiplier: finiteRange(
      config.targetMapPowerMultiplier,
      defaults.targetMapPowerMultiplier,
      1,
      1_000_000,
    ),
    targetPowerArcBlend: finiteRange(config.targetPowerArcBlend, defaults.targetPowerArcBlend, 0, 1),
    futureSpeedupReserveMultiplier: finiteRange(
      config.futureSpeedupReserveMultiplier,
      defaults.futureSpeedupReserveMultiplier,
      1,
      5,
    ),
    requiredClears: Math.round(finiteRange(config.requiredClears, defaults.requiredClears, 0, 20)),
    respawnSeconds: finiteRange(config.respawnSeconds, defaults.respawnSeconds, 1, 300),
    itemUpgradeLevel: Math.round(finiteRange(config.itemUpgradeLevel, defaults.itemUpgradeLevel, 0, 10)),
    equipmentStrengthMultiplier: finiteRange(
      config.equipmentStrengthMultiplier,
      defaults.equipmentStrengthMultiplier,
      0,
      2,
    ),
    pathingMultiplier: finiteRange(config.pathingMultiplier, defaults.pathingMultiplier, .25, 5),
    seed: Math.round(finiteRange(config.seed, defaults.seed, 1, 0x7fffffff)),
    mapAdjustments: adjustments,
  };
}

function finiteRange(value: unknown, fallback: number, minimum: number, maximum: number) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback;
}

const LATE_COMPLEMENTARY_MAP_IDS = new Set<BalanceMapId>(
  BALANCE_MAP_IDS.slice(BALANCE_MAP_IDS.indexOf(ADVANCED_LAVA_WASTES_MAP_ID)),
);

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4_294_967_296;
  };
}

export const GUIDED_FARMING_STRATEGIES: readonly GuidedFarmingStrategy[] = [
  "natural", "efficient", "dps-first", "boss-rush",
];

// A normal player periodically takes a useful non-DPS reward while preparing
// for a boss. The interval is intentionally behavior-specific: exploration
// spends more time on the wider build, while a boss-rush stays on offense.
const STRATEGY_DEFENSIVE_REWARD_INTERVALS: Record<GuidedFarmingStrategy, number> = {
  natural: 8,
  efficient: 12,
  "dps-first": 20,
  // Boss-rush stays on its readiness route; repeat rewards remain available,
  // but their full respawn-inclusive rate is audited against regular farming.
  "boss-rush": Number.POSITIVE_INFINITY,
};
type StrategyBlend = Record<GuidedFarmingStrategy, number>;
type TrialBehavior = {
  primaryStrategy: GuidedFarmingStrategy | "boss-farm";
  blend: StrategyBlend;
};

function oneHotStrategy(strategy: GuidedFarmingStrategy): StrategyBlend {
  return Object.fromEntries(GUIDED_FARMING_STRATEGIES.map((id) => [id, id === strategy ? 1 : 0])) as StrategyBlend;
}

function mixedTrialBehavior(random: () => number): TrialBehavior {
  // Give every campaign all four sensible priorities, then make one of them
  // slightly more likely. This keeps the population varied without turning
  // one run into four unrelated robot scripts.
  const primaryRoll = random();
  const primaryStrategy = primaryRoll < .2
    ? "natural"
    : primaryRoll < .5
      ? "efficient"
      : primaryRoll < .75
        ? "dps-first"
        : "boss-rush";
  const blend = Object.fromEntries(GUIDED_FARMING_STRATEGIES.map((id) => [
    id,
    .16 + random() * .08 + (id === primaryStrategy ? .12 : 0),
  ])) as StrategyBlend;
  const total = GUIDED_FARMING_STRATEGIES.reduce((sum, id) => sum + blend[id], 0);
  for (const id of GUIDED_FARMING_STRATEGIES) blend[id] /= total;
  return { primaryStrategy, blend };
}

function trialBehavior(strategy: FarmingStrategy, random: () => number): TrialBehavior {
  if (strategy === "mixed") return mixedTrialBehavior(random);
  if (strategy === "boss-farm") {
    return { primaryStrategy: "boss-farm", blend: oneHotStrategy("boss-rush") };
  }
  return { primaryStrategy: strategy, blend: oneHotStrategy(strategy) };
}

function stateSnapshot(state: MutableSimulationState): SimulationStateSnapshot {
  return {
    stats: { ...state.stats },
    research: { ...state.research },
    equipped: { ...state.equipped },
    bootsEquipped: state.bootsEquipped,
    itemUpgradeLevel: state.itemUpgradeLevel,
    itemUpgradeLevels: { ...state.itemUpgradeLevels },
    equipmentStrengthMultiplier: state.equipmentStrengthMultiplier,
    ownedItems: [...state.ownedItems],
    activeResearch: state.activeResearch && { id: state.activeResearch.id, remainingSeconds: Math.max(0, state.activeResearch.completesAt - state.time) },
    activeUpgrade: state.activeUpgrade && { itemId: state.activeUpgrade.itemId, level: state.activeUpgrade.level, remainingSeconds: Math.max(0, state.activeUpgrade.completesAt - state.time) },
    bossRewardClaims: state.bossRewardClaims,
    gold: state.gold,
    masteryPoints: { ...state.masteryPoints },
  };
}

type EffectiveStatsState = Pick<
  SimulationStateSnapshot,
  "stats" | "research" | "equipped" | "itemUpgradeLevel" | "itemUpgradeLevels" | "equipmentStrengthMultiplier" | "masteryPoints"
>;

/** Slot tiers persist through equipment swaps; accept legacy per-item audit inputs. */
export function simulationUpgradeLevel(state: Pick<SimulationStateSnapshot, "itemUpgradeLevels" | "itemUpgradeLevel">, itemId: string) {
  const slot = upgradeSlotForItem(itemId);
  return (slot ? state.itemUpgradeLevels?.[slot] : undefined) ?? state.itemUpgradeLevels?.[itemId] ?? state.itemUpgradeLevel;
}

function effectiveStats(state: EffectiveStatsState) {
  const withEquipment = effectivePlayerPowerStats({
    ...state.stats,
    equippedHead: state.equipped.head,
    equippedChest: state.equipped.chest,
    equippedFeet: state.equipped.feet ?? "",
    equippedRightHand: state.equipped.weapon,
  }, state.research, (itemId) => simulationUpgradeLevel(state, itemId));
  const strength = Math.max(0, Math.min(2, state.equipmentStrengthMultiplier));
  if (strength === 1) return withEquipment;
  const withoutEquipment = effectivePlayerPowerStats({
    ...state.stats,
    equippedHead: "",
    equippedChest: "",
    equippedRightHand: "",
  }, state.research, (itemId) => simulationUpgradeLevel(state, itemId));
  return {
    damage: withoutEquipment.damage + (withEquipment.damage - withoutEquipment.damage) * strength,
    maxHp: withoutEquipment.maxHp + (withEquipment.maxHp - withoutEquipment.maxHp) * strength,
    attackRate: withoutEquipment.attackRate + (withEquipment.attackRate - withoutEquipment.attackRate) * strength,
    armor: withoutEquipment.armor + (withEquipment.armor - withoutEquipment.armor) * strength,
    regen: withoutEquipment.regen + (withEquipment.regen - withoutEquipment.regen) * strength,
  };
}

function powerForState(state: EffectiveStatsState) {
  return playerPowerForStats(effectiveStats(state));
}

function powerComponentsForStats(stats: PlayerPowerStats) {
  const damage = stats.damage * DEFAULT_ATTACK_INTERVAL / Math.max(MIN_ATTACK_INTERVAL, stats.attackRate);
  const health = stats.maxHp;
  const armor = stats.armor * 3;
  const regeneration = stats.regen * 10;
  return { damage, health, armor, regeneration, total: damage + health + armor + regeneration };
}

function continuousPowerForState(state: EffectiveStatsState) {
  return powerComponentsForStats(effectiveStats(state)).total;
}

function powerComponentsForState(state: EffectiveStatsState): PowerComponents {
  const components = powerComponentsForStats(effectiveStats(state));
  const equipmentFree = powerComponentsForStats(effectiveStats({
    ...state,
    equipped: { head: "", chest: "", weapon: "" },
  }));
  const equipment = Math.max(0, components.total - equipmentFree.total);
  return {
    ...components,
    equipment,
    equipmentSharePercent: components.total > 0 ? equipment / components.total * 100 : 0,
  };
}

function criticalMultiplierFor(state: EffectiveStatsState) {
  // The run's rating with the weapon's; the gear factors give its attack speed.
  const weapon = state.equipped.weapon, rating = (state.stats.critRating ?? 0) + (weapon ? weaponRatings(weapon, simulationUpgradeLevel(state, weapon)).crit : 0);
  return criticalDamageMultiplier({ researchRank: state.research.criticalDamage, rating, capRank: state.research.critCap });
}

/** The Mastery the build fights with: the school of the weapon in hand, at its level. */
function masteryFor(state: Pick<EffectiveStatsState, "masteryPoints" | "equipped">) {
  return masteryInPlay(state.masteryPoints, state.equipped.weapon);
}

function combatStats(state: EffectiveStatsState) {
  const effective = effectiveStats(state);
  const criticalChance = Math.min(1, Math.max(0, state.research.criticalChance * .01));
  const criticalMultiplier = criticalMultiplierFor(state);
  let averageHit = effective.damage * (1 + criticalChance * (criticalMultiplier - 1));
  let attackRate = effective.attackRate, regen = effective.regen;
  const mastery = masteryFor(state);
  if (mastery.level > 0) {
    // Techniques as expected values, the way duels fold them: forced crits, marks, Momentum, Bloodlust.
    const fold = duelMasteryFold({ mastery, crit: { chance: criticalChance, multiplier: criticalMultiplier }, damage: effective.damage,
      attackInterval: Math.max(MIN_ATTACK_INTERVAL, attackRate), maxHp: effective.maxHp, deflect: 0,
      opponent: { damage: 0, attackInterval: 1, ranged: false } });
    averageHit *= fold.damage;
    attackRate = fold.attackInterval;
    regen += fold.regen;
  }
  return {
    ...effective,
    attackRate,
    regen,
    averageHit,
    dps: averageHit / Math.max(MIN_ATTACK_INTERVAL, attackRate),
  };
}

/** Past this a fight never ends: the enemy heals faster than the build hurts it. */
const UNWINNABLE_FIGHT_SECONDS = 1e9;

/**
 * Seconds to kill an enemy. As in the game, a regen camp heals `regen` a
 * second between hits (enemy-simulation.ts, player-combat-controller.ts).
 */
function timeToKill(hitPoints: number, hitDamage: number, attackInterval: number, enemy?: { regen?: number }) {
  const interval = Math.max(MIN_ATTACK_INTERVAL, attackInterval);
  const hit = hitDamage;
  const healed = (enemy?.regen ?? 0) * interval;
  if (!enemy?.regen) {
    const hits = Math.max(1, Math.ceil(Math.max(1, hitPoints) / Math.max(1, hitDamage)));
    return FIRST_HIT_SECONDS + (hits - 1) * interval;
  }
  if (hit >= hitPoints) return FIRST_HIT_SECONDS;
  if (hit <= healed) return UNWINNABLE_FIGHT_SECONDS;
  const hits = Math.ceil((hitPoints - healed) / (hit - healed));
  return FIRST_HIT_SECONDS + (hits - 1) * interval;
}

function applyRewardToStats(stats: PersistentStats, type: RewardType, amount: number) {
  switch (type) {
    case "damage": stats.damage += amount; break;
    case "health": stats.maxHp += amount; break;
    case "armor": stats.armor += amount; break;
    case "regen": stats.regen += amount; break;
    // Attack speed and crit damage pay rating points, as in the game (shared/stat-rating.ts).
    case "speed": stats.attackRate = addAttackSpeedRating(stats.attackRate, amount); break;
    case "crit": stats.critRating = cleanRating((stats.critRating ?? 0) + amount); break;
  }
}

function progressionStatForReward(type: RewardType): ProgressionStat {
  if (type === "speed") return "attackSpeed";
  if (type === "crit") return "critDamage";
  if (type === "regen") return "regeneration";
  return type;
}

function emptyStatInvestments(): Record<ProgressionStat, TrialStatInvestment> {
  return Object.fromEntries(PROGRESSION_STAT_IDS.map((stat) => [stat, {
    investmentSeconds: 0,
    combatSeconds: 0,
    rewardPowerGain: 0,
    rewardEvents: 0,
  }])) as Record<ProgressionStat, TrialStatInvestment>;
}

function effectiveStatValue(state: EffectiveStatsState, stat: ProgressionStat) {
  const effective = effectiveStats(state);
  if (stat === "health") return effective.maxHp;
  if (stat === "regeneration") return effective.regen;
  if (stat === "attackSpeed") return 1 / Math.max(MIN_ATTACK_INTERVAL, effective.attackRate);
  if (stat === "critDamage") return criticalMultiplierFor(state);
  return effective[stat];
}

function rewardAmount(state: MutableSimulationState, baseAmount: number, mapRewardMultiplier: number) {
  return baseAmount * researchStatRewardMultiplier(state.research) * mapRewardMultiplier;
}

function nextResearch(state: MutableSimulationState, plan: ResearchPlan) {
  if (plan === "off") return null;
  const order = plan === "damage-first" ? damageResearchOrder : balancedResearchOrder;
  const available = POWER_RESEARCH_IDS.filter((id) => researchIsAvailable(id, state.research));
  if (!available.length) return null;
  if (plan === "damage-first") {
    return [...available].sort((left, right) => order.indexOf(left) - order.indexOf(right))[0];
  }
  return [...available].sort((left, right) =>
    state.research[left] - state.research[right] || order.indexOf(left) - order.indexOf(right))[0];
}

function startNextResearch(state: MutableSimulationState, plan: ResearchPlan) {
  const id = nextResearch(state, plan);
  state.activeResearch = id
    ? { id, completesAt: state.time + researchDurationMs(id, state.research[id]) / 1_000 }
    : null;
}

export function advanceTime(
  state: MutableSimulationState,
  targetTime: number,
  plan: ResearchPlan,
  recordHistory: () => void,
) {
  startNextEquipmentUpgrade(state);
  while (true) {
    const researchAt = state.activeResearch?.completesAt ?? Infinity;
    const upgradeAt = state.activeUpgrade?.completesAt ?? Infinity;
    const nextAt = Math.min(researchAt, upgradeAt);
    if (nextAt > targetTime) break;
    state.time = nextAt;
    if (state.activeResearch && researchAt === nextAt) {
      const id = state.activeResearch.id;
      const previousRank = state.research[id];
      state.research[id] = Math.min(RESEARCH_DEFINITIONS[id].maxRank, previousRank + 1);
      startNextResearch(state, plan);
    }
    if (state.activeUpgrade && upgradeAt === nextAt) {
      const upgrade = state.activeUpgrade;
      (state.itemUpgradeLevels ??= {})[upgradeSlotForItem(upgrade.itemId)!] = upgrade.level + 1;
      state.activeUpgrade = null;
      equipBestAvailableItems(state);
      startNextEquipmentUpgrade(state);
    }
    recordHistory();
  }
  state.time = targetTime;
}

/**
 * Where the Lab's player wears an item. It plays an archer, fighting from bow range as most players do, and
 * a weapon only replaces one of its own kind (shared/equip-best.ts), so a sword or staff has no place on it.
 */
function equipmentSlot(itemId: ItemId): keyof EquippedItems | null {
  const slot = ITEM_DEFINITIONS[itemId].slot;
  if (slot === "HEAD") return "head";
  if (slot === "CHEST") return "chest";
  if (slot === "HAND") return weaponKind(itemId) === "RANGED" ? "weapon" : null;
  return slot === "FEET" && hasBootStat(itemId) ? "feet" : null;
}

function equipBestAvailableItems(state: MutableSimulationState) {
  for (const slot of ["weapon", "head", "chest"] as const) {
    state.equipped[slot] = "";
    for (const itemId of state.ownedItems) {
      if (!ITEM_DEFINITIONS[itemId as ItemId] || equipmentSlot(itemId as ItemId) !== slot) continue;
      const previous = state.equipped[slot];
      const before = powerForState(state);
      state.equipped[slot] = itemId;
      if (powerForState(state) < before) state.equipped[slot] = previous;
    }
  }
}

export function startNextEquipmentUpgrade(state: MutableSimulationState) {
  if (!state.steadyEquipmentUpgrades || state.activeUpgrade || state.equipmentStrengthMultiplier === 0) return;
  const candidates = [state.equipped.weapon, state.equipped.head, state.equipped.chest]
    .filter(itemId => isUpgradeableItem(itemId))
    .map(itemId => ({ itemId, level: simulationUpgradeLevel(state, itemId) }))
    .filter(item => item.level < MAX_ITEM_UPGRADE_LEVEL)
    .sort((a, b) => a.level - b.level);
  const next = candidates[0];
  if (!next) return;
  state.activeUpgrade = { ...next, completesAt: state.time + itemUpgradeDurationMs(next.level) / 1000 };
  equipBestAvailableItems(state);
}

/** Wears a newly owned piece unless it would lower power. */
function equipIfStronger(state: MutableSimulationState, itemId: ItemId) {
  const slot = equipmentSlot(itemId);
  if (!slot) return;
  const previous = state.equipped[slot] ?? "";
  const previousPower = powerForState(state);
  state.equipped[slot] = itemId;
  if (powerForState(state) + .0001 < previousPower) state.equipped[slot] = previous;
}

/** Gear comes only from the Smith: on each line the best grade Mastery opens that the gold covers, bought and worn. */
export function buyGradeGear(state: MutableSimulationState, recordHistory: () => void) {
  for (let buy = nextSmithPurchase(state.equipped.weapon, state.ownedItems, state.gold, state.masteryPoints); buy;
    buy = nextSmithPurchase(state.equipped.weapon, state.ownedItems, state.gold, state.masteryPoints)) {
    state.gold -= buy.price;
    state.ownedItems.add(buy.itemId);
    equipIfStronger(state, buy.itemId as ItemId);
    recordHistory();
  }
}

/** Points to the school of the weapon in hand. */
function addMastery(state: MutableSimulationState, points: number) {
  const school = weaponSchool(state.equipped.weapon);
  state.masteryPoints[school] = (state.masteryPoints[school] ?? 0) + points;
}

/** Gold Luck's factor on the gold drop chance (the Lab wears no Treasure cards). */
const goldChanceMultiplier = (state: MutableSimulationState) => luckMultiplier("gearLuck", state.research.gearLuck);

function travelSeconds(
  from: { x: number; y: number },
  to: { x: number; y: number },
  state: MutableSimulationState,
  pathingMultiplier: number,
) {
  const mastery = masteryFor(state);
  // Archery's range lets it stop shorter; Light and Heavy armor and Ranger Boots change the pace.
  const approachDistance = Math.max(0, Math.hypot(to.x - from.x, to.y - from.y) - (DEFAULT_ATTACK_RANGE + masteryAttackRange(mastery)) * .72);
  const seconds = simulationTravelSeconds(approachDistance * pathingMultiplier, state.research.moveSpeed, state.bootsEquipped,
    armorMoveSpeedFactor(state.equipped.head, state.equipped.chest) * bootMoveSpeedFactor(state.equipped.feet));
  if (!hasTechnique(mastery, "tailwind") || state.lastKillAt === undefined) return seconds;
  // Tailwind: the first seconds after a kill are walked faster.
  const window = Math.max(0, state.lastKillAt + TAILWIND_SECONDS - state.time), boosted = 1 + TAILWIND_SPEED_BONUS;
  return seconds <= window * boosted ? seconds / boosted : seconds - window * TAILWIND_SPEED_BONUS;
}

function projectedRewardPowerGain(
  state: MutableSimulationState,
  enemy: EnemyDefinition,
  adjustment: MapAdjustment,
) {
  const before = continuousPowerForState(state);
  const projected = { ...state, stats: { ...state.stats } };
  const reward = enemy.reward;
  applyRewardToStats(projected.stats, reward.type, reward.amount * researchStatRewardMultiplier(state.research) * adjustment.reward);
  // Crit damage is not in power: priced, as autofarm prices it (auto-farm-build.ts), as the damage
  // that would raise the average hit as much.
  if (reward.type === "crit") return Math.max(0, powerComponentsForStats(effectiveStats(state)).damage * (combatStats(projected).averageHit / combatStats(state).averageHit - 1));
  return Math.max(0, continuousPowerForState(projected) - before);
}

function projectedDpsGain(
  state: MutableSimulationState,
  enemy: EnemyDefinition,
  adjustment: MapAdjustment,
) {
  const before = combatStats(state).dps;
  const projected = { ...state, stats: { ...state.stats } };
  const reward = enemy.reward;
  applyRewardToStats(projected.stats, reward.type, rewardAmount(state, reward.amount, adjustment.reward));
  return Math.max(0, combatStats(projected).dps - before);
}

function projectedBossTtk(
  state: MutableSimulationState,
  map: BalanceMapDefinition,
  enemy: EnemyDefinition,
  adjustment: MapAdjustment,
) {
  if (!map.boss) return null;
  const projected = { ...state, stats: { ...state.stats } };
  const reward = enemy.reward;
  applyRewardToStats(projected.stats, reward.type, rewardAmount(state, reward.amount, adjustment.reward));
  return bossFightSeconds(projected, map, adjustment, true);
}

function projectedBossRewardPowerGain(
  state: EffectiveStatsState,
  boss: BossDefinition,
  adjustment: MapAdjustment,
) {
  const projected: SimulationStateSnapshot = {
    stats: { ...state.stats },
    research: { ...state.research },
    equipped: { ...state.equipped },
    bootsEquipped: false,
    itemUpgradeLevel: state.itemUpgradeLevel,
    itemUpgradeLevels: { ...state.itemUpgradeLevels },
    equipmentStrengthMultiplier: state.equipmentStrengthMultiplier,
  };
  const before = continuousPowerForState(projected);
  for (const reward of boss.rewards) {
    applyRewardToStats(projected.stats, reward.type, reward.amount * researchStatRewardMultiplier(projected.research) * adjustment.bossReward);
  }
  return Math.max(0, continuousPowerForState(projected) - before);
}

type BossRewardScenario = {
  firstClearCycleSeconds: number;
  firstClearPowerGain: number;
  firstClearPowerPerMinute: number;
  bestRegularPowerPerMinute: number;
  firstClearEfficiencyRatio: number;
};

function bestRegularPowerPerMinute(
  map: BalanceMapDefinition,
  snapshot: SimulationStateSnapshot,
  adjustment: MapAdjustment,
) {
  const sites = createSites(map);
  const combat = combatStats(snapshot);
  let best = 0;
  for (const site of sites) {
    const enemy = siteEnemy(site);
    const projected: SimulationStateSnapshot = {
      ...snapshot,
      stats: { ...snapshot.stats },
      research: { ...snapshot.research },
      equipped: { ...snapshot.equipped },
    };
    const reward = enemy.reward;
    applyRewardToStats(projected.stats, reward.type, reward.amount * researchStatRewardMultiplier(snapshot.research) * adjustment.reward);
    const fight = timeToKill(enemy.hp * adjustment.hp, combat.averageHit, combat.attackRate, enemy);
    const powerGain = Math.max(0, continuousPowerForState(projected) - continuousPowerForState(snapshot));
    best = Math.max(best, powerGain / Math.max(.01, fight + LOOT_AND_RETARGET_SECONDS) * 60);
  }
  return best;
}

function bossRewardScenario(
  map: BalanceMapDefinition,
  snapshot: SimulationStateSnapshot,
  adjustment: MapAdjustment,
): BossRewardScenario | null {
  if (!map.boss) return null;
  const fight = bossFightSeconds(snapshot, map, adjustment);
  if (fight === null) return null;
  const firstClearPowerGain = projectedBossRewardPowerGain(snapshot, map.boss, adjustment);
  const firstClearCycleSeconds = Math.max(.01, fight + LOOT_AND_RETARGET_SECONDS);
  const firstClearPowerPerMinute = firstClearPowerGain / firstClearCycleSeconds * 60;
  const bestRegular = bestRegularPowerPerMinute(map, snapshot, adjustment);
  return {
    firstClearCycleSeconds,
    firstClearPowerGain,
    firstClearPowerPerMinute,
    bestRegularPowerPerMinute: bestRegular,
    firstClearEfficiencyRatio: firstClearPowerPerMinute / Math.max(.01, bestRegular),
  };
}

function selectSite(
  sites: SiteState[],
  state: MutableSimulationState,
  position: { x: number; y: number },
  map: BalanceMapDefinition,
  record: TrialMapRecord,
  config: BalanceSimulationConfig,
  behavior: TrialBehavior,
  bossAlreadyCleared = false,
  avoid?: (site: SiteState) => boolean,
) {
  const alive = sites.filter((site) => site.availableAt <= state.time);
  if (!alive.length) return null;
  // Auto's rule: a camp the player just died to waits while another camp has enemies.
  const safe = avoid ? alive.filter((site) => !avoid(site)) : alive;
  const available = safe.length ? safe : alive;
  const pendingClear = available.filter((site) => site.kills < config.requiredClears);
  const adjustment = config.mapAdjustments[map.id];
  const currentBossTtk = bossFightSeconds(state, map, adjustment);
  const smoothBossTtk = bossFightSeconds(state, map, adjustment, true);
  const bossReadinessTarget = bossReadinessTargetSeconds(map.id, config);
  const needsHealth = !bossAlreadyCleared && bossHitShare(state, map, adjustment) > .3;
  const bossGateActive = !bossAlreadyCleared && currentBossTtk !== null && currentBossTtk > bossReadinessTarget;
  const totalKills = sites.reduce((total, site) => total + site.kills, 0);
  const defensiveInterval = STRATEGY_DEFENSIVE_REWARD_INTERVALS[behavior.primaryStrategy === "boss-farm" ? "boss-rush" : behavior.primaryStrategy];
  const defensiveTurn = config.strategy !== "mixed" && config.strategy !== "boss-farm" && bossGateActive && Number.isFinite(defensiveInterval) && totalKills > 0 && totalKills % defensiveInterval === defensiveInterval - 1;
  // A boss-rush has no meaningful single-stat target on an open-ended map.
  // Keep its sites within one clear of each other so the forecast represents
  // progressing through the whole map instead of camping one instant-respawn
  // damage enemy forever.
  const lowestKills = Math.min(...sites.map((site) => site.kills));
  // Late-game maps carry five complementary permanent reward tracks. Cycling
  // the least-cleared sites keeps boss readiness from collapsing into a single
  // damage camp and preserves the authored damage/health/armor/regen curve.
  const openMapCycle = behavior.primaryStrategy === "boss-rush" && config.strategy !== "mixed" && !bossGateActive && (!map.boss || LATE_COMPLEMENTARY_MAP_IDS.has(map.id))
    ? available.filter((site) => site.kills === lowestKills)
    : [];
  const candidates = openMapCycle.length ? openMapCycle : pendingClear.length ? pendingClear : available;
  const defensiveCandidates = defensiveTurn
    ? candidates.filter((site) => {
      const rewardType = siteEnemy(site).reward.type;
      return rewardType !== "damage" && rewardType !== "speed" && rewardType !== "crit";
    })
    : [];
  const selectedCandidates = defensiveCandidates.length ? defensiveCandidates : candidates;
  const combat = combatStats(state);
  // Every spawn of the same species shares these projections for this decision.
  // Keep the cache local: rewards, research, and upgrades can change next event.
  const projections = new Map<string, { fight: number; power: number; dps: number; bossTtk: number | null }>();
  const candidateData = selectedCandidates.map((site) => {
    const enemy = siteEnemy(site);
    const travel = travelSeconds(position, site, state, config.pathingMultiplier);
    const key = site.balanceKey;
    let projection = projections.get(key);
    if (!projection) {
      projection = {
        fight: timeToKill(enemy.hp * adjustment.hp, combat.averageHit, combat.attackRate, enemy),
        power: bossGateActive ? 0 : projectedRewardPowerGain(state, enemy, adjustment),
        dps: bossGateActive ? 0 : projectedDpsGain(state, enemy, adjustment),
        bossTtk: bossGateActive && (enemy.reward.type === "damage" || enemy.reward.type === "speed" || enemy.reward.type === "crit")
          ? projectedBossTtk(state, map, enemy, adjustment) : smoothBossTtk,
      };
      projections.set(key, projection);
    }
    const fight = projection.fight;
    const duration = Math.max(.01, travel + fight + LOOT_AND_RETARGET_SECONDS);
    // While a boss gate is closed, readiness is the only useful distinction:
    // projecting canonical power and DPS for every candidate would do the
    // same stat math again without changing the decision. Defer those two
    // projections until the map is actually ready for its capstone.
    const powerEfficiency = bossGateActive
      ? 0
      : projection.power / duration;
    const dpsEfficiency = bossGateActive
      ? 0
      : projection.dps / duration;
    const reward = enemy.reward;
    const focus = reward.type === "damage" || reward.type === "speed" || reward.type === "crit" ? 1 : .04;
    const bossRushEfficiency = (bossGateActive ? 0 : powerEfficiency) * focus;
    const nextBossTtk = projection.bossTtk;
    // Raw reward amounts only compare within one stat: attack speed and crit pay rating points (stat-rating.ts),
    // whose worth reaches the boss through nextBossTtk below.
    const readinessEfficiency = reward.type === "damage"
      ? rewardAmount(state, reward.amount, adjustment.reward) / duration
      : 0;
    return {
      site,
      stat: progressionStatForReward(reward.type),
      travel,
      fight,
      duration,
      powerEfficiency,
      dpsEfficiency,
      bossRushEfficiency,
      readinessEfficiency,
      nextBossTtk,
    };
  });
  const normalize = (values: number[]) => {
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    if (maximum - minimum <= Number.EPSILON) return values.map(() => .5);
    return values.map((value) => (value - minimum) / (maximum - minimum));
  };
  const naturalScores = normalize(candidateData.map((candidate) => -candidate.travel));
  const powerScores = normalize(candidateData.map((candidate) => candidate.powerEfficiency));
  const dpsScores = normalize(candidateData.map((candidate) => candidate.dpsEfficiency));
  const bossRushScores = normalize(candidateData.map((candidate) => candidate.bossRushEfficiency));
  // A mixed player is the population baseline, so its route must not inherit
  // the boss-readiness optimizer's damage-only loop. Select the next camp by
  // the resulting variance from equal active time across the reward tracks
  // that actually exist on this map. The one exception is a readiness floor:
  // damage stays at least one equal-share track while the boss is unreachable.
  // This makes the trade-off explicit without changing the specialized
  // natural, efficient, DPS-first, or boss-rush comparison lines.
  const mixedBalance = config.strategy === "mixed" && candidateData.length > 0
    ? (() => {
      const trackedStats = [...new Set(candidateData.map((candidate) => candidate.stat))];
      const targetShare = trackedStats.length ? 1 / trackedStats.length : 0;
      const trackedTime = trackedStats.reduce(
        (total, stat) => total + record.statInvestments[stat].investmentSeconds,
        0,
      );
      const authoredTimeByStat = sites.reduce((totals, site) => {
        const enemy = siteEnemy(site);
        const fight = timeToKill(enemy.hp * adjustment.hp, combat.averageHit, combat.attackRate, enemy);
        const stat = progressionStatForReward(enemy.reward.type);
        totals.set(stat, (totals.get(stat) ?? 0) + fight + LOOT_AND_RETARGET_SECONDS);
        return totals;
      }, new Map<ProgressionStat, number>());
      const authoredTime = trackedStats.reduce(
        (total, stat) => total + (authoredTimeByStat.get(stat) ?? 0),
        0,
      );
      const currentDamageShare = trackedTime > 0 && trackedStats.includes("damage")
        ? record.statInvestments.damage.investmentSeconds / trackedTime
        : 0;
      // Damage is the only track that reduces boss TTK in this deterministic
      // clock. Give it the share already authored by the map's own encounter
      // time while the boss is out of reach, then return to equal-share
      // scheduling. Cap that exception at two equal-share tracks so damage can
      // never become the majority of the mixed player's farming time.
      const authoredDamageShare = authoredTime > 0 && trackedStats.includes("damage")
        ? (authoredTimeByStat.get("damage") ?? 0) / authoredTime
        : targetShare;
      const readinessFloorTarget = Math.min(targetShare * 2, Math.max(targetShare, authoredDamageShare));
      const balanceScores = candidateData.map((candidate) => {
        const nextTotal = trackedTime + candidate.duration;
        const variance = trackedStats.reduce((total, stat) => {
          const nextTime = record.statInvestments[stat].investmentSeconds +
            (candidate.stat === stat ? candidate.duration : 0);
          const nextShare = nextTime / Math.max(.01, nextTotal);
          return total + (nextShare - targetShare) ** 2;
        }, 0);
        return -variance;
      });
      return {
        targetShare,
        balanceScores,
        readinessFloorActive: bossGateActive && currentDamageShare < readinessFloorTarget,
      };
    })()
    : null;
  // DPS-first prepares damage first, then meets the same survival estimate as
  // every other route. Ignoring defense forever would strand this strategy
  // farming damage while its boss gate can never open.
  if (needsHealth && (config.strategy !== "dps-first" || !bossGateActive)) {
    const healthCandidates = candidateData.filter(candidate => candidate.stat === "health");
    if (healthCandidates.length) return healthCandidates.reduce((best, candidate) => {
      const gain = (entry: typeof candidate) => siteEnemy(entry.site).reward.amount / entry.duration;
      return gain(candidate) > gain(best) ? candidate : best;
    });
  }
  return candidateData.reduce((best, candidate, index) => {
    let score = naturalScores[index];
    if (config.strategy !== "mixed" && behavior.primaryStrategy === "efficient") {
      score = powerScores[index];
    } else if (config.strategy !== "mixed" && behavior.primaryStrategy === "dps-first") {
      score = dpsScores[index];
    } else if (config.strategy !== "mixed" && (behavior.primaryStrategy === "boss-rush" || behavior.primaryStrategy === "boss-farm")) {
      score = bossRushScores[index];
    } else if (config.strategy !== "mixed" && behavior.primaryStrategy === "natural") {
      score = naturalScores[index];
    } else {
      score = behavior.blend.natural * naturalScores[index] +
        behavior.blend.efficient * powerScores[index] +
        behavior.blend["dps-first"] * dpsScores[index] +
        behavior.blend["boss-rush"] * bossRushScores[index];
    }
    if (defensiveTurn) {
      const rewardType = siteEnemy(candidate.site).reward.type;
      const defensivePriority = rewardType === "health" ? 3 : rewardType === "armor" ? 2 : 1;
      score = defensivePriority + naturalScores[index] * .001;
    }
    if (mixedBalance && !defensiveTurn) {
      if (mixedBalance.readinessFloorActive) {
        score = candidate.stat === "damage"
          ? 1e6 + candidate.readinessEfficiency
          : -1e6 + score * .001;
      } else {
        score = mixedBalance.balanceScores[index] + score * .000001;
      }
    } else if (bossGateActive && currentBossTtk !== null && !defensiveTurn) {
      const nextBossTtk = candidate.nextBossTtk;
      const readinessGain = nextBossTtk === null || smoothBossTtk === null ? 0 : Math.max(0, smoothBossTtk - nextBossTtk);
      // Readiness is lexically more important than canonical power while the
      // next boss is still out of reach. This safety rail is relaxed only on
      // the explicit defensive turns above, so a wider build can grow without
      // ever stalling permanently just above its boss target.
      score = candidate.readinessEfficiency * 1e6 + score * .001;
      if (readinessGain > 0) score += 1e12 + readinessGain / candidate.duration * 1e6;
    }
    return !best || score > best.score ? {
      site: candidate.site,
      score,
      travel: candidate.travel,
      fight: candidate.fight,
    } : best;
  }, null as { site: SiteState; score: number; travel: number; fight: number } | null);
}

function siteEnemy(site: SiteState) { return site.definition ?? ENEMY_TYPES[site.type]; }

export function createSites(map: BalanceMapDefinition) {
  const bossPoint = map.boss ?? { x: 4_050, y: 4_050 };
  return createSpawnSites(bossPoint, map.id).map((site) => {
    const definition = simulationSiteDefinition(map, site);
    const enemy = definition ?? ENEMY_TYPES[site.type];
    return { ...site, definition, availableAt: 0, kills: 0,
      balanceKey: `${site.type}:${enemy.reward.type}:${enemy.hp}:${enemy.reward.amount}` };
  });
}

/** A readiness estimate: survive the strongest telegraphed hit with room to recover.
 * It does not promise the fight is safe: the attempt itself is played out
 * against the player's health (bossFightOutcome), and a lost one is a death. */
function bossHitShare(state: EffectiveStatsState, map: BalanceMapDefinition, adjustment: MapAdjustment) {
  if (!map.boss) return 0;
  const stats = combatStats(state);
  const profile = BOSS_DAMAGE_PROFILES[map.boss.kind];
  return damageAfterArmor((map.boss.strongestHit ?? Math.max(...Object.values(profile))) * adjustment.damage, stats.armor) / Math.max(1, stats.maxHp);
}

/** The boss fight played against a full health bar, with nobody dodging. */
function bossFightOutcome(state: EffectiveStatsState, map: BalanceMapDefinition, adjustment: MapAdjustment, fightSeconds: number) {
  if (!map.boss) return null;
  const stats = combatStats(state);
  const strongestHit = (map.boss.strongestHit ?? Math.max(...Object.values(BOSS_DAMAGE_PROFILES[map.boss.kind]))) * adjustment.damage;
  return resolveFight(stats.maxHp, stats.maxHp, stats.regen, fightSeconds, [bossAttacker(map.boss.kind, strongestHit, stats.armor)]);
}

/**
 * Seconds to kill the boss. `smooth` counts the hits as a fraction, for comparing two builds: rounded up,
 * a small damage gain rarely saves a whole hit while any attack speed gain shortens every one, so readiness
 * farming would chase attack speed for ever, as ratings never reach a cap.
 */
function bossFightSeconds(state: EffectiveStatsState, map: BalanceMapDefinition, adjustment: MapAdjustment, smooth = false) {
  if (!map.boss) return null;
  const combat = combatStats(state);
  const interval = Math.max(MIN_ATTACK_INTERVAL, combat.attackRate);
  const maxHp = map.boss.hp * adjustment.bossHp, regenFraction = map.balance?.boss?.regenFraction;
  if (smooth) {
    const net = combat.averageHit - maxHp * (regenFraction ?? BOSS_REGEN_FRACTION_PER_SECOND) * interval;
    if (combat.averageHit >= maxHp) return FIRST_HIT_SECONDS;
    return net > 0 ? FIRST_HIT_SECONDS + (maxHp - combat.averageHit) / net * interval : Infinity;
  }
  return FIRST_HIT_SECONDS + (bossHitsToDefeat(maxHp, combat.averageHit, interval, regenFraction) - 1) * interval;
}

function historyPowerAt(history: HistoryPoint[], timeSeconds: number) {
  let low = 0;
  let high = history.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (history[middle].timeSeconds <= timeSeconds) low = middle;
    else high = middle - 1;
  }
  return history[low]?.power ?? 0;
}

function curveProgressForRecord(
  record: TrialMapRecord,
  history: HistoryPoint[],
  simulationEndSeconds: number,
): CurveProgress | null {
  const exitTime = record.exitedAtSeconds ?? simulationEndSeconds;
  const duration = exitTime - record.enteredAtSeconds;
  const growth = record.exitPower / Math.max(1, record.entryPower);
  if (duration <= 0 || growth <= 1 + Number.EPSILON) return null;
  const logGrowth = Math.log(growth);
  const progressAt = (position: number) => {
    const power = historyPowerAt(history, record.enteredAtSeconds + duration * position);
    const achieved = Math.log(Math.max(1, power) / Math.max(1, record.entryPower)) / logGrowth;
    return Math.max(0, Math.min(1, achieved));
  };
  return { p25: progressAt(.25), p50: progressAt(.5), p75: progressAt(.75) };
}

const MEANINGFUL_GAIN_MULTIPLIER = 1.1;

function momentumForRecord(
  record: TrialMapRecord,
  history: HistoryPoint[],
  simulationEndSeconds: number,
): MomentumMetric | null {
  const exitTime = record.exitedAtSeconds ?? simulationEndSeconds;
  const duration = exitTime - record.enteredAtSeconds;
  if (duration <= 0) return null;
  const points = history.filter((point) =>
    point.timeSeconds > record.enteredAtSeconds && point.timeSeconds <= exitTime);
  let previousPower = Math.max(1, record.entryPower);
  let milestonePower = previousPower;
  let lastMilestoneAt = record.enteredAtSeconds;
  let longestGainGapSeconds = 0;
  let meaningfulGainCount = 0;
  let largestSingleJumpPercent = 0;
  let largestSingleJumpLog = 0;
  for (const point of points) {
    const power = Math.max(previousPower, point.power);
    if (power > previousPower) {
      largestSingleJumpPercent = Math.max(largestSingleJumpPercent, (power / previousPower - 1) * 100);
      largestSingleJumpLog = Math.max(largestSingleJumpLog, Math.log(power / previousPower));
    }
    if (power >= milestonePower * MEANINGFUL_GAIN_MULTIPLIER) {
      longestGainGapSeconds = Math.max(longestGainGapSeconds, point.timeSeconds - lastMilestoneAt);
      lastMilestoneAt = point.timeSeconds;
      milestonePower = power;
      meaningfulGainCount += 1;
    }
    previousPower = power;
  }
  longestGainGapSeconds = Math.max(longestGainGapSeconds, exitTime - lastMilestoneAt);
  const totalLogGrowth = Math.log(Math.max(1, record.exitPower) / Math.max(1, record.entryPower));
  return {
    meaningfulGainPercent: (MEANINGFUL_GAIN_MULTIPLIER - 1) * 100,
    meaningfulGainCount,
    longestGainGapSeconds,
    longestGainGapSharePercent: longestGainGapSeconds / duration * 100,
    largestSingleJumpPercent,
    largestSingleJumpGrowthSharePercent: totalLogGrowth > 0 ? largestSingleJumpLog / totalLogGrowth * 100 : 0,
  };
}

function readinessForMap(map: BalanceMapDefinition, snapshot: SimulationStateSnapshot, config: BalanceSimulationConfig, index: number) {
  const adjustment = config.mapAdjustments[map.id];
  const combat = combatStats(snapshot);
  const best = (type: "damage" | "health") => createSites(map)
    .filter(site => siteEnemy(site).reward.type === type)
    .sort((a, b) => siteEnemy(b).reward.amount - siteEnemy(a).reward.amount)[0];
  const gain = (type: "damage" | "health", site: SiteState | undefined) => {
    if (!site) return 0;
    const projected = { ...snapshot, stats: { ...snapshot.stats } };
    applyRewardToStats(projected.stats, type, siteEnemy(site).reward.amount * researchStatRewardMultiplier(snapshot.research) * adjustment.reward);
    const after = combatStats(projected);
    return type === "damage" ? after.averageHit - combat.averageHit : after.maxHp - combat.maxHp;
  };
  const damage = best("damage"), health = best("health");
  return { ...compareKillBudget({
    bossHp: map.boss!.hp * adjustment.bossHp,
    bossHitAfterArmor: damageAfterArmor((map.boss!.strongestHit ?? Math.max(...Object.values(BOSS_DAMAGE_PROFILES[map.boss!.kind]))) * adjustment.damage, combat.armor),
    hitDamage: combat.averageHit, health: combat.maxHp,
    damagePerKill: gain("damage", damage), healthPerKill: gain("health", health),
    attackInterval: Math.max(MIN_ATTACK_INTERVAL, combat.attackRate), firstHitSeconds: FIRST_HIT_SECONDS,
    targetSeconds: bossReadinessTargetSeconds(map.id, config), maxHitShare: .3,
    regenFraction: map.balance?.boss?.regenFraction,
  }, killTargets(config.killBudget, index, BALANCE_MAP_IDS.length)),
  damageEnemy: damage ? `${damage.type} (${damage.campName ?? "damage"})` : "No damage drops", healthEnemy: health ? `${health.type} (${health.campName ?? "health"})` : "No health drops" };
}

function simulateTrial(
  config: BalanceSimulationConfig,
  trialIndex: number,
  existing?: ExistingPlayerSimulation,
): TrialResult {
  const MAP_DEFINITIONS = createMapDefinitions(config.endlessMaps, config.balanceSettings);
  const random = seededRandom(config.seed + trialIndex * 104_729);
  // Gold rolls on a stream of their own, so the farming choices draw the same numbers with or without them.
  const goldRandom = seededRandom((config.seed ^ 0x5bd1e995) + trialIndex * 104_729);
  const behavior = trialBehavior(config.strategy, random);
  const state: MutableSimulationState = {
    time: 0,
    mapIndex: 0,
    missingHealth: 0,
    // Start the clock at Forest arrival after completing the private tutorial.
    stats: { damage: PLAYER_BASE_DAMAGE + ONBOARDING_DAMAGE_REWARD, maxHp: PLAYER_BASE_HP, attackRate: DEFAULT_ATTACK_INTERVAL, armor: 0, regen: PLAYER_BASE_REGEN + ONBOARDING_REGEN_REWARD },
    research: createEmptyResearchRanks(),
    equipped: { head: BASIC_PAPER_HAT, chest: "", weapon: STARTER_STONE },
    ownedItems: new Set([BASIC_PAPER_HAT, STARTER_STONE]),
    bootsEquipped: false,
    itemUpgradeLevel: config.itemUpgradeLevel,
    itemUpgradeLevels: {},
    steadyEquipmentUpgrades: config.steadyEquipmentUpgrades,
    activeUpgrade: null,
    equipmentStrengthMultiplier: config.equipmentStrengthMultiplier,
    activeResearch: null,
    bossRewardClaims: 0,
    gold: 0,
    masteryPoints: {},
  };
  const history: HistoryPoint[] = [];
  const records: TrialMapRecord[] = [];
  if (existing) {
    state.mapIndex = Math.max(0, Math.min(MAP_DEFINITIONS.length - 1, Math.floor(existing.mapIndex)));
    state.stats = { ...existing.stats };
    state.research = { ...existing.research };
    state.equipped = { ...existing.equipped };
    state.ownedItems = new Set(existing.ownedItems.filter(id => Boolean(ITEM_DEFINITIONS[id as ItemId])));
    state.bootsEquipped = existing.bootsEquipped;
    state.itemUpgradeLevel = existing.itemUpgradeLevel;
    state.itemUpgradeLevels = { ...existing.itemUpgradeLevels };
    state.equipmentStrengthMultiplier = existing.equipmentStrengthMultiplier;
    state.bossRewardClaims = existing.bossRewardClaims;
    // A snapshot taken mid-run carries its research and upgrade timers on.
    if (existing.activeResearch) state.activeResearch = { id: existing.activeResearch.id, completesAt: existing.activeResearch.remainingSeconds };
    if (existing.activeUpgrade) state.activeUpgrade = { itemId: existing.activeUpgrade.itemId, level: existing.activeUpgrade.level, completesAt: existing.activeUpgrade.remainingSeconds };
    state.gold = Math.max(0, existing.gold ?? 0);
    state.masteryPoints = { ...existing.masteryPoints };
    equipBestAvailableItems(state);
    buyGradeGear(state, () => {});
  }
  let position = { ...MAP_DEFINITIONS[state.mapIndex].arrival };
  let sites = createSites(MAP_DEFINITIONS[state.mapIndex]);

  const recordHistory = () => {
    const combat = combatStats(state);
    const point = { timeSeconds: state.time, power: playerPowerForStats(combat), dps: combat.dps, mapIndex: state.mapIndex };
    const previous = history[history.length - 1];
    if (previous && Math.abs(previous.timeSeconds - point.timeSeconds) < 1e-7) history[history.length - 1] = point;
    else history.push(point);
  };
  /** The Smith: after each boss, win or lose, and every SMITH_VISIT_SECONDS of farming between, so gold saves up. */
  let smithVisitAt = state.time + SMITH_VISIT_SECONDS;
  const visitSmith = () => {
    buyGradeGear(state, recordHistory);
    smithVisitAt = state.time + SMITH_VISIT_SECONDS;
  };

  const spendTime = (
    record: TrialMapRecord,
    category: keyof MapTimeBudget,
    requestedSeconds: number,
    budget: MapTimeBudget = record.timeBudget,
  ) => {
    const seconds = Math.max(0, requestedSeconds);
    const actual = Math.min(seconds, Math.max(0, config.durationSeconds - state.time));
    if (actual > 0) {
      budget[category] += actual;
      advanceTime(state, state.time + actual, config.researchPlan, recordHistory);
      if (state.missingHealth > 0) state.missingHealth = Math.max(0, state.missingHealth - combatStats(state).regen * actual);
    }
    return actual + 1e-7 >= seconds;
  };

  const addStatTime = (
    record: TrialMapRecord,
    stat: ProgressionStat,
    seconds: number,
    combat: boolean,
  ) => {
    if (seconds <= 0) return;
    record.statInvestments[stat].investmentSeconds += seconds;
    if (combat) record.statInvestments[stat].combatSeconds += seconds;
  };

  const spendTimeForStat = (
    record: TrialMapRecord,
    category: keyof MapTimeBudget,
    stat: ProgressionStat,
    requestedSeconds: number,
  ) => {
    const startedAt = state.time;
    const completed = spendTime(record, category, requestedSeconds);
    addStatTime(
      record,
      stat,
      state.time - startedAt,
      category === "regularCombatSeconds" || category === "bossCombatSeconds",
    );
    return completed;
  };

  const projectedBossStatWeights = (boss: BossDefinition, adjustment: MapAdjustment) => {
    const projected = stateSnapshot(state);
    const gains = new Map<ProgressionStat, number>();
    for (const reward of boss.rewards) {
      const stat = progressionStatForReward(reward.type);
      const before = continuousPowerForState(projected);
      const amount = reward.amount * researchStatRewardMultiplier(projected.research) * adjustment.bossReward;
      applyRewardToStats(projected.stats, reward.type, amount);
      gains.set(stat, (gains.get(stat) ?? 0) + Math.max(0, continuousPowerForState(projected) - before));
    }
    const total = [...gains.values()].reduce((sum, gain) => sum + gain, 0);
    const fallback = gains.size ? 1 / gains.size : 0;
    return [...gains.entries()].map(([stat, gain]) => ({
      stat,
      weight: total > 0 ? gain / total : fallback,
    }));
  };

  const spendBossTime = (
    record: TrialMapRecord,
    category: "travelSeconds" | "bossCombatSeconds",
    weights: Array<{ stat: ProgressionStat; weight: number }>,
    requestedSeconds: number,
    budget: MapTimeBudget = record.timeBudget,
    trackProgression: boolean = true,
  ) => {
    const startedAt = state.time;
    const completed = spendTime(record, category, requestedSeconds, budget);
    const actual = state.time - startedAt;
    if (trackProgression) {
      for (const { stat, weight } of weights) {
        addStatTime(record, stat, actual * weight, category === "bossCombatSeconds");
      }
    }
    return completed;
  };

  const applyBossReward = (
    record: TrialMapRecord,
    map: BalanceMapDefinition,
    adjustment: MapAdjustment,
    trackProgression = true,
  ) => {
    if (!map.boss) return 0;
    const claimBit = proceduralMapNumber(map.id) === null ? BOSS_REWARD_CLAIM_BITS[map.boss.kind] : 0;
    state.bossRewardClaims = (state.bossRewardClaims | claimBit) >>> 0;
    const powerBeforeReward = powerForState(state);
    for (const reward of map.boss.rewards) {
      const stat = progressionStatForReward(reward.type);
      const directPowerBefore = continuousPowerForState(state);
      applyRewardToStats(state.stats, reward.type, rewardAmount(state, reward.amount, adjustment.bossReward));
      if (trackProgression) {
        record.statInvestments[stat].rewardPowerGain += Math.max(0, continuousPowerForState(state) - directPowerBefore);
        record.statInvestments[stat].rewardEvents += 1;
      }
    }
    return Math.max(0, powerForState(state) - powerBeforeReward);
  };

  const repeatDefeatedBoss = (
    record: TrialMapRecord,
    map: BalanceMapDefinition,
    maxRepeats: number,
  ) => {
    if (!map.boss) return;
    let repeats = 0;
    while (state.time < config.durationSeconds && repeats < maxRepeats) {
      if (!spendTime(record, "respawnWaitSeconds", map.balance?.boss?.respawnSeconds ?? BOSS_RESPAWN_SECONDS, record.repeatTimeBudget)) break;
      const repeatFight = bossFightSeconds(state, map, config.mapAdjustments[map.id]);
      if (repeatFight === null) break;
      const repeatStatWeights = projectedBossStatWeights(map.boss, config.mapAdjustments[map.id]);
      if (!spendBossTime(record, "bossCombatSeconds", repeatStatWeights, repeatFight, record.repeatTimeBudget, false)) break;
      const powerBeforeRepeat = powerForState(state);
      state.lastCombatAt = state.time;
      applyBossReward(record, map, config.mapAdjustments[map.id], false);
      // What the kill paid, read before the loot pause: research finishing in
      // that pause is not the boss's doing.
      const repeatGain = Math.max(0, powerForState(state) - powerBeforeRepeat);
      if (!spendTime(record, "lootRetargetSeconds", LOOT_AND_RETARGET_SECONDS, record.repeatTimeBudget)) break;
      repeats += 1;
      record.repeatBossKills += 1;
      record.repeatBossPowerGain += repeatGain;
      recordHistory();
    }
  };

  const beginMapRecord = (map: BalanceMapDefinition): TrialMapRecord => {
    const readiness = map.boss ? readinessForMap(map, stateSnapshot(state), config, state.mapIndex) : null;
    if (config.killBudget.enabled && readiness && map.boss) {
      map.boss.hp *= readiness.bossHpMultiplier;
      map.boss.strongestHit = (map.boss.strongestHit ?? Math.max(...Object.values(BOSS_DAMAGE_PROFILES[map.boss.kind]))) * readiness.bossDamageMultiplier;
    }
    return ({
    readiness,
    modeledBossHp: map.boss?.hp ?? null,
    mapId: map.id,
    enteredAtSeconds: state.time,
    exitedAtSeconds: null,
    entryPower: powerForState(state),
    exitPower: powerForState(state),
    entryBossTtkSeconds: bossFightSeconds(state, map, config.mapAdjustments[map.id]),
    exitBossTtkSeconds: bossFightSeconds(state, map, config.mapAdjustments[map.id]),
    bossFightSeconds: null,
    bossRewardPowerGain: null,
    repeatBossKills: 0,
    repeatBossPowerGain: 0,
    regularKills: 0,
    fullClears: 0,
    farmDeaths: 0,
    bossDeaths: 0,
    fallbacks: 0,
    fallbackSeconds: 0,
    timeBudget: {
      regularCombatSeconds: 0,
      bossCombatSeconds: 0,
      travelSeconds: 0,
      respawnWaitSeconds: 0,
      lootRetargetSeconds: 0,
      deathSeconds: 0,
    },
    repeatTimeBudget: {
      regularCombatSeconds: 0,
      bossCombatSeconds: 0,
      travelSeconds: 0,
      respawnWaitSeconds: 0,
      lootRetargetSeconds: 0,
      deathSeconds: 0,
    },
    statInvestments: emptyStatInvestments(),
    curveProgress: null,
    momentum: null,
    entryState: stateSnapshot(state),
    exitState: stateSnapshot(state),
  });

  };

  records.push(beginMapRecord(MAP_DEFINITIONS[state.mapIndex]));
  recordHistory();
  startNextResearch(state, config.researchPlan);

  // Death model state: when the player last died to each camp, and who is still chasing from the last fight.
  const diedTo = new Map<string, number>();
  let chasing = new Set<SiteState>();
  const recentlyDiedTo = (site: SiteState) => state.time - (diedTo.get(site.campName) ?? -Infinity) < DIED_TO_CAMP_SECONDS;
  const playerSpeed = () => 1 / Math.max(1e-9, simulationTravelSeconds(1, state.research.moveSpeed, state.bootsEquipped,
    armorMoveSpeedFactor(state.equipped.head, state.equipped.chest) * bootMoveSpeedFactor(state.equipped.feet)));
  // Auto's defeat limit: too many deaths too quickly and the player farms the
  // map behind until its build has grown and some time has passed. The map
  // ahead keeps its camps (and its clear count) for the return.
  let fallback: { mapIndex: number; aheadSites: typeof sites; retryPower: number; retryAt: number; since: number } | null = null;
  let defeats: number[] = [];
  const endFallback = (record: TrialMapRecord) => {
    if (!fallback) return;
    record.fallbackSeconds += state.time - fallback.since;
    sites = fallback.aheadSites;
    fallback = null;
  };

  let stoppedAtCampaignClear = false;
  let safety = 0;
  while (state.time < config.durationSeconds && safety < 5_000_000) {
    safety += 1;
    const map = MAP_DEFINITIONS[state.mapIndex];
    const mapRecord = records[records.length - 1];
    const adjustment = config.mapAdjustments[map.id];
    if (fallback && state.time >= fallback.retryAt && powerForState(state) >= fallback.retryPower) {
      endFallback(mapRecord);
      chasing = new Set();
      diedTo.clear();
      defeats = [];
      position = { ...map.arrival };
      if (!spendTime(mapRecord, "travelSeconds", MAP_TRANSITION_SECONDS)) break;
      continue;
    }
    // The map being farmed: the one behind while falling back.
    const farmMap = fallback ? MAP_DEFINITIONS[fallback.mapIndex] : map;
    const farmAdjustment = config.mapAdjustments[farmMap.id];
    const clears = sites.length ? Math.min(...sites.map((site) => site.kills)) : 0;
    const currentBossFight = bossFightSeconds(state, map, adjustment);
    const bossReadinessTarget = bossReadinessTargetSeconds(map.id, config);

    if (!fallback && map.boss && state.mapIndex < (existing?.highestUnlockedMapIndex ?? Infinity) && mapRecord.bossFightSeconds === null && clears >= config.requiredClears && currentBossFight !== null && currentBossFight <= bossReadinessTarget && (existing?.ignoreBossSurvival || bossHitShare(state, map, adjustment) <= .3)
      // Once beaten by it, the player comes back only with a build that wins the fight.
      && (mapRecord.bossDeaths === 0 || existing?.ignoreBossSurvival || bossFightOutcome(state, map, adjustment, currentBossFight)?.diedAt === null)) {
      const statWeights = projectedBossStatWeights(map.boss, adjustment);
      const travel = travelSeconds(position, map.boss, state, config.pathingMultiplier);
      if (!spendBossTime(mapRecord, "travelSeconds", statWeights, travel)) break;
      position = { x: map.boss.x, y: map.boss.y };
      chasing = new Set();
      // The player goes in at full health; nobody dodges.
      state.missingHealth = 0;
      const bossOutcome = existing?.ignoreBossSurvival ? null : bossFightOutcome(state, map, adjustment, currentBossFight);
      if (bossOutcome && bossOutcome.diedAt !== null) {
        // Beaten: the fight so far and the death screen are lost, and the
        // player farms on from the map's arrival.
        mapRecord.bossDeaths += 1;
        if (!spendTime(mapRecord, "deathSeconds", bossOutcome.diedAt)) break;
        if (!spendTime(mapRecord, "deathSeconds", DEATH_SCREEN_SECONDS)) break;
        // Beaten, the player goes to the Smith before trying again.
        visitSmith();
        state.missingHealth = 0;
        position = { ...map.arrival };
        continue;
      }
      if (!spendBossTime(mapRecord, "bossCombatSeconds", statWeights, currentBossFight)) break;
      if (bossOutcome) state.missingHealth = Math.max(0, combatStats(state).maxHp - bossOutcome.health);
      state.lastCombatAt = state.time;
      const bossRewardPowerGain = applyBossReward(mapRecord, map, adjustment);
      // A first clear pays gold and Mastery; repeats pay neither.
      state.gold += rollBossGold(goldRandom);
      addMastery(state, masteryPointsForReport(0, true));
      visitSmith();
      recordHistory();
      mapRecord.exitedAtSeconds = state.time;
      mapRecord.exitPower = powerForState(state);
      mapRecord.exitState = stateSnapshot(state);
      mapRecord.bossFightSeconds = currentBossFight;
      mapRecord.bossRewardPowerGain = bossRewardPowerGain;
      mapRecord.fullClears = clears;
      mapRecord.exitBossTtkSeconds = bossFightSeconds(state, map, adjustment);
      if (config.stopAfterCampaign && state.mapIndex === MAP_DEFINITIONS.length - 1 && behavior.primaryStrategy !== "boss-farm") {
        stoppedAtCampaignClear = true;
        break;
      }
      if (behavior.primaryStrategy === "boss-farm" || state.mapIndex === existing?.farmBossMapIndex) {
        repeatDefeatedBoss(mapRecord, map, Number.POSITIVE_INFINITY);
        break;
      }
      if (behavior.primaryStrategy === "boss-rush") {
        // Charge repeat fights to their own budget. They give no extra stats,
        // gold or mastery and must not inflate first-clear pacing.
        const repeats = state.mapIndex >= MAP_DEFINITIONS.length - 1 ? Number.POSITIVE_INFINITY : 1;
        repeatDefeatedBoss(mapRecord, map, repeats);
        if (state.time >= config.durationSeconds) break;
      }
      // The campaign curve ends at the first final-boss clear. Any modeled
      // repeats remain visible in the strategy trace, but their time is
      // reported separately so it cannot inflate first-clear map pacing.
      if (state.mapIndex >= MAP_DEFINITIONS.length - 1) {
        // Every comparison strategy must keep spending the remaining timeline
        // after its first final-boss clear. Boss-rush consumes that time in
        // repeat clears above; the other routes continue their normal regular
        // farming instead of being shown as an artificial flat line.
        continue;
      }
      advanceTime(state, Math.min(config.durationSeconds, state.time + MAP_TRANSITION_SECONDS), config.researchPlan, recordHistory);
      if (state.time >= config.durationSeconds) break;
      state.mapIndex += 1;
      const nextMap = MAP_DEFINITIONS[state.mapIndex];
      position = { ...nextMap.arrival };
      sites = createSites(nextMap);
      diedTo.clear();
      chasing = new Set();
      records.push(beginMapRecord(nextMap));
      recordHistory();
      continue;
    }

    const selected = selectSite(
      sites,
      state,
      position,
      farmMap,
      mapRecord,
      config,
      behavior,
      fallback !== null || mapRecord.bossFightSeconds !== null,
      recentlyDiedTo,
    );
    if (!selected) {
      const nextAvailable = Math.min(...sites.map((site) => site.availableAt));
      if (!spendTime(mapRecord, "respawnWaitSeconds", Math.max(0, nextAvailable - state.time))) break;
      continue;
    }
    const reward = siteEnemy(selected.site).reward;
    const stat = progressionStatForReward(reward.type);
    if (!spendTimeForStat(mapRecord, "travelSeconds", stat, selected.travel)) break;
    const standing = standingPoint(position, selected.site);
    position = { x: selected.site.x, y: selected.site.y };
    // The fight against the target and every camp mate it wakes, hit by hit, on the health the player has left.
    const fighter = combatStats(state);
    const participants = fightParticipants(selected.site, sites.filter((site) => site.availableAt <= state.time), standing, chasing, siteEnemy);
    const attackers = participantAttackers(participants, standing, chasing, siteEnemy, fighter.armor, farmAdjustment.damage, playerSpeed());
    const fight = resolveFight(Math.max(0, fighter.maxHp - state.missingHealth), fighter.maxHp, fighter.regen, selected.fight, attackers);
    if (fight.diedAt !== null) {
      // Dead: the fight so far is lost with the target's progress, then the
      // death screen, then the walk from the map's arrival back to this camp.
      mapRecord.farmDeaths += 1;
      chasing = new Set();
      if (!spendTime(mapRecord, "deathSeconds", fight.diedAt)) break;
      diedTo.set(selected.site.campName, state.time);
      if (!spendTime(mapRecord, "deathSeconds", DEATH_SCREEN_SECONDS)) break;
      state.missingHealth = 0;
      defeats = [...defeats.filter((at) => state.time - at < AUTO_FARM_DEFEAT_WINDOW_MS / 1_000), state.time];
      if (!fallback && state.mapIndex > 0 && defeats.length >= AUTO_FARM_DEFEAT_LIMIT) {
        // Too strong here: through the portal to the map behind.
        const behind = MAP_DEFINITIONS[state.mapIndex - 1];
        fallback = { mapIndex: state.mapIndex - 1, aheadSites: sites, retryPower: powerForState(state) * FARM_PUSHES.normal.retry,
          retryAt: state.time + FARM_PUSHES.normal.waitMinutes * 60, since: state.time };
        mapRecord.fallbacks += 1;
        sites = createSites(behind);
        position = { ...behind.arrival };
        defeats = [];
        diedTo.clear();
        if (!spendTime(mapRecord, "travelSeconds", MAP_TRANSITION_SECONDS)) break;
        continue;
      }
      if (!spendTime(mapRecord, "deathSeconds", travelSeconds(farmMap.arrival, selected.site, state, config.pathingMultiplier))) break;
      continue;
    }
    if (!spendTimeForStat(mapRecord, "regularCombatSeconds", stat, selected.fight)) break;
    state.missingHealth = Math.max(0, fighter.maxHp - fight.health);
    chasing = new Set([...participants].filter((site) => site !== selected.site));
    state.lastCombatAt = state.time;
    if (!spendTimeForStat(mapRecord, "lootRetargetSeconds", stat, LOOT_AND_RETARGET_SECONDS)) break;
    selected.site.kills += 1;
    selected.site.availableAt = state.time + config.respawnSeconds * (farmMap.balance?.regularRespawnSeconds ?? REGULAR_ENEMY_RESPAWN_SECONDS) / REGULAR_ENEMY_RESPAWN_SECONDS;
    const directPowerBefore = continuousPowerForState(state);
    applyRewardToStats(state.stats, reward.type, rewardAmount(state, reward.amount, farmAdjustment.reward));
    mapRecord.statInvestments[stat].rewardPowerGain += Math.max(0, continuousPowerForState(state) - directPowerBefore);
    mapRecord.statInvestments[stat].rewardEvents += 1;
    mapRecord.regularKills += 1;
    if (!fallback) mapRecord.fullClears = Math.min(...sites.map((site) => site.kills));
    state.lastKillAt = state.time - LOOT_AND_RETARGET_SECONDS;
    state.gold += rollKillGold(1, goldRandom, goldChanceMultiplier(state), mapGoldFactor(farmMap.id));
    addMastery(state, masteryPointsForReport(1, false));
    if (state.time >= smithVisitAt) visitSmith();
    recordHistory();
  }

  if (!stoppedAtCampaignClear && state.time < config.durationSeconds) advanceTime(state, config.durationSeconds, config.researchPlan, recordHistory);
  recordHistory();
  const activeRecord = records[records.length - 1];
  endFallback(activeRecord);
  if (activeRecord && activeRecord.exitedAtSeconds === null) {
    activeRecord.exitPower = powerForState(state);
    activeRecord.exitState = stateSnapshot(state);
    activeRecord.exitBossTtkSeconds = bossFightSeconds(state, MAP_DEFINITIONS[state.mapIndex], config.mapAdjustments[MAP_DEFINITIONS[state.mapIndex].id]);
    activeRecord.fullClears = sites.length ? Math.min(...sites.map((site) => site.kills)) : 0;
  }
  for (const record of records) {
    record.curveProgress = curveProgressForRecord(record, history, config.durationSeconds);
    record.momentum = momentumForRecord(record, history, config.durationSeconds);
  }

  const samples: TrialResult["samples"] = [];
  let historyIndex = 0;
  for (let sampleIndex = 0; sampleIndex <= SAMPLE_COUNT; sampleIndex += 1) {
    const timeSeconds = config.durationSeconds * sampleIndex / SAMPLE_COUNT;
    while (historyIndex + 1 < history.length && history[historyIndex + 1].timeSeconds <= timeSeconds) historyIndex += 1;
    const point = history[historyIndex];
    samples.push({ timeSeconds, power: point.power, dps: point.dps, mapIndex: point.mapIndex });
  }
  const final = samples[samples.length - 1];
  return {
    millionPowerAtSeconds: history.find(point => point.power >= 1e6)?.timeSeconds ?? null,
    finalState: stateSnapshot(state),
    samples,
    maps: records,
    finalPower: final.power,
    finalDps: final.dps,
    primaryStrategy: behavior.primaryStrategy,
  };
}

/** A snapshot's Mastery level in the school of the weapon it holds. */
export function snapshotMasteryLevel(snapshot: Pick<SimulationStateSnapshot, "masteryPoints" | "equipped">) {
  return masteryLevel(snapshot.masteryPoints?.[weaponSchool(snapshot.equipped.weapon)] ?? 0);
}

function mapRecordFor(trial: TrialResult, mapId: BalanceMapId) {
  return trial.maps.find((record) => record.mapId === mapId);
}

function mapSummary(
  trials: TrialResult[],
  map: BalanceMapDefinition,
  durationSeconds: number,
  targetDurationSeconds: number | null,
  targetPowerGrowthMultiplier: number | null,
  targetPowerArcBlend: number,
  adjustment: MapAdjustment,
): MapSummary {
  const records = trials.map((trial) => mapRecordFor(trial, map.id)).filter((record): record is TrialMapRecord => Boolean(record));
  const completed = records.filter((record) => record.exitedAtSeconds !== null);
  const durationForRecord = (record: TrialMapRecord) =>
    (record.exitedAtSeconds ?? durationSeconds) - record.enteredAtSeconds;
  const durations = records.map(durationForRecord);
  const durationMedianSeconds = quantile(durations, .5);
  const exitStatsAt = (probability: number): Omit<PersistentStats, "attackRate"> | null => records.length ? {
    damage: numericQuantile(records.map((record) => record.exitState.stats.damage), probability),
    maxHp: numericQuantile(records.map((record) => record.exitState.stats.maxHp), probability),
    armor: numericQuantile(records.map((record) => record.exitState.stats.armor), probability),
    regen: numericQuantile(records.map((record) => record.exitState.stats.regen), probability),
  } : null;
  const exitEffectiveStatsAt = (probability: number): PlayerPowerStats | null => records.length ? {
    damage: numericQuantile(records.map((record) => effectiveStats(record.exitState).damage), probability),
    maxHp: numericQuantile(records.map((record) => effectiveStats(record.exitState).maxHp), probability),
    attackRate: numericQuantile(records.map((record) => effectiveStats(record.exitState).attackRate), probability),
    armor: numericQuantile(records.map((record) => effectiveStats(record.exitState).armor), probability),
    regen: numericQuantile(records.map((record) => effectiveStats(record.exitState).regen), probability),
  } : null;
  const timeBudgetAt = (
    source: (record: TrialMapRecord) => MapTimeBudget,
    probability: number,
  ): MapTimeBudget | null => records.length ? {
    regularCombatSeconds: numericQuantile(records.map((record) => source(record).regularCombatSeconds), probability),
    bossCombatSeconds: numericQuantile(records.map((record) => source(record).bossCombatSeconds), probability),
    travelSeconds: numericQuantile(records.map((record) => source(record).travelSeconds), probability),
    respawnWaitSeconds: numericQuantile(records.map((record) => source(record).respawnWaitSeconds), probability),
    lootRetargetSeconds: numericQuantile(records.map((record) => source(record).lootRetargetSeconds), probability),
    deathSeconds: numericQuantile(records.map((record) => source(record).deathSeconds), probability),
  } : null;
  const powerComponentsAt = (
    stateForRecord: (record: TrialMapRecord) => SimulationStateSnapshot,
    probability: number,
  ): PowerComponents | null => {
    if (!records.length) return null;
    const components = records.map((record) => powerComponentsForState(stateForRecord(record)));
    return {
      damage: numericQuantile(components.map((entry) => entry.damage), probability),
      health: numericQuantile(components.map((entry) => entry.health), probability),
      armor: numericQuantile(components.map((entry) => entry.armor), probability),
      regeneration: numericQuantile(components.map((entry) => entry.regeneration), probability),
      total: numericQuantile(components.map((entry) => entry.total), probability),
      equipment: numericQuantile(components.map((entry) => entry.equipment), probability),
      equipmentSharePercent: numericQuantile(components.map((entry) => entry.equipmentSharePercent), probability),
    };
  };
  const curveProgressAt = (probability: number): CurveProgress | null => {
    const curves = records.flatMap((record) => record.curveProgress ? [record.curveProgress] : []);
    return curves.length ? {
      p25: numericQuantile(curves.map((curve) => curve.p25), probability),
      p50: numericQuantile(curves.map((curve) => curve.p50), probability),
      p75: numericQuantile(curves.map((curve) => curve.p75), probability),
    } : null;
  };
  const momentumAt = (probability: number): MomentumMetric | null => {
    const metrics = records.flatMap((record) => record.momentum ? [record.momentum] : []);
    return metrics.length ? {
      meaningfulGainPercent: numericQuantile(metrics.map((metric) => metric.meaningfulGainPercent), probability),
      meaningfulGainCount: numericQuantile(metrics.map((metric) => metric.meaningfulGainCount), probability),
      longestGainGapSeconds: numericQuantile(metrics.map((metric) => metric.longestGainGapSeconds), probability),
      longestGainGapSharePercent: numericQuantile(metrics.map((metric) => metric.longestGainGapSharePercent), probability),
      largestSingleJumpPercent: numericQuantile(metrics.map((metric) => metric.largestSingleJumpPercent), probability),
      largestSingleJumpGrowthSharePercent: numericQuantile(
        metrics.map((metric) => metric.largestSingleJumpGrowthSharePercent),
        probability,
      ),
    } : null;
  };
  const statProgression = PROGRESSION_STAT_IDS.map((stat): StatProgressionMetric => {
    const trackedTimeShares = records.map((record) => {
      const total = PROGRESSION_STAT_IDS.reduce(
        (sum, id) => sum + record.statInvestments[id].investmentSeconds,
        0,
      );
      return record.statInvestments[stat].investmentSeconds / Math.max(.01, total) * 100;
    });
    const rewardGrowthShares = records.map((record) => {
      const growth = record.exitPower - record.entryPower;
      return growth > 0 ? record.statInvestments[stat].rewardPowerGain / growth * 100 : 0;
    });
    const secondsPerOnePercentPower = records.flatMap((record) => {
      const gainPercent = record.statInvestments[stat].rewardPowerGain / Math.max(1, record.entryPower) * 100;
      return gainPercent > 0
        ? [record.statInvestments[stat].investmentSeconds / gainPercent]
        : [];
    });
    const entryValues = records.map((record) => effectiveStatValue(record.entryState, stat));
    const exitValues = records.map((record) => effectiveStatValue(record.exitState, stat));
    const growthMultipliers = records.flatMap((record) => {
      const entry = effectiveStatValue(record.entryState, stat);
      const exit = effectiveStatValue(record.exitState, stat);
      return entry > 0 ? [exit / entry] : [];
    });
    const doublingSeconds = records.flatMap((record) => {
      const entry = effectiveStatValue(record.entryState, stat);
      const exit = effectiveStatValue(record.exitState, stat);
      const doublings = entry > 0 && exit > entry ? Math.log2(exit / entry) : 0;
      return doublings > 0 ? [durationForRecord(record) / doublings] : [];
    });
    return {
      stat,
      investmentSecondsMedian: numericQuantile(
        records.map((record) => record.statInvestments[stat].investmentSeconds),
        .5,
      ),
      combatSecondsMedian: numericQuantile(
        records.map((record) => record.statInvestments[stat].combatSeconds),
        .5,
      ),
      investmentSharePercent: numericQuantile(trackedTimeShares, .5),
      rewardPowerGainMedian: numericQuantile(
        records.map((record) => record.statInvestments[stat].rewardPowerGain),
        .5,
      ),
      rewardGrowthSharePercent: numericQuantile(rewardGrowthShares, .5),
      rewardEventsMedian: numericQuantile(
        records.map((record) => record.statInvestments[stat].rewardEvents),
        .5,
      ),
      secondsPerOnePercentPower: quantile(secondsPerOnePercentPower, .5),
      entryValueMedian: numericQuantile(entryValues, .5),
      exitValueMedian: numericQuantile(exitValues, .5),
      growthMultiplier: quantile(growthMultipliers, .5),
      effectiveDoublingSecondsMedian: quantile(doublingSeconds, .5),
    };
  });
  const bossRewardScenarios = records.flatMap((record) => {
    // Compare a boss cycle at map entry, before repeated clears or rewards can
    // inflate the build and hide a farming exploit behind diminishing returns.
    const scenario = bossRewardScenario({ ...map, boss: map.boss && record.modeledBossHp !== null ? { ...map.boss, hp: record.modeledBossHp } : map.boss }, record.entryState, adjustment);
    return scenario ? [scenario] : [];
  });
  const observedRepeatScenarios = records.flatMap((record) => {
    const repeatSeconds = Object.values(record.repeatTimeBudget).reduce((sum, seconds) => sum + seconds, 0);
    if (record.repeatBossKills <= 0 || repeatSeconds <= 0) return [];
    const scenario = bossRewardScenario({ ...map, boss: map.boss && record.modeledBossHp !== null ? { ...map.boss, hp: record.modeledBossHp } : map.boss }, record.entryState, adjustment);
    if (!scenario) return [];
    const powerPerMinute = record.repeatBossPowerGain / repeatSeconds * 60;
    return [{ powerPerMinute, efficiencyRatio: powerPerMinute / Math.max(.01, scenario.bestRegularPowerPerMinute) }];
  });
  return {
    mapId: map.id,
    name: map.name,
    hasBoss: Boolean(map.boss),
    reachedPercent: records.length / trials.length * 100,
    completedPercent: map.boss ? completed.length / trials.length * 100 : 0,
    durationCensoredPercent: map.boss && records.length
      ? (records.length - completed.length) / records.length * 100
      : 100,
    enteredAtMedianSeconds: quantile(records.map((record) => record.enteredAtSeconds), .5),
    durationP10Seconds: quantile(durations, .1),
    durationMedianSeconds,
    durationP90Seconds: quantile(durations, .9),
    entryPowerMedian: quantile(records.map((record) => record.entryPower), .5),
    exitPowerMedian: quantile(records.map((record) => record.exitPower), .5),
    entryGoldMedian: quantile(records.map((record) => record.entryState.gold ?? 0), .5),
    entryMasteryLevelMedian: quantile(records.map((record) => snapshotMasteryLevel(record.entryState)), .5),
    exitStatsMedian: exitStatsAt(.5),
    exitStatsP90: exitStatsAt(.9),
    exitEffectiveStatsMedian: exitEffectiveStatsAt(.5),
    bossTtkAtEntryMedianSeconds: quantile(records.flatMap((record) => record.entryBossTtkSeconds === null ? [] : [record.entryBossTtkSeconds]), .5),
    bossTtkAtExitMedianSeconds: quantile(records.flatMap((record) => record.exitBossTtkSeconds === null ? [] : [record.exitBossTtkSeconds]), .5),
    bossFightMedianSeconds: quantile(completed.flatMap((record) => record.bossFightSeconds === null ? [] : [record.bossFightSeconds]), .5),
    bossRewardPowerGainMedian: quantile(completed.flatMap((record) =>
      record.bossRewardPowerGain === null ? [] : [record.bossRewardPowerGain]), .5),
    bossRewardGrowthSharePercent: quantile(completed.flatMap((record) => {
      if (record.bossRewardPowerGain === null) return [];
      const mapGrowth = record.exitPower - record.entryPower;
      return mapGrowth > 0 ? [record.bossRewardPowerGain / mapGrowth * 100] : [];
    }), .5),
    bossFirstClearPowerPerMinuteMedian: quantile(bossRewardScenarios.map((scenario) => scenario.firstClearPowerPerMinute), .5),
    bossRepeatPermanentPowerPerMinuteMedian: quantile(observedRepeatScenarios.map((scenario) => scenario.powerPerMinute), .5),
    bestRegularPowerPerMinuteMedian: quantile(bossRewardScenarios.map((scenario) => scenario.bestRegularPowerPerMinute), .5),
    bossFirstClearEfficiencyRatioMedian: quantile(bossRewardScenarios.map((scenario) => scenario.firstClearEfficiencyRatio), .5),
    bossRepeatEfficiencyRatioMedian: quantile(observedRepeatScenarios.map((scenario) => scenario.efficiencyRatio), .5),
    repeatBossKillsMedian: map.boss ? quantile(records.map((record) => record.repeatBossKills), .5) : null,
    repeatBossPowerGainMedian: map.boss ? quantile(records.map((record) => record.repeatBossPowerGain), .5) : null,
    regularKillsMedian: quantile(records.map((record) => record.regularKills), .5),
    fullClearsMedian: quantile(records.map((record) => record.fullClears), .5),
    deathsMedian: quantile(records.map((record) => record.farmDeaths + record.bossDeaths), .5),
    farmDeathsMedian: quantile(records.map((record) => record.farmDeaths), .5),
    bossDeathsMedian: map.boss ? quantile(records.map((record) => record.bossDeaths), .5) : null,
    deathSecondsMedian: quantile(records.map((record) => record.timeBudget.deathSeconds + record.repeatTimeBudget.deathSeconds), .5),
    deathsPerHourMedian: quantile(records.flatMap((record) => {
      const hours = durationForRecord(record) / 3_600;
      return hours > 0 ? [(record.farmDeaths + record.bossDeaths) / hours] : [];
    }), .5),
    fallbacksMedian: quantile(records.map((record) => record.fallbacks), .5),
    fallbackSecondsMedian: quantile(records.map((record) => record.fallbackSeconds), .5),
    timeBudgetMedian: timeBudgetAt((record) => record.timeBudget, .5),
    repeatTimeBudgetMedian: timeBudgetAt((record) => record.repeatTimeBudget, .5),
    statProgression,
    momentum: momentumAt(.5),
    futureHeadroom: null,
    entryPowerComponentsMedian: powerComponentsAt((record) => record.entryState, .5),
    exitPowerComponentsMedian: powerComponentsAt((record) => record.exitState, .5),
    curveProgress: curveProgressAt(.5),
    targetCurveProgress: targetPowerGrowthMultiplier === null
      ? null
      : targetCurveProgress(targetPowerGrowthMultiplier, targetPowerArcBlend),
    durationVsPrevious: null,
    targetDurationSeconds,
    durationVsTarget: durationMedianSeconds !== null && targetDurationSeconds !== null
      ? durationMedianSeconds / targetDurationSeconds
      : null,
    powerGrowthMultiplier: quantile(records.map((record) => record.exitPower / Math.max(1, record.entryPower)), .5),
    targetPowerGrowthMultiplier,
  };
}

function enemyMetricsForMap(
  map: BalanceMapDefinition,
  snapshot: SimulationStateSnapshot,
  adjustment: MapAdjustment,
) {
  const sites = createSites(map);
  const groups = new Map<string, { site: SiteState; count: number }>();
  for (const site of sites) {
    const enemy = siteEnemy(site);
    const key = `${site.type}:${enemy.reward.type}:${enemy.reward.amount}:${enemy.hp}:${enemy.damage}`;
    const group = groups.get(key);
    if (group) group.count++; else groups.set(key, { site, count: 1 });
  }
  const combat = combatStats(snapshot);
  const beforePower = continuousPowerForState(snapshot);
  const lateTier = Object.prototype.hasOwnProperty.call(LATE_MAP_DAMAGE_TIER, map.id)
    ? LATE_MAP_DAMAGE_TIER[map.id as LateDamageMap]
    : null;
  const referenceBuild = lateTier === null ? null : lateMapReferenceBuild(lateTier);
  const raw = [...groups.values()].map(({ site, count: spawnCount }) => {
    const enemyKind = site.type;
    const enemy = siteEnemy(site);
    const projected: SimulationStateSnapshot = {
      ...snapshot,
      stats: { ...snapshot.stats },
      research: { ...snapshot.research },
      equipped: { ...snapshot.equipped },
    };
    const amount = enemy.reward.amount * researchStatRewardMultiplier(snapshot.research) * adjustment.reward;
    applyRewardToStats(projected.stats, enemy.reward.type, amount);
    const fight = timeToKill(enemy.hp * adjustment.hp, combat.averageHit, combat.attackRate, enemy);
    const powerGain = Math.max(0, continuousPowerForState(projected) - beforePower);
    const incomingHit = damageAfterArmor(enemy.damage * adjustment.damage, combat.armor);
    const incomingDamagePerSecond = incomingHit * enemy.attackSpeed;
    const netIncomingDamagePerSecond = Math.max(0, incomingDamagePerSecond - combat.regen);
    const powerGainPercentOfEntry = powerGain / Math.max(1, beforePower) * 100;
    return {
      enemy: enemyKind,
      label: site.definition ? `${enemyKind} · ${site.campName}` : enemyKind,
      elite: Boolean(enemy.elite),
      spawnCount,
      hp: enemy.hp * adjustment.hp,
      rewardType: enemy.reward.type,
      rewardAmount: amount,
      timeToKillSeconds: fight,
      powerGain,
      combatPowerPerMinute: powerGain / Math.max(.01, fight + LOOT_AND_RETARGET_SECONDS) * 60,
      damageAfterArmor: incomingHit,
      incomingDamagePerSecond,
      hitPercentOfHealth: incomingHit / Math.max(1, combat.maxHp) * 100,
      referenceHitPercentOfHealth: referenceBuild
        ? damageAfterArmor(enemy.damage * adjustment.damage, referenceBuild.armor) / Math.max(1, referenceBuild.maxHp) * 100
        : null,
      survivalSeconds: netIncomingDamagePerSecond > 0 ? combat.maxHp / netIncomingDamagePerSecond : null,
      hitsToDefeatPlayer: Math.max(1, Math.ceil(combat.maxHp / incomingHit)),
      fullClearCombatSeconds: fight * spawnCount,
      powerGainPercentOfEntry,
      combatSecondsPerOnePercentPower: powerGainPercentOfEntry > 0
        ? fight / powerGainPercentOfEntry
        : null,
    };
  });
  const totalFullClearCombatSeconds = raw.reduce((total, metric) => total + metric.fullClearCombatSeconds, 0);
  const medianTtk = numericQuantile(raw.map((metric) => metric.timeToKillSeconds), .5);
  const productive = raw.filter((metric) => metric.combatPowerPerMinute > 0);
  const medianEfficiency = numericQuantile(productive.map((metric) => metric.combatPowerPerMinute), .5);
  return raw.map((metric): EnemyBalanceMetric => ({
    ...metric,
    fullClearCombatSharePercent: metric.fullClearCombatSeconds / Math.max(.01, totalFullClearCombatSeconds) * 100,
    ttkVsMapMedian: metric.timeToKillSeconds / Math.max(.01, medianTtk),
    efficiencyVsMapMedian: metric.combatPowerPerMinute / Math.max(.01, medianEfficiency),
  })).sort((left, right) => right.combatPowerPerMinute - left.combatPowerPerMinute);
}

function progressionHeadroomForMap(
  map: MapSummary,
  reserveMultiplier: number,
): ProgressionHeadroom | null {
  // An open map has no completion time, so its remaining simulation window is
  // not evidence of progression headroom. Report it only after a capstone or
  // another explicit completion condition exists.
  if (!map.hasBoss) return null;
  if (map.targetDurationSeconds === null || map.durationMedianSeconds === null || !map.timeBudgetMedian) return null;
  if (map.completedPercent < 50) return null;
  const total = Object.values(map.timeBudgetMedian).reduce((sum, seconds) => sum + seconds, 0);
  const observedDuration = map.durationMedianSeconds;
  const lowerDuration = map.targetDurationSeconds * .75;
  if (total <= 0 || lowerDuration <= 0) return null;
  const safeMultiplier = (scalableSeconds: number) => {
    if (scalableSeconds <= 0) return null;
    const fixedSeconds = total - scalableSeconds;
    if (fixedSeconds >= lowerDuration) return null;
    return Math.max(1, scalableSeconds / Math.max(.01, lowerDuration - fixedSeconds));
  };
  const combatSeconds = map.timeBudgetMedian.regularCombatSeconds + map.timeBudgetMedian.bossCombatSeconds;
  const farmingSeconds = total - map.timeBudgetMedian.bossCombatSeconds;
  const movementSeconds = map.timeBudgetMedian.travelSeconds;
  const projectedDurationAtReserveSeconds = observedDuration / reserveMultiplier;
  return {
    reserveMultiplier,
    reservePass: projectedDurationAtReserveSeconds >= lowerDuration,
    uniformSafeMultiplier: Math.max(1, observedDuration / lowerDuration),
    projectedDurationAtReserveSeconds,
    combatSafeMultiplier: safeMultiplier(combatSeconds),
    farmingSafeMultiplier: safeMultiplier(farmingSeconds),
    movementSafeMultiplier: safeMultiplier(movementSeconds),
  };
}

type BalanceSimulationProgressListener = (progress: BalanceSimulationProgress) => void;

function runBalanceSimulationInternal(
  input: Partial<BalanceSimulationConfig> = {},
  onProgress?: BalanceSimulationProgressListener,
): BalanceSimulationResult {
  const config = normalizeConfig(input);
  const MAP_DEFINITIONS = createMapDefinitions(config.endlessMaps, config.balanceSettings);
  const trials: TrialResult[] = [];
  for (let index = 0; index < config.trials; index += 1) {
    trials.push(simulateTrial(config, index));
    onProgress?.({
      config,
      completedTrials: index + 1,
      totalTrials: config.trials,
      timeline: timelineForTrials(trials),
    });
  }
  const timeline = timelineForTrials(trials);
  const maps = MAP_DEFINITIONS.map((map, index) => {
    const progressionIndex = index - 1;
    const targetDurationSeconds = progressionIndex < 0 || proceduralMapNumber(map.id) !== null
      ? null
      : campaignMapTargetSeconds(index, config.targetDesertDurationSeconds, config.targetMapDurationMultiplier, config.targetMapDurationStepSeconds);
    return mapSummary(
      trials,
      map,
      config.durationSeconds,
      targetDurationSeconds,
      progressionIndex < 0 || proceduralMapNumber(map.id) !== null ? null : config.targetMapPowerMultiplier,
      config.targetPowerArcBlend,
      config.mapAdjustments[map.id],
    );
  });
  for (let index = 1; index < maps.length; index += 1) {
    const previous = maps[index - 1].durationMedianSeconds;
    const current = maps[index].durationMedianSeconds;
    const reliable = maps[index].hasBoss && maps[index].completedPercent >= 50 && maps[index - 1].completedPercent >= 50;
    maps[index].durationVsPrevious = reliable && previous && current ? current / previous : null;
  }
  for (const map of maps) {
    map.futureHeadroom = progressionHeadroomForMap(map, config.futureSpeedupReserveMultiplier);
  }
  const finalPowers = trials.map((trial) => trial.finalPower);
  const finalDpsValues = trials.map((trial) => trial.finalDps);
  const finalPower = {
    p10: numericQuantile(finalPowers, .1),
    median: numericQuantile(finalPowers, .5),
    p90: numericQuantile(finalPowers, .9),
  };
  const finalDps = {
    p10: numericQuantile(finalDpsValues, .1),
    median: numericQuantile(finalDpsValues, .5),
    p90: numericQuantile(finalDpsValues, .9),
  };
  const representativePower = finalPower.median;
  const representative = [...trials].sort((left, right) =>
    Math.abs(left.finalPower - representativePower) - Math.abs(right.finalPower - representativePower))[0];
  const enemyMetrics = Object.fromEntries(MAP_DEFINITIONS.map((map) => {
    const record = mapRecordFor(representative, map.id);
    const snapshot = record?.entryState ?? representative.maps[representative.maps.length - 1].entryState;
    return [map.id, enemyMetricsForMap(map, snapshot, config.mapAdjustments[map.id])];
  })) as Record<BalanceMapId, EnemyBalanceMetric[]>;
  const strategyMix = Object.fromEntries([
    ...GUIDED_FARMING_STRATEGIES,
    "boss-farm",
  ].map((strategy) => [strategy, trials.filter((trial) => trial.primaryStrategy === strategy).length])) as BalanceSimulationResult["strategyMix"];
  return {
    config,
    timeline,
    maps,
    millionPower: { medianSeconds: quantile(trials.flatMap(trial => trial.millionPowerAtSeconds === null ? [] : [trial.millionPowerAtSeconds]), .5), reachedPercent: trials.filter(trial => trial.millionPowerAtSeconds !== null).length / trials.length * 100 },
    enemyMetrics,
    bossReadiness: Object.fromEntries(representative.maps.filter(record => record.readiness).map(record => [record.mapId, record.readiness!])),
    diagnostics: buildDiagnostics(config, maps, finalPower, enemyMetrics),
    finalPower,
    finalDps,
    deaths: {
      totalMedian: numericQuantile(trials.map((trial) => trial.maps.reduce((sum, record) => sum + record.farmDeaths + record.bossDeaths, 0)), .5),
      farmMedian: numericQuantile(trials.map((trial) => trial.maps.reduce((sum, record) => sum + record.farmDeaths, 0)), .5),
      bossMedian: numericQuantile(trials.map((trial) => trial.maps.reduce((sum, record) => sum + record.bossDeaths, 0)), .5),
      secondsMedian: numericQuantile(trials.map((trial) => trial.maps.reduce((sum, record) => sum + record.timeBudget.deathSeconds + record.repeatTimeBudget.deathSeconds, 0)), .5),
    },
    simulatedCampaigns: trials.length,
    strategyMix,
    arrivalStates: Object.fromEntries(representative.maps.map(record => [record.mapId, record.entryState])),
  };
}

/**
 * The arrival scorecard's view of one build on one map (scripts/balance-scorecard.ts):
 * every enemy's metrics, and the boss fight played out from full health.
 */
export function arrivalChecks(config: Partial<BalanceSimulationConfig>, mapId: BalanceMapId, snapshot: SimulationStateSnapshot) {
  const normalized = normalizeConfig(config);
  const maps = createMapDefinitions(normalized.endlessMaps, normalized.balanceSettings);
  const map = maps.find(entry => entry.id === mapId);
  if (!map) return null;
  const adjustment = normalized.mapAdjustments[mapId];
  const fightSeconds = bossFightSeconds(snapshot, map, adjustment);
  return {
    enemies: enemyMetricsForMap(map, snapshot, adjustment),
    bossFightSeconds: fightSeconds,
    bossOutcome: fightSeconds === null ? null : bossFightOutcome(snapshot, map, adjustment, fightSeconds),
    bossStrongestHit: map.boss ? (map.boss.strongestHit ?? Math.max(...Object.values(BOSS_DAMAGE_PROFILES[map.boss.kind]))) * adjustment.damage : null,
  };
}

export function runBalanceSimulation(
  input: Partial<BalanceSimulationConfig> = {},
  onProgress?: BalanceSimulationProgressListener,
): BalanceSimulationResult {
  return runBalanceSimulationInternal(input, onProgress);
}

export function simulateExistingPlayer(input: Partial<BalanceSimulationConfig>, snapshot: ExistingPlayerSimulation, trialIndex = 0) {
  return simulateTrial(normalizeConfig(input), trialIndex, snapshot);
}

const STRATEGY_COMPARISON_TRIAL_CAP = 8;

export function runBalanceSimulationWithStrategyComparisons(
  input: Partial<BalanceSimulationConfig> = {},
  onProgress?: BalanceSimulationProgressListener,
): BalanceSimulationResult {
  const primary = runBalanceSimulationInternal(input, onProgress);
  const comparisonTrials = Math.min(primary.config.trials, STRATEGY_COMPARISON_TRIAL_CAP);
  const strategyTimelines = GUIDED_FARMING_STRATEGIES.map((strategy): StrategyTimeline => ({
    strategy,
    timeline: runBalanceSimulationInternal({
      ...primary.config,
      strategy,
      trials: comparisonTrials,
    }).timeline,
  }));
  return { ...primary, strategyTimelines, strategyComparisonTrials: comparisonTrials };
}
