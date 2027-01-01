import { hasPrestiged } from "../../shared/prestige";
import { table, t, SenderError } from "spacetimedb/server";
import type { default as spacetimedbType, ModuleReducerCtx } from "./index";
import { isDeveloperIdentity } from "../../shared/developer-identity";
import { isProceduralMap } from "../../shared/procedural-maps";
import { CAMPAIGN_MAPS } from "../../shared/campaign-registry";
import { challengeActive } from "./prestige-challenge";
import { bonusOffFor } from "./bonus-toggles";
import { soulInPlayFor } from "../../shared/bonus-toggles";
import { attackCapInPlay, type BonusRows } from "./prestige";
import { cleanRating } from "../../shared/stat-rating";
import { soulGainBonusWithResearch } from "../../shared/utility-research";
import { withBonusShare } from "./guild-hall-bonus";
import { researchRankFor } from "./research-rank";
import {
  addSoulKills, addSoulXp, cleanSoulLevel, cleanSoulStats, isSoulMap, mergeSoulLevels, soulDimensionAccess, soulRewardMultiplier, soulStatsAtLevel, soulTier,
  soulCampStat, soulEnemyId, SOUL_CAMPS, SOUL_TIER_COUNT,
  SOUL_STAT_ORDER, SOUL_REWARD_KILL_TYPES, SOUL_XP_PER_KILL, type RewardKillCounts, type SoulStatId, type SoulStats,
} from "../../shared/soul-dimension";

/**
 * The Soul Dimension's server side (shared/soul-dimension.ts has the rules).
 *
 * - player_reward_kills counts every campaign and Endless kill by its reward
 *   type, for everyone, from the release that adds it: tiers read it, and it
 *   fills while the dimension is still closed, so it is ready when it opens.
 * - player_soul_stats holds what soul enemies paid. Nothing resets it. Private: the
 *   owner reads it through my_soul_stats, profiles through profile_soul_stats.
 * - player_soul_level holds the Soul Level and the Soul XP toward the next one. Nothing
 *   resets it either. Private: the owner reads it through my_soul_level.
 * - soul_dimension_config is the switch: closed, only the developer can
 *   travel there; open, anyone who has prestiged can.
 */
export const playerRewardKills = table({ name: "player_reward_kills", public: true }, {
  identity: t.identity().primaryKey(),
  damage: t.u64(),
  health: t.u64(),
  armor: t.u64(),
  regen: t.u64(),
  speed: t.u64(),
});
export const playerSoulStats = table({ name: "player_soul_stats", public: false }, {
  identity: t.identity().primaryKey(),
  damage: t.f64(),
  maxHp: t.f64(),
  armor: t.f64(),
  regen: t.f64(),
  /** Attacks a second added to the run's. */
  attackSpeed: t.f64(),
  /** Added to the critical hit multiplier: .002 a kill. */
  critDamage: t.f64(),
  kills: t.u64(),
});
export const playerSoulLevel = table({ name: "player_soul_level", public: false }, {
  identity: t.identity().primaryKey(),
  level: t.u32(),
  /** Soul XP toward the next level. */
  xp: t.u64(),
});
export const soulDimensionConfig = table({ name: "soul_dimension_config", public: true }, {
  id: t.u8().primaryKey(),
  open: t.bool(),
});
export const soulDimensionTables = { playerRewardKills, playerSoulStats, playerSoulLevel, soulDimensionConfig };

const identityHex = (identity: any) => identity?.toHexString?.() ?? "";

/** Open to every prestiged player unless the developer's switch has closed it (no row: open). */
export function soulDimensionOpen(ctx: any) {
  return ctx.db.soulDimensionConfig.id.find(0)?.open ?? true;
}
/** Whether this player may be in the Soul Dimension right now. */
export function soulDimensionOpenFor(ctx: any, identity: any) {
  return soulDimensionAccess({
    open: soulDimensionOpen(ctx),
    developer: isDeveloperIdentity(identityHex(identity)),
    prestigeLevel: hasPrestiged(ctx.db.playerPrestige.identity.find(identity)) ? 1 : 0,
  }) === "open";
}

/**
 * Whether Fight may take this player back to a Soul Dimension spot saved on the way to the Town. Never
 * during a challenge (Reflect Only or Aggro): that spot belongs to the main run, and a challenge plays from its own start.
 */
export function soulReturnOpenFor(ctx: any, identity: any) {
  return soulDimensionOpenFor(ctx, identity) && !challengeActive(ctx, identity);
}

/**
 * The soul stats combat adds to a run: on top of its base stats in a normal run, and nothing during a
 * challenge (Reflect Only or Aggro), which plays from its own start. Nothing for a player with none.
 */
export function soulStatsFor(ctx: any, identity: any, read?: BonusRows, levelFor = () => ctx.db.playerSoulLevel.identity.find(identity)): SoulStats | null {
  if (!identity || (read ? Boolean(read.challenge?.active) || read.aggro : challengeActive(ctx, identity))) return null;
  const row = ctx.db.playerSoulStats.identity.find(identity);
  if (!row) return null;
  const level = levelFor()?.level ?? 1;
  return soulInPlayFor(soulStatsAtLevel(row, level), read?.off ?? bonusOffFor(ctx, identity));
}

/** The attack speed cap the soul's rating adds under: Reflect Only wins and Quick Draw raise it. Soul is in play only outside a challenge. */
export function soulAttackCapFor(ctx: any, identity: any) {
  return attackCapInPlay(ctx, identity);
}

export function rewardKillsFor(ctx: any, identity: any): RewardKillCounts {
  const row = ctx.db.playerRewardKills.identity.find(identity);
  return {
    damage: Number(row?.damage ?? 0n), health: Number(row?.health ?? 0n), armor: Number(row?.armor ?? 0n),
    regen: Number(row?.regen ?? 0n), speed: Number(row?.speed ?? 0n),
  };
}


const spawnsByTier = Array.from({ length: SOUL_TIER_COUNT + 1 }, (_, tier) => {
  const counts = new Map<string, number>();
  for (const camp of SOUL_CAMPS) {
    const stat = soulCampStat(camp, tier);
    if (!stat) continue;
    const enemy = soulEnemyId(stat);
    counts.set(enemy, (counts.get(enemy) ?? 0) + camp.count);
  }
  return counts;
});

/** Validate availability before lifetime kills, gold and quests, as well as Soul XP. */
export function soulSpawnsFor(ctx: Pick<ModuleReducerCtx, "db" | "sender">): ReadonlyMap<string, number> {
  const tier = soulDimensionOpenFor(ctx, ctx.sender) ? soulTier(rewardKillsFor(ctx, ctx.sender)) : 0;
  return spawnsByTier[tier];
}

const COUNTED = new Set<string>(SOUL_REWARD_KILL_TYPES);
const isTierMap = (mapId: string) => CAMPAIGN_MAPS.some(map => map.id === mapId) || isProceduralMap(mapId);

/** Adds paid campaign and Endless kills to the reward-type counters. Bosses are not a reward type. */
export function countRewardKills(ctx: any, identity: any, rewards: readonly { type: string; count: number }[]) {
  const add: Record<string, bigint> = {};
  for (const reward of rewards) {
    if (!COUNTED.has(reward.type) || !(reward.count > 0)) continue;
    add[reward.type] = (add[reward.type] ?? 0n) + BigInt(Math.floor(reward.count));
  }
  if (!Object.keys(add).length) return;
  const row = ctx.db.playerRewardKills.identity.find(identity);
  const next = {
    identity,
    damage: (row?.damage ?? 0n) + (add.damage ?? 0n),
    health: (row?.health ?? 0n) + (add.health ?? 0n),
    armor: (row?.armor ?? 0n) + (add.armor ?? 0n),
    regen: (row?.regen ?? 0n) + (add.regen ?? 0n),
    speed: (row?.speed ?? 0n) + (add.speed ?? 0n),
  };
  if (row) ctx.db.playerRewardKills.identity.update(next); else ctx.db.playerRewardKills.insert(next);
}

/** Each accepted Soul kill gives XP. Speed and crit use the level at the start of the report. */
export function noteEnemyDefeats(ctx: any, mapId: string, rewards: readonly { type: string; amount: number; count: number }[],
  levelFor = () => ctx.db.playerSoulLevel.identity.find(ctx.sender)) {
  if (!isSoulMap(mapId)) {
    if (isTierMap(mapId)) countRewardKills(ctx, ctx.sender, rewards);
    return;
  }
  // acceptEnemyDefeats already checked each camp against the player's tier and access.
  const row = ctx.db.playerSoulStats.identity.find(ctx.sender);
  const levelRow = levelFor();
  const level = cleanSoulLevel(levelRow), multiplier = soulRewardMultiplier(level.level);
  let soul = cleanSoulStats(row);
  let kills = row?.kills ?? 0n;
  for (const reward of rewards) {
    const stat = reward.type.startsWith("soul:") ? reward.type.slice(5) as SoulStatId : null;
    if (!stat || !SOUL_STAT_ORDER.includes(stat) || !(reward.count > 0)) continue;
    if (stat === "attackSpeed" || stat === "critDamage") soul = addSoulKills(soul, stat, reward.count, multiplier);
    kills += BigInt(Math.floor(reward.count));
  }
  const counted = kills - (row?.kills ?? 0n);
  if (!counted) return;
  const next = { identity: ctx.sender, ...soul, kills };
  if (row) ctx.db.playerSoulStats.identity.update(next); else ctx.db.playerSoulStats.insert(next);
  const soulXpBonus = soulGainBonusWithResearch(researchRankFor(ctx, ctx.sender, "soulGain"));
  const soulXp = withBonusShare(Number(counted) * SOUL_XP_PER_KILL, soulXpBonus, () => ctx.random());
  const after = addSoulXp(level, soulXp);
  const nextLevel = { identity: ctx.sender, level: after.level, xp: BigInt(after.xp) };
  if (levelRow) ctx.db.playerSoulLevel.identity.update(nextLevel); else ctx.db.playerSoulLevel.insert(nextLevel);
}

export function removeSoulDimensionRows(ctx: any, identity: any) {
  if (ctx.db.playerRewardKills.identity.find(identity)) ctx.db.playerRewardKills.identity.delete(identity);
  if (ctx.db.playerSoulStats.identity.find(identity)) ctx.db.playerSoulStats.identity.delete(identity);
  if (ctx.db.playerSoulLevel.identity.find(identity)) ctx.db.playerSoulLevel.identity.delete(identity);
}

/** A guest's progress moving onto their account: kills, soul stats and Soul XP add up. */
export function mergeSoulDimensionRows(ctx: any, from: any, into: any) {
  const kills = ctx.db.playerRewardKills.identity.find(from);
  if (kills) {
    const target = ctx.db.playerRewardKills.identity.find(into);
    const next = { identity: into, damage: kills.damage + (target?.damage ?? 0n), health: kills.health + (target?.health ?? 0n),
      armor: kills.armor + (target?.armor ?? 0n), regen: kills.regen + (target?.regen ?? 0n), speed: kills.speed + (target?.speed ?? 0n) };
    if (target) ctx.db.playerRewardKills.identity.update(next); else ctx.db.playerRewardKills.insert(next);
  }
  const soul = ctx.db.playerSoulStats.identity.find(from);
  if (soul) {
    const target = ctx.db.playerSoulStats.identity.find(into);
    const a = cleanSoulStats(soul), b = cleanSoulStats(target);
    const next = { identity: into, damage: a.damage + b.damage, maxHp: a.maxHp + b.maxHp, armor: a.armor + b.armor, regen: a.regen + b.regen,
      attackSpeed: cleanRating(a.attackSpeed + b.attackSpeed), critDamage: cleanRating(a.critDamage + b.critDamage),
      kills: soul.kills + (target?.kills ?? 0n) };
    if (target) ctx.db.playerSoulStats.identity.update(next); else ctx.db.playerSoulStats.insert(next);
  }
  const level = ctx.db.playerSoulLevel.identity.find(from);
  if (level) {
    const target = ctx.db.playerSoulLevel.identity.find(into);
    const merged = mergeSoulLevels(cleanSoulLevel(level), target ? cleanSoulLevel(target) : null);
    const next = { identity: into, level: merged.level, xp: BigInt(merged.xp) };
    if (target) ctx.db.playerSoulLevel.identity.update(next); else ctx.db.playerSoulLevel.insert(next);
  }
  removeSoulDimensionRows(ctx, from);
}

type SoulDeps = {
  requireDeveloper: (ctx: any, action: string) => void;
};

export function registerSoulDimension(spacetimedb: typeof spacetimedbType, deps: SoulDeps) {
  const mySoulStats = spacetimedb.view({ name: "my_soul_stats", public: true }, t.array(playerSoulStats.rowType), (ctx: any) => {
    const row = ctx.db.playerSoulStats.identity.find(ctx.sender);
    if (!row) return [];
    const level = ctx.db.playerSoulLevel.identity.find(ctx.sender)?.level ?? 1;
    return [{ ...row, ...soulStatsAtLevel(row, level) }];
  });
  const mySoulLevel = spacetimedb.view({ name: "my_soul_level", public: true }, t.array(playerSoulLevel.rowType), (ctx: any) => {
    const row = ctx.db.playerSoulLevel.identity.find(ctx.sender);
    return row ? [row] : [];
  });
  const myRewardKills = spacetimedb.view({ name: "my_reward_kills", public: true }, t.array(playerRewardKills.rowType), (ctx: any) => {
    const row = ctx.db.playerRewardKills.identity.find(ctx.sender);
    return row ? [row] : [];
  });
  /**
   * Every player's soul stats, for profiles: a client subscribes to the one row of the player it inspects
   * (WHERE identity = ...). Anonymous, so it is computed once for all subscribers, not once per viewer. It
   * gives the stats as they are; the profile drops them while that player's challenge is active, as combat does.
   */
  const profileSoulStats = spacetimedb.anonymousView({ name: "profile_soul_stats", public: true }, t.array(playerSoulStats.rowType),
    (ctx: any) => {
      // Join once for all viewers. Historical point counters stay private.
      const levels = new Map<string, number>();
      for (const row of ctx.db.playerSoulLevel.iter()) levels.set(identityHex(row.identity), row.level);
      return [...ctx.db.playerSoulStats.iter()].map(row => ({
        ...row, ...soulStatsAtLevel(row, levels.get(identityHex(row.identity)) ?? 1),
      }));
    });
  /** The developer's switch: open the Soul Dimension to everyone who has prestiged, or close it again. */
  const setSoulDimensionOpen = spacetimedb.reducer({ open: t.bool() }, (ctx, { open }) => {
    deps.requireDeveloper(ctx, "set_soul_dimension_open");
    const row = ctx.db.soulDimensionConfig.id.find(0);
    if (row) ctx.db.soulDimensionConfig.id.update({ id: 0, open });
    else ctx.db.soulDimensionConfig.insert({ id: 0, open });
  });
  return { mySoulStats, mySoulLevel, myRewardKills, profileSoulStats, setSoulDimensionOpen };
}

export function requireSoulDimensionOpen(ctx: any) {
  if (!soulDimensionOpenFor(ctx, ctx.sender)) throw new SenderError("The Soul Dimension is not open to you yet.");
}

// index.ts has no lines to spare, so what it needs from these shared modules comes through here.
export { isSoulMap, SOUL_ARRIVAL, SOUL_TOWN_PORTAL, withSoulStats } from "../../shared/soul-dimension";
export { crowdedArea, inWorld, keepInWorld, wideMotionMap } from "../../shared/world-bounds";
