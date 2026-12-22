import { withRelic } from "../../../../shared/dungeon-depth";
import { hasPrestiged } from "../../../../shared/prestige";
import { soulInPlayFor } from "../../../../shared/bonus-toggles";
import {
  soulStatsAtLevel, cleanSoulStats, EMPTY_REWARD_KILLS, isSoulMap, soulDimensionAccess, soulEnemyStats, soulTier,
  withSoulStats, withoutSoulStats, EMPTY_SOUL_STATS, SOUL_CAMPS, SOUL_STAT_DETAILS, soulCritRatingAfterKills, soulAttackSpeedRatingAfterKills, soulAttackSpeedBonus,
  cleanSoulLevel, soulLevelTotalXp, soulLevelXpNeeded, soulRewardMultiplier, SOUL_XP_PER_KILL,
  type RewardKillCounts, type SoulLevel, type SoulStatId, type SoulStats, type SoulStrength,
} from "../../../../shared/soul-dimension";
import { TOWN_SOUL_PORTAL } from "../../../../shared/town";
import { isDeveloperIdentity } from "../../../app/developer";
import { ENEMY_TYPES, type EnemyDefinition } from "../../enemies";
import { regionSpawnPoints } from "../../region-scatter";
import { soulCampName, soulCampStat, soulRewardText, soulStatOfCampName, SOUL_ENEMY_SPECIES, SOUL_XP_REWARD_TEXT } from "../../soul-world";
import type { MapId, SpawnSite } from "../../world";
import type { MapPortal } from "../map-controller";
import type { EnemyState, PlayerState } from "../types";
import { createSoulDefenseForce } from "./soul-defense-force";
import { critDamageForLevels, ratingLevels, RATING_MAX, type AttackCapArg } from "../../../../shared/stat-rating";

/** Long enough for any kill report to come back: soul kills the server has not counted by then never will be. */
const PENDING_SOUL_KILL_MS = 15_000;

export type SoulDimensionSource = {
  localIdentity?: () => string | undefined;
  research?: () => { soulGain?: number } | null | undefined;
  prestige?: () => { level: number; prestigedAtMs?: number } | null;
  soulStats?: () => SoulStats | null;
  soulLevel?: () => SoulLevel | null;
  dungeonRelic?: () => { level: number };
  rewardKills?: () => RewardKillCounts;
  soulDimensionOpen?: () => boolean;
  prestigeChallenge?: () => { active?: boolean } | null;
  aggroChallenge?: () => { active?: boolean } | null;
  /** The bonus item ids switched off (shared/bonus-toggles.ts): a soul stat off reads zero in combat. */
  bonusOff?: () => readonly string[];
};

/** The Town's portal in, standing for players who may use it. */
const TOWN_PORTAL: MapPortal = { ...TOWN_SOUL_PORTAL };
const STRENGTH_REFRESH_SECONDS = 1;

/**
 * Runs the Soul Dimension on the client: fills Tutorial Forest's camps with
 * soul enemies (each camp the stat its roll and the player's tier make it),
 * builds each one at the player's strength as it spawns, and owns the Town's
 * portal's presence and the soul stats combat adds.
 */
/** The Soul Defense Force is off for now: the crit cap took away the runs it answered. Kills still count. */
const SOUL_DEFENSE_FORCE_ON = false;

export function createSoulDimensionRuntime(deps: {
  source: () => SoulDimensionSource | null | undefined;
  player: PlayerState;
  enemies: EnemyState[];
  spawnSites: SpawnSite[];
  currentMapId: () => MapId;
  spawnFromSite: (site: SpawnSite) => void;
  /** The Town's map entry, whose second portal is the Soul Dimension's when this player may use it. */
  townMap: { secondaryPortal?: MapPortal };
  /** The player as combat has them now: weapon damage a second, health, armor, regen. */
  strength: () => SoulStrength;
  /** Damage a second with Double Strike and Arrow Storm in: the Soul Defense Force's health. */
  fullDps?: () => number;
  logPickup?: (label: string, color: string) => void;
  /** The player's fastest attack interval: Reflect Only wins raise the cap, and soul attack speed may reach it. */
  attackCap?: () => AttackCapArg;
  /** For the Soul Defense Force (soul-defense-force.ts). */
  damagePlayer?: (damage: number, source: EnemyState) => void;
  message?: (text: string, color: string) => void;
  burst?: (x: number, y: number, color: string, count: number, speed: number) => void;
  sendToTown?: () => Promise<boolean>;
  /** The capped critical damage multiplier with this much soul crit damage rating in it, as combat rolls it. */
  researchCritMultiplier?: (soulCritDamage: number) => number;
  /** The server has raised the Soul Level. */
  levelUp?: (level: number, multiplier: number) => void;
  /** A message the player must dismiss, such as the Soul Defense Force's defeat. */
  notice?: (text: string) => void;
}) {
  let filledTier = -1;
  const defenseForce = createSoulDefenseForce({ identity: () => deps.source()?.localIdentity?.(), player: deps.player, enemies: deps.enemies,
    strength: deps.strength, fullDps: deps.fullDps, spawnFromSite: deps.spawnFromSite, damagePlayer: deps.damagePlayer, message: deps.message, burst: deps.burst, sendToTown: deps.sendToTown,
    critMultiplier: deps.researchCritMultiplier && (() => deps.researchCritMultiplier!(inPlay().critDamage)),
    notice: deps.notice });
  let strengthClock = 0;
  let lastServerSoul: SoulStats | null = null;
  /** Soul crit kills since the server's row: each pays from where the soul's crit stands, so they are counted, not summed. */
  let pendingCritKills = 0;
  /** Soul attack speed kills likewise: each adds its 0.001 a second from where the soul stands (soulAttackSpeedRatingAfterKills). */
  let pendingSpeedKills = 0;
  let lastSoulKillAt = 0;
  /** Soul XP from kills the server has not counted yet, and the level row they are counted against. */
  let pendingXp = 0;
  let lastServerLevel: SoulLevel | null = null;

  let owner: string | undefined;
  function source() {
    const current = deps.source();
    const identity = current?.localIdentity?.();
    if (owner !== identity) {
      owner = identity;
      lastServerLevel = null;
      lastServerSoul = null;
      pendingXp = pendingSpeedKills = pendingCritKills = 0;
    }
    return current;
  }
  const serverSoul = () => source()?.soulStats?.() ?? null;
  /**
   * A new server row takes off only the kills it counts. Clearing them all dropped kills still on their way,
   * so attack speed fell back and jumped up again, and the save step took the gap for the run's own speed.
   * Kills the server never counts drop out after a while.
   */
  function settle(server: SoulStats | null) {
    const before = cleanSoulStats(lastServerSoul), after = cleanSoulStats(server);
    lastServerSoul = server;
    // Count the actual rating gain. A level 2 kill is worth 1.1 base kills, including on a partial receipt.
    const speedCounted = (soulAttackSpeedBonus(after.attackSpeed) - soulAttackSpeedBonus(before.attackSpeed)) / SOUL_STAT_DETAILS.attackSpeed.reward;
    const critCounted = (critDamageForLevels(ratingLevels(after.critDamage)) - critDamageForLevels(ratingLevels(before.critDamage))) / SOUL_STAT_DETAILS.critDamage.reward;
    pendingSpeedKills = remaining(pendingSpeedKills, speedCounted, after.attackSpeed);
    pendingCritKills = remaining(pendingCritKills, critCounted, after.critDamage);
  }
  function remaining(pending: number, counted: number, rating: number) {
    if (rating >= RATING_MAX || !Number.isFinite(counted)) return 0;
    const rest = pending - Math.max(0, counted);
    return rest > 1e-7 ? rest : 0;
  }
  /** A new level row takes off the Soul XP it counts, and a higher level is announced. */
  function settleLevel(server: SoulLevel | null) {
    const before = lastServerLevel;
    lastServerLevel = server;
    if (!server) return;
    // No row before: a first soul kill made it, or it is the account's row loading in.
    const from = before ?? (pendingXp > 0 ? cleanSoulLevel(null) : null);
    if (!from) return;
    pendingXp = Math.max(0, pendingXp - Math.max(0, soulLevelTotalXp(server) - soulLevelTotalXp(from)));
    if (server.level > from.level) deps.levelUp?.(server.level, soulRewardMultiplier(server.level));
  }
  const serverLevel = () => {
    const server = source()?.soulLevel?.() ?? null;
    if (server !== lastServerLevel) settleLevel(server);
    return cleanSoulLevel(server);
  };
  /** What each soul kill pays now: the server's level, which pays the whole of the next report. */
  const rewardMultiplier = () => soulRewardMultiplier(serverLevel().level);
  /** The Soul Level as shown: the server's level, its XP with kills on their way added up to the next level. */
  function soulLevel() {
    soulStats();
    const server = serverLevel();
    const needed = soulLevelXpNeeded(server.level);
    const xp = Math.min(needed, server.xp + pendingXp);
    return { level: server.level, xp, needed, multiplier: soulRewardMultiplier(server.level) };
  }
  function soulStats(): SoulStats {
    const server = serverSoul();
    if (server !== lastServerSoul) settle(server);
    if ((pendingXp || pendingSpeedKills || pendingCritKills) && Date.now() - lastSoulKillAt > PENDING_SOUL_KILL_MS) {
      pendingSpeedKills = 0; pendingCritKills = 0; pendingXp = 0;
    }
    const result = soulStatsAtLevel(server, serverLevel().level);
    if (pendingSpeedKills) result.attackSpeed = soulAttackSpeedRatingAfterKills(result.attackSpeed, pendingSpeedKills);
    if (pendingCritKills) result.critDamage = soulCritRatingAfterKills(result.critDamage, pendingCritKills);
    return result;
  }
  const challenged = () => Boolean(source()?.prestigeChallenge?.()?.active || source()?.aggroChallenge?.()?.active);
  /** The soul stats in play: all of them in a normal run but those switched off, none during a challenge (Reflect Only or Aggro). */
  const soulOnly = (): SoulStats => challenged() ? { ...EMPTY_SOUL_STATS } : soulInPlayFor(soulStats(), new Set(source()?.bonusOff?.() ?? []));
  /** What combat adds: the soul in play with the dungeon relic on top, as the server counts it (soulStatsFor). */
  function inPlay(): SoulStats {
    return challenged() ? soulOnly() : withRelic(soulOnly(), source()?.dungeonRelic?.()?.level ?? 0)!;
  }
  const rewardKills = () => source()?.rewardKills?.() ?? EMPTY_REWARD_KILLS;
  const tier = () => soulTier(rewardKills());
  function access() {
    const coop = source();
    return soulDimensionAccess({
      open: Boolean(coop?.soulDimensionOpen?.()),
      developer: isDeveloperIdentity(coop?.localIdentity?.() ?? ""),
      prestigeLevel: hasPrestiged(coop?.prestige?.()) ? 1 : 0,
    });
  }

  function definitionFor(stat: SoulStatId): EnemyDefinition {
    const species = ENEMY_TYPES[SOUL_ENEMY_SPECIES[stat]];
    const built = soulEnemyStats(deps.strength());
    return { ...species, hp: built.hp, damage: built.damage, attackSpeed: built.attackSpeed, regen: 0,
      // A soul kill pays soul stats (enemyDefeated below), never the run's own.
      reward: { type: "damage", amount: 0 } };
  }

  /** Every forest camp's soul enemies for this tier, where the forest's own stand. */
  function fillCamps(currentTier: number) {
    filledTier = currentTier;
    deps.enemies.length = 0;
    deps.spawnSites.length = 0;
    // The Soul Dimension's own camp layout, separate from the forest's.
    for (const soulCamp of SOUL_CAMPS) {
      const camp = soulCamp;
      const stat = soulCampStat(soulCamp, currentTier);
      if (!stat) continue;
      for (const point of regionSpawnPoints(camp).slice(0, camp.count)) {
        const site: SpawnSite = { id: deps.spawnSites.length, x: point.x, y: point.y, type: SOUL_ENEMY_SPECIES[stat], campName: soulCampName(stat, soulCamp),
          groupAggro: false, leashRange: Math.max(420, camp.radius * .9), alive: false, respawnAt: 0, definition: definitionFor(stat) };
        deps.spawnSites.push(site);
        deps.spawnFromSite(site);
      }
    }
  }

  /** Waiting soul enemies are rebuilt at the player's current strength, so a respawn always meets them as they are. */
  function refreshWaitingDefinitions() {
    for (const site of deps.spawnSites) {
      const stat = soulStatOfCampName(site.campName);
      if (!site.alive && stat) site.definition = definitionFor(stat);
    }
  }

  return {
    update(dt: number) {
      deps.townMap.secondaryPortal = access() === "open" ? TOWN_PORTAL : undefined;
      if (!isSoulMap(deps.currentMapId())) { filledTier = -1; defenseForce.update(dt, false); return; }
      // A map load empties the site list; a new tier wakes new camps.
      const currentTier = tier();
      if (currentTier !== filledTier || (!deps.spawnSites.length && currentTier > 0)) fillCamps(currentTier);
      defenseForce.update(dt, SOUL_DEFENSE_FORCE_ON && currentTier > 0);
      strengthClock -= dt;
      if (strengthClock <= 0) { strengthClock = STRENGTH_REFRESH_SECONDS; refreshWaitingDefinitions(); }
    },
    /** The soul stat a killed enemy pays, or null for anything that is not a soul enemy. */
    soulStatOf(enemy: EnemyState) {
      return isSoulMap(deps.currentMapId()) ? soulStatOfCampName(enemy.campName) : null;
    },
    /** A soul kill: counted and shown at once, until the server's row catches up (combat adds it to the player itself). */
    soulKill(stat: SoulStatId) {
      const before = soulStats();
      const multiplier = rewardMultiplier();
      lastSoulKillAt = Date.now();
      defenseForce.countKill();
      pendingXp += SOUL_XP_PER_KILL;
      const detail = SOUL_STAT_DETAILS[stat];
      if ((stat === "critDamage" || stat === "attackSpeed") && before[stat] < RATING_MAX) {
        if (stat === "critDamage") pendingCritKills += multiplier;
        else pendingSpeedKills += multiplier;
        deps.logPickup?.(soulRewardText(stat, multiplier) + " Soul " + detail.label, detail.color);
      } else deps.logPickup?.(SOUL_XP_REWARD_TEXT, detail.color);
    },
    /** Saved progress with the soul stats added: what the player's stats load from. Nothing is added in a challenge. */
    withSoul<T extends { damage: number; maxHp: number; armor: number; regen: number; attackRate: number }>(progress: T | null): T | null {
      return progress ? withSoulStats(progress, inPlay(), deps.attackCap?.()) : progress;
    },
    /**
     * The player's stats with the soul's share taken back out: what a save stores. Saving them as they are
     * stored the soul stats as the run's, and loading added them again, so every save added them once more.
     */
    withoutSoul<T extends { damage: number; maxHp: number; armor: number; regen: number; attackRate: number }>(stats: T, savedAttackRate: number): T {
      return withoutSoulStats(stats, inPlay(), savedAttackRate, deps.attackCap?.());
    },
    critDamage: () => inPlay().critDamage,
    /** The Soul Defense Force's kill (nothing paid or reported), its blame for a death, and the Town trip after the respawn. */
    defeated: defenseForce.defeated,
    playerDied: defenseForce.playerDied,
    afterRespawn: defenseForce.afterRespawn,
    inPlay,
    soulOnly,
    soulStats,
    soulLevel,
    rewardMultiplier,
    rewardKills,
    tier,
    access,
  };
}
