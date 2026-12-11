import { expect, it } from "vitest";
import { RANK_TABLE_RESEARCH_IDS, createEmptyResearchRanks, researchDurationMs, researchIsAvailable } from "./research";
import { effectivePlayerMovementSpeed, PLAYER_SPEED } from "./rules";
import {
  arrowYieldMultiplierWithResearch,
  attackRangeWithResearch,
  bossGoldMultiplierWithResearch,
  bossRespawnSecondsWithResearch,
  cookingTimeFactorWithResearch,
  cookingXpMultiplierWithResearch,
  cookingYieldBonusWithResearch,
  craftXpMultiplierWithResearch,
  enemyRespawnSecondsWithResearch,
  fishingTimeFactorWithResearch,
  fishingTreasureMultiplierWithResearch,
  fishingXpMultiplierWithResearch,
  fishingYieldBonusWithResearch,
  foodDurationMultiplierWithResearch,
  gatherXpMultiplierWithResearch,
  logYieldBonusWithResearch,
  masteryGainBonusWithResearch,
  miningSpeedBonusWithResearch,
  offlineGatherSpeedBonusWithResearch,
  offlineWindowSecondsWithResearch,
  oreYieldBonusWithResearch,
  sellValueMultiplierWithResearch,
  slotUpgradeDurationWithResearch,
  soulGainBonusWithResearch,
  woodcuttingSpeedBonusWithResearch,
} from "./utility-research";

it("applies capped utility ranks to new timers and movement", () => {
  expect(researchDurationMs("foraging", 0, 5)).toBe(Math.round(15_000 / 1.05));
  expect(researchDurationMs("foraging", 0, 5, .30)).toBe(Math.round(15_000 / 1.35));
  expect(slotUpgradeDurationWithResearch(180_000, 5)).toBe(Math.round(180_000 / 1.05));
  expect(slotUpgradeDurationWithResearch(180_000, 5, .30)).toBe(Math.round(180_000 / 1.35));
  expect(enemyRespawnSecondsWithResearch(20, 5)).toBe(17.5);
  expect(bossRespawnSecondsWithResearch(45, 5)).toBe(40);
  expect(offlineWindowSecondsWithResearch(3)).toBe(12 * 60 * 60);
  expect(effectivePlayerMovementSpeed(false, 5, 0, 5)).toBeCloseTo(PLAYER_SPEED * 1.1 + 15);
  expect(offlineWindowSecondsWithResearch(100)).toBe(12 * 60 * 60);
  expect(bossRespawnSecondsWithResearch(3, 5)).toBe(1);
  expect(attackRangeWithResearch(0)).toBe(200);
  expect(attackRangeWithResearch(1)).toBe(210);
  expect(attackRangeWithResearch(5)).toBe(250);
  expect(attackRangeWithResearch(100)).toBe(250);
});

it("scales and caps all 20 expanded lifeskills, economy, mastery, and soul utility research nodes", () => {
  expect(RANK_TABLE_RESEARCH_IDS).toHaveLength(21);
  expect(fishingTimeFactorWithResearch(5)).toBeCloseTo(.75);
  expect(fishingTimeFactorWithResearch(99)).toBeCloseTo(.75);
  expect(fishingYieldBonusWithResearch(5)).toBeCloseTo(.20);
  expect(fishingTreasureMultiplierWithResearch(5)).toBeCloseTo(1.50);
  expect(fishingXpMultiplierWithResearch(5)).toBeCloseTo(1.50);
  expect(foodDurationMultiplierWithResearch(5)).toBeCloseTo(1.50);
  expect(cookingTimeFactorWithResearch(5)).toBeCloseTo(.75);
  expect(cookingYieldBonusWithResearch(5)).toBeCloseTo(.20);
  expect(cookingXpMultiplierWithResearch(5)).toBeCloseTo(1.50);
  expect(miningSpeedBonusWithResearch(5)).toBeCloseTo(.20);
  expect(woodcuttingSpeedBonusWithResearch(5)).toBeCloseTo(.20);
  expect(oreYieldBonusWithResearch(5)).toBeCloseTo(.20);
  expect(logYieldBonusWithResearch(5)).toBeCloseTo(.20);
  expect(gatherXpMultiplierWithResearch(5)).toBeCloseTo(1.40);
  expect(offlineGatherSpeedBonusWithResearch(5)).toBeCloseTo(.30);
  expect(arrowYieldMultiplierWithResearch(5)).toBeCloseTo(1.50);
  expect(craftXpMultiplierWithResearch(5)).toBeCloseTo(1.50);
  expect(bossGoldMultiplierWithResearch(5)).toBeCloseTo(1.50);
  expect(sellValueMultiplierWithResearch(5)).toBeCloseTo(1.25);
  expect(masteryGainBonusWithResearch(5)).toBeCloseTo(.50);
  expect(soulGainBonusWithResearch(5)).toBeCloseTo(.50);

  // Unlock chain flows cleanly from Refine Luck through Mastery & Soul Focus.
  const ranks = createEmptyResearchRanks();
  expect(researchIsAvailable("fishingSpeed", ranks)).toBe(false);
  expect(researchIsAvailable("foodDuration", ranks)).toBe(false);
  ranks.refineLuck = 1;
  expect(researchIsAvailable("fishingSpeed", ranks)).toBe(true);
  expect(researchIsAvailable("foodDuration", ranks)).toBe(true);
  ranks.fishingSpeed = 1; ranks.fishingYield = 1; ranks.fishingTreasure = 1; ranks.fishingXp = 1;
  expect(researchIsAvailable("miningSpeed", ranks)).toBe(true);
  expect(researchIsAvailable("woodcuttingSpeed", ranks)).toBe(true);
  ranks.miningSpeed = 1; ranks.oreYield = 1;
  expect(researchIsAvailable("gatherXp", ranks)).toBe(true);
  expect(researchIsAvailable("offlineGatherSpeed", ranks)).toBe(true);
  ranks.gatherXp = 1;
  expect(researchIsAvailable("arrowYield", ranks)).toBe(true);
  expect(researchIsAvailable("craftXp", ranks)).toBe(true);
  ranks.arrowYield = 1;
  expect(researchIsAvailable("bossGold", ranks)).toBe(true);
  expect(researchIsAvailable("sellValue", ranks)).toBe(true);
  ranks.bossGold = 1;
  expect(researchIsAvailable("masteryGain", ranks)).toBe(true);
  expect(researchIsAvailable("soulGain", ranks)).toBe(true);
});
