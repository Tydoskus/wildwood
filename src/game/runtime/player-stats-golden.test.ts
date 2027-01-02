import { describe, expect, it } from "vitest";
import { cardTotals } from "../../../shared/card-effects";
import { equipmentDamage, itemDefinition, itemStats } from "../../../shared/items";
import type { FoodBuffFactors } from "../../../shared/cooking";
import { effectivePlayerPowerStats, type PlayerPowerStats } from "../../../shared/player-power";
import { prestigePerkValue } from "../../../shared/prestige-perks";
import { playerBaseMovementSpeed } from "../../../shared/rules";
import { soulStatsAtLevel, withSoulStats } from "../../../shared/soul-dimension";
import { weaponAttackInterval } from "../../../shared/staff-skills";
import type { Identity } from "spacetimedb";
import { masteryAttackRange, masteryInPlay, masteryLevel, type WeaponSchool } from "../../../shared/weapon-mastery";
import { weaponHitFactor } from "../../../shared/staff-skills";
import { remoteCombatStatsFromRows } from "../../coop/services/remote-combat-stats-service";
import type { PlayerProfileData, PlayerProgress } from "../../coop/contracts";
import { profilePower, profileStatDisplayRows } from "../../ui/profile";
import { formatArmorReduction } from "../combat";
import { procChance, skillChanceFactor, weaponAttackRange } from "../../../shared/player-stats";
import { createFarmEvaluator } from "./auto-farm/auto-farm-build";
import { applyPlayerMaxHealthMultiplierBonus, setSoulCombat } from "./player-health";
import { rootedStat } from "../../../shared/true-power";
import { createResearchController } from "./research-controller";
import { createRewardDisplay } from "./reward-display";
import { createPlayerStatsRuntime, type PlayerStatsSource } from "./player-stats-runtime";
import { fixtureAttackCap, fixtureCardIds, fixtureCardStats, fixtureItemLevel, STAT_FIXTURES, type StatFixture } from "../../../tests/helpers/player-stats-fixture";
import type { PlayerState } from "./types";
import { attackIntervalWithGear } from "../../../shared/stat-rating";
import { STARTER_WEAPON_KINDS, starterWeaponId } from "../../../shared/starter-chest";
import { formatDamageNumber } from "../power-display";

// Golden numbers for every client path that works out the player's final stats.
// They pin today's results, so moving a path onto shared/player-stats.ts cannot change one silently.

/** Ten significant digits: real changes show, last-bit float order does not. */
const pin = (value: number) => Number(value.toPrecision(10));
const pinAll = <T extends Record<string, number>>(values: T) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, pin(value)])) as T;

const inventoryOf = (fixture: StatFixture) => ({
  equippedHead: fixture.loadout.head, equippedChest: fixture.loadout.chest, equippedFeet: fixture.loadout.feet,
  equippedRightHand: fixture.loadout.rightHand, equippedLeftHand: fixture.loadout.leftHand,
});

/** The live player as the progress controller loads it: the saved run with the soul's share added. */
function worldPlayer(fixture: StatFixture) {
  const cap = fixtureAttackCap(fixture);
  const run = withSoulStats(fixture.saved, fixture.soul, cap);
  const masteryRange = masteryAttackRange(masteryInPlay(fixture.mastery, fixture.loadout.rightHand, fixture.loadout.rightHand || fixture.loadout.leftHand));
  return {
    hp: 1, baseMaxHp: run.maxHp, maxHp: run.maxHp, damage: run.damage, armor: run.armor, regen: run.regen, attackRate: run.attackRate,
    critRating: fixture.saved.critRating, speed: playerBaseMovementSpeed(false, fixture.saved.speedOverride),
    // progress-controller.ts addedRange: Long Shot cards and Archery on top of the saved range.
    attackRange: fixture.saved.attackRange + fixtureCardStats(fixture).range + masteryRange,
  } as PlayerState;
}

/** The coop session's bonuses in play, as player-stats-runtime.ts reads them. */
const sourceOf = (fixture: StatFixture): PlayerStatsSource => ({
  itemLevel: fixtureItemLevel(fixture), researchInPlay: () => fixture.research, prestigePerks: () => fixture.perks,
  activeCardTotals: () => cardTotals(fixtureCardIds(fixture)), attackCapInPlay: () => fixtureAttackCap(fixture),
  prestige: () => ({ level: fixture.prestigeLevel }), weeklyQuests: () => ({ bonus: fixture.guildBonus }),
});

/** The world's numbers, wired as main.ts and player-combat-controller.ts wire them. */
function worldStats(fixture: StatFixture, food?: FoodBuffFactors) {
  const player = worldPlayer(fixture), itemLevel = fixtureItemLevel(fixture);
  const worn = cardTotals(fixtureCardIds(fixture));
  const { head, chest, feet, rightHand } = fixture.loadout;
  const live = createPlayerStatsRuntime({ player, inventory: inventoryOf(fixture),
    source: () => ({ ...sourceOf(fixture), activeFoodBuffFactors: () => food }), soul: () => fixture.soul });
  const research = createResearchController({
    player, getRanks: () => fixture.research, isDueling: () => false, maxPlayerStat: 1e300, saveProgress: () => {},
    healthMultiplierBonus: live.healthMultiplierBonus, prestigeLevel: () => fixture.prestigeLevel, guildQuestBonus: () => fixture.guildBonus,
    food: () => food,
    prestigePerks: () => fixture.perks, cards: () => fixtureCardStats(fixture), equippedFeet: () => feet, equippedWeapon: () => rightHand, itemLevel,
  });
  applyPlayerMaxHealthMultiplierBonus(player, live.healthMultiplierBonus());
  return pinAll({
    maxHp: player.maxHp,
    damage: equipmentDamage(player.damage, rightHand, head, chest, research.damageMultiplier(), itemLevel(rightHand), itemLevel(head), itemLevel(chest)),
    armor: research.effectiveArmor(),
    regen: live.regenerationPerSecond(),
    moveSpeed: live.moveSpeed(),
    // As player-combat-controller.ts fires: the run's interval with the weapon's rating.
    attackInterval: attackIntervalWithGear(player.attackRate, research.weaponRatings().speed, fixtureAttackCap(fixture)),
    weaponInterval: weaponAttackInterval(rightHand, attackIntervalWithGear(player.attackRate, research.weaponRatings().speed, fixtureAttackCap(fixture))),
    range: weaponAttackRange(rightHand, player.attackRange),
    critChance: research.criticalChance(),
    critMultiplier: research.criticalDamageMultiplier(fixture.soul?.critDamage ?? 0),
    reflectChance: procChance(prestigePerkValue(fixture.perks, "riposte"), worn, "reflect"),
    doubleStrikeChance: procChance(prestigePerkValue(fixture.perks, "doubleStrike"), worn, "doubleStrike"),
    splitShotChance: procChance(prestigePerkValue(fixture.perks, "splitShot"), worn, "splitShot"),
    skillChanceFactor: skillChanceFactor(head, chest, feet, itemLevel(feet)),
    statGain: research.rewardMultiplier(),
  });
}

/** Mastery levels by school, as profiles and player_mastery_level hold them. */
const masteryLevels = (fixture: StatFixture) => Object.fromEntries(Object.entries(fixture.mastery)
  .map(([school, points]) => [school, masteryLevel(points ?? 0)])) as Partial<Record<WeaponSchool, number>>;

/** The fixture as the server sends the player's own profile. */
function profileOf(fixture: StatFixture): PlayerProfileData {
  const { head, chest, feet, rightHand, leftHand } = fixture.loadout;
  return {
    identity: "golden", name: "Golden", gender: 0, research: fixture.research, itemUpgradeLevels: { ...fixture.slotTiers }, itemRefines: fixture.refines,
    activeCards: fixture.cards, prestigePerks: fixture.perks, prestigeLevel: fixture.prestigeLevel, soulStats: fixture.soul,
    mastery: masteryLevels(fixture), bonusOff: [],
    progress: { ...fixture.saved, equippedHead: head, equippedChest: chest, equippedFeet: feet, equippedRightHand: rightHand, equippedLeftHand: leftHand } as unknown as PlayerProgress,
  } satisfies Partial<PlayerProfileData> as unknown as PlayerProfileData;
}

/** The profile Stats tab's rows for one's own profile, as main.ts renderStats passes them. */
function profileRows(fixture: StatFixture) {
  return profileStatDisplayRows(profileOf(fixture), formatArmorReduction, fixtureAttackCap(fixture), fixture.research, fixture.prestigeLevel,
    fixture.perks, fixture.guildBonus, fixture.soul).map(({ kind, base, multiplier, total, sources }) =>
    [kind, `Base ${base}`, ...sources.map(step => `${step.label} ${step.value} = ${step.result}`),
      `Total ${multiplier ? "×" + multiplier + " " : ""}${total}`].join(" | "));
}

/** Auto-farm's evaluator, fed as main.ts feeds it (createAutoFarmProgress). */
function farmEvaluator(fixture: StatFixture, food?: FoodBuffFactors) {
  const player = worldPlayer(fixture), itemLevel = fixtureItemLevel(fixture);
  const research = createResearchController({ player, getRanks: () => fixture.research, isDueling: () => false, maxPlayerStat: 1e300, saveProgress: () => {},
    prestigePerks: () => fixture.perks, cards: () => fixtureCardStats(fixture), equippedWeapon: () => fixture.loadout.rightHand, itemLevel });
  const evaluator = createFarmEvaluator({
    base: () => ({ maxHp: player.baseMaxHp, damage: player.damage, attackRate: player.attackRate, armor: player.armor, regen: player.regen }),
    equipment: () => inventoryOf(fixture), research: () => fixture.research, upgradeLevel: itemLevel, rewardMultiplier: () => 1,
    cards: () => cardTotals(fixtureCardIds(fixture)), food: () => food,
    minAttackInterval: () => fixtureAttackCap(fixture), criticalChance: research.criticalChance,
    criticalMultiplier: (extra = 0) => research.criticalDamageMultiplier(fixture.soul?.critDamage ?? 0, (player.critRating ?? 0) + extra),
  });
  return evaluator;
}
function autoFarmStats(fixture: StatFixture) {
  const evaluator = farmEvaluator(fixture);
  const { stats, power } = evaluator.evaluate() as { stats: PlayerPowerStats; power: number };
  return pinAll({ maxHp: stats.maxHp, damage: stats.damage, armor: stats.armor, regen: stats.regen, attackRate: stats.attackRate, power, dps: evaluator.dps() });
}

/** Another player fighting on your screen, from their public rows (remote-combat-stats-service.ts). */
function remoteStats(fixture: StatFixture) {
  const who = {} as Identity, { head, chest, feet, rightHand, leftHand } = fixture.loadout;
  const progress = { ...fixture.saved, identity: who, projectileSpeed: 390, projectileCount: 1, equippedHead: head, equippedChest: chest,
    equippedFeet: feet, equippedRightHand: rightHand, equippedLeftHand: leftHand };
  const upgrades = Object.entries(fixture.slotTiers).map(([itemId, level]) => ({ identity: who, itemId, level: level ?? 0 }));
  return remoteCombatStatsFromRows(progress, { identity: who, ...fixture.research }, upgrades, {
    refines: Object.entries(fixture.refines).map(([itemId, level]) => ({ itemId, level })), activeCards: fixture.cards, perks: fixture.perks,
    soul: fixture.soul, mastery: masteryLevels(fixture), bonusOff: [],
  });
}

/** The HUD stat tracker and shown power (stat-tracker-source.ts): the core with the cards in play. */
function trackerStats(fixture: StatFixture) {
  const player = worldPlayer(fixture);
  const stats = effectivePlayerPowerStats({ maxHp: player.baseMaxHp, damage: player.damage, attackRate: player.attackRate, armor: player.armor, regen: player.regen,
    ...inventoryOf(fixture), activeCards: fixtureCardIds(fixture) }, fixture.research, fixtureItemLevel(fixture));
  return pinAll({ maxHp: stats.maxHp, damage: stats.damage, armor: stats.armor, regen: stats.regen });
}

/** The popup a base reward of 1 shows for each stat (reward-display.ts). */
function rewardPopups(fixture: StatFixture, food?: FoodBuffFactors) {
  const player = worldPlayer(fixture);
  const research = createResearchController({ player, getRanks: () => fixture.research, isDueling: () => false, maxPlayerStat: 1e300, saveProgress: () => {},
    prestigeLevel: () => fixture.prestigeLevel, guildQuestBonus: () => fixture.guildBonus });
  const display = createRewardDisplay(research.rewardMultiplier, () => fixture.research, () => false, () => inventoryOf(fixture), fixtureItemLevel(fixture),
    () => fixtureCardIds(fixture), () => fixture.soul, () => food);
  return pinAll({ damage: display.totalAmount("damage", 1), health: display.totalAmount("health", 1), armor: display.totalAmount("armor", 1),
    regen: display.totalAmount("regen", 1), speed: display.totalAmount("speed", 1) });
}

describe("player stat golden fixtures", () => {
  it("wear real items", () => {
    for (const fixture of STAT_FIXTURES) for (const item of Object.values(fixture.loadout)) if (item) expect(itemDefinition(item), item).toBeDefined();
  });

  it("fresh player", () => {
    const [fixture] = STAT_FIXTURES;
    expect(worldStats(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 0,
        "attackInterval": 1.56,
        "critChance": 0.1,
        "critMultiplier": 1.05,
        "damage": 3.15,
        "doubleStrikeChance": 0,
        "maxHp": 100,
        "moveSpeed": 250,
        "range": 250,
        "reflectChance": 0,
        "regen": 0.2,
        "skillChanceFactor": 1,
        "splitShotChance": 0,
        "statGain": 1,
        "weaponInterval": 1.356521739,
      }
    `);
    expect(profileRows(fixture)).toMatchInlineSnapshot(`
      [
        "health | Base 100 | Total ×1.00 100",
        "damage | Base 3 | Equipment ×1.05 = 3.15 | Total ×1.05 3.15",
        "armor | Base 0 | Total ×1.00 0",
        "attack | Base 0.64/s | Bow ×1.15 = 0.74/s | Total 0.74/s",
        "range | Base 250 | Total 250",
        "regen | Base 0.20/s | Total ×1.00 0.20/s",
        "speed | Base 250 | Total 250",
        "stat-gain | Base ×1 | Total ×1",
        "critical | Base 0% | Bow +10% = 10% | Total 10%",
        "critical-damage | Base 1.05× | Total 1.05×",
      ]
    `);
    expect(profilePower(profileOf(fixture), fixture.soul)).toMatchInlineSnapshot(`105`);
    expect(autoFarmStats(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 0,
        "attackRate": 1.56,
        "damage": 3.15,
        "dps": 2.333725962,
        "maxHp": 100,
        "power": 105.16575,
        "regen": 0.2,
      }
    `);
    expect(trackerStats(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 0,
        "damage": 3.15,
        "maxHp": 100,
        "regen": 0.2,
      }
    `);
    expect(rewardPopups(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 1,
        "damage": 1.05,
        "health": 1,
        "regen": 1,
        "speed": 1,
      }
    `);
  });

  it("mid-campaign: graded gear, slot tiers, refines, research, cards, Warrior Boots", () => {
    const fixture = STAT_FIXTURES[1];
    expect(worldStats(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 300.2486256,
        "attackInterval": 0.3333333333,
        "critChance": 0.14,
        "critMultiplier": 5,
        "damage": 4084.337326,
        "doubleStrikeChance": 0,
        "maxHp": 25754.3664,
        "moveSpeed": 301.04,
        "range": 274,
        "reflectChance": 0.015,
        "regen": 55.91025,
        "skillChanceFactor": 1,
        "splitShotChance": 0,
        "statGain": 1.1,
        "weaponInterval": 0.2898550725,
      }
    `);
    expect(profileRows(fixture)).toMatchInlineSnapshot(`
      [
        "health | Base 4,200 | Tech ×1.16 = 4,872 | Equipment ×5.29 = 25,754 | Total ×6.13 25,754",
        "damage | Base 380 | Tech ×1.2 = 456 | Equipment ×8.36 = 3,814 | Class set ×1.05 = 4,004 | Cards ×1.02 = 4,084 | Total ×10.75 4,084",
        "armor | Base 45 | Tech ×1.12 = 50.4 | Boots ×5.78 = 292 | Cards ×1.03 = 300 | Total ×6.67 300",
        "attack | Base 1.43/s | Equipment +1.57/s = 3.00/s | Bow ×1.15 = 3.45/s | Total 3.45/s",
        "range | Base 250 | Tech +20 = 270 | Mastery +4 = 274 | Total 274",
        "regen | Base 9.00/s | Tech ×1.1 = 9.90/s | Equipment ×5.65 = 55.9/s | Total ×6.21 55.9/s",
        "speed | Base 250 | Tech ×1.1 = 275 | Utility +9 = 284 | Armor ×1.06 = 301 | Total 301",
        "stat-gain | Base ×1 | Tech ×1.1 = ×1.1 | Total ×1.1",
        "critical | Base 0% | Tech +4% = 4% | Bow +10% = 14% | Total 14%",
        "critical-damage | Base 1.05× | Run +0.10× = 1.15× | Equipment +4.79× = 5.94× | Tech +0.07× = 6.01× | Cap  = 5.00× | Total 5.00× (Max)",
        "riposte | Base 0% | Cards +1.5% = 1.5% | Total 1.5%",
      ]
    `);
    expect(profilePower(profileOf(fixture), fixture.soul)).toMatchInlineSnapshot(`57033`);
    expect(autoFarmStats(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 300.2486256,
        "attackRate": 0.3333333333,
        "damage": 4084.337326,
        "dps": 21981.90349,
        "maxHp": 25754.3664,
        "power": 57033.14472,
        "regen": 55.91025,
      }
    `);
    expect(trackerStats(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 300.2486256,
        "damage": 4084.337326,
        "maxHp": 25754.3664,
        "regen": 55.91025,
      }
    `);
    expect(rewardPopups(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 7.339410848,
        "damage": 11.82308173,
        "health": 6.7451912,
        "regen": 6.833475,
        "speed": 1.1,
      }
    `);
  });

  it("endgame prestige: soul stats, perks, mastery, class set, Black Boots, guild bonus", () => {
    const fixture = STAT_FIXTURES[2];
    expect(worldStats(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 6208.752,
        "attackInterval": 0.2941176471,
        "critChance": 0.47,
        "critMultiplier": 8,
        "damage": 357579292,
        "doubleStrikeChance": 0.08,
        "maxHp": 2352892115,
        "moveSpeed": 441.91,
        "range": 138,
        "reflectChance": 0.24,
        "regen": 633311.9488,
        "skillChanceFactor": 1,
        "splitShotChance": 0.08,
        "statGain": 2.576,
        "weaponInterval": 0.2941176471,
      }
    `);
    expect(profileRows(fixture)).toMatchInlineSnapshot(`
      [
        "health | Base 2.50m | Soul ×1.21 = 3.03m | Tech ×2.1 = 6.35m | Equipment ×384.22 = 2.44b | Cards ×0.96 = 2.35b | Total ×941.16 2.35b",
        "damage | Base 180,000 | Soul ×1.21 = 217,800 | Tech ×2.2 = 479,160 | Equipment ×640.87 = 307m | Class set ×1.05 = 322m | Cards ×1.11 = 358m | Total ×1986.55 358m",
        "armor | Base 2,400 | Soul ×1.21 = 2,904 | Tech ×2 = 5,808 | Cards ×1.07 = 6,209 | Total ×2.59 6,209",
        "attack | Base 2.22/s | Equipment +1.18/s = 3.40/s | Total 3.40/s (Max)",
        "range | Base 75 | Tech +50 = 125 | Prestige +10 = 135 | Cards +3 = 138 | Total 138",
        "regen | Base 900/s | Soul ×1.21 = 1.09k/s | Tech ×1.9 = 2.07k/s | Equipment ×322.19 = 667k/s | Cards ×0.95 = 633k/s | Total ×703.68 633k/s",
        "speed | Base 250 | Tech ×1.5 = 375 | Utility +15 = 390 | Prestige +23 = 413 | Cards +4 = 417 | Black Boots +25 = 442 | Total 442",
        "stat-gain | Base ×1 | Tech ×1.4 = ×1.4 | Prestige ×1.6 = ×2.24 | Guild ×1.15 = ×2.58 | Total ×2.58",
        "critical | Base 0% | Tech +20% = 20% | Prestige +25% = 45% | Cards +2% = 47% | Total 47%",
        "critical-damage | Base 1.05× | Run +0.61× = 1.66× | Equipment +8.34× = 10.00× | Soul +0.09× = 10.09× | Cap  = 8.00× | Total 8.00× (Max)",
        "double-strike | Base 0% | Prestige +8% = 8% | Total 8%",
        "split-shot | Base 0% | Prestige +8% = 8% | Total 8%",
        "riposte | Base 0% | Prestige +24% = 24% | Total 24%",
      ]
    `);
    expect(profilePower(profileOf(fixture), fixture.soul)).toMatchInlineSnapshot(`10495660283`);
    expect(autoFarmStats(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 6208.752,
        "attackRate": 0.2941176471,
        "damage": 357579292,
        "dps": 5215651552,
        "maxHp": 2352892115,
        "power": 10495660280,
        "regen": 633311.9488,
      }
    `);
    expect(trackerStats(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 6208.752,
        "damage": 357579292,
        "maxHp": 2352892115,
        "regen": 633311.9488,
      }
    `);
    expect(rewardPopups(fixture)).toMatchInlineSnapshot(`
      {
        "armor": 6.66406048,
        "damage": 5117.356978,
        "health": 2424.420036,
        "regen": 1812.679533,
        "speed": 2.576,
      }
    `);
  });
});

describe("shared/player-stats.ts against the golden numbers", () => {
  it("gives the world's numbers for every fixture", () => {
    for (const fixture of STAT_FIXTURES) {
      const live = createPlayerStatsRuntime({ player: worldPlayer(fixture), inventory: inventoryOf(fixture), source: () => sourceOf(fixture), soul: () => fixture.soul });
      const stats = live.stats();
      expect(pinAll({
        maxHp: stats.maxHp, damage: stats.damage, armor: stats.armor, regen: stats.regenPerSecond, moveSpeed: stats.moveSpeed,
        attackInterval: stats.attackInterval, weaponInterval: stats.weaponInterval, range: stats.range, critChance: stats.critChance,
        critMultiplier: stats.critMultiplier, reflectChance: stats.reflectChance, doubleStrikeChance: stats.doubleStrikeChance,
        splitShotChance: stats.splitShotChance, skillChanceFactor: stats.skillChanceFactor, statGain: stats.statGain,
      }), fixture.name).toEqual(worldStats(fixture));
      expect(pin(stats.multipliers.maxHp - 1), fixture.name).toBe(pin(live.healthMultiplierBonus()));
    }
  });
});

// Every stat path agrees with the world.
describe("every path agrees with the world", () => {
  const [, mid, endgame] = STAT_FIXTURES;
  const rowsOf = (fixture: StatFixture) => profileStatDisplayRows(profileOf(fixture), formatArmorReduction, fixtureAttackCap(fixture), fixture.research,
    fixture.prestigeLevel, fixture.perks, fixture.guildBonus, fixture.soul);
  const rowTotal = (fixture: StatFixture, kind: string) => Number(rowsOf(fixture).find(row => row.kind === kind)!.total.replace(/,/g, ""));

  it("1: Auto Farm prices kills with the active cards, as the shown power does", () => {
    for (const fixture of STAT_FIXTURES) {
      const farm = autoFarmStats(fixture), tracker = trackerStats(fixture);
      expect({ maxHp: farm.maxHp, damage: farm.damage, armor: farm.armor, regen: farm.regen }, fixture.name).toEqual(tracker);
      expect(farm.armor, fixture.name).toBe(worldStats(fixture).armor);
    }
  });

  it("2: profile power is the power Auto Farm and the server count", () => {
    for (const fixture of STAT_FIXTURES) expect(profilePower(profileOf(fixture), fixture.soul), fixture.name).toBe(Math.round(farmEvaluator(fixture).evaluate().power));
  });

  it("2: another player's profile counts their research and perks in play", () => {
    const profile = { ...profileOf(endgame), bonusOff: ["research.warcraft", "prestige.keenEdge"] };
    const off = { ...profileOf(endgame), research: { ...endgame.research, warcraft: 0 }, prestigePerks: { ...endgame.perks, keenEdge: 0 } };
    expect(profilePower(profile, endgame.soul)).toBe(profilePower(off, endgame.soul));
    expect(profilePower(profile, endgame.soul)).toBeLessThan(profilePower(profileOf(endgame), endgame.soul));
  });

  it("3: other players fight on your screen with the world's numbers", () => {
    for (const fixture of STAT_FIXTURES) {
      const world = worldStats(fixture), remote = remoteStats(fixture);
      expect(pinAll({ damage: remote.damage, maxHp: remote.maxHp, armor: remote.armor, regen: remote.regen, attackInterval: remote.attackInterval,
        attackRange: remote.attackRange, criticalChance: remote.criticalChance, criticalDamageMultiplier: remote.criticalDamageMultiplier }), fixture.name).toEqual({
        damage: pin(world.damage * weaponHitFactor(fixture.loadout.rightHand)), maxHp: world.maxHp, armor: world.armor, regen: world.regen,
        attackInterval: world.weaponInterval, attackRange: world.range, criticalChance: world.critChance, criticalDamageMultiplier: world.critMultiplier,
      });
    }
  });

  it("5: armor reward popups count Warrior Boots", () => {
    const world = worldStats(mid);
    // What one base armor adds in the world, against what the popup says it adds.
    expect(rewardPopups(mid).armor / world.statGain).toBeCloseTo(world.armor / worldPlayer(mid).armor, 9);
  });

  it("6: the profile's Move Speed counts Black Boots, and its Range Long Shot cards and Archery", () => {
    for (const fixture of STAT_FIXTURES) {
      expect(rowTotal(fixture, "speed"), fixture.name).toBe(Math.round(worldStats(fixture).moveSpeed));
      expect(rowTotal(fixture, "range"), fixture.name).toBe(Math.round(worldStats(fixture).range));
    }
  });
});

describe("profile calculations", () => {
  const [fresh, mid] = STAT_FIXTURES;

  it.each(["starter_stone", ...STARTER_WEAPON_KINDS.map(starterWeaponId)])("shows the same map hit in both profile views for %s", weapon => {
    const fixture = { ...fresh, loadout: { ...fresh.loadout, rightHand: weapon } };
    const profile = profileOf(fixture);
    const food = { damage: 1.2, armor: 1, maxHp: 1, regen: 1 };
    const world = worldStats(fixture, food);
    const hit = world.damage * weaponHitFactor(weapon);
    const detail = `Map hit ${formatDamageNumber(hit)}` + (world.critChance ? ` · Crit ${formatDamageNumber(hit * world.critMultiplier)}` : "");
    for (const raw of [true, false]) {
      const damage = profileStatDisplayRows(profile, formatArmorReduction, fixtureAttackCap(fixture),
        fixture.research, 0, null, 1, null, raw, { food, mapHit: { arrow: null } }).find(row => row.kind === "damage")!;
      expect(damage.expandedDetail).toBe(detail);
    }
  });

  it("shows the starting bow's regular and critical hits, including active arrows only on combat maps", () => {
    const profile = profileOf({ ...fresh, loadout: { ...fresh.loadout, rightHand: starterWeaponId("bow") } });
    const damage = (mapHit?: { arrow: "steel_arrow" | "star_arrow" | null }) => profileStatDisplayRows(profile,
      formatArmorReduction, fixtureAttackCap(fresh), fresh.research, 0, null, 1, null, false, { mapHit }).find(row => row.kind === "damage")!;
    expect(damage().expandedDetail).toBeUndefined();
    expect(damage({ arrow: null })).toMatchObject({ total: "1.41", expandedDetail: "Map hit 3.9 · Crit 6.41" });
    expect(damage({ arrow: "steel_arrow" }).expandedDetail).toBe("Map hit 4.29 · Crit 7.05");
    expect(damage({ arrow: "star_arrow" }).expandedDetail).toBe("Map hit 3.9 · Crit 8.01");
  });

  it("uses the inspected armor bonus once and shows how the slot and refine reached it", () => {
    const chest = "eternal_heavy_armor";
    const profile = profileOf(fresh);
    profile.progress = { ...profile.progress, equippedChest: chest, maxHp: 944e30 };
    profile.itemUpgradeLevels = { CHEST: 29 };
    profile.itemRefines = { [chest]: 15 };
    profile.activeCards = { CHEST: ["desert_spider_card"], HAND: [], HEAD: [] };
    const health = (unrooted: boolean) => profileStatDisplayRows(profile, formatArmorReduction, fixtureAttackCap(fresh),
      { ...fresh.research, vitality: 20 }, 0, null, 1, soulStatsAtLevel(null, 17), unrooted)[0];
    const raw = health(true), rooted = health(false);
    expect(raw).toMatchObject({ base: "944no", multiplier: "1928.70", total: "1.82ud" });
    expect(raw.sources).toMatchObject([
      { label: "Soul", value: "×4.59", result: "4.34dc" },
      { label: "Tech", value: "×1.4", result: "6.07dc" },
      { label: "Equipment", value: "×282.84", result: "1.72ud", details: [
        { label: "Base item", result: "×66.24" },
        { label: "Slot upgrade", result: "×141.92" },
        { label: "Refine", result: "×282.84" },
      ] },
      { label: "Cards", value: "×1.06", result: "1.82ud" },
    ]);
    expect(itemStats(chest, { tier: 29, refine: 15 })).toContain(`MAX HEALTH ${raw.sources[2].value}`);
    expect(rooted.sources[2]).toMatchObject({ unrootedValue: "×282.84", value: "×4.1" });
    expect(rooted.sources[2].details?.at(-1)).toMatchObject({ label: "Fourth root", result: "×4.1" });
    expect(raw.sources.at(-1)?.result).toBe(raw.total);
    expect(rooted.sources.at(-1)?.result).toBe(rooted.total);
  });

  it("shows the bow's inspected multiplier beside its contribution to True Damage", () => {
    const bow = "eternal_bow", profile = profileOf(fresh);
    profile.progress = { ...profile.progress, damage: 10_000, equippedRightHand: bow, equippedLeftHand: "",
      equippedHead: "divine_light_helmet", equippedChest: "eternal_heavy_armor" };
    profile.itemUpgradeLevels = { HAND: 41, HEAD: 40, CHEST: 29 };
    profile.itemRefines = { [bow]: 19, divine_light_helmet: 13, eternal_heavy_armor: 15 };
    const damage = (raw: boolean) => profileStatDisplayRows(profile, formatArmorReduction, fixtureAttackCap(fresh),
      fresh.research, 0, null, 1, null, raw).find(row => row.kind === "damage")!;
    const equipment = damage(false).sources.find(step => step.label === "Equipment")!;
    expect(itemStats(bow, { tier: 41, refine: 19 })).toContain("DAMAGE ×318.98");
    expect(equipment).toMatchObject({ unrootedValue: "×318.98", value: "×4.23", result: "42.3" });
    expect(equipment.details?.at(-1)).toMatchObject({ label: "Fourth root", value: "×318.98", result: "×4.23" });
    expect(damage(true).sources.find(step => step.label === "Equipment")!.value).toBe(equipment.unrootedValue);
    expect(damage(false).total).toBe(equipment.result);
  });

  it("shows a staff's slower casts, a dagger's faster hits and the final critical damage cap", () => {
    for (const [weapon, label] of [["ion_staff", "Staff"], ["rare_dagger", "Dagger"]]) {
      const build = { ...fresh, loadout: { ...fresh.loadout, rightHand: weapon } };
      const attack = profileStatDisplayRows(profileOf(build), formatArmorReduction, fixtureAttackCap(build)).find(row => row.kind === "attack")!;
      expect(attack.sources.at(-1)?.label).toBe(label);
      expect(attack.total).toBe(`${(1 / worldStats(build).weaponInterval).toFixed(2)}/s`);
    }
    const crit = profileStatDisplayRows(profileOf(mid), formatArmorReduction, fixtureAttackCap(mid)).find(row => row.kind === "critical-damage")!;
    expect(crit.sources.at(-1)).toMatchObject({ label: "Cap", result: "5.00×" });
  });

  it("counts food in live PvE stats, Auto Farm and popups, keeping Power and True stats permanent", () => {
    const food = { maxHp: 1.25, damage: 1.25, armor: 1.25, regen: 1.25 };
    const before = worldStats(mid), after = worldStats(mid, food);
    const farm = farmEvaluator(mid, food).evaluate();
    const plain = rewardPopups(mid), fed = rewardPopups(mid, food);
    const rows = (raw: boolean) => profileStatDisplayRows(profileOf(mid), formatArmorReduction, fixtureAttackCap(mid),
      mid.research, mid.prestigeLevel, mid.perks, mid.guildBonus, mid.soul, raw, { food });
    for (const field of ["maxHp", "damage", "armor", "regen"] as const) {
      const kind = field === "maxHp" ? "health" : field;
      expect(after[field]).toBeCloseTo(before[field] * 1.25, 4);
      expect(farm.stats![field]).toBeCloseTo(after[field], 4);
      expect(fed[kind]).toBeCloseTo(plain[kind] * 1.25, 6);
      const raw = rows(true).find(row => row.kind === kind)!;
      expect(raw.sources.at(-1)).toMatchObject({ label: "Food", value: "×1.25", result: raw.total });
      expect(rows(false).find(row => row.kind === kind)!.sources.some(step => step.label === "Food")).toBe(false);
    }
    expect(farm.power).toBe(farmEvaluator(mid).evaluate().power);
  });

  it("converts finished HP, armor and regen once inside Souls and restores their map values on exit", () => {
    const player = worldPlayer(mid), { feet } = mid.loadout;
    const runtime = createPlayerStatsRuntime({ player, inventory: inventoryOf(mid), source: () => sourceOf(mid) });
    const research = createResearchController({ player, getRanks: () => mid.research, isDueling: () => false, maxPlayerStat: 1e300,
      saveProgress: () => {}, cards: () => fixtureCardStats(mid), equippedFeet: () => feet, itemLevel: fixtureItemLevel(mid) });
    applyPlayerMaxHealthMultiplierBonus(player, runtime.healthMultiplierBonus());
    const before = { maxHp: player.maxHp, armor: research.effectiveArmor(), regen: runtime.regenerationPerSecond() };
    for (const inSouls of [true, true, false, true, false]) {
      setSoulCombat(player, inSouls, runtime.healthMultiplierBonus);
      const value = (n: number) => inSouls ? rootedStat(n) : n;
      expect(player.maxHp).toBe(value(before.maxHp));
      expect(research.effectiveArmor()).toBe(value(before.armor));
      expect(runtime.regenerationPerSecond()).toBe(value(before.regen));
      expect(player.baseMaxHp).toBe(mid.saved.maxHp);
    }
  });

  it("adds all-stat and Bounty cards together before multiplying by the server boost", () => {
    const build = { ...fresh, cards: { HAND: [], HEAD: ["gravebloom_card", "seed_spitter_card"], CHEST: [] }, perks: { helmetCards: 1 } };
    const gain = profileStatDisplayRows(profileOf(build), formatArmorReduction, fixtureAttackCap(build), fresh.research,
      0, build.perks, 1, null, true, { serverBoost: 2 }).find(row => row.kind === "stat-gain")!;
    expect(gain.total).toBe("×2.2");
    expect(gain.alternatives).toEqual([{ label: "Max Health", total: "×2.27" }]);
    const farm = farmEvaluator(build);
    expect(farm.evaluate({ type: "health", amount: 100 }).stats!.maxHp - farm.evaluate().stats!.maxHp).toBeCloseTo(113.6);
  });
});
