import { CAMPAIGN_MAPS } from "../../shared/campaign-registry";
import { fillDefeatBudget, reportKills } from "../../tests/helpers/enemy-defeat";
import { expect, it, vi } from "vitest";
import { ScheduleAt, Timestamp } from "spacetimedb";
import { crystalFixture, identity, server } from "../../tests/helpers/crystal-hollows-fixture";
import { STARTER_BOW } from "../../shared/items";
import { ATTACK_BALANCE_VERSION, BOSS_REWARD_CLAIM_BITS, SPACETIME_AUTH_CLIENT_ID, SPACETIME_AUTH_ISSUER } from "../../shared/rules";
import { PRESTIGE_MAX_LEVEL, PRESTIGE_STAT_GAIN_PER_LEVEL, prestigeStatMultiplier, prestigeUnlocked } from "../../shared/prestige";
import { PRESTIGE_PERK_MAX_RANK } from "../../shared/prestige-perks";
import { attackIntervalForRating, ratingForLevels } from "../../shared/stat-rating";
import { progressOf } from "../../tests/helpers/progress";
vi.mock("spacetimedb/server", () => import("../../tests/helpers/spacetime-module"));

const CAMPAIGN_COMPLETE = BOSS_REWARD_CLAIM_BITS.aegisPrime;
const ALL_CAMPAIGN_CLAIMS = (2 ** CAMPAIGN_MAPS.length) - 1;
const prestigeRow = (f: ReturnType<typeof crystalFixture>) => f.db.playerPrestige.identity.find(f.ctx.sender);
const perkRow = (f: ReturnType<typeof crystalFixture>) => f.db.playerPrestigePerk.identity.find(f.ctx.sender);

/** A player standing in the forest who can one-shot Spitters, which pay damage. */
function farmer(prestigeLevel = 0) {
  const f = crystalFixture();
  f.patch("player", { mapId: "tutorial_forest" });
  f.patch("playerProgress", { equippedRightHand: STARTER_BOW, inventoryJson: '["starter_bow"]', damage: 1_000 });
  if (prestigeLevel) f.seed("playerPrestige", { identity: f.ctx.sender, level: prestigeLevel, perkPoints: prestigeLevel, peakPower: 0, prestigedAt: f.ctx.timestamp });
  return f;
}
function guestToLink() {
  const f = crystalFixture();
  const guest = identity("2");
  f.db.playerProgress.identity.delete(f.ctx.sender);
  f.progress(guest);
  f.seed("playerBalanceVersion", { identity: guest, version: ATTACK_BALANCE_VERSION });
  return { f, guest };
}
function linkGuest(f: ReturnType<typeof crystalFixture>, guest: ReturnType<typeof identity>) {
  f.seed("accountLink", { code: "guest-link", guest, createdAt: f.ctx.timestamp });
  f.ctx.senderAuth = { jwt: { issuer: SPACETIME_AUTH_ISSUER, audience: [SPACETIME_AUTH_CLIENT_ID] } };
  f.run(server.claimGuestAccount, { code: "guest-link" });
}
const farmSpitters = (f: ReturnType<typeof crystalFixture>, count = 10) =>
  reportKills(f, { streamId: "prestige-stream-01", sequence: 1n, mapId: "tutorial_forest", enemies: [{ enemy: "Spitter", count }] });

it("requires the campaign boss and then one more Endless clear per prestige", () => {
  expect(prestigeUnlocked(0)).toBe(false);
  expect(prestigeUnlocked(CAMPAIGN_COMPLETE - 1)).toBe(false);
  expect(prestigeUnlocked(CAMPAIGN_COMPLETE)).toBe(true);
  expect(prestigeUnlocked(CAMPAIGN_COMPLETE, 0, 2)).toBe(false);   // second prestige wants Map 16 (Cinderjaw)
  expect(prestigeUnlocked(ALL_CAMPAIGN_CLAIMS, 0, 2)).toBe(true);
  expect(prestigeUnlocked(ALL_CAMPAIGN_CLAIMS, 0, 11)).toBe(true);
  expect(prestigeUnlocked(ALL_CAMPAIGN_CLAIMS, 0, 12)).toBe(false);
  expect(prestigeUnlocked(0, 9, 2)).toBe(false);                   // Endless alone never opens it
  expect(prestigeUnlocked(ALL_CAMPAIGN_CLAIMS, 1, 12)).toBe(true);
  expect(prestigeUnlocked(ALL_CAMPAIGN_CLAIMS, 1, 13)).toBe(false);
  expect(prestigeUnlocked(CAMPAIGN_COMPLETE, 12, 12)).toBe(false);
  expect(prestigeStatMultiplier(0)).toBe(1);
  expect(prestigeStatMultiplier(3)).toBeCloseTo(1 + 3 * PRESTIGE_STAT_GAIN_PER_LEVEL);
});

it("lets the server prestige past the base cap", () => {
  const f = crystalFixture();
  f.patch("playerProgress", { bossRewardClaims: ALL_CAMPAIGN_CLAIMS });
  f.seed("proceduralProgress", { identity: f.ctx.sender, completed: 99 });
  f.seed("playerPrestige", { identity: f.ctx.sender, level: PRESTIGE_MAX_LEVEL, perkPoints: 0, peakPower: 0, prestigedAt: f.ctx.timestamp });
  f.run(server.prestigeAccount, {});
  expect(prestigeRow(f)).toMatchObject({ level: PRESTIGE_MAX_LEVEL + 1 });
});

it("refuses to prestige an unfinished campaign", () => {
  const f = crystalFixture();
  expect(() => f.run(server.prestigeAccount, {})).toThrow("Aegis Prime");
  expect(prestigeRow(f)).toBeFalsy();
});

it("banks a level and a perk point, then sends the player back to the forest with nothing", () => {
  const f = crystalFixture();
  f.seed("playerResearch", { identity: f.ctx.sender, utilityAttackRange: 3 });
  f.patch("playerProgress", { bossRewardClaims: CAMPAIGN_COMPLETE, damage: 5_000, maxHp: 900, attackRange: 230, desertUnlocked: true, snowlandsUnlocked: true });
  f.seed("proceduralProgress", { identity: f.ctx.sender, completed: 4 });
  f.run(server.prestigeAccount, {});
  const banked = prestigeRow(f);
  expect(banked).toMatchObject({ level: 1, perkPoints: 1 });
  expect(banked!.peakPower).toBeGreaterThan(0);
  const progress = progressOf(f, f.ctx.sender);
  expect(progress.damage).toBeLessThan(5_000);
  expect(progress.bossRewardClaims).toBe(0);
  expect(progress.desertUnlocked).toBe(false);
  expect(progress.attackRange).toBe(230);
  expect(f.db.playerResearch.identity.find(f.ctx.sender).utilityAttackRange).toBe(3);
  expect(f.db.proceduralProgress.identity.find(f.ctx.sender)).toBeFalsy();
  expect(f.db.player.identity.find(f.ctx.sender).mapId).toBe("tutorial_forest");
  // The button must go dark again: the next prestige is earned from here up.
  expect(prestigeUnlocked(progress.bossRewardClaims)).toBe(false);
});

it("stacks a second prestige and keeps the highest power ever reached", () => {
  const f = crystalFixture();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 1, perkPoints: 1, peakPower: 9_000_000, prestigedAt: f.ctx.timestamp });
  f.patch("playerProgress", { bossRewardClaims: ALL_CAMPAIGN_CLAIMS, damage: 10 });
  f.seed("proceduralProgress", { identity: f.ctx.sender, completed: 1 });
  f.run(server.prestigeAccount, {});
  expect(prestigeRow(f)).toMatchObject({ level: 2, perkPoints: 2, peakPower: 9_000_000 });
});

it("carries guest prestige and unspent points into a linked account", () => {
  const { f, guest } = guestToLink();
  f.seed("playerPrestige", { identity: guest, level: 1, perkPoints: 1, peakPower: 9_000, prestigedAt: f.ctx.timestamp });
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 1, perkPoints: 0, peakPower: 7_000, prestigedAt: f.ctx.timestamp });
  f.seed("playerPrestigePerk", { identity: f.ctx.sender, keenEdge: 1 });
  linkGuest(f, guest);

  expect(prestigeRow(f)).toMatchObject({ level: 2, perkPoints: 1, peakPower: 9_000 });
  expect(perkRow(f)).toMatchObject({ keenEdge: 1 });
  expect(f.db.playerPrestige.identity.find(guest)).toBeNull();
});

it("carries a guest's paused research into a linked account", () => {
  const { f, guest } = guestToLink();
  f.seed("pausedResearch", { key: `${guest.toHexString()}:foraging`, identity: guest, researchId: "foraging", targetRank: 2, remainingMicros: 9_000_000n, pausedAt: f.ctx.timestamp });
  linkGuest(f, guest);

  expect(f.db.pausedResearch.key.find(`${f.ctx.sender.toHexString()}:foraging`)).toMatchObject({ identity: f.ctx.sender, targetRank: 2, remainingMicros: 9_000_000n });
  expect(f.db.pausedResearch.key.find(`${guest.toHexString()}:foraging`)).toBeFalsy();
});

it("merges guest perk ranks and refunds any ranks above the cap", () => {
  const { f, guest } = guestToLink();
  f.seed("playerPrestige", { identity: guest, level: 4, perkPoints: 0, peakPower: 9_000, prestigedAt: f.ctx.timestamp });
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 3, perkPoints: 1, peakPower: 7_000, prestigedAt: f.ctx.timestamp });
  f.seed("playerPrestigePerk", { identity: guest, keenEdge: 4 });
  f.seed("playerPrestigePerk", { identity: f.ctx.sender, keenEdge: 2 });
  linkGuest(f, guest);

  expect(prestigeRow(f)).toMatchObject({ level: 7, perkPoints: 2 });
  expect(perkRow(f)).toMatchObject({ keenEdge: PRESTIGE_PERK_MAX_RANK });
  expect(f.db.playerPrestigePerk.identity.find(guest)).toBeNull();
});

it.each([[12, 26, 1], [13, 27, 2], [108, 122, 97]])("requires Prestige %i's Endless %i boss at %i clears", (next, stage, clears) => {
  const f = crystalFixture();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: next - 1, perkPoints: 12, peakPower: 1, prestigedAt: f.ctx.timestamp });
  f.patch("playerProgress", { bossRewardClaims: ALL_CAMPAIGN_CLAIMS });
  f.seed("proceduralProgress", { identity: f.ctx.sender, completed: clears - 1 });
  expect(() => f.run(server.prestigeAccount, {})).toThrow(`Clear Endless ${stage} before prestiging.`);
  expect(prestigeRow(f)!.level).toBe(next - 1);
  f.patch("proceduralProgress", { completed: clears });
  f.run(server.prestigeAccount, {});
  expect(prestigeRow(f)!.level).toBe(next);
  // The stage is gone with the rest of the run: the next prestige starts from the forest again.
  expect(f.db.proceduralProgress.identity.find(f.ctx.sender)).toBeFalsy();
});

it("keeps research and lifetime kills through a prestige but not through a plain reset", () => {
  const prestiged = crystalFixture();
  prestiged.seed("playerLifetime", { identity: prestiged.ctx.sender, enemyKills: 4_242n,
    joinedAt: prestiged.ctx.timestamp, sessionStartedAt: prestiged.ctx.timestamp });
  prestiged.seed("playerResearch", { identity: prestiged.ctx.sender, foraging: 4, warcraft: 3 });
  prestiged.seed("playerLuckResearch", { identity: prestiged.ctx.sender, cardLuck: 2, gearLuck: 0, miningLuck: 0, skillLuck: 0, refineLuck: 1 });
  prestiged.patch("playerProgress", { bossRewardClaims: CAMPAIGN_COMPLETE });
  prestiged.run(server.prestigeAccount, {});
  expect(prestiged.db.playerResearch.identity.find(prestiged.ctx.sender)).toMatchObject({ foraging: 4, warcraft: 3 });
  expect(prestiged.db.playerLuckResearch.identity.find(prestiged.ctx.sender)).toMatchObject({ cardLuck: 2, refineLuck: 1 });

  const wiped = crystalFixture();
  wiped.seed("playerResearch", { identity: wiped.ctx.sender, foraging: 4, warcraft: 3 });
  wiped.seed("playerLuckResearch", { identity: wiped.ctx.sender, cardLuck: 2, gearLuck: 0, miningLuck: 0, skillLuck: 0, refineLuck: 1 });
  wiped.seed("playerLifetime", { identity: wiped.ctx.sender, enemyKills: 4_242n,
    joinedAt: wiped.ctx.timestamp, sessionStartedAt: wiped.ctx.timestamp });
  wiped.run(server.resetPlayerProgress, {});
  expect(wiped.db.playerResearch.identity.find(wiped.ctx.sender)).toBeFalsy();
  expect(wiped.db.playerLuckResearch.identity.find(wiped.ctx.sender)).toBeFalsy();
  expect(prestiged.db.playerLifetime.identity.find(prestiged.ctx.sender).enemyKills).toBe(4_242n);
  expect(wiped.db.playerLifetime.identity.find(wiped.ctx.sender).enemyKills).toBe(0n);
});

it("clears every cross-run table on a Reset Save but keeps gems", () => {
  const f = crystalFixture();
  const me = f.ctx.sender, at = f.ctx.timestamp;
  f.seed("playerPrestige", { identity: me, level: 2, perkPoints: 2, peakPower: 5, prestigedAt: at });
  f.seed("playerPrestigePerk", { identity: me, keenEdge: 2, doubleStrike: 0, splitShot: 0, riposte: 1 });
  f.seed("playerPrestigeChallenge", { identity: me, active: false, completed: 3 });
  f.seed("playerAggroChallenge", { identity: me, active: false, completed: 1 });
  f.seed("playerAggroChallengeParked", { identity: me, parkedAt: at });
  f.seed("playerSoulStats", { identity: me, damage: 5, maxHp: 5, armor: 0, regen: 0, attackSpeed: 10, critDamage: 10, kills: 40 });
  f.seed("playerBonusToggle", { identity: me, off: "research.warcraft" });
  const wallet = f.db.playerGemWallet.identity.find(me);
  f.run(server.resetPlayerProgress, {});
  for (const table of ["playerPrestige", "playerPrestigePerk", "playerPrestigeChallenge", "playerAggroChallenge",
    "playerAggroChallengeParked", "playerSoulStats", "playerBonusToggle"] as const) {
    expect(f.db[table].identity.find(me), table).toBeFalsy();
  }
  expect(f.db.playerGemWallet.identity.find(me)).toEqual(wallet);
});

it("refuses a save reset during a Reflect Only or Aggro run, which dropping out would undo", () => {
  for (const table of ["playerPrestigeChallenge", "playerAggroChallenge"] as const) {
    const f = crystalFixture();
    f.patch("playerProgress", { damage: 1_000 });
    f.seed(table, { identity: f.ctx.sender, active: true, completed: 0 });
    expect(() => f.run(server.resetPlayerProgress, {})).toThrow("challenge");
    expect(progressOf(f, f.ctx.sender)?.damage).toBe(1_000);
    f.db[table].identity.update({ identity: f.ctx.sender, active: false, completed: 0 });
    f.run(server.resetPlayerProgress, {});
    expect(progressOf(f, f.ctx.sender)?.damage).not.toBe(1_000);
  }
});

it("pays ten percent more stat per kill for each prestige level", () => {
  const plain = farmer(0), prestiged = farmer(1);
  const before = progressOf(plain, plain.ctx.sender).damage;
  farmSpitters(plain); farmSpitters(prestiged);
  const plainGain = progressOf(plain, plain.ctx.sender).damage - before;
  const prestigedGain = progressOf(prestiged, prestiged.ctx.sender).damage - before;
  expect(plainGain).toBeGreaterThan(0);
  expect(prestigedGain / plainGain).toBeCloseTo(1 + PRESTIGE_STAT_GAIN_PER_LEVEL);
});

it("never accepts fewer kills from a prestiged player than a plain one", () => {
  // The claim bound is derived from the player's own stats, and prestige raises
  // the rewards those stats are projected with. A bigger bonus must never read
  // as a smaller claim, or the most invested players would be clipped.
  const plain = farmer(0), prestiged = farmer(5);
  const kills = (f: ReturnType<typeof crystalFixture>) => f.db.playerLifetime.identity.find(f.ctx.sender)?.enemyKills ?? 0n;
  farmSpitters(plain, 60); farmSpitters(prestiged, 60);
  expect(kills(prestiged)).toBeGreaterThanOrEqual(kills(plain));
});

it("spends a banked point on one rank and refuses anything it cannot pay for", () => {
  const f = crystalFixture();
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "keenEdge" })).toThrow("No perk points");
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 2, perkPoints: 2, peakPower: 0, prestigedAt: f.ctx.timestamp });
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "nope" })).toThrow("Unknown prestige perk");
  f.run(server.spendPrestigePerkPoint, { perk: "riposte" });
  expect(prestigeRow(f)).toMatchObject({ perkPoints: 1 });
  expect(perkRow(f)).toMatchObject({ riposte: 1 });
  f.run(server.spendPrestigePerkPoint, { perk: "riposte" });
  expect(prestigeRow(f)).toMatchObject({ perkPoints: 0 });
  expect(perkRow(f)).toMatchObject({ riposte: 2 });
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "riposte" })).toThrow("No perk points");
});

it("Quick Draw raises the attack speed cap the run's rating closes in on, and a respec moves it back", () => {
  const f = crystalFixture();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 2, perkPoints: 2, peakPower: 0, prestigedAt: f.ctx.timestamp });
  f.seed("prestigeExpansion", { id: 0, launchedAt: f.ctx.timestamp, unlocksAt: f.ctx.timestamp });
  const before = attackIntervalForRating(ratingForLevels(10));
  f.patch("playerProgress", { attackRate: before });
  f.run(server.spendPrestigePerkPoint, { perk: "quickDraw" });
  f.run(server.spendPrestigePerkPoint, { perk: "quickDraw" });
  expect(f.db.playerPrestigeExpansionPerk.identity.find(f.ctx.sender)).toMatchObject({ quickDraw: 2 });
  // Same ten levels, on a curve to 3.4 attacks a second instead of 3.
  const raised = progressOf(f, f.ctx.sender).attackRate;
  expect(1 / raised).toBeCloseTo(3.4 - (3.4 - 1 / 1.56) * .95 ** 10, 4);
  f.run(server.respecPrestigePerks, {});
  expect(progressOf(f, f.ctx.sender).attackRate).toBeCloseTo(before, 6);
});

it("widens the claim bound for perks that reach more enemies than the weapon can", () => {
  // Split Shot and Riposte finish kills the weapon's own damage cannot account
  // for. A bound blind to them would pay a perked player less than they earned.
  const accepted = (ranks: Record<string, number>) => {
    const f = farmer(0);
    // One slow, single projectile per swing, so the bound is well under the
    // claim and any widening of it is visible in what the server pays.
    f.patch("playerProgress", { attackRate: 30, projectileCount: 1 });
    if (Object.keys(ranks).length) f.seed("playerPrestigePerk", { identity: f.ctx.sender, ...ranks });
    // The perk-widened damage bound is the subject here, so bank the spawn
    // allowance rather than letting the arrival bank clip first and hide it.
    fillDefeatBudget(f, "tutorial_forest", "Spitter");
    farmSpitters(f, 100);
    return Number(f.db.playerLifetime.identity.find(f.ctx.sender)?.enemyKills ?? 0n);
  };
  const plain = accepted({});
  expect(plain).toBeGreaterThan(0);
  expect(plain).toBeLessThan(100);
  expect(accepted({ splitShot: PRESTIGE_PERK_MAX_RANK })).toBeGreaterThan(plain);
  expect(accepted({ riposte: PRESTIGE_PERK_MAX_RANK })).toBeGreaterThan(plain);
  expect(accepted({ doubleStrike: PRESTIGE_PERK_MAX_RANK })).toBeGreaterThanOrEqual(plain);
});

it("leaves a running research timer running, and it still completes after the prestige", () => {
  const f = crystalFixture();
  const completesAt = new Timestamp(f.ctx.timestamp.microsSinceUnixEpoch + 60_000_000n);
  f.seed("playerResearch", { identity: f.ctx.sender, foraging: 2 });
  f.seed("activeResearch", { identity: f.ctx.sender, researchId: "foraging", targetRank: 3,
    startedAt: f.ctx.timestamp, completesAt });
  const schedule = f.seed("researchCompletionSchedule", { scheduledId: 0n, scheduledAt: ScheduleAt.time(completesAt.microsSinceUnixEpoch),
    identity: f.ctx.sender, researchId: "foraging", targetRank: 3, completesAtMicros: completesAt.microsSinceUnixEpoch });
  f.patch("playerProgress", { bossRewardClaims: CAMPAIGN_COMPLETE });

  f.run(server.prestigeAccount, {});
  expect(f.db.activeResearch.identity.find(f.ctx.sender)).toMatchObject({ researchId: "foraging", targetRank: 3 });
  expect([...f.db.researchCompletionSchedule.iter()]).toHaveLength(1);

  // The timer fires as it would have if the player had never prestiged.
  f.ctx.timestamp = new Timestamp(completesAt.microsSinceUnixEpoch + 1n);
  f.run(server.completeResearch, { schedule: f.db.researchCompletionSchedule.scheduledId.find(schedule.scheduledId) });
  expect(f.db.playerResearch.identity.find(f.ctx.sender)).toMatchObject({ foraging: 3 });
  expect(f.db.activeResearch.identity.find(f.ctx.sender)).toBeFalsy();
});

it("respecs every spent perk point back for free, as often as wanted, keeping the run's stats, map and gear", () => {
  const f = farmer();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 4, perkPoints: 1, peakPower: 5, prestigedAt: f.ctx.timestamp });
  f.seed("playerPrestigePerk", { identity: f.ctx.sender, keenEdge: 2, doubleStrike: 0, splitShot: 1, riposte: 0 });
  const unlocked = { bossRewardClaims: CAMPAIGN_COMPLETE, desertUnlocked: true, ionCitadelUnlocked: true };
  f.patch("playerProgress", { ...unlocked, maxHp: 90_000, damage: 40_000, armor: 300, regen: 900, attackRate: .4 });
  f.patch("player", { mapId: "ion_citadel" });
  f.run(server.respecPrestigePerks, {});
  expect(perkRow(f)).toMatchObject({ keenEdge: 0, doubleStrike: 0, splitShot: 0, riposte: 0 });
  expect(prestigeRow(f)).toMatchObject({ level: 4, perkPoints: 4 });
  expect(progressOf(f, f.ctx.sender)).toMatchObject({ ...unlocked, maxHp: 90_000, damage: 40_000, armor: 300, regen: 900, attackRate: .4 });
  expect(f.db.player.identity.find(f.ctx.sender).mapId).toBe("ion_citadel");
  // Again, at once: nothing is used up. The old free-respec reducer is the same respec.
  f.run(server.spendPrestigePerkPoint, { perk: "keenEdge" });
  f.run(server.respecPrestigePerks, {});
  f.run(server.spendPrestigePerkPoint, { perk: "keenEdge" });
  f.run(server.useFreePrestigeRespec, {});
  expect(prestigeRow(f)).toMatchObject({ perkPoints: 4 });
  expect(progressOf(f, f.ctx.sender)).toMatchObject({ damage: 40_000 });
});

it("refuses a respec with nothing spent, and changes nothing", () => {
  const f = farmer();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 1, perkPoints: 1, peakPower: 0, prestigedAt: f.ctx.timestamp });
  const before = progressOf(f, f.ctx.sender);
  expect(() => f.run(server.respecPrestigePerks, {})).toThrow("No perk points");
  expect(progressOf(f, f.ctx.sender)).toEqual(before);
  expect(prestigeRow(f)).toMatchObject({ perkPoints: 1 });
});

it("pays a Reflect Only run for what Reflect could have killed, and nothing without it", () => {
  const accepted = (ranks: Record<string, number>, challenge: boolean) => {
    const f = farmer(1);
    f.patch("playerProgress", { maxHp: 2, regen: 0 });
    if (Object.keys(ranks).length) f.seed("playerPrestigePerk", { identity: f.ctx.sender, ...ranks });
    if (challenge) f.seed("playerPrestigeChallenge", { identity: f.ctx.sender, active: true, completed: 0 });
    fillDefeatBudget(f, "tutorial_forest", "Spitter");
    farmSpitters(f, 100);
    return Number(f.db.playerLifetime.identity.find(f.ctx.sender)?.enemyKills ?? 0n);
  };
  const weapon = accepted({ riposte: PRESTIGE_PERK_MAX_RANK }, false);
  const reflected = accepted({ riposte: PRESTIGE_PERK_MAX_RANK }, true);
  // A 1,000-damage bow is worth nothing here: only hits taken come back.
  expect(accepted({}, true)).toBe(0);
  expect(reflected).toBeGreaterThan(0);
  expect(reflected).toBeLessThan(weapon);
});

it("pays an unarmed Reflect Only run, which has no weapon but still earns through Reflect", () => {
  const f = farmer(1);
  f.patch("playerProgress", { equippedRightHand: "", equippedLeftHand: "", maxHp: 2, regen: 0 });
  f.seed("playerPrestigePerk", { identity: f.ctx.sender, riposte: PRESTIGE_PERK_MAX_RANK });
  f.seed("playerPrestigeChallenge", { identity: f.ctx.sender, active: true, completed: 0 });
  fillDefeatBudget(f, "tutorial_forest", "Spitter");
  farmSpitters(f, 100);
  expect(Number(f.db.playerLifetime.identity.find(f.ctx.sender)?.enemyKills ?? 0n)).toBeGreaterThan(0);
});

it("counts Reflect's own kills outside the challenge, so a sturdy player with a weak bow is not clipped", () => {
  const kills = (riposte: number) => {
    const f = farmer(1);
    // A bow too weak to kill a Spitter fast, and a health pool big enough to reflect whole hits.
    f.patch("playerProgress", { damage: .0001, maxHp: 1_000, regen: 0 });
    if (riposte) f.seed("playerPrestigePerk", { identity: f.ctx.sender, riposte });
    // Mossbacks pay armor, so the report's own rewards cannot make the bow strong mid-report.
    fillDefeatBudget(f, "tutorial_forest", "Mossback");
    reportKills(f, { streamId: "prestige-stream-02", sequence: 1n, mapId: "tutorial_forest", enemies: [{ enemy: "Mossback", count: 30 }] });
    return Number(f.db.playerLifetime.identity.find(f.ctx.sender)?.enemyKills ?? 0n);
  };
  expect(kills(0)).toBe(0);
  expect(kills(PRESTIGE_PERK_MAX_RANK)).toBeGreaterThan(0);
});

it("raises Reflect's cap by one for each Reflect Only win, while every other perk stops at 5", () => {
  const f = crystalFixture();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 20, perkPoints: 20, peakPower: 0, prestigedAt: f.ctx.timestamp });
  for (let rank = 0; rank < 5; rank++) f.run(server.spendPrestigePerkPoint, { perk: "riposte" });
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "riposte" })).toThrow("Each Reflect Only win raises it by one");
  f.seed("playerPrestigeChallenge", { identity: f.ctx.sender, active: false, completed: 2 });
  f.run(server.spendPrestigePerkPoint, { perk: "riposte" }); f.run(server.spendPrestigePerkPoint, { perk: "riposte" });
  expect(f.db.playerPrestigePerk.identity.find(f.ctx.sender).riposte).toBe(7);
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "riposte" })).toThrow("Reflect is at its cap");
  for (let rank = 0; rank < 5; rank++) f.run(server.spendPrestigePerkPoint, { perk: "keenEdge" });
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "keenEdge" })).toThrow("highest rank");
  expect(prestigeRow(f).perkPoints).toBe(8);
});

it("keeps respec out of a running challenge", () => {
  const f = farmer();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 1, perkPoints: 0, peakPower: 0, prestigedAt: f.ctx.timestamp });
  f.seed("playerPrestigePerk", { identity: f.ctx.sender, keenEdge: 1, doubleStrike: 0, splitShot: 0, riposte: 0 });
  f.seed("playerPrestigeChallenge", { identity: f.ctx.sender, active: true, completed: 0 });
  expect(() => f.run(server.useFreePrestigeRespec, {})).toThrow("challenge");
  expect(f.db.playerFreeRespec.identity.find(f.ctx.sender)).toBeNull();
});

it("Keep Stats & Maps costs 10 perk points, refunds 10 on respec, and skips resetting stats, maps, and Endless on prestige", () => {
  const f = crystalFixture();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 10, perkPoints: 9, peakPower: 0, prestigedAt: f.ctx.timestamp });
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "keepProgress" })).toThrow("Requires 10 perk points");
  f.db.playerPrestige.identity.update({ ...prestigeRow(f), perkPoints: 10 });
  f.run(server.spendPrestigePerkPoint, { perk: "keepProgress" });
  expect(prestigeRow(f).perkPoints).toBe(0);
  expect(f.db.playerPrestigeUtilityPerk.identity.find(f.ctx.sender)).toMatchObject({ keepProgress: 1 });
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "keepProgress" })).toThrow("Requires 10 perk points");

  // Prestige with Keep Stats & Maps active preserves stats, boss claims (map unlocks), Endless progress, and location.
  f.patch("playerProgress", { bossRewardClaims: ALL_CAMPAIGN_CLAIMS, maxHp: 9_876, damage: 5_432 });
  f.seed("proceduralProgress", { identity: f.ctx.sender, completed: 12 });
  f.patch("player", { mapId: "void_end", x: 777, y: 888 });
  f.run(server.prestigeAccount, {});
  expect(prestigeRow(f)).toMatchObject({ level: 11, perkPoints: 1 });
  expect(progressOf(f, f.ctx.sender)).toMatchObject({ bossRewardClaims: ALL_CAMPAIGN_CLAIMS, maxHp: 9_876, damage: 5_432 });
  expect(f.db.proceduralProgress.identity.find(f.ctx.sender)).toMatchObject({ completed: 12 });
  expect(f.db.player.identity.find(f.ctx.sender)).toMatchObject({ mapId: "void_end", x: 777, y: 888 });

  // Respeccing refunds all 10 perk points.
  f.run(server.respecPrestigePerks, {});
  expect(prestigeRow(f).perkPoints).toBe(11);
  expect(f.db.playerPrestigeUtilityPerk.identity.find(f.ctx.sender)).toBeFalsy();
});

it("Quick Quests costs 1 point per rank up to 5 (50% off), settles active quests past the reduced target, and refunds on respec without re-opening finished quests", () => {
  const f = farmer();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 6, perkPoints: 6, peakPower: 0, prestigedAt: f.ctx.timestamp });
  // Seed an active weekly quest at 50/100 kills.
  const day = Math.floor(Number(f.ctx.timestamp.microsSinceUnixEpoch / 86_400_000_000n));
  f.seed("playerDailyQuest", {
    identity: f.ctx.sender,
    day,
    questsJson: JSON.stringify([
      { mapId: "tutorial_forest", stat: "damage", target: 100, progress: 50 },
      { mapId: "tutorial_forest", stat: "health", target: 80, progress: 10 },
    ]),
    bonus: 1,
    guildPoints: 0,
    guildName: "",
  });

  // Spending 4 points (40% off => target 60): 50/60 is not done yet.
  for (let i = 0; i < 4; i++) f.run(server.spendPrestigePerkPoint, { perk: "questReduction" });
  expect(prestigeRow(f).perkPoints).toBe(2);
  expect(f.db.playerPrestigeQuestPerk.identity.find(f.ctx.sender)).toMatchObject({ questReduction: 4 });
  let quests = JSON.parse(f.db.playerDailyQuest.identity.find(f.ctx.sender).questsJson);
  expect(quests[0].progress).toBe(50);

  // Spending the 5th point (50% off => target 50): immediately settles quest 0 at progress = base target (100)!
  f.run(server.spendPrestigePerkPoint, { perk: "questReduction" });
  expect(prestigeRow(f).perkPoints).toBe(1);
  expect(f.db.playerPrestigeQuestPerk.identity.find(f.ctx.sender)).toMatchObject({ questReduction: 5 });
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "questReduction" })).toThrow("highest rank");

  quests = JSON.parse(f.db.playerDailyQuest.identity.find(f.ctx.sender).questsJson);
  expect(quests[0].progress).toBe(100);
  expect(quests[1].progress).toBe(10);

  // Respeccing refunds all 5 points, clears the table row, and leaves the already-completed quest completed.
  f.run(server.respecPrestigePerks, {});
  expect(prestigeRow(f).perkPoints).toBe(6);
  expect(f.db.playerPrestigeQuestPerk.identity.find(f.ctx.sender)).toBeFalsy();
  quests = JSON.parse(f.db.playerDailyQuest.identity.find(f.ctx.sender).questsJson);
  expect(quests[0].progress).toBe(100);
});

it("Fortune, Tireless, and Scholar spend, persist in player_prestige_bonus_perk, cap at 5, and respec cleanly", () => {
  const f = farmer();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 20, perkPoints: 16, peakPower: 0, prestigedAt: f.ctx.timestamp });

  for (let i = 0; i < 5; i++) f.run(server.spendPrestigePerkPoint, { perk: "fortune" });
  for (let i = 0; i < 5; i++) f.run(server.spendPrestigePerkPoint, { perk: "tireless" });
  for (let i = 0; i < 5; i++) f.run(server.spendPrestigePerkPoint, { perk: "scholar" });

  expect(prestigeRow(f).perkPoints).toBe(1);
  expect(f.db.playerPrestigeBonusPerk.identity.find(f.ctx.sender)).toMatchObject({ fortune: 5, tireless: 5, scholar: 5 });
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "fortune" })).toThrow("highest rank");
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "tireless" })).toThrow("highest rank");
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "scholar" })).toThrow("highest rank");

  f.run(server.respecPrestigePerks, {});
  expect(prestigeRow(f).perkPoints).toBe(16);
  expect(f.db.playerPrestigeBonusPerk.identity.find(f.ctx.sender)).toBeFalsy();
});
