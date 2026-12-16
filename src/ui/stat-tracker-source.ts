import type { ItemLevel } from "../../shared/items";
import { hasApprovedGameSession } from "../coop/startup-state-machine";
import { effectivePlayerPowerStats, playerPowerForStats, unroundedPlayerPower } from "../../shared/player-power";
import { installStatTracker } from "./stat-tracker";
import { rootedStat } from "../../shared/true-power";
import type { TrackerBuild, TrackerValues } from "./stat-tracker-model";
import { attackCapInterval, attackSpeedLabel, attackSpeedRatingForInterval, critDamageLabel, type AttackCapArg } from "../../shared/stat-rating";
import { criticalDamage, type CriticalDamageParts } from "../../shared/critical-damage";
import { formatArmorReduction } from "../game/combat";
import { weaponAttackInterval } from "../../shared/staff-skills";

/** Attacks a second as fired, " Max" at the cap: a bow at the cap reads its own faster speed, still marked Max. */
function attackSpeedDetail(attackRate: number, cap: AttackCapArg, weapon: unknown) {
  const interval = Math.max(attackRate, attackCapInterval(cap)), fired = weaponAttackInterval(weapon, interval);
  const label = attackSpeedLabel(1 / interval, 1 / attackCapInterval(cap)).replace(" (Max)", " Max");
  return fired !== interval ? `${(1 / fired).toFixed(2)}/s${label.endsWith(" Max") ? " Max" : ""}` : label;
}

/**
 * Reading the tracker's figures needs the connection, the session, the loaded
 * character and the live combat values at once. Assemble that here so the
 * composition root keeps to a single call.
 */
export function createStatTrackerSource(deps: {
  coop: () => {
    localIdentity?: () => string | undefined;
    isConnected?: () => boolean;
    prestige?: () => { level: number } | null;
    prestigeChallenge?: () => { active?: boolean } | null;
    aggroChallenge?: () => { active?: boolean } | null;
    accountState?: () => unknown;
    itemUpgradeLevel?: (itemId: string) => number;
    itemLevel?: (itemId: string) => ItemLevel;
    activeCardIds?: () => readonly string[];
  } | null | undefined;
  hasStarted: () => boolean;
  isLoadedFor: (identity: string) => boolean;
  inTutorial: () => boolean;
  showMapPower?: () => boolean;
  player: { baseMaxHp: number; damage: number; attackRate: number; armor: number; regen: number };
  inventory: unknown;
  displayedProgress: (stats: any, inventory: any) => Parameters<typeof effectivePlayerPowerStats>[0];
  researchRanks: () => Parameters<typeof effectivePlayerPowerStats>[1];
  kills: () => number;
  /** The attack speed cap in play, and critical damage's parts (research, perks, soul, the run's camps). */
  attackCap: () => AttackCapArg;
  critParts: () => CriticalDamageParts;
  /** Crit chance (0–1): power counts crits (critPowerFactor). */
  criticalChance?: () => number;
}) {
  return (): { identity: string; prestigeLevel: number; values: TrackerValues; build: TrackerBuild; details: Partial<Record<keyof TrackerValues, string>> } | null => {
    const coop = deps.coop();
    const identity = coop?.localIdentity?.();
    if (!identity || !deps.hasStarted() || !deps.isLoadedFor(identity) || !coop?.isConnected?.()
      || !hasApprovedGameSession(coop?.accountState?.() as never) || deps.inTutorial()) return null;
    const base = { maxHp: deps.player.baseMaxHp, damage: deps.player.damage,
      attackRate: deps.player.attackRate, armor: deps.player.armor, regen: deps.player.regen };
    const progress = deps.displayedProgress(base, deps.inventory);
    const cap = deps.attackCap(), crit = criticalDamage(deps.critParts());
    // The weapon's attack speed is in these stats, as combat fires it.
    const stats = effectivePlayerPowerStats({ ...progress, activeCards: coop.activeCardIds?.() ?? [] }, deps.researchRanks(),
      itemId => coop?.itemLevel?.(itemId) ?? coop?.itemUpgradeLevel?.(itemId) ?? 0, undefined, cap);
    const offense = { attackRate: stats.attackRate, critChance: deps.criticalChance?.() ?? 0, critMultiplier: crit.multiplier };
    // Attack speed and crit damage read like armor: their number, and what it gives beside it.
    return { identity, prestigeLevel: coop.prestige?.()?.level ?? 0, values: { power: playerPowerForStats({ ...stats, ...offense }), hp: stats.maxHp,
      damage: stats.damage, armor: stats.armor, regen: stats.regen, attackSpeed: attackSpeedRatingForInterval(stats.attackRate, cap),
      critDamage: crit.rating + crit.soul, kills: deps.kills() },
      details: { attackSpeed: attackSpeedDetail(stats.attackRate, cap, progress.equippedRightHand || progress.equippedLeftHand),
        critDamage: critDamageLabel(crit.multiplier, crit.cap).replace(" (Max)", " Max"),
        armor: `${formatArmorReduction(deps.showMapPower?.() === false ? rootedStat(stats.armor) : stats.armor)} Block` },
      // The run the build belongs to, so the tracker starts over when a challenge swaps it.
      build: { run: coop.aggroChallenge?.()?.active ? "aggro" : coop.prestigeChallenge?.()?.active ? "reflect" : "main",
        basePower: unroundedPlayerPower(base), earned: base, offense } };
  };
}

export function installPlayerStatTracker(deps: Parameters<typeof createStatTrackerSource>[0]) {
  installStatTracker({ storage: localStorage, read: createStatTrackerSource(deps), showMapPower: deps.showMapPower });
}
