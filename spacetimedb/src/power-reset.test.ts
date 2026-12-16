import { expect, it, vi } from "vitest";
import { Identity } from "spacetimedb";
import { crystalFixture, identity, server } from "../../tests/helpers/crystal-hollows-fixture";
import { reportEnemy } from "../../tests/helpers/enemy-defeat";
import { progressOf } from "../../tests/helpers/progress";
import { campaignClaimsThrough } from "../../shared/campaign-registry";
import { prestigeCampaignTarget } from "../../shared/prestige";
import { PLAYER_STARTING_POWER } from "../../shared/player-power";
import { challengeAttackInterval } from "../../shared/prestige-challenge";
import { DATABASE_OWNER_IDENTITY_HEX } from "./session-guards";
import { soulDimensionOpenFor } from "./soul-dimension";
import { storedPrestigePerkRanks } from "./prestige";
import { activeCardSlotsFor } from "./active-cards";
import { recordBossGateClear } from "./boss-gates";
vi.mock("spacetimedb/server", () => import("../../tests/helpers/spacetime-module"));

function setup() {
  const f = crystalFixture();
  const who = f.ctx.sender;
  const step = (start = false, limit = 500) => {
    f.ctx.sender = new Identity(DATABASE_OWNER_IDENTITY_HEX);
    try { f.run(server.applyPowerReset, { start, limit }); }
    finally { f.ctx.sender = who; }
  };
  const row = (table: string) => f.db[table].identity.find(who);
  return { ...f, step, row, who };
}

it("freezes the cohort once, takes the exact pre-write copy and never resets new gains on retry", () => {
  const f = setup();
  expect(() => f.run(server.applyPowerReset, { start: true, limit: 1 })).toThrow(/owner/);
  expect(() => f.step()).toThrow(/No power reset/);
  f.step(true);
  expect(progressOf(f).damage).toBe(1000);
  expect(() => f.step(true)).toThrow(/already/);
  f.progress(identity("b"), { damage: 28 });
  f.patch("playerProgress", { damage: 1500 });
  f.step(false, 1);
  expect(JSON.parse(f.row("powerResetBackup").beforeJson).progress.damage).toBe(1500);
  expect(progressOf(f)).toMatchObject(PLAYER_STARTING_POWER);
  expect(f.row("playerPrestige")).toBeNull();
  expect(soulDimensionOpenFor(f.ctx, f.who)).toBe(false);
  f.patch("playerProgress", { damage: 50 });
  f.step(); f.step();
  expect(progressOf(f).damage).toBe(50);
  expect(progressOf(f, identity("b")).damage).toBe(28);
  expect(f.db.powerResetRun.id.find(1)).toMatchObject({ complete: true, planned: 1, applied: 1 });
});

it("keeps access and inventory, clears all six perk groups, and earns point one on a fresh Map 15 clear", () => {
  const f = setup(), id = { identity: f.who };
  const claims = campaignClaimsThrough(25);
  f.patch("playerProgress", { damage: 1e54, maxHp: 1e56, armor: 1e53, regen: 1e50, attackRate: .3, critRating: 100,
    inventoryJson: '["starter_bow","ion_bow"]', equippedRightHand: "ion_bow", desertUnlocked: true, bossRewardClaims: claims });
  f.seed("playerPrestige", { ...id, level: 150, perkPoints: 15, peakPower: 1e55, prestigedAt: f.ctx.timestamp });
  f.seed("playerPrestigePerk", { ...id, keenEdge: 5 });
  f.seed("playerPrestigeExpansionPerk", { ...id, longShot: 2, quickDraw: 1 });
  f.seed("playerPrestigeCardPerk", { ...id, weaponCards: 2 });
  f.seed("playerPrestigeUtilityPerk", { ...id, keepProgress: 1 });
  f.seed("playerPrestigeQuestPerk", { ...id, questReduction: 1 });
  f.seed("playerPrestigeBonusPerk", { ...id, fortune: 2, tireless: 2, scholar: 2 });
  f.seed("playerActiveCard", { ...id, hand: ["one", "two"], chest: [], head: [] });
  f.seed("playerSoulLevel", { ...id, level: 22, xp: 500 });
  f.seed("playerGold", { ...id, balance: 200n });
  f.seed("proceduralProgress", { ...id, completed: 150 });
  f.seed("playerRunTiming", { ...id, prestige: 150, bossClears: "[]" });
  f.seed("guildWarSetup", { ...id, buildSlot: 2, formation: "front", snapshotPower: 1e56, snapshotWeek: 42, snapshotJson: "old" });
  const protectedTables = ["playerActiveCard", "playerSoulLevel", "playerGold", "proceduralProgress"];
  const original = protectedTables.map(f.row);
  f.step(true); f.step(); f.step();
  expect(protectedTables.map(f.row)).toEqual(original);
  expect(progressOf(f)).toMatchObject({ ...PLAYER_STARTING_POWER, bossRewardClaims: claims, desertUnlocked: true,
    inventoryJson: '["starter_bow","ion_bow"]', equippedRightHand: "ion_bow" });
  expect(f.row("playerPrestige")).toMatchObject({ level: 0, perkPoints: 0, peakPower: 0 });
  expect(f.row("playerRunTiming").prestige).toBe(0);
  expect(Object.values(storedPrestigePerkRanks(f.ctx, f.who)).every(x => x === 0)).toBe(true);
  expect(activeCardSlotsFor(f.ctx, f.who).HAND).toBe(1);
  expect(f.row("guildWarSetup")).toMatchObject({ buildSlot: 2, formation: "front", snapshotPower: 0, snapshotJson: "" });
  expect(f.row("leaderboardEntry").powerLevel).toBe(f.row("player").powerLevel);
  expect(soulDimensionOpenFor(f.ctx, f.who)).toBe(true);
  expect(() => f.run(server.prestigeAccount)).toThrow(/again/);
  f.patch("player", { mapId: prestigeCampaignTarget(1).id });
  reportEnemy(f, "boss");
  expect(f.row("playerPrestigeGate")).toBeNull();
  expect(progressOf(f).bossRewardClaims).toBe(claims);
  f.run(server.prestigeAccount);
  expect(f.row("playerPrestige")).toMatchObject({ level: 1, perkPoints: 1 });
});

it("covers active, parked and main saves, keeps challenge wins, and never qualifies from a challenge", () => {
  const f = setup(), id = { identity: f.who };
  const saved = { ...PLAYER_STARTING_POWER, maxHp: 1e60, damage: 1e54, damageWide: 1e54,
    equippedRightHand: "starter_bow", bossRewardClaims: campaignClaimsThrough(25) };
  f.seed("playerPrestigeChallenge", { ...id, active: true, completed: 2 });
  const tables = ["prestigeChallengeBackup", "prestigeChallengeRun", "aggroChallengeRun"];
  for (const name of tables) f.seed(name, { ...id, progressJson: JSON.stringify(saved), completedEndless: 150 });
  f.step(true); f.step();
  expect(f.row("playerPrestigeChallenge").completed).toBe(2);
  for (const name of tables) {
    const row = f.row(name);
    expect(row.completedEndless).toBe(150);
    const attackRate = name === "prestigeChallengeBackup" ? challengeAttackInterval(PLAYER_STARTING_POWER.attackRate, { completed: 2, active: false }) : PLAYER_STARTING_POWER.attackRate;
    expect(JSON.parse(row.progressJson)).toMatchObject({ ...PLAYER_STARTING_POWER, attackRate, damageWide: 0,
      bossRewardClaims: saved.bossRewardClaims, equippedRightHand: "starter_bow" });
  }
  recordBossGateClear(f.ctx as any, prestigeCampaignTarget(1).id);
  expect(f.row("playerPrestigeGate")).toBeTruthy();
});

it("rolls back a failed batch before anyone in it loses progress", () => {
  const f = setup();
  const other = identity("a");
  f.progress(other, { damage: 99 });
  f.seed("aggroChallengeRun", { identity: other, progressJson: "bad data" });
  f.step(true);
  expect(() => f.step()).toThrow(/Invalid saved challenge/);
  expect(progressOf(f).damage).toBe(1000);
  expect(progressOf(f, other).damage).toBe(99);
  expect(f.db.powerResetRun.id.find(1).applied).toBe(0);
  expect(f.row("powerResetBackup").pending).toBe(1);
});
