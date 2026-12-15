/**
 * The Soul Dimension: a dark mirror of Tutorial Forest, reached from the
 * Town's bottom road after a first prestige, whose enemies pay permanent soul
 * stats instead of run stats.
 *
 * - Soul stats never reset: prestige rebuilds player_progress and leaves them.
 *   They add to the run's own stats wherever combat reads them, challenges too.
 * - Tiers decide which soul enemies spawn. Tier N needs 5^(N+1) kills of every
 *   reward type (damage, health, armor, regen and speed enemies) from the
 *   campaign and Endless; each tier adds the next soul stat to the mix.
 * - The forest's own camps hold them, each camp one soul stat: which one
 *   depends on the player's tier and a roll fixed per camp, the same on every
 *   client.
 * - Soul enemies are each player's own, built at that player's strength when
 *   they spawn, and pay a flat reward that only the Soul Level doubles.
 * - The Soul Level comes from Soul XP, one a soul kill, and never resets; each
 *   level doubles every soul reward and needs SOUL_LEVEL_GROWTH times the XP.
 */
import { armorDamageReduction } from "./combat";
import { MIN_ATTACK_INTERVAL, TUTORIAL_FOREST_MAP_ID } from "./rules";
import { CAMPAIGN_GATEWAYS } from "./map-gateways";
import { TOWN_MAP_ID } from "./town";
import { attackCapInterval, attackSpeedRatingFor, attacksPerSecondForRating, ATTACK_SPEED_START, cleanRating, critDamageForLevels, critDamageLevelsFor, CRIT_DAMAGE_TARGET, RATING_MAX, ratingForLevels, ratingLevels, type AttackCapArg } from "./stat-rating";

export const SOUL_MAP_ID = "soul_dimension";
export type SoulMapId = typeof SOUL_MAP_ID;
export const isSoulMap = (mapId: unknown): mapId is SoulMapId => mapId === SOUL_MAP_ID;

const forestGateways = CAMPAIGN_GATEWAYS[TUTORIAL_FOREST_MAP_ID];
/** Where a traveller lands: where Tutorial Forest's travellers do. */
export const SOUL_ARRIVAL = Object.freeze({ ...forestGateways.arrival });
/** The way back to the Town, where the forest's portal on stands. */
export const SOUL_TOWN_PORTAL = Object.freeze({ ...forestGateways.portals[0], destination: TOWN_MAP_ID, label: "Town" });

// ---- Soul stats and tiers ----

export type SoulStatId = "damage" | "health" | "armor" | "regen" | "attackSpeed" | "critDamage";
/** Tier order: each tier adds the next of these to the soul enemies that spawn. */
export const SOUL_STAT_ORDER: readonly SoulStatId[] = ["damage", "health", "armor", "regen", "attackSpeed", "critDamage"];
export const SOUL_STAT_DETAILS: Readonly<Record<SoulStatId, { label: string; short: string; reward: number; color: string }>> = {
  damage: { label: "Damage", short: "Dmg", reward: 1, color: "#ff8a7a" },
  // Ten times Damage's: one point of health is worth far less than one of damage.
  health: { label: "Health", short: "HP", reward: 10, color: "#7ee08a" },
  armor: { label: "Armor", short: "Armor", reward: 1, color: "#9cc3ff" },
  regen: { label: "Regen", short: "Regen", reward: .1, color: "#7fe8d8" },
  // Attacks a second a kill, flat, turned into rating (soulAttackSpeedRatingAfterKills).
  attackSpeed: { label: "Attack Speed", short: "Atk Spd", reward: .001, color: "#ffd36e" },
  // Crit multiplier a kill, turned into rating (soulCritRatingAfterKills).
  critDamage: { label: "Crit Damage", short: "Crit Dmg", reward: .002, color: "#e7a6ff" },
};
export const SOUL_TIER_COUNT = SOUL_STAT_ORDER.length;

/** The campaign and Endless reward types whose kills are counted (player_reward_kills has a column for each). */
export const SOUL_REWARD_KILL_TYPES = ["damage", "health", "armor", "regen", "speed"] as const;
export type RewardKillType = typeof SOUL_REWARD_KILL_TYPES[number];
export type RewardKillCounts = Record<RewardKillType, number>;
/**
 * The reward types every tier asks kills of. Not attack speed or crit, so the tiers players have reached
 * stay where they are.
 */
export const SOUL_TIER_KILL_TYPES = ["damage", "health", "armor", "regen"] as const satisfies readonly RewardKillType[];
export type SoulTierKillType = typeof SOUL_TIER_KILL_TYPES[number];
export const EMPTY_REWARD_KILLS: Readonly<RewardKillCounts> = Object.freeze({ damage: 0, health: 0, armor: 0, regen: 0, speed: 0 });

/** Kills of every reward type tier `tier` (1-based) needs: 25, 125, 625… */
export function soulTierKillsNeeded(tier: number) {
  return Math.pow(5, Math.max(1, Math.floor(tier)) + 1);
}
/** The highest tier these kills reach, 0 before the first. */
export function soulTier(kills: Partial<RewardKillCounts> | null | undefined) {
  const fewest = Math.min(...SOUL_TIER_KILL_TYPES.map(type => Math.max(0, Number(kills?.[type] ?? 0) || 0)));
  let tier = 0;
  while (tier < SOUL_TIER_COUNT && fewest >= soulTierKillsNeeded(tier + 1)) tier++;
  return tier;
}
/** The soul enemies a tier spawns, in tier order. */
export function soulStatsUnlocked(tier: number): readonly SoulStatId[] {
  return SOUL_STAT_ORDER.slice(0, Math.max(0, Math.min(SOUL_TIER_COUNT, Math.floor(tier))));
}

export type SoulStats = { damage: number; maxHp: number; armor: number; regen: number; attackSpeed: number; critDamage: number };
export const EMPTY_SOUL_STATS: Readonly<SoulStats> = Object.freeze({ damage: 0, maxHp: 0, armor: 0, regen: 0, attackSpeed: 0, critDamage: 0 });
const SOUL_STAT_FIELD: Readonly<Record<SoulStatId, keyof SoulStats>> = {
  damage: "damage", health: "maxHp", armor: "armor", regen: "regen", attackSpeed: "attackSpeed", critDamage: "critDamage",
};
export function soulStatValue(soul: Partial<SoulStats> | null | undefined, stat: SoulStatId) {
  const value = Number(soul?.[SOUL_STAT_FIELD[stat]] ?? 0);
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}
/** Soul stats after `count` kills of one soul enemy, each paying `multiplier` times its reward (the Soul Level's). */
export function addSoulKills(soul: Partial<SoulStats> | null | undefined, stat: SoulStatId, count: number, multiplier = 1): SoulStats {
  const next = { ...EMPTY_SOUL_STATS, ...cleanSoulStats(soul) };
  const field = SOUL_STAT_FIELD[stat], kills = Math.max(0, Math.floor(count)) * Math.max(1, Number(multiplier) || 1);
  next[field] = stat === "critDamage" ? soulCritRatingAfterKills(next[field], kills)
    : stat === "attackSpeed" ? soulAttackSpeedRatingAfterKills(next[field], kills)
    : Math.min(RATING_MAX, next[field] + SOUL_STAT_DETAILS[stat].reward * kills);
  return next;
}

/**
 * A soul's crit damage rating after `kills` more: each adds 0.002x
 * (SOUL_STAT_DETAILS) to what the soul's own rating gives from a fresh start, up to 100x, stored as the
 * rating that gives that, so farming toward 100x keeps paying.
 */
export function soulCritRatingAfterKills(rating: number, kills: number) {
  const current = cleanRating(rating), step = SOUL_STAT_DETAILS.critDamage.reward * Math.max(0, kills);
  if (!(step > 0) || current >= RATING_MAX) return current;
  const target = critDamageForLevels(ratingLevels(current)) + step;
  return Math.max(current, target >= CRIT_DAMAGE_TARGET ? RATING_MAX : ratingForLevels(critDamageLevelsFor(target)));
}
/**
 * Attacks a second the soul adds, flat, on top of the run's own: each kill adds its 0.001 a second, so
 * anyone below the cap can catch up.
 *
 * The stored rating is read on the base curve (to 3 a second), the one migration 54 converted
 * attacks-a-second values on. A soul at the rating's top (Max) fills anyone to their own cap.
 */
export function soulAttackSpeedBonus(rating: unknown) {
  const clean = cleanRating(rating);
  if (clean >= RATING_MAX) return Number.POSITIVE_INFINITY;
  return clean > 0 ? Math.max(0, attacksPerSecondForRating(clean) - ATTACK_SPEED_START) : 0;
}

/** A soul's attack speed rating after `kills` more, each adding SOUL_STAT_DETAILS' 0.001 a second to soulAttackSpeedBonus; Max past the base cap. */
export function soulAttackSpeedRatingAfterKills(rating: number, kills: number) {
  const current = cleanRating(rating), step = SOUL_STAT_DETAILS.attackSpeed.reward * Math.max(0, kills);
  if (!(step > 0) || current >= RATING_MAX) return current;
  return Math.max(current, attackSpeedRatingFor(ATTACK_SPEED_START + soulAttackSpeedBonus(current) + step));
}

// ---- Soul Level ----

/** The Soul Level's tuning: Soul XP for level 2, how much more each later level needs, and the top level. */
export const SOUL_LEVEL_BASE_XP = 300;
export const SOUL_LEVEL_GROWTH = 1.3;
export const SOUL_LEVEL_CAP = 50;
/** Soul XP one soul kill gives; nothing else gives any. */
export const SOUL_XP_PER_KILL = 1;

export type SoulLevel = { level: number; xp: number };
export const FIRST_SOUL_LEVEL: Readonly<SoulLevel> = Object.freeze({ level: 1, xp: 0 });

export function cleanSoulLevel(row: { level?: unknown; xp?: unknown } | null | undefined): SoulLevel {
  const level = Math.min(SOUL_LEVEL_CAP, Math.max(1, Math.floor(Number(row?.level ?? 1)) || 1));
  const xp = Math.max(0, Math.floor(Number(row?.xp ?? 0)) || 0);
  return { level, xp: level >= SOUL_LEVEL_CAP ? 0 : xp };
}
/** Soul XP from `level` to the next one; 0 at the cap. */
export function soulLevelXpNeeded(level: number) {
  const clean = Math.max(1, Math.floor(level));
  return clean >= SOUL_LEVEL_CAP ? 0 : Math.round(SOUL_LEVEL_BASE_XP * Math.pow(SOUL_LEVEL_GROWTH, clean - 1));
}
/** What each soul kill pays at this level: level 1 the reward, each level after twice the one before. */
export function soulRewardMultiplier(level: number) {
  return Math.pow(2, cleanSoulLevel({ level }).level - 1);
}
/** Every Soul XP a level and its progress stand for, from level 1. */
export function soulLevelTotalXp(soulLevel: SoulLevel) {
  const clean = cleanSoulLevel(soulLevel);
  let total = clean.xp;
  for (let level = 1; level < clean.level; level++) total += soulLevelXpNeeded(level);
  return total;
}
/** The level and progress after `xp` more Soul XP. At the cap, nothing more is kept. */
export function addSoulXp(soulLevel: SoulLevel | null | undefined, xp: number): SoulLevel {
  let { level, xp: progress } = cleanSoulLevel(soulLevel);
  if (level >= SOUL_LEVEL_CAP) return { level, xp: 0 };
  progress += Math.max(0, Math.floor(xp) || 0);
  while (level < SOUL_LEVEL_CAP && progress >= soulLevelXpNeeded(level)) { progress -= soulLevelXpNeeded(level); level++; }
  return { level, xp: level >= SOUL_LEVEL_CAP ? 0 : progress };
}
/** Two Soul Levels as one (a guest's onto their account): their XP added, never below the higher of the two. */
export function mergeSoulLevels(a: SoulLevel | null | undefined, b: SoulLevel | null | undefined): SoulLevel {
  const summed = addSoulXp(FIRST_SOUL_LEVEL, soulLevelTotalXp(cleanSoulLevel(a)) + soulLevelTotalXp(cleanSoulLevel(b)));
  const higher = Math.max(cleanSoulLevel(a).level, cleanSoulLevel(b).level);
  return summed.level >= higher ? summed : { level: higher, xp: 0 };
}

export function cleanSoulStats(soul: Partial<SoulStats> | null | undefined): SoulStats {
  const clean = { ...EMPTY_SOUL_STATS };
  for (const key of Object.keys(clean) as (keyof SoulStats)[]) {
    const value = Number(soul?.[key] ?? 0);
    clean[key] = Number.isFinite(value) ? Math.max(0, value) : 0;
  }
  clean.attackSpeed = cleanRating(clean.attackSpeed);
  clean.critDamage = cleanRating(clean.critDamage);
  return clean;
}

/** Permanent points stay in their original units. Compare their flat value with a capped
 * share of the matching run stat before equipment. A million level-one kills gives 5%.
 * The logarithm keeps later Soul levels useful as each one doubles the points per kill. */
export type SoulBaseStat = "damage" | "maxHp" | "armor" | "regen";
export const SOUL_RATE_LIMIT = .10;
const SOUL_RATE_HALF = Math.log1p(1000);
export function soulGrowthRate(stat: SoulBaseStat, points: number) {
  if (!(points > 0) || !Number.isFinite(points)) return 0;
  const value = SOUL_STAT_DETAILS[stat === "maxHp" ? "health" : stat].reward;
  const growth = Math.log1p(points / (1000 * value));
  return SOUL_RATE_LIMIT * growth / (growth + SOUL_RATE_HALF);
}

export function soulBonus(stat: SoulBaseStat, base: number, points: number) {
  return points > 0 ? Math.max(points, base * soulGrowthRate(stat, points)) : 0;
}

/** The larger of two increasing functions has the smaller of their two inverses. */
export function earnedBeforeSoul(stat: SoulBaseStat, total: number, points: number) {
  if (!(points > 0)) return total;
  return Math.max(0, Math.min(total - points, total / (1 + soulGrowthRate(stat, points))));
}

/** On a live kill the player's total already contains the old bonus. Only apply the difference. */
export function soulAdjustedGain(stat: SoulBaseStat, total: number, points: number, earned: number, nextPoints = points) {
  if (!points && !nextPoints) return earned;
  const base = earnedBeforeSoul(stat, total, points);
  return earned + (soulBonus(stat, base + earned, nextPoints) - soulBonus(stat, base, points));
}

/**
 * A run's base stats with the soul's added: what every combat read starts
 * from. The soul's attack speed adds its attacks a second flat (soulAttackSpeedBonus) on top of the run's,
 * stopped at the player's cap, `minInterval` (an AttackCap with Quick Draw in): the usual one, or the higher
 * one Reflect Only wins earn (challengeMinimumInterval). Crit damage adds where the multiplier is worked out
 * (critical-damage.ts).
 */
export function withSoulStats<T extends { damage: number; maxHp: number; armor: number; regen: number; attackRate: number }>(
  progress: T, soul: Partial<SoulStats> | null | undefined, minInterval: AttackCapArg = MIN_ATTACK_INTERVAL,
): T {
  if (!soul) return progress;
  const clean = cleanSoulStats(soul);
  if (!clean.damage && !clean.maxHp && !clean.armor && !clean.regen && !clean.attackSpeed) return progress;
  const interval = progress.attackRate > 0 ? progress.attackRate : 1;
  const bonus = soulAttackSpeedBonus(clean.attackSpeed);
  const faster = bonus > 0 ? Math.max(attackCapInterval(minInterval), 1 / (1 / interval + bonus)) : interval;
  return {
    ...progress,
    damage: progress.damage + soulBonus("damage", progress.damage, clean.damage),
    maxHp: progress.maxHp + soulBonus("maxHp", progress.maxHp, clean.maxHp),
    armor: progress.armor + soulBonus("armor", progress.armor, clean.armor),
    regen: progress.regen + soulBonus("regen", progress.regen, clean.regen),
    attackRate: Math.min(interval, faster),
  };
}

/**
 * withSoulStats undone: the run's own stats back from what a player plays with, so a save never stores the
 * soul's share as the run's (it would be added again on top: every save would add the soul stats once more).
 * Attack speed at the cap cannot be undone exactly; then the run's saved interval, `savedAttackRate`, stands.
 */
export function withoutSoulStats<T extends { damage: number; maxHp: number; armor: number; regen: number; attackRate: number }>(
  progress: T, soul: Partial<SoulStats> | null | undefined, savedAttackRate: number, minInterval: AttackCapArg = MIN_ATTACK_INTERVAL,
): T {
  if (!soul) return progress;
  const clean = cleanSoulStats(soul);
  if (!clean.damage && !clean.maxHp && !clean.armor && !clean.regen && !clean.attackSpeed) return progress;
  let attackRate = progress.attackRate;
  const bonus = soulAttackSpeedBonus(clean.attackSpeed);
  if (bonus > 0) {
    // At the cap the soul's share can't be told from the run's: the run's saved interval stands.
    const atCap = !(progress.attackRate > attackCapInterval(minInterval) * (1 + 1e-9));
    const run = 1 / progress.attackRate - bonus;
    attackRate = !atCap && run > 0 ? 1 / run : savedAttackRate;
  }
  return {
    ...progress,
    damage: Math.max(0, earnedBeforeSoul("damage", progress.damage, clean.damage)),
    maxHp: Math.max(1, earnedBeforeSoul("maxHp", progress.maxHp, clean.maxHp)),
    armor: Math.max(0, earnedBeforeSoul("armor", progress.armor, clean.armor)),
    regen: Math.max(0, earnedBeforeSoul("regen", progress.regen, clean.regen)),
    attackRate,
  };
}

// ---- Soul enemies on the wire ----

/** The enemy id a soul kill is reported as. */
export const soulEnemyId = (stat: SoulStatId) => `soul:${stat}`;
export function soulStatFromEnemyId(enemy: string): SoulStatId | null {
  if (!enemy.startsWith("soul:")) return null;
  const stat = enemy.slice(5) as SoulStatId;
  return SOUL_STAT_ORDER.includes(stat) ? stat : null;
}
/** The reward type a soul kill carries through the kill report: run stats ignore it. */
export const soulRewardType = (stat: SoulStatId) => `soul:${stat}`;
export type SoulCamp = { key: string; name: string; x: number; y: number; radius: number; count: number; roll: number };
/**
 * Tutorial Forest's camps as the Soul Dimension holds them, each with a roll fixed by its place in the list.
 * The stat each camp is depends on the player's tier, so that is left to `roll`. The Soul Dimension keeps
 * its own camps (and, by their names and sizes, the spawn points: region-scatter.ts), apart from the forest's.
 */
const SOUL_CAMP_LAYOUT: readonly { name: string; x: number; y: number; radius: number; count: number }[] = [
  { name: "Ember Fen", x: 480, y: 2020, radius: 840, count: 6 }, { name: "Thornshot Rise", x: 2150, y: 520, radius: 720, count: 5 },
  { name: "Glass Thicket", x: 2950, y: 1760, radius: 720, count: 5 }, { name: "Brine Marsh", x: 4360, y: 2330, radius: 760, count: 7 },
  { name: "Mossfall Ruins", x: 1900, y: 2910, radius: 800, count: 6 }, { name: "Cinder Quarry", x: 4140, y: 740, radius: 800, count: 6 },
  { name: "Moonroot Grove", x: 960, y: 4190, radius: 720, count: 4 }, { name: "Sunken Yard", x: 2430, y: 4380, radius: 720, count: 4 },
  { name: "Royal Hollow", x: 3260, y: 3060, radius: 520, count: 2 },
];
export const SOUL_CAMPS: readonly SoulCamp[] = SOUL_CAMP_LAYOUT.map((camp, index) => Object.freeze({
  key: `forest:${index}`, name: camp.name, x: camp.x, y: camp.y, radius: camp.radius, count: camp.count,
  // A golden-ratio step spreads the camps across the stats a tier has unlocked.
  roll: (index * .618_034 + .31) % 1,
}));
/** How many of one soul enemy a player can have standing at once: every camp, should all of them be that stat. */
export const SOUL_POPULATION = Math.max(1, SOUL_CAMPS.reduce((sum, camp) => sum + camp.count, 0));

// ---- Soul enemy strength ----

/** About how long a soul enemy lasts against the player's own weapon. */
export const SOUL_SECONDS_TO_KILL = 2.5;
export const SOUL_ENEMY_ATTACKS_PER_SECOND = .8;
/** What one soul enemy takes from a player each second, after their armor, as a share of max health. */
export const SOUL_ENEMY_HEALTH_SHARE = 1 / 60;
/** And how much of the player's regen each one cancels on top. */
export const SOUL_ENEMY_REGEN_SHARE = .5;

export type SoulStrength = { dps: number; maxHp: number; armor: number; regen: number };
/** A soul enemy built for this player as they are now: a fair fight, never a free kill. */
export function soulEnemyStats(strength: SoulStrength) {
  const finite = (value: number, fallback: number) => Number.isFinite(value) && value > 0 ? value : fallback;
  const dps = finite(strength.dps, 1), maxHp = finite(strength.maxHp, 100);
  const regen = finite(strength.regen, 0), armor = finite(strength.armor, 0);
  const takenPerSecond = maxHp * SOUL_ENEMY_HEALTH_SHARE + regen * SOUL_ENEMY_REGEN_SHARE;
  const perHitAfterArmor = takenPerSecond / SOUL_ENEMY_ATTACKS_PER_SECOND;
  const reduction = Math.min(.999, armorDamageReduction(armor));
  return {
    hp: Math.max(1, dps * SOUL_SECONDS_TO_KILL),
    damage: Math.max(1, perHitAfterArmor / (1 - reduction)),
    attackSpeed: SOUL_ENEMY_ATTACKS_PER_SECOND,
  };
}
/**
 * The health the kill bound assumes a soul enemy had. The server's damage
 * figure is a ceiling (it counts every hit as a critical), so half of what
 * that ceiling would build keeps the bound on the paying side.
 */
export function soulEnemyBoundHp(boundDps: number) {
  return Math.max(1, (Number.isFinite(boundDps) ? boundDps : 0) * SOUL_SECONDS_TO_KILL * .5);
}

/** Who may use the portal: the world must be open (or the player the developer) and they must have prestiged. */
export function soulDimensionAccess(options: { open: boolean; developer: boolean; prestigeLevel: number }) {
  if (!options.open && !options.developer) return "closed" as const;
  if (!(options.prestigeLevel >= 1)) return "locked" as const;
  return "open" as const;
}
