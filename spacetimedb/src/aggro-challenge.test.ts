import { expect, it, vi } from "vitest";
import { crystalFixture, server } from "../../tests/helpers/crystal-hollows-fixture";
import { prestigePerkRanks, statRewardMultiplier, storedPrestigePerkRanks, writePrestigePerkRanks } from "./prestige";
import { prestigeRangeBonus } from "./player-speed";
import { BOSS_REWARD_CLAIM_BITS, DEFAULT_ATTACK_INTERVAL, MIN_ATTACK_INTERVAL } from "../../shared/rules";
import { PRESTIGE_PERK_IDS } from "../../shared/prestige-perks";
import { progressOf } from "../../tests/helpers/progress";
vi.mock("spacetimedb/server", () => import("../../tests/helpers/spacetime-module"));

function fixture() {
  const f = crystalFixture();
  f.seed("playerPrestige", { identity: f.ctx.sender, level: 1, perkPoints: 8, peakPower: 0, prestigedAt: f.ctx.timestamp });
  writePrestigePerkRanks(f.ctx, f.ctx.sender, { keenEdge: 2, doubleStrike: 1, splitShot: 0, riposte: 1, bossSlayer: 3, secondWind: 2, longShot: 4, fleetFoot: 3, quickDraw: 0, weaponCards: 0, helmetCards: 0, armorCards: 0, keepProgress: 0, questReduction: 0, fortune: 0, tireless: 0, scholar: 0 });
  f.patch("playerProgress", { bossRewardClaims: BOSS_REWARD_CLAIM_BITS.aegisPrime, damage: 12345, attackRate: MIN_ATTACK_INTERVAL });
  f.seed("proceduralProgress", { identity: f.ctx.sender, completed: 12 });
  const saved = { ...progressOf(f, f.ctx.sender) };
  const ranks = prestigePerkRanks(f.ctx, f.ctx.sender);
  // A first prestige's requirement, whatever the player's level: the campaign's last boss. No Endless stage.
  const reachNextPrestige = () => {
    f.patch("playerProgress", { bossRewardClaims: BOSS_REWARD_CLAIM_BITS.aegisPrime });
  };
  return { ...f, saved, ranks, reachNextPrestige };
}
function namedFixture() {
  const f = fixture();
  const profile = f.db.playerProfile.identity.find(f.ctx.sender);
  if (profile) f.db.playerProfile.identity.update({ ...profile, displayName: "Phoe" });
  else f.seed("playerProfile", { identity: f.ctx.sender, displayName: "Phoe" });
  return f;
}
const zero = Object.fromEntries(PRESTIGE_PERK_IDS.map(perk => [perk, 0]));

it("starts fresh with every prestige bonus off, and keeps the owned perks untouched", () => {
  const f = fixture();
  const multiplier = statRewardMultiplier(f.ctx, f.ctx.sender);
  f.run(server.startAggroRun);
  expect(f.db.playerAggroChallenge.identity.find(f.ctx.sender)).toMatchObject({ active: true, completed: 0 });
  expect(progressOf(f, f.ctx.sender)).toMatchObject({ bossRewardClaims: 0, attackRate: DEFAULT_ATTACK_INTERVAL });
  expect(f.db.player.identity.find(f.ctx.sender).mapId).toBe("tutorial_forest");
  expect(statRewardMultiplier(f.ctx, f.ctx.sender)).toBeLessThan(multiplier);
  expect(prestigePerkRanks(f.ctx, f.ctx.sender)).toEqual(zero);
  expect(prestigeRangeBonus(f.ctx, f.ctx.sender)).toBe(0);
  expect(storedPrestigePerkRanks(f.ctx, f.ctx.sender)).toEqual(f.ranks);
  expect(() => f.run(server.spendPrestigePerkPoint, { perk: "keenEdge" })).toThrow("challenge");
  expect(() => f.run(server.startAggroRun)).toThrow("already");
  expect(() => f.run(server.startPrestigeChallenge)).toThrow();
});

it("restarts the run on a death past Tutorial Forest, but not on one inside it", () => {
  const f = fixture();
  f.run(server.startAggroRun);
  f.patch("playerProgress", { damage: 999, bossRewardClaims: BOSS_REWARD_CLAIM_BITS.dragon });
  f.run(server.recordPlayerDeath);
  expect(progressOf(f, f.ctx.sender)).toMatchObject({ damage: 999, bossRewardClaims: BOSS_REWARD_CLAIM_BITS.dragon });
  f.patch("player", { mapId: "beginner_desert" });
  f.run(server.recordPlayerDeath);
  expect(progressOf(f, f.ctx.sender)).toMatchObject({ bossRewardClaims: 0 });
  expect(progressOf(f, f.ctx.sender).damage).toBeLessThan(999);
  expect(f.db.playerAggroChallenge.identity.find(f.ctx.sender).active).toBe(true);
  // Outside a run a death changes nothing.
  const g = fixture();
  g.run(server.recordPlayerDeath);
  expect(progressOf(g, g.ctx.sender).damage).toBe(12345);
});

it("is won at a first prestige's requirement (the campaign's last boss), handing back the main run and its bonuses", () => {
  const f = fixture();
  f.run(server.startAggroRun);
  expect(() => f.run(server.prestigeAccount)).toThrow("Aggro");
  f.reachNextPrestige();
  f.run(server.prestigeAccount);
  expect(f.db.playerAggroChallenge.identity.find(f.ctx.sender)).toMatchObject({ active: false, completed: 1 });
  expect(progressOf(f, f.ctx.sender)).toMatchObject({ damage: 12345, attackRate: MIN_ATTACK_INTERVAL });
  expect(f.db.player.identity.find(f.ctx.sender).mapId).toBe("crystal_hollows");
  expect(f.db.proceduralProgress.identity.find(f.ctx.sender).completed).toBe(12);
  expect(f.db.playerPrestige.identity.find(f.ctx.sender)).toMatchObject({ level: 1, perkPoints: 8 });
  expect(prestigePerkRanks(f.ctx, f.ctx.sender)).toEqual(f.ranks);
  expect(f.db.prestigeChallengeBackup.identity.find(f.ctx.sender)).toBeNull();
});

it("dropping out parks the run and hands back the main one; starting again drops back into the run", () => {
  const f = fixture();
  f.run(server.startAggroRun);
  f.patch("playerProgress", { damage: 4321, bossRewardClaims: BOSS_REWARD_CLAIM_BITS.dragon });
  f.seed("proceduralProgress", { identity: f.ctx.sender, completed: 0 });
  f.run(server.abandonAggroRun);
  expect(progressOf(f, f.ctx.sender)).toEqual(f.saved);
  expect(f.db.playerAggroChallenge.identity.find(f.ctx.sender)).toMatchObject({ active: false, completed: 0 });
  expect(f.db.playerAggroChallengeParked.identity.find(f.ctx.sender)).toBeTruthy();
  f.run(server.startAggroRun);
  expect(progressOf(f, f.ctx.sender)).toMatchObject({ damage: 4321, bossRewardClaims: BOSS_REWARD_CLAIM_BITS.dragon });
  expect(f.db.playerAggroChallengeParked.identity.find(f.ctx.sender)).toBeNull();
  expect(f.db.aggroChallengeRun.identity.find(f.ctx.sender)).toBeNull();
  // Only a death past the forest starts it over.
  f.patch("player", { mapId: "beginner_desert" });
  f.run(server.recordPlayerDeath);
  expect(progressOf(f, f.ctx.sender).bossRewardClaims).toBe(0);
  f.run(server.abandonAggroRun);
});

it("four wins end the challenge, and a win leaves nothing parked", () => {
  const f = fixture();
  for (let win = 1; win <= 4; win++) {
    f.run(server.startAggroRun); f.reachNextPrestige(); f.run(server.prestigeAccount);
    expect(f.db.playerAggroChallenge.identity.find(f.ctx.sender).completed).toBe(win);
  }
  expect(() => f.run(server.startAggroRun)).toThrow("complete");
});

it("switching between the challenges never loses the main run or the parked Reflect run", () => {
  const f = fixture();
  const mainRun = () => expect(progressOf(f, f.ctx.sender)).toEqual(f.saved);
  const clean = () => expect(f.db.prestigeChallengeBackup.identity.find(f.ctx.sender)).toBeNull();
  f.run(server.startAggroRun); f.run(server.abandonAggroRun); mainRun(); clean();
  f.run(server.startPrestigeChallenge);
  expect(() => f.run(server.startAggroRun)).toThrow("Reflect Only");
  f.patch("playerProgress", { damage: 777 });
  f.run(server.abandonPrestigeChallenge); mainRun(); clean();
  expect(f.db.prestigeChallengeRun.identity.find(f.ctx.sender)).toBeTruthy();
  f.run(server.startAggroRun);
  expect(() => f.run(server.startPrestigeChallenge)).toThrow();
  f.patch("playerProgress", { damage: 222 });
  f.run(server.abandonAggroRun); mainRun(); clean();
  // The parked Reflect run outlived the Aggro run in between.
  f.run(server.startPrestigeChallenge);
  expect(progressOf(f, f.ctx.sender).damage).toBe(777);
  f.run(server.abandonPrestigeChallenge); mainRun(); clean();
  f.run(server.startAggroRun);
  expect(progressOf(f, f.ctx.sender).damage).toBe(222);
  f.reachNextPrestige(); f.run(server.prestigeAccount);
  expect(progressOf(f, f.ctx.sender).damage).toBe(12345);
  expect(f.db.playerAggroChallengeParked.identity.find(f.ctx.sender)).toBeNull();
  expect(f.db.playerAggroChallenge.identity.find(f.ctx.sender)).toMatchObject({ active: false, completed: 1 });
  expect(f.db.playerPrestigeChallenge.identity.find(f.ctx.sender)).toMatchObject({ active: false, completed: 0 });
  expect(prestigePerkRanks(f.ctx, f.ctx.sender)).toEqual(f.ranks);
  clean();
});

it("refuses to drop out when the saved run can't be read, changing nothing", () => {
  const f = fixture();
  f.run(server.startAggroRun);
  const backup = f.db.prestigeChallengeBackup.identity.find(f.ctx.sender);
  for (const broken of ["not json", JSON.stringify({ maxHp: 0, damage: 1, armor: 0, regen: 0, attackRate: 1 }), JSON.stringify({ damage: 5 })]) {
    f.db.prestigeChallengeBackup.identity.update({ ...backup, progressJson: broken });
    expect(() => f.run(server.abandonAggroRun)).toThrow();
    expect(f.db.playerAggroChallenge.identity.find(f.ctx.sender).active).toBe(true);
    expect(f.db.prestigeChallengeBackup.identity.find(f.ctx.sender).progressJson).toBe(broken);
  }
  f.db.prestigeChallengeBackup.identity.update(backup);
  f.run(server.abandonAggroRun);
  expect(progressOf(f, f.ctx.sender)).toEqual(f.saved);
});

it("rebuilds a lost run as a parked one at the player's power, once, for exactly one player", async () => {
  const { rebuildParkedAggroRun } = await import("./aggro-challenge");
  const { effectivePlayerPower } = await import("../../shared/player-power");
  const f = namedFixture();
  expect(rebuildParkedAggroRun(f.ctx, "phoe", 317_000)).toMatch(/^parked on /);
  // A second rebuild replaces the parked run rather than adding one.
  expect(rebuildParkedAggroRun(f.ctx, "phoe", 317_000)).toMatch(/^parked on /);
  expect([...f.db.aggroChallengeRun.iter()]).toHaveLength(1);
  expect(progressOf(f, f.ctx.sender)).toEqual(f.saved);
  f.run(server.startAggroRun);
  const run = progressOf(f, f.ctx.sender);
  const power = effectivePlayerPower(run, f.db.playerResearch.identity.find(f.ctx.sender));
  expect(power).toBeGreaterThan(317_000 * .98);
  expect(power).toBeLessThan(317_000 * 1.02);
  expect(f.db.player.identity.find(f.ctx.sender).mapId).not.toBe("crystal_hollows");
  f.run(server.abandonAggroRun);
  expect(progressOf(f, f.ctx.sender)).toEqual(f.saved);
  expect(rebuildParkedAggroRun(f.ctx, "nobody", 1)).toBe("no single match");
});

it("rebuilding while a run is under way sets that run's stats in place", async () => {
  const { rebuildParkedAggroRun } = await import("./aggro-challenge");
  const { effectivePlayerPower } = await import("../../shared/player-power");
  const f = namedFixture();
  f.run(server.startAggroRun);
  expect(rebuildParkedAggroRun(f.ctx, "phoe", 317_000)).toBe("run under way rebuilt");
  const power = effectivePlayerPower(progressOf(f, f.ctx.sender), f.db.playerResearch.identity.find(f.ctx.sender));
  expect(Math.abs(power / 317_000 - 1)).toBeLessThan(.02);
  f.run(server.abandonAggroRun);
  expect(progressOf(f, f.ctx.sender)).toEqual(f.saved);
});

it("wins on the spot when a boss clear meets the goal, as Reflect Only does", async () => {
  const { createPrestige } = await import("./prestige");
  const f = fixture();
  f.run(server.startAggroRun);
  const winAggro = vi.fn();
  const prestige = createPrestige({ requireControllingPlayer: () => f.db.player.identity.find(f.ctx.sender), activeDuelFor: () => null,
    resetProgressToDefaults: vi.fn(), recordPrestige: vi.fn(), respawnWithProgress: vi.fn(), restoreChallenge: vi.fn(), refreshPerkEffects: vi.fn(), winAggro });
  expect(prestige.completeChallengeIfMet(f.ctx)).toBe(false);
  f.patch("playerProgress", { bossRewardClaims: BOSS_REWARD_CLAIM_BITS.aegisPrime });
  expect(prestige.completeChallengeIfMet(f.ctx)).toBe(true);
  expect(winAggro).toHaveBeenCalledTimes(1);
});

it("plays an Aggro run without soul stats, and adds them back once it ends", async () => {
  const { soulStatsFor } = await import("./soul-dimension");
  const f = fixture();
  f.seed("playerSoulLevel", { identity: f.ctx.sender, level: 3, xp: 12n });
  f.seed("playerSoulStats", { identity: f.ctx.sender, damage: 100, maxHp: 1_000, armor: 50, regen: 5, attackSpeed: 0, critDamage: .1, kills: 10n });
  expect(soulStatsFor(f.ctx, f.ctx.sender)).toMatchObject({ damage: expect.closeTo(.21, 10) });
  f.run(server.startAggroRun);
  expect(soulStatsFor(f.ctx, f.ctx.sender)).toBeNull();
  f.run(server.abandonAggroRun);
  expect(soulStatsFor(f.ctx, f.ctx.sender)).toMatchObject({ damage: expect.closeTo(.21, 10), critDamage: .1 });
});

it("never takes an Aggro run back to a map only the main run has open: Fight from the Town falls back to the forest", () => {
  const f = fixture();
  // Fighting on the main run's last map, then off to the Town: Fight would go back there.
  f.patch("player", { mapId: "ion_citadel", x: 900, y: 900 });
  f.seed("homeReturnLocation", { identity: f.ctx.sender, mapId: "ion_citadel", x: 900, y: 900, facing: 0 });
  f.run(server.startAggroRun);
  f.patch("player", { mapId: "town", x: 6120, y: 5110 });
  f.run(server.changeMap, { mapId: "town", x: 6120, y: 5110 });
  expect(f.db.player.identity.find(f.ctx.sender).mapId).toBe("tutorial_forest");
});

it("brings a guest's Aggro run to the account with its saved main run, Reflect Only never played", async () => {
  const { mergeLinkedPrestige } = await import("./prestige-transfer");
  const { Identity } = await import("../../tests/helpers/spacetime-memory-db");
  const f = fixture();
  f.run(server.startAggroRun);
  expect(f.db.playerPrestigeChallenge.identity.find(f.ctx.sender)).toBeFalsy();
  const guest = f.ctx.sender, account = new Identity("c2".padEnd(64, "7"));
  mergeLinkedPrestige(f.ctx, guest, account);
  expect(f.db.playerAggroChallenge.identity.find(account)).toMatchObject({ active: true });
  // Its main run is there to drop out to.
  expect(f.db.prestigeChallengeBackup.identity.find(account)).toBeTruthy();
  expect(f.db.prestigeChallengeBackup.identity.find(guest)).toBeFalsy();
});
