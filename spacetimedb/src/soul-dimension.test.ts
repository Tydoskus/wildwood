import { CAMPAIGN_MAPS } from "../../shared/campaign-registry";
import { describe, expect, it, vi } from "vitest";
import { Identity, Timestamp } from "spacetimedb";
import { crystalFixture, identity, server } from "../../tests/helpers/crystal-hollows-fixture";
import { fillDefeatBudget, reportKills, seedDefeatClock } from "../../tests/helpers/enemy-defeat";
import { STARTER_BOW } from "../../shared/items";
import { defeatBudget, mapEnemyPopulation } from "../../shared/enemy-defeats";
import {
  addSoulKills, cleanSoulStats, soulAttackSpeedBonus, soulRewardMultiplier, soulTierKillsNeeded,
  SOUL_ARRIVAL, SOUL_LEVEL_BASE_XP, soulLevelXpNeeded, SOUL_MAP_ID, SOUL_POPULATION, SOUL_STAT_DETAILS, SOUL_STAT_ORDER, SOUL_TOWN_PORTAL,
} from "../../shared/soul-dimension";
import { soulSpawnsFor, soulStatsFor, mergeSoulDimensionRows, removeSoulDimensionRows } from "./soul-dimension";
import { ERASURE_TARGETS } from "./account-erasure";
import { TOWN_ARRIVAL, TOWN_SOUL_PORTAL } from "../../shared/town";
import { HOME_TRAVEL_PORTAL } from "../../shared/home";
vi.mock("spacetimedb/server", () => import("../../tests/helpers/spacetime-module"));

function soulReady(options: { open?: boolean; prestige?: number; kills?: number } = {}) {
  const f = crystalFixture();
  f.patch("playerProgress", { equippedRightHand: STARTER_BOW, inventoryJson: '["starter_bow"]', damage: 1_000 });
  // No row is open; a row the developer switched off closes it.
  if (options.open === false) f.seed("soulDimensionConfig", { id: 0, open: false });
  if (options.prestige ?? 1) f.seed("playerPrestige", { identity: f.ctx.sender, level: options.prestige ?? 1, perkPoints: 0, peakPower: 0, prestigedAt: new Timestamp(0n) });
  const kills = BigInt(options.kills ?? 25);
  f.seed("playerRewardKills", { identity: f.ctx.sender, damage: kills, health: kills, armor: kills, regen: kills, speed: kills });
  return f;
}
const soulKills = (f: any, enemies: { enemy: string; count: number }[], sequence = 1n) => {
  f.patch("player", { mapId: SOUL_MAP_ID, x: SOUL_ARRIVAL.x, y: SOUL_ARRIVAL.y });
  if (sequence === 1n) for (const { enemy } of enemies) fillDefeatBudget(f, SOUL_MAP_ID, enemy);
  return reportKills(f, { streamId: "soul-stream-000001", sequence, mapId: SOUL_MAP_ID, enemies });
};

it("counts campaign kills by reward type, for everyone, Soul Dimension open or not", () => {
  const f = crystalFixture();
  f.patch("player", { mapId: "tutorial_forest" });
  f.patch("playerProgress", { equippedRightHand: STARTER_BOW, inventoryJson: '["starter_bow"]', damage: 1_000 });
  fillDefeatBudget(f, "tutorial_forest", "Spitter");
  fillDefeatBudget(f, "tutorial_forest", "Bramble");
  reportKills(f, { streamId: "forest-stream-00001", sequence: 1n, mapId: "tutorial_forest", enemies: [{ enemy: "Spitter", count: 4 }, { enemy: "Bramble", count: 2 }] });
  const row = f.db.playerRewardKills.identity.find(f.ctx.sender);
  expect(row.damage).toBe(4n);
  expect(row.health).toBe(2n);
  expect(row.armor).toBe(0n);
});

it("pays XP for the soul enemies a tier has woken, and nothing for the rest", () => {
  const f = soulReady({ kills: 25 });
  soulKills(f, [{ enemy: "soul:damage", count: 5 }, { enemy: "soul:health", count: 3 }]);
  const soul = f.db.playerSoulStats.identity.find(f.ctx.sender);
  expect(soul.damage).toBe(0);
  expect(f.db.playerSoulLevel.identity.find(f.ctx.sender).xp).toBe(5n);
  expect(soul.maxHp).toBe(0);
  expect(soul.kills).toBe(5n);
  expect(f.db.playerLifetime.identity.find(f.ctx.sender).enemyKills).toBe(5n);
});

it("shares one map population across Soul stats and limits each to the camps it actually has", () => {
  expect(mapEnemyPopulation(SOUL_MAP_ID)).toBe(SOUL_POPULATION);
  for (let tier = 1; tier <= SOUL_STAT_ORDER.length; tier++) {
    const f = soulReady({ kills: soulTierKillsNeeded(tier) });
    const spawns = soulSpawnsFor(f.ctx as never);
    expect(spawns.size).toBe(tier);
    expect([...spawns.values()].reduce((sum, count) => sum + count, 0)).toBe(SOUL_POPULATION);
  }
  const f = soulReady({ kills: 125 });
  // Tier 2 has 20 health and 25 damage spawns. Neither can spend the other's allowance.
  f.patch("player", { mapId: SOUL_MAP_ID });
  const enemies = [{ enemy: "soul:health", count: 200 }, { enemy: "soul:damage", count: 1 }];
  reportKills(f, { streamId: "soul-cap-test-0001", sequence: 1n, mapId: SOUL_MAP_ID, enemies });
  expect(f.db.playerSoulStats.identity.find(f.ctx.sender).kills).toBe(BigInt(defeatBudget(20).initial + 1));
  reportKills(f, { streamId: "soul-cap-test-0002", sequence: 1n, mapId: SOUL_MAP_ID, enemies });
  expect(f.db.playerSoulStats.identity.find(f.ctx.sender).kills).toBe(BigInt(defeatBudget(20).initial + 2));
});

it("pays a Reflect build's soul kills, whose enemies are built from its weapon damage alone", () => {
  // High health, armor and Riposte, next to no weapon damage: the client builds each soul enemy
  // from the weapon (soulEnemyStats), so Reflect kills them almost at once. The bound must size
  // them the same way, or with the combat bank spent it pays only a few of these 100.
  const run = (riposte: number, maxHp: number, armor: number, departed = false, simulatedMillis = 10_000) => {
    const f = soulReady({ kills: 25 });
    f.patch("playerProgress", { damage: 1, maxHp, armor });
    if (riposte) f.seed("playerPrestigePerk", { identity: f.ctx.sender, riposte });
    if (departed) {
      f.patch("player", { mapId: "town" });
      f.seed("playerMapDeparture", { identity: f.ctx.sender, mapId: SOUL_MAP_ID, leftAtMicros: f.ctx.timestamp.microsSinceUnixEpoch });
    } else f.patch("player", { mapId: SOUL_MAP_ID, x: SOUL_ARRIVAL.x, y: SOUL_ARRIVAL.y });
    fillDefeatBudget(f, SOUL_MAP_ID, "soul:damage");
    seedDefeatClock(f, "combat", 0);
    reportKills(f, { streamId: "soul-stream-000001", sequence: 1n, mapId: SOUL_MAP_ID, simulatedMillis, enemies: [{ enemy: "soul:damage", count: 100 }] });
    return Number(f.db.playerSoulStats.identity.find(f.ctx.sender)?.kills ?? 0n);
  };
  // Saved stats are Unrooted. Give the specialist 1,000,000 True HP and 100,000 True armor.
  expect(run(5, 1_000_000 ** 4, 100_000 ** 4, false, 25_000)).toBe(100);
  // With an empty combat bank, ten seconds buys one respawn of the whole map.
  expect(run(5, 1_000_000 ** 4, 100_000 ** 4)).toBe(SOUL_POPULATION);
  // Without Reflect the same weak weapon is still held to what it could kill.
  expect(run(0, 1_000_000 ** 4, 100_000 ** 4)).toBeLessThan(20);
  // One million *saved* HP is only ~32 True HP. A delayed report still uses the fight's stats.
  const smaller = run(5, 1_000_000, 100_000);
  expect(smaller).toBeLessThan(100);
  expect(smaller).toBeGreaterThan(0);
  expect(run(5, 1_000_000, 100_000, true)).toBe(smaller);
});

it("combines reports into one XP total", () => {
  const f = soulReady({ kills: 125 });
  soulKills(f, [{ enemy: "soul:health", count: 10 }]);
  expect(f.db.playerSoulLevel.identity.find(f.ctx.sender).xp).toBe(10n);
  soulKills(f, [{ enemy: "soul:health", count: 10 }], 2n);
  expect(f.db.playerSoulLevel.identity.find(f.ctx.sender).xp).toBe(20n);
});

it("pays nothing in a Soul Dimension that is closed to the player", () => {
  const f = soulReady({ open: false });
  soulKills(f, [{ enemy: "soul:damage", count: 5 }]);
  expect(f.db.playerSoulStats.identity.find(f.ctx.sender)).toBeFalsy();
  expect(f.db.playerLifetime.identity.find(f.ctx.sender)?.enemyKills ?? 0n).toBe(0n);
});

const portalSpot = (portal: { x: number; y: number; height: number }) => ({ x: portal.x, y: portal.y - portal.height * .32 });

it("refuses the way in to a player who has never prestiged", () => {
  const f = soulReady({ prestige: 0 });
  const at = portalSpot(TOWN_SOUL_PORTAL);
  f.patch("player", { mapId: "town", ...at });
  expect(() => f.run(server.changeMap, { mapId: SOUL_MAP_ID, ...at })).toThrow(/not open to you/);
});

it("goes in from the Town's bottom road, and back to the Town through the forest's portal", () => {
  const f = soulReady();
  const at = portalSpot(TOWN_SOUL_PORTAL);
  f.patch("player", { mapId: "town", ...at });
  f.run(server.changeMap, { mapId: SOUL_MAP_ID, ...at });
  expect(f.db.player.identity.find(f.ctx.sender)).toMatchObject({ mapId: SOUL_MAP_ID, x: SOUL_ARRIVAL.x, y: SOUL_ARRIVAL.y });
  const back = portalSpot(SOUL_TOWN_PORTAL);
  f.patch("player", back);
  f.run(server.changeMap, { mapId: "town", ...back });
  expect(f.db.player.identity.find(f.ctx.sender)).toMatchObject({ mapId: "town", x: TOWN_ARRIVAL.x, y: TOWN_ARRIVAL.y });
  // Home is not a way in, not even its pad.
  const pad = portalSpot(HOME_TRAVEL_PORTAL);
  f.patch("player", { mapId: "home_exterior", ...pad });
  expect(() => f.run(server.changeMap, { mapId: SOUL_MAP_ID, ...pad })).toThrow(/not connected/);
});

it("is where Fight goes back to in the main run, never in a challenge run, whose start is the forest", () => {
  const f = soulReady();
  const me = () => f.db.player.identity.find(f.ctx.sender);
  // Base from the Soul Dimension keeps the spot, and Fight goes back to it.
  f.patch("player", { mapId: SOUL_MAP_ID, ...SOUL_ARRIVAL });
  f.run(server.changeMap, { mapId: "town", ...SOUL_ARRIVAL });
  expect(me().mapId).toBe("town");
  f.run(server.changeMap, { mapId: "town", ...TOWN_ARRIVAL });
  expect(me()).toMatchObject({ mapId: SOUL_MAP_ID, x: SOUL_ARRIVAL.x, y: SOUL_ARRIVAL.y });
  f.run(server.changeMap, { mapId: "town", ...SOUL_ARRIVAL });
  for (const [start, end] of [[server.startAggroRun, server.abandonAggroRun], [server.startPrestigeChallenge, server.abandonPrestigeChallenge]]) {
    f.run(start);
    // In the Town in the challenge run (a parked run resumed there): Fight starts the run where a fresh one does.
    f.patch("player", { mapId: "town", ...TOWN_ARRIVAL });
    f.run(server.changeMap, { mapId: "town", ...TOWN_ARRIVAL });
    expect(me().mapId).toBe("tutorial_forest");
    expect(f.db.homeReturnLocation.identity.find(f.ctx.sender).mapId).toBe(SOUL_MAP_ID);
    // Back in the main run (in the Town, where it was left), Fight goes to the Soul Dimension again.
    f.run(end);
    expect(me().mapId).toBe("town");
    f.run(server.changeMap, { mapId: "town", ...TOWN_ARRIVAL });
    expect(me().mapId).toBe(SOUL_MAP_ID);
    f.run(server.changeMap, { mapId: "town", ...SOUL_ARRIVAL });
  }
});

it("shows every player's soul stats to profiles, through an anonymous view that needs no sender", () => {
  const f = soulReady({ kills: 25 });
  soulKills(f, [{ enemy: "soul:damage", count: 5 }]);
  const other = new Identity(2n);
  f.seed("playerSoulStats", { identity: other, damage: 0, maxHp: 12, armor: 3, regen: 0, attackSpeed: 0, critDamage: .2, kills: 13n });
  f.seed("playerSoulLevel", { identity: other, level: 3, xp: 2n });
  const rows = server.profileSoulStats({ db: f.db } as never) as any[];
  expect(rows).toHaveLength(2);
  expect(rows.find(row => row.identity.isEqual(f.ctx.sender))).toMatchObject({ damage: 0, kills: 5n });
  expect(rows.find(row => row.identity.isEqual(other))).toMatchObject({ maxHp: expect.closeTo(.21, 10), armor: expect.closeTo(.21, 10), critDamage: .2, kills: 13n });
  // The owner's own view is unchanged: one row, theirs.
  expect(server.mySoulStats(f.ctx)).toEqual([f.db.playerSoulStats.identity.find(f.ctx.sender)]);
});

describe("the Soul Level", () => {
  const levelOf = (f: any) => f.db.playerSoulLevel.identity.find(f.ctx.sender);
  const seedLevel = (f: any, level: number, xp = 0) => f.seed("playerSoulLevel", { identity: f.ctx.sender, level, xp: BigInt(xp) });

  it("gives 1 Soul XP a soul kill, and none for campaign kills", () => {
    const f = soulReady({ kills: 125 });
    f.patch("player", { mapId: "tutorial_forest" });
    fillDefeatBudget(f, "tutorial_forest", "Spitter");
    reportKills(f, { streamId: "forest-stream-00001", sequence: 1n, mapId: "tutorial_forest", enemies: [{ enemy: "Spitter", count: 4 }] });
    expect(levelOf(f)).toBeFalsy();
    soulKills(f, [{ enemy: "soul:damage", count: 5 }, { enemy: "soul:health", count: 3 }], 1n);
    expect(levelOf(f)).toMatchObject({ level: 1, xp: 8n });
  });

  it("gives no Soul XP for soul enemies the tier has not woken", () => {
    const f = soulReady({ kills: 25 });
    soulKills(f, [{ enemy: "soul:health", count: 5 }]);
    expect(levelOf(f)).toBeFalsy();
  });

  it("keeps rating rewards on the starting multiplier", () => {
    const run = (level: number) => {
      const f = soulReady({ kills: soulTierKillsNeeded(6) });
      if (level > 1) seedLevel(f, level);
      soulKills(f, SOUL_STAT_ORDER.map(stat => ({ enemy: `soul:${stat}`, count: 2 })));
      return f.db.playerSoulStats.identity.find(f.ctx.sender);
    };
    for (const level of [1, 2, 3, 5]) {
      const multiplier = soulRewardMultiplier(level);
      expect(multiplier).toBeCloseTo(1.1 ** (level - 1), 10);
      const expected = SOUL_STAT_ORDER.reduce((soul, stat) => addSoulKills(soul, stat, 2, multiplier), cleanSoulStats(null));
      const row = run(level);
      for (const key of ["damage", "maxHp", "armor", "regen", "attackSpeed", "critDamage"] as const) expect(row[key], `${key} at ${level}`).toBeCloseTo(expected[key], 9);
      expect(row.damage).toBe(0);
      expect(soulAttackSpeedBonus(row.attackSpeed)).toBeCloseTo(2 * multiplier * SOUL_STAT_DETAILS.attackSpeed.reward, 9);
      expect(row.kills).toBe(12n);
    }
  });

  it("applies all four bonuses together once per confirmed level", () => {
    const f = soulReady({ kills: 25 });
    seedLevel(f, 1, SOUL_LEVEL_BASE_XP - 10);
    soulKills(f, [{ enemy: "soul:damage", count: 30 }]);
    const stats = soulStatsFor(f.ctx, f.ctx.sender);
    for (const field of ["damage", "maxHp", "armor", "regen"] as const) expect(stats?.[field]).toBeCloseTo(.1, 12);
    expect(levelOf(f)).toMatchObject({ level: 2, xp: 20n });
    soulKills(f, [{ enemy: "soul:damage", count: 10 }], 2n);
    expect(soulStatsFor(f.ctx, f.ctx.sender)?.damage).toBeCloseTo(.1, 12);
    expect(levelOf(f)).toMatchObject({ level: 2, xp: 30n });
  });

  it("moves a level 50 save forward without treating old flat totals as multipliers", () => {
    const f = soulReady({ kills: 25 });
    seedLevel(f, 50, soulLevelXpNeeded(50) - 2);
    f.seed("playerSoulStats", { identity: f.ctx.sender, damage: 987, kills: 54n });
    soulKills(f, [{ enemy: "soul:damage", count: 3 }]);
    expect(levelOf(f)).toMatchObject({ level: 51, xp: 1n });
    expect(f.db.playerSoulStats.identity.find(f.ctx.sender).damage).toBe(987);
    expect(soulStatsFor(f.ctx, f.ctx.sender)?.damage).toBeCloseTo(1.1 ** 50 - 1, 9);
  });

  it("reads and writes its row at most once a soul report, and never on a campaign report", () => {
    const count = (f: any, run: () => void) => {
      const table = f.db.playerSoulLevel;
      const find = vi.spyOn(table.identity, "find"), update = vi.spyOn(table.identity, "update"), insert = vi.spyOn(table, "insert");
      run();
      const calls = { reads: find.mock.calls.length, writes: update.mock.calls.length + insert.mock.calls.length };
      find.mockRestore(); update.mockRestore(); insert.mockRestore();
      return calls;
    };
    const soul = soulReady({ kills: 125 });
    expect(count(soul, () => soulKills(soul, [{ enemy: "soul:damage", count: 5 }, { enemy: "soul:health", count: 5 }]))).toEqual({ reads: 1, writes: 1 });
    expect(count(soul, () => soulKills(soul, [{ enemy: "soul:damage", count: 5 }], 2n))).toEqual({ reads: 1, writes: 1 });
    const forest = soulReady({ kills: 125 });
    forest.patch("player", { mapId: "tutorial_forest" });
    fillDefeatBudget(forest, "tutorial_forest", "Spitter");
    expect(count(forest, () => reportKills(forest, { streamId: "forest-stream-00001", sequence: 1n, mapId: "tutorial_forest", enemies: [{ enemy: "Spitter", count: 4 }] })))
      .toEqual({ reads: 0, writes: 0 });
  });

  it("is kept through a prestige, like the soul stats", () => {
    const f = soulReady();
    seedLevel(f, 4, 123);
    f.patch("playerProgress", { bossRewardClaims: (2 ** CAMPAIGN_MAPS.length) - 1 });
    f.seed("proceduralProgress", { identity: f.ctx.sender, completed: 4 });
    f.run(server.prestigeAccount, {});
    expect(f.db.playerPrestige.identity.find(f.ctx.sender).level).toBe(2);
    expect(levelOf(f)).toMatchObject({ level: 4, xp: 123n });
  });

  it("goes with the rest of the soul on Reset Save and on erasure", () => {
    const f = soulReady();
    seedLevel(f, 3, 5);
    f.run(server.resetPlayerProgress, {});
    expect(levelOf(f)).toBeFalsy();
    const g = soulReady();
    seedLevel(g, 3, 5);
    g.run((ctx: any) => removeSoulDimensionRows(ctx, ctx.sender), {});
    expect(levelOf(g)).toBeFalsy();
    expect(ERASURE_TARGETS.some(entry => entry.table === "playerSoulLevel")).toBe(true);
  });

  it("adds a guest's Soul XP onto the account it links to", () => {
    const f = soulReady();
    const guest = identity("7");
    seedLevel(f, 2, 100);
    f.seed("playerSoulLevel", { identity: guest, level: 1, xp: 250n });
    f.run((ctx: any) => mergeSoulDimensionRows(ctx, guest, ctx.sender), {});
    // 300 + 100 + 250 Soul XP: level 2 with 350 toward level 3.
    expect(levelOf(f)).toMatchObject({ level: 2, xp: 350n });
    expect(f.db.playerSoulLevel.identity.find(guest)).toBeFalsy();
    const fresh = soulReady();
    fresh.seed("playerSoulLevel", { identity: guest, level: 3, xp: 7n });
    fresh.run((ctx: any) => mergeSoulDimensionRows(ctx, guest, ctx.sender), {});
    expect(levelOf(fresh)).toMatchObject({ level: 3, xp: 7n });
  });
});
