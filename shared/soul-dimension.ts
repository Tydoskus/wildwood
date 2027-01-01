/**
 * Every Soul kill earns permanent XP. Each level-up adds 10% to damage,
 * health, armor and regen together. Challenge runs disable the bonus.
 * Tiers unlock enemy types. Attack speed and crit also earn their own ratings.
 */
import { armorDamageReduction } from "./combat";
import { MAX_PLAYER_STAT, MIN_ATTACK_INTERVAL, TUTORIAL_FOREST_MAP_ID } from "./rules";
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
  damage: { label: "Damage", short: "Dmg", reward: 0, color: "#ff8a7a" },
  health: { label: "Health", short: "HP", reward: 0, color: "#7ee08a" },
  armor: { label: "Armor", short: "Armor", reward: 0, color: "#9cc3ff" },
  regen: { label: "Regen", short: "Regen", reward: 0, color: "#7fe8d8" },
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

/** Core fields in combat are extra shares. A share of 1 doubles the stat.
 * Zero also represents a disabled bonus. */
export type SoulStats = { damage: number; maxHp: number; armor: number; regen: number; attackSpeed: number; critDamage: number };
export const EMPTY_SOUL_STATS: Readonly<SoulStats> = Object.freeze({ damage: 0, maxHp: 0, armor: 0, regen: 0, attackSpeed: 0, critDamage: 0 });
const SOUL_STAT_FIELD: Readonly<Record<SoulStatId, keyof SoulStats>> = {
  damage: "damage", health: "maxHp", armor: "armor", regen: "regen", attackSpeed: "attackSpeed", critDamage: "critDamage",
};
export function soulStatValue(soul: Partial<SoulStats> | null | undefined, stat: SoulStatId) {
  const value = Number(soul?.[SOUL_STAT_FIELD[stat]] ?? 0);
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}
/** Only speed and crit have per-kill rewards. Existing saves keep their
 * historical counters, but those numbers never become multipliers. */
export function addSoulKills(soul: Partial<SoulStats> | null | undefined, stat: SoulStatId, count: number, multiplier = 1): SoulStats {
  const next = cleanSoulStats(soul);
  const kills = Math.max(0, Math.floor(count)) * Math.max(1, Number(multiplier) || 1);
  if (stat === "critDamage") next.critDamage = soulCritRatingAfterKills(next.critDamage, kills);
  if (stat === "attackSpeed") next.attackSpeed = soulAttackSpeedRatingAfterKills(next.attackSpeed, kills);
  return next;
}

/**
 * A soul's crit damage rating after `kills` more: each adds 0.002x
 * (SOUL_STAT_DETAILS) to what the soul's own rating gives from a fresh start, up to the crit cap, stored as the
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

export const SOUL_LEVEL_BASE_XP = 300;
export const SOUL_LEVEL_GROWTH = 1.3;
export const SOUL_BONUS_PERCENT = 10;
export const SOUL_XP_PER_KILL = 1;

export type SoulLevel = { level: number; xp: number };
export const FIRST_SOUL_LEVEL: Readonly<SoulLevel> = Object.freeze({ level: 1, xp: 0 });

function whole(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(n))) : 0;
}

export function cleanSoulLevel(row: { level?: unknown; xp?: unknown } | null | undefined): SoulLevel {
  return { level: Math.max(1, whole(row?.level)), xp: whole(row?.xp) };
}

/** No final level. Keep XP requirements within exact JS integers and the u64 save column. */
export function soulLevelXpNeeded(level: number) {
  return Math.min(Number.MAX_SAFE_INTEGER, Math.round(SOUL_LEVEL_BASE_XP * SOUL_LEVEL_GROWTH ** Math.max(0, whole(level) - 1)));
}

/** Level one is neutral. Each earned level compounds the previous multiplier. */
export function soulRewardMultiplier(level: number) {
  return Math.min(MAX_PLAYER_STAT, (1 + SOUL_BONUS_PERCENT / 100) ** Math.max(0, whole(level) - 1));
}

/** Only the server-confirmed level sets the multiplier, regardless of the enemy killed. */
export function soulStatsAtLevel(soul: Partial<SoulStats> | null | undefined, level: number): SoulStats {
  const bonus = soulRewardMultiplier(level) - 1;
  return { damage: bonus, maxHp: bonus, armor: bonus, regen: bonus,
    attackSpeed: cleanRating(soul?.attackSpeed), critDamage: cleanRating(soul?.critDamage) };
}

export function soulLevelTotalXp(soulLevel: SoulLevel) {
  const clean = cleanSoulLevel(soulLevel);
  let total = clean.xp;
  for (let level = 1; level < clean.level; level++) {
    const needed = soulLevelXpNeeded(level);
    if (needed === Number.MAX_SAFE_INTEGER) return total + (clean.level - level) * needed;
    total += needed;
  }
  return total;
}

/** Carry surplus XP forward, including on old level 50 saves. */
export function addSoulXp(soulLevel: SoulLevel | null | undefined, xp: number): SoulLevel {
  let { level, xp: progress } = cleanSoulLevel(soulLevel);
  progress += whole(xp);
  while (progress >= soulLevelXpNeeded(level)) {
    progress -= soulLevelXpNeeded(level);
    level++;
  }
  return { level, xp: progress };
}

/** Combine XP first. Combining multipliers would double-count levels. */
export function mergeSoulLevels(a: SoulLevel | null | undefined, b: SoulLevel | null | undefined): SoulLevel {
  const left = cleanSoulLevel(a), right = cleanSoulLevel(b);
  return left.level >= right.level ? addSoulXp(left, soulLevelTotalXp(right)) : addSoulXp(right, soulLevelTotalXp(left));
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

/** Apply the level once, before gear and research. Never persist this share as run progress. */
export function statWithSoul(base: number, extra: number) {
  return extra > 0 ? Math.min(MAX_PLAYER_STAT, base * (1 + extra)) : base;
}

/** Preview rewards in the same units as the live player. Only core stats scale. */
export function soulScaledReward(type: "damage" | "health" | "armor" | "regen" | "speed" | "crit",
  amount: number, soul?: Partial<SoulStats> | null) {
  if (!soul || type === "speed" || type === "crit") return amount;
  return statWithSoul(amount, soul[type === "health" ? "maxHp" : type] ?? 0);
}

export function earnedBeforeSoul(total: number, extra: number) {
  return extra > 0 ? total / (1 + extra) : total;
}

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
    damage: statWithSoul(progress.damage, clean.damage),
    maxHp: statWithSoul(progress.maxHp, clean.maxHp),
    armor: statWithSoul(progress.armor, clean.armor),
    regen: statWithSoul(progress.regen, clean.regen),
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
    damage: Math.max(0, earnedBeforeSoul(progress.damage, clean.damage)),
    maxHp: Math.max(1, earnedBeforeSoul(progress.maxHp, clean.maxHp)),
    armor: Math.max(0, earnedBeforeSoul(progress.armor, clean.armor)),
    regen: Math.max(0, earnedBeforeSoul(progress.regen, clean.regen)),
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
/** The total standing population, shared by all the stats at this tier. */
export const SOUL_POPULATION = Math.max(1, SOUL_CAMPS.reduce((sum, camp) => sum + camp.count, 0));

/** The game and the server assign the same enemy to every spawn in a camp. */
export function soulCampStat(camp: Pick<SoulCamp, "roll">, tier: number): SoulStatId | null {
  const unlocked = soulStatsUnlocked(tier);
  return unlocked.length ? unlocked[Math.min(unlocked.length - 1, Math.floor(camp.roll * unlocked.length))] : null;
}

// ---- Soul enemy strength ----

/** About how long a soul enemy lasts against the player's own weapon. */
export const SOUL_SECONDS_TO_KILL = 2.5;
export const SOUL_ENEMY_ATTACKS_PER_SECOND = .8;
/** What one soul enemy takes from a player each second, after their armor, as a share of max health. */
export const SOUL_ENEMY_HEALTH_SHARE = 1 / 60;
/** And how much of the player's regen each one cancels on top. */
export const SOUL_ENEMY_REGEN_SHARE = .5;

export type SoulStrength = { dps: number; maxHp: number; armor: number; regen: number };
/** Use the same fraction to build the attack and resolve it. True HP can be as low as a few points. */
export function soulDamageTakenFactor(armor: number) {
  return 1 - armorDamageReduction(armor);
}

/** A soul enemy built for this player as they are now: a fair fight, never a free kill. */
export function soulEnemyStats(strength: SoulStrength) {
  const finite = (value: number, fallback: number) => Number.isFinite(value) && value > 0 ? value : fallback;
  const dps = finite(strength.dps, 1), maxHp = finite(strength.maxHp, 100);
  const regen = finite(strength.regen, 0), armor = finite(strength.armor, 0);
  const takenPerSecond = maxHp * SOUL_ENEMY_HEALTH_SHARE + regen * SOUL_ENEMY_REGEN_SHARE;
  const perHitAfterArmor = takenPerSecond / SOUL_ENEMY_ATTACKS_PER_SECOND;
  return {
    hp: Math.max(1, dps * SOUL_SECONDS_TO_KILL),
    damage: perHitAfterArmor / soulDamageTakenFactor(armor),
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
