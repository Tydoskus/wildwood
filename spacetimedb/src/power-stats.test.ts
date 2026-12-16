import { describe, expect, it, vi } from "vitest";
import { crystalFixture, identity, server } from "../../tests/helpers/crystal-hollows-fixture";
import { setActiveCards } from "../../tests/helpers/active-cards";
import { createEmptyResearchRanks } from "../../shared/research";
import { masteryPointsForLevel, type WeaponSchool } from "../../shared/weapon-mastery";
import { truePower } from "../../shared/true-power";
import { weaponAttackInterval } from "../../shared/staff-skills";
import { createCombatReport } from "./boss-combat";
import { computeGuildWarSnapshot } from "./guild-war-roster";
import { powerFieldsForProgress } from "./player-power";
import { attackIntervalForProgress } from "./player-speed";
import {
  equippedChestForProgress, equippedHeadForProgress, equippedLeftHandForProgress, equippedRightHandForProgress,
  inventoryForProgress, itemLevelFor,
} from "./progress-helpers";
import { masteryKey } from "./weapon-mastery";
import { readPlayerProgress } from "./wide-stats";
vi.mock("spacetimedb/server", () => import("../../tests/helpers/spacetime-module"));

type Fixture = ReturnType<typeof crystalFixture>;
const holding = (f: Fixture, itemId: string, who = f.ctx.sender) => f.patch("playerProgress", { inventoryJson: JSON.stringify([itemId]),
  equippedRightHand: itemId, equippedLeftHand: "", ionCitadelUnlocked: true, equippedHead: "", equippedChest: "" }, who);
const train = (f: Fixture, school: WeaponSchool, level: number) =>
  f.seed("playerWeaponMastery", { key: masteryKey(f.ctx.sender, school), identity: f.ctx.sender, school, points: BigInt(masteryPointsForLevel(level)) });

describe("power the kill reducer writes", () => {
  it("counts a meal for combat and late reports without adding it to saved Power", () => {
    const f = crystalFixture();
    holding(f, "starter_bow");
    f.patch("playerProgress", { damage: 200, maxHp: 500, armor: 40, regen: 10 });
    const { combatBoundForReport } = createCombatReport({ attackIntervalForProgress, itemUpgradeLevelFor: itemLevelFor, inventoryForProgress,
      equippedRightHandForProgress, equippedLeftHandForProgress, equippedHeadForProgress, equippedChestForProgress });
    const report = () => combatBoundForReport(f.ctx as any);
    const saved = readPlayerProgress(f.ctx, f.ctx.sender);
    const dps = (bound: ReturnType<typeof report>) => bound.preview({ type: "damage", amount: 0, count: 0 }).dps;
    const plain = dps(report()), persistent = powerFieldsForProgress(f.ctx, saved);
    const now = Number(f.ctx.timestamp.microsSinceUnixEpoch / 1000n);
    f.seed("playerFoodBuff", { identity: f.ctx.sender, fishId: "golden_koi", endsAtMs: now + 30_000 });
    const fed = report();
    expect(dps(fed)).toBeCloseTo(plain * 1.25, 6);
    const soulDps = (bound: ReturnType<typeof report>) => bound.preview({ type: "damage", amount: 0, count: 0 }, true).dps;
    expect(soulDps(fed)).toBeLessThan(dps(fed));
    expect(fed.powerFields(saved)).toEqual(persistent);
    f.patch("playerFoodBuff", { endsAtMs: now - 1 });
    const late = report();
    expect(dps(late)).toBeCloseTo(plain * 1.25, 6);
    expect(late.powerFields(saved)).toEqual(persistent);
    f.patch("playerFoodBuff", { endsAtMs: now - 60_000 });
    expect(soulDps(fed) / soulDps(report())).toBeCloseTo(1.25 ** .25, 8);
  });

  it("is powerFieldsForProgress: crits counted and research as it plays", () => {
    const f = crystalFixture();
    holding(f, "starter_bow");
    f.patch("playerProgress", { damage: 500, maxHp: 4_000, armor: 40, regen: 5, critRating: 30 });
    f.seed("playerResearch", { ...createEmptyResearchRanks(), identity: f.ctx.sender, warcraft: 10, criticalChance: 12, criticalDamage: 4 });
    f.seed("playerPrestigePerk", { identity: f.ctx.sender, keenEdge: 3 });
    setActiveCards(f.ctx, f.ctx.sender, ["frost_striker_card"]);
    // Warcraft switched off: the bound keeps the stored rank, power must not.
    f.seed("playerBonusToggle", { identity: f.ctx.sender, off: "research.warcraft" });
    const { combatBoundForReport } = createCombatReport({ attackIntervalForProgress, itemUpgradeLevelFor: itemLevelFor, inventoryForProgress,
      equippedRightHandForProgress, equippedLeftHandForProgress, equippedHeadForProgress, equippedChestForProgress });
    const report = combatBoundForReport(f.ctx as any);
    const saved = readPlayerProgress(f.ctx, f.ctx.sender);
    expect(report.powerFields(saved)).toEqual(powerFieldsForProgress(f.ctx, saved));
    // A crit kill raises the rating inside the report.
    const rewarded = { ...saved, damage: saved.damage + 7, critRating: saved.critRating + 40 };
    expect(report.powerFields(rewarded)).toEqual(powerFieldsForProgress(f.ctx, rewarded));
  });
});

describe("guild battle fighters", () => {
  it("takes the same True Stats and staff Mastery into a guild fight and a duel", () => {
    const f = crystalFixture(), opponent = identity("b");
    holding(f, "ion_staff");
    f.patch("playerProgress", { damage: 10, maxHp: 8_000_000 ** 4, regen: 2, attackRate: 1 });
    train(f, "sorcery", 40);
    f.progress(opponent, { damage: 10, maxHp: 10_000 });
    holding(f, "starter_bow", opponent);
    f.seed("playerProfile", { identity: opponent, displayName: "Opponent" });
    f.seed("player", { ...f.db.player.identity.find(f.ctx.sender), identity: opponent });
    const { snapshot, power } = computeGuildWarSnapshot(f.ctx, f.ctx.sender);
    const { fighter } = snapshot;
    expect(snapshot.truePower).toBe(truePower(power));
    expect(fighter.maxHp).toBeCloseTo(8_000_000, 0);
    f.run(server.requestDuel, { opponent });
    const duel = [...f.db.duel.iter()][0];
    expect(duel.combatVersion).toBe(13);
    expect(fighter.damage).toBeCloseTo(duel.challengerDamage, 9);
    expect(fighter.attackRate).toBeCloseTo(duel.challengerAttackRate, 9);
    expect(fighter.attackRate).toBeCloseTo(weaponAttackInterval("ion_staff", 1), 9);
    // Guilds trigger Mana Shield live. Duels fold it into the opposing hit.
    expect(snapshot.skills?.manaShield).toBe(true);
    expect(fighter.maxHp).toBeCloseTo(duel.challengerMaxHp, 6);
    expect(fighter.regen).toBeCloseTo(duel.challengerRegen, 9);
  });

  it("keeps Swordplay Guard as mitigation without inflating guild HP or regen", () => {
    const f = crystalFixture();
    holding(f, "ion_sword");
    f.patch("playerProgress", { maxHp: 10_000, regen: 16 });
    train(f, "swordplay", 50);
    const { snapshot } = computeGuildWarSnapshot(f.ctx, f.ctx.sender);
    expect(snapshot.fighter.maxHp).toBe(10);
    expect(snapshot.fighter.regen).toBe(2);
    expect(snapshot.skills?.guard).toBe(10);
  });
});
