import { PRESTIGE_CHALLENGE_LIMIT, challengeMinimumInterval, type PrestigeChallenge } from "./prestige-challenge";
import type { AttackCap } from "./stat-rating";
import { QUICK_DRAW_CAP_PER_RANK } from "./rules";
import { formatMultiplierChange } from "./compact-number";
/**
 * Prestige perks. One point per prestige and five ranks per perk (Reflect gains one per challenge won), so maxing a
 * line takes five runs and spreading points leaves you mediocre at all of them.
 * Percent bonuses use fractions; Long Shot adds world units of attack range.
 */
export const PRESTIGE_PERK_MAX_RANK = 5;

export const PRESTIGE_PERKS = {
  keenEdge: { title: "Keen Edge", perRank: .05,
    detail: "More critical hit chance and bigger critical hits. Adds to research." },
  doubleStrike: { title: "Double Strike", perRank: .04,
    detail: "Chance for a hit to land twice." },
  splitShot: { title: "Split Shot", perRank: .08,
    detail: "Chance for a shot to also hit a second nearby enemy. Not against bosses." },
  // Shown as Reflect; the id stays riposte because it names a database column.
  riposte: { title: "Reflect", perRank: .06,
    detail: "Chance to send an enemy's hit back at it, up to half your max health. No limit in Reflect Only. Half in duels." },
  bossSlayer: { title: "Boss Slayer", perRank: .10, detail: "More weapon damage to bosses. Reflected damage is not boosted." },
  secondWind: { title: "Second Wind", perRank: .01, detail: "Heal part of your max health each time you kill a regular enemy." },
  longShot: { title: "Long Shot", perRank: 5, detail: "Longer attack range, for bows and melee weapons." },
  fleetFoot: { title: "Fleet Foot", perRank: .02, detail: "Move faster. Adds to Move Speed research." },
  // Attacks a second the attack speed cap rises a rank: the attack speed rating closes in on the higher cap.
  quickDraw: { title: "Quick Draw", perRank: QUICK_DRAW_CAP_PER_RANK, detail: "Raises the attack speed cap. Your attack speed climbs toward the higher cap." },
  // One more active card of a type per rank (shared/active-cards.ts), three ranks.
  weaponCards: { title: "Weapon Card Slots", perRank: 1, detail: "One more active weapon card in the Cards tab." },
  helmetCards: { title: "Helmet Card Slots", perRank: 1, detail: "One more active helmet card in the Cards tab." },
  armorCards: { title: "Armor Card Slots", perRank: 1, detail: "One more active armor card in the Cards tab." },
  keepProgress: { title: "Keep Stats & Maps", perRank: 1,
    detail: "Prestiging keeps your stats, map unlocks, Endless stage, and location instead of resetting them." },
  questReduction: { title: "Quick Quests", perRank: .10,
    detail: "Reduces weekly quest kill requirements by 10% per rank (up to 50%). Max rank unlocks Auto Quests on the Quest Tracker." },
  fortune: { title: "Fortune", perRank: .12,
    detail: "Raises gold drop chance by 12% and extra ore, log, and fish chance by 5% per rank." },
  tireless: { title: "Tireless", perRank: .10,
    detail: "Raises offline gathering speed by 10% and extends your offline reward window by 1 hour per rank." },
  scholar: { title: "Scholar", perRank: .06,
    detail: "Raises Tech Research speed and Slot Upgrade speed by 6% per rank (up to 30%)." },
} as const;

/** The card slot perks stop at three ranks: four active cards of a type. */
export const CARD_SLOT_PERK_MAX_RANK = 3;
/** Keep Stats & Maps is a single 10-point unlock. */
export const KEEP_PROGRESS_PERK_MAX_RANK = 1;
export const KEEP_PROGRESS_PERK_COST = 10;
const CARD_SLOT_PERK_IDS: ReadonlySet<string> = new Set(["weaponCards", "helmetCards", "armorCards"]);

/**
 * Keen Edge grants critical damage as well as chance. Chance alone is close to
 * worthless: a critical only lands for 1.05x until the critical damage research
 * line is deep. With both, it stands alone and still rewards the research.
 */
export const KEEN_EDGE_CRITICAL_DAMAGE_PER_RANK = .12;

/**
 * Reflect in a duel is a chance, not a constant share, so a duel can turn on
 * one of them. Half the hit is thrown back at the attacker, as it arrived,
 * before the defender's armor: armor spares the defender, not the attacker.
 */
export const DUEL_REFLECT_SHARE = .5;
/**
 * Against enemies and bosses, Reflect throws back the whole hit before armor,
 * capped by the player's max health: uncapped, it would grow with the enemy.
 */
export const WORLD_REFLECT_SHARE = 1;
/** A reflected hit outside Reflect Only deals at most this share of the player's max health. */
export const WORLD_REFLECT_MAX_HEALTH_SHARE = .5;
/**
 * What one reflected hit deals: the whole hit, up to half the player's max health.
 * A Reflect Only run is uncapped: Reflect is the only damage it has.
 */
export function worldReflectDamage(hit: number, maxHealth: number, reflectOnly = false) {
  const whole = Math.max(0, hit) * WORLD_REFLECT_SHARE;
  return reflectOnly ? whole : Math.max(0, Math.min(whole, (Number.isFinite(maxHealth) ? maxHealth : 0) * WORLD_REFLECT_MAX_HEALTH_SHARE));
}

/** The chance a hit taken is thrown back, at this player's rank. */
export function prestigeReflectChance(ranks: Partial<PrestigePerkRanks> | null | undefined) {
  return prestigePerkValue(ranks, "riposte");
}

export type PrestigePerkId = keyof typeof PRESTIGE_PERKS;
export const PRESTIGE_PERK_IDS = Object.keys(PRESTIGE_PERKS) as PrestigePerkId[];
export type PrestigePerkRanks = Record<PrestigePerkId, number>;

/** Each Reflect Only win raises Reflect's cap by one rank. */
export const REFLECT_RANKS_PER_CHALLENGE = 1;
/**
 * Five ranks a perk; Reflect gains one more for every Reflect Only win. With
 * no count given, the ceiling after every win: what a rank is clamped to.
 */
export function prestigePerkMaxRank(perk: PrestigePerkId, challengesWon = PRESTIGE_CHALLENGE_LIMIT) {
  const wins = Math.max(0, Math.min(PRESTIGE_CHALLENGE_LIMIT, Math.floor(Number.isFinite(challengesWon) ? challengesWon : 0)));
  if (perk === "keepProgress") return KEEP_PROGRESS_PERK_MAX_RANK;
  if (CARD_SLOT_PERK_IDS.has(perk)) return CARD_SLOT_PERK_MAX_RANK;
  return PRESTIGE_PERK_MAX_RANK + (perk === "riposte" ? wins * REFLECT_RANKS_PER_CHALLENGE : 0);
}

/** How many prestige perk points one rank of `perk` costs. */
export function prestigePerkCost(perk: PrestigePerkId) {
  return perk === "keepProgress" ? KEEP_PROGRESS_PERK_COST : 1;
}

/** Total prestige perk points invested across all ranks. */
export function prestigePerkPointsSpent(ranks: Partial<PrestigePerkRanks> | null | undefined) {
  return PRESTIGE_PERK_IDS.reduce((sum, perk) => sum + prestigePerkRank(ranks, perk) * prestigePerkCost(perk), 0);
}

export function isPrestigePerkId(value: string): value is PrestigePerkId {
  return Object.prototype.hasOwnProperty.call(PRESTIGE_PERKS, value);
}

export function prestigePerkRank(ranks: Partial<PrestigePerkRanks> | null | undefined, perk: PrestigePerkId) {
  const rank = ranks?.[perk] ?? 0;
  return Math.max(0, Math.min(prestigePerkMaxRank(perk), Math.floor(Number.isFinite(rank) ? rank : 0)));
}

/** The perk's effect at the player's current rank, in its configured units. */
export function prestigePerkValue(ranks: Partial<PrestigePerkRanks> | null | undefined, perk: PrestigePerkId) {
  return prestigePerkRank(ranks, perk) * PRESTIGE_PERKS[perk].perRank;
}

/**
 * How much more damage a swing can do than the weapon alone: a second hit some
 * of the time. Used both by the client's own rolls and by the server's bound on
 * what a kill claim could plausibly contain.
 */
/** Extra gather yield chance per rank of Fortune (ore, log, and fish). */
export const PRESTIGE_FORTUNE_GATHER_PER_RANK = .05;
/** Extra offline reward window seconds per rank of Tireless (+1 hour per rank). */
export const PRESTIGE_TIRELESS_WINDOW_SECONDS_PER_RANK = 3_600;

export function prestigeFortuneGoldBonus(ranks: Partial<PrestigePerkRanks> | null | undefined) {
  return prestigePerkValue(ranks, "fortune");
}

export function prestigeFortuneGatherBonus(ranks: Partial<PrestigePerkRanks> | null | undefined) {
  return prestigePerkRank(ranks, "fortune") * PRESTIGE_FORTUNE_GATHER_PER_RANK;
}

export function prestigeTirelessGatherSpeed(ranks: Partial<PrestigePerkRanks> | null | undefined) {
  return prestigePerkValue(ranks, "tireless");
}

export function prestigeTirelessWindowSeconds(ranks: Partial<PrestigePerkRanks> | null | undefined) {
  return prestigePerkRank(ranks, "tireless") * PRESTIGE_TIRELESS_WINDOW_SECONDS_PER_RANK;
}

export function prestigeScholarSpeedBonus(ranks: Partial<PrestigePerkRanks> | null | undefined) {
  return prestigePerkValue(ranks, "scholar");
}

/**
 * What a perk is worth at a given rank, in the words the panel shows. Built
 * here so the numbers a player reads come from the same place combat uses.
 */
export function prestigePerkEffectLabel(perk: PrestigePerkId, rank: number) {
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const ranks = { [perk]: rank } as Partial<PrestigePerkRanks>;
  const chance = percent(prestigePerkValue(ranks, perk));
  if (perk === "keenEdge") return `+${chance} crit chance, +${percent(prestigeCriticalDamageBonus(ranks))} crit damage`;
  if (perk === "doubleStrike") return `${chance} chance to hit twice`;
  if (perk === "splitShot") return `${chance} chance to hit a 2nd enemy`;
  if (perk === "bossSlayer") return `${formatMultiplierChange(1 + prestigePerkValue(ranks, perk))} damage to bosses`;
  if (perk === "secondWind") return `Heal ${chance} max health per kill`;
  if (perk === "longShot") return `+${prestigePerkValue(ranks, perk)} attack range`;
  if (perk === "fleetFoot") return `+${chance} move speed`;
  if (perk === "quickDraw") return `+${(prestigePerkValue(ranks, perk)).toFixed(1)} attack speed cap`;
  if (CARD_SLOT_PERK_IDS.has(perk)) {
    const slots = 1 + prestigePerkRank(ranks, perk);
    return `${slots} active ${perk === "weaponCards" ? "weapon" : perk === "helmetCards" ? "helmet" : "armor"} card${slots === 1 ? "" : "s"}`;
  }
  if (perk === "keepProgress") return "Prestiging keeps stats & maps";
  if (perk === "questReduction") {
    return prestigePerkRank(ranks, perk) >= PRESTIGE_PERK_MAX_RANK
      ? `-${chance} quest kills + Auto Quests`
      : `-${chance} quest kills`;
  }
  if (perk === "fortune") return `+${chance} gold chance, +${percent(prestigeFortuneGatherBonus(ranks))} gather yield`;
  if (perk === "tireless") {
    const hours = prestigePerkRank(ranks, perk);
    return `+${chance} offline gather speed, +${hours}h offline window`;
  }
  if (perk === "scholar") return `+${chance} research & slot upgrade speed`;
  return `${chance} chance to reflect a hit`;
}

/** Extra critical damage from Keen Edge, added to the research multiplier. */
export function prestigeCriticalDamageBonus(ranks: Partial<PrestigePerkRanks> | null | undefined) {
  return prestigePerkRank(ranks, "keenEdge") * KEEN_EDGE_CRITICAL_DAMAGE_PER_RANK;
}

export function prestigeSwingMultiplier(ranks: Partial<PrestigePerkRanks> | null | undefined) {
  return 1 + prestigePerkValue(ranks, "doubleStrike");
}

/**
 * How many more enemies a swing can reach: a second target some of the time,
 * plus an allowance for kills finished by reflected damage. Both create kills
 * that the weapon's own damage per second cannot account for, so the server's
 * claim bound has to widen by the same amount the client can actually earn.
 * `armorReduction` is the player's own: Reflect throws back the hit before it,
 * so the more armor takes off, the more Reflect returns per hit that lands.
 */
export function prestigeReachMultiplier(ranks: Partial<PrestigePerkRanks> | null | undefined, armorReduction = 0) {
  // Reflect only throws back part of a hit, and only sometimes, so the claim bound
  // widens by what it is worth on average rather than by its full chance.
  return 1 + prestigePerkValue(ranks, "splitShot")
    + prestigeReflectChance(ranks) * WORLD_REFLECT_SHARE * preArmorFactor(armorReduction);
}

/** How much bigger a hit was before armor than what got through: 2 at half reduction. */
export function preArmorFactor(armorReduction: number) {
  return 1 / (1 - Math.max(0, Math.min(.999, Number.isFinite(armorReduction) ? armorReduction : 0)));
}

/**
 * The attack speed cap a player plays under (stat-rating.ts AttackCap): Reflect Only's wins in play, and
 * Quick Draw's raise from the perk ranks. Callers pass both even during an Aggro run (attackCapInPlay).
 */
export function playerAttackCap(challenge: PrestigeChallenge | null | undefined, ranks: Partial<PrestigePerkRanks> | null | undefined): AttackCap {
  return { minInterval: challengeMinimumInterval(challenge), raise: prestigePerkValue(ranks, "quickDraw") };
}
