import { OFFLINE_WINDOW_SECONDS } from "./offline-progress";
import { DEFAULT_ATTACK_RANGE } from "./rules";

function rank(value: unknown, max: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(0, Math.floor(Number(value)))) : 0;
}

/** The server also reapplies this duration to running slot upgrades. */
export function slotUpgradeDurationWithResearch(baseMs: number, speedRank: number, extraSpeedBonus = 0) {
  const speed = rank(speedRank, 5) * .01 + Math.max(0, Number.isFinite(extraSpeedBonus) ? extraSpeedBonus : 0);
  return Math.max(1_000, Math.round(baseMs / (1 + speed)));
}

export function enemyRespawnSecondsWithResearch(baseSeconds: number, respawnRank: number) {
  return Math.max(1, baseSeconds - rank(respawnRank, 10) * .5);
}

export function bossRespawnSecondsWithResearch(baseSeconds: number, respawnRank: number) {
  return Math.max(1, baseSeconds - rank(respawnRank, 5));
}

export function offlineWindowSecondsWithResearch(offlineRank: number) {
  // Eight hours, and eighty minutes a rank: twelve at the third.
  return OFFLINE_WINDOW_SECONDS + rank(offlineRank, 3) * 80 * 60;
}

export function attackRangeWithResearch(rangeRank: number) {
  return DEFAULT_ATTACK_RANGE + rank(rangeRank, 5) * 10;
}

/** Multiplier applied to fish bite wait time (1.0 at rank 0, down to 0.75 at rank 5). */
export function fishingTimeFactorWithResearch(fishingSpeedRank: number) {
  return 1 - rank(fishingSpeedRank, 5) * .05;
}

/** Extra fish chance from Full Nets research (0 to +0.20). */
export function fishingYieldBonusWithResearch(fishingYieldRank: number) {
  return rank(fishingYieldRank, 5) * .04;
}

/** Multiplier for fishing treasure drop rate from Sunken Treasure research (1.0 to 1.50). */
export function fishingTreasureMultiplierWithResearch(fishingTreasureRank: number) {
  return 1 + rank(fishingTreasureRank, 5) * .10;
}

/** Multiplier for Fishing XP from Angler's Lore research (1.0 to 1.50). */
export function fishingXpMultiplierWithResearch(fishingXpRank: number) {
  return 1 + rank(fishingXpRank, 5) * .10;
}

/** Multiplier applied to cooked fish buff duration (1.0 at rank 0, up to 1.5 at rank 5). */
export function foodDurationMultiplierWithResearch(foodDurationRank: number) {
  return 1 + rank(foodDurationRank, 5) * .10;
}

/** Multiplier applied to cooking time at the Cooking Fire from Hot Coals (1.0 down to 0.75). */
export function cookingTimeFactorWithResearch(cookingSpeedRank: number) {
  return 1 - rank(cookingSpeedRank, 5) * .05;
}

/** Chance for a bonus cooked portion from Master Chef research (0 to +0.20). */
export function cookingYieldBonusWithResearch(cookingYieldRank: number) {
  return rank(cookingYieldRank, 5) * .04;
}

/** Multiplier for Cooking XP from Culinary Study research (1.0 to 1.50). */
export function cookingXpMultiplierWithResearch(cookingXpRank: number) {
  return 1 + rank(cookingXpRank, 5) * .10;
}

/** Bonus Mining speed fraction from Heavy Pick research (0 to +0.20). */
export function miningSpeedBonusWithResearch(miningSpeedRank: number) {
  return rank(miningSpeedRank, 5) * .04;
}

/** Bonus Woodcutting speed fraction from Keen Axe research (0 to +0.20). */
export function woodcuttingSpeedBonusWithResearch(woodcuttingSpeedRank: number) {
  return rank(woodcuttingSpeedRank, 5) * .04;
}

/** Extra ore chance from Rich Veins research (0 to +0.20). */
export function oreYieldBonusWithResearch(oreYieldRank: number) {
  return rank(oreYieldRank, 5) * .04;
}

/** Extra log chance from Timber Haul research (0 to +0.20). */
export function logYieldBonusWithResearch(logYieldRank: number) {
  return rank(logYieldRank, 5) * .04;
}

/** Multiplier for Mining & Woodcutting XP from Field Study research (1.0 to 1.40). */
export function gatherXpMultiplierWithResearch(gatherXpRank: number) {
  return 1 + rank(gatherXpRank, 5) * .08;
}

/** Bonus offline gathering speed fraction from Night Shift research (0 to +0.30). */
export function offlineGatherSpeedBonusWithResearch(offlineGatherSpeedRank: number) {
  return rank(offlineGatherSpeedRank, 5) * .06;
}

/** Multiplier for crafted arrows per batch from Fletcher's Quiver research (1.0 to 1.50). */
export function arrowYieldMultiplierWithResearch(arrowYieldRank: number) {
  return 1 + rank(arrowYieldRank, 5) * .10;
}

/** Multiplier for Smithing, Fletching, & Enchanting XP from Crafting Study research (1.0 to 1.50). */
export function craftXpMultiplierWithResearch(craftXpRank: number) {
  return 1 + rank(craftXpRank, 5) * .10;
}

/** Multiplier for boss first-clear gold from Boss Bounty research (1.0 to 1.50). */
export function bossGoldMultiplierWithResearch(bossGoldRank: number) {
  return 1 + rank(bossGoldRank, 5) * .10;
}

/** Multiplier for NPC gold sale payouts from Merchant's Eye research (1.0 to 1.25). */
export function sellValueMultiplierWithResearch(sellValueRank: number) {
  return 1 + rank(sellValueRank, 5) * .05;
}

/** Bonus Weapon Mastery XP share (0 at rank 0, up to +0.50 at rank 5). */
export function masteryGainBonusWithResearch(masteryGainRank: number) {
  return rank(masteryGainRank, 5) * .10;
}

/** Bonus Soul XP share (0 at rank 0, up to +0.50 at rank 5). */
export function soulGainBonusWithResearch(soulGainRank: number) {
  return rank(soulGainRank, 5) * .10;
}
