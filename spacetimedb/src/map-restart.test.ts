import { expect, it, vi } from "vitest";
import { Identity, Timestamp } from "spacetimedb";
import { crystalFixture, identity, server } from "../../tests/helpers/crystal-hollows-fixture";
import { progressOf } from "../../tests/helpers/progress";
import { reportEnemy, reportKills } from "../../tests/helpers/enemy-defeat";
import { campaignClaimsThrough } from "../../shared/campaign-registry";
import { highestCampaignMap } from "../../shared/equipment-access";
import { parseReleaseWindow } from "../../shared/release-window";
import { PLAYER_SPAWN, TUTORIAL_FOREST_MAP_ID } from "../../shared/rules";
import { DATABASE_OWNER_IDENTITY_HEX } from "./session-guards";
vi.mock("spacetimedb/server", () => import("../../tests/helpers/spacetime-module"));

function setup() {
  const f = crystalFixture();
  const player = f.ctx.sender, owner = new Identity(DATABASE_OWNER_IDENTITY_HEX);
  const row = (name: string, who = player) => f.db[name].identity.find(who);
  const notice = () => parseReleaseWindow(f.db.releaseNotice.id.find(0)?.releaseJson)!;
  const schedule = () => {
    f.ctx.sender = owner;
    try { f.run(server.scheduleMapRestart, { seconds: 60, version: "0.927" }); }
    finally { f.ctx.sender = player; }
  };
  const advance = (elapsedMs: number) => {
    f.ctx.timestamp = new Timestamp(BigInt(notice().startsAt + elapsedMs) * 1000n);
    const task = [...f.db.mapRestartSchedule.iter()][0];
    f.db.mapRestartSchedule.scheduledId.delete(task.scheduledId);
    f.run(server.advanceMapRestart, { schedule: task });
  };
  f.seed("powerResetRun", { id: 1, planned: 1, applied: 1, complete: true, startedAt: f.ctx.timestamp });
  return { ...f, player, owner, row, schedule, advance, notice };
}

it("moves live and sleeping characters and every saved run to Map 1 before resuming play", () => {
  const f = setup(), who = { identity: f.player };
  const old = { mapId: "endless_62", x: 2020, y: 1300, facing: 2 };
  const forest = { mapId: TUTORIAL_FOREST_MAP_ID, ...PLAYER_SPAWN };
  const stats = { damage: 2e22, maxHp: 500, armor: 9000, regen: 400, attackRate: .4, projectileCount: 5,
    desertUnlocked: true, bossRewardClaims: campaignClaimsThrough(25), equippedRightHand: "starter_bow" };
  f.patch("playerProgress", stats);
  f.patch("player", old);
  f.seed("playerPrestige", { ...who, level: 3, perkPoints: 1, peakPower: 555, prestigedAt: f.ctx.timestamp });
  f.seed("playerPrestigePerk", { ...who, riposte: 2 });
  f.seed("powerResetBackup", { ...who, pending: 0, beforeJson: "original", savedAt: f.ctx.timestamp });
  f.seed("playerPrestigeGate", who);
  f.seed("playerPrestigeChallenge", { ...who, completed: 3, active: false });
  f.seed("playerAutoFarmPuppet", { ...who, ...old });
  const offline = identity("b");
  f.progress(offline, stats);
  for (const id of [offline, f.player]) {
    f.seed("playerLastLocation", { identity: id, ...old });
    f.seed("homeReturnLocation", { identity: id, ...old });
    f.seed("playerMapDeparture", { identity: id, mapId: old.mapId, leftAtMicros: 0n });
    f.seed("proceduralProgress", { identity: id, completed: 68 });
  }
  const runs = ["prestigeChallengeBackup", "prestigeChallengeRun", "aggroChallengeRun"];
  for (const name of runs) f.seed(name, { identity: offline, ...old, completedEndless: 22, progressJson: JSON.stringify(stats) });
  f.schedule();
  f.advance(0);
  expect(f.notice().phase).toBe("draining");
  f.run(server.acknowledgeRelease, { id: f.notice().id });
  f.advance(1000);
  expect(f.notice().phase).toBe("updating");
  expect(() => reportEnemy(f, "boss")).toThrow();
  f.advance(1200); f.advance(1400);
  expect(f.notice().phase).toBe("complete");
  expect(f.row("player")).toMatchObject(forest);
  expect(f.row("playerMapMarker")).toMatchObject(forest);
  expect(f.row("powerResetBackup").beforeJson).toBe("original");
  expect(JSON.parse(f.row("mapRestartBackup").beforeJson).routes.endless.completed).toBe(68);
  expect(f.row("playerPrestigeChallenge").completed).toBe(3);
  expect(f.row("playerPrestige")).toMatchObject({ level: 0, perkPoints: 0 });
  for (const id of [offline, f.player]) {
    expect(f.row("playerLastLocation", id)).toMatchObject(forest);
    for (const name of ["playerPrestigePerk", "homeReturnLocation", "playerMapDeparture", "playerPrestigeGate",
      "playerAutoFarmPuppet", "proceduralProgress"]) expect(f.row(name, id)).toBeNull();
    const next = progressOf(f, id);
    expect(next).toMatchObject({ damage: 3, armor: 0, maxHp: 100, projectileCount: 1, bossRewardClaims: 0, equippedRightHand: "starter_bow" });
    expect(highestCampaignMap(next)).toBe(0);
  }
  for (const name of runs) {
    const saved = f.row(name, offline);
    expect(saved).toMatchObject({ ...forest, completedEndless: 0 });
    expect(JSON.parse(saved.progressJson)).toMatchObject({ damage: 3, bossRewardClaims: 0, desertUnlocked: false });
  }
  const late = { streamId: "old-endless-batch-123", sequence: 1n, mapId: old.mapId, enemies: [{ enemy: "site:0", count: 10 }] };
  expect(() => reportKills(f, late, server.reportAutoFarmEnemyDefeats)).toThrow(/another map/);
  expect(progressOf(f).damage).toBe(3);
  reportEnemy(f, "boss");
  expect(highestCampaignMap(progressOf(f))).toBe(1);
  expect(() => f.schedule()).toThrow(/already complete/);
});

it("gives sleeping clients time to save and never applies a cancelled timer or a forged schedule", () => {
  const f = setup();
  expect(() => f.run(server.scheduleMapRestart, { seconds: 60, version: "0.927" })).toThrow(/owner/);
  f.schedule();
  const schedule = [...f.db.mapRestartSchedule.iter()][0];
  expect(() => server.advanceMapRestart({ ...f.ctx, databaseIdentity: identity("a") } as never, { schedule })).toThrow(/Scheduler/);
  f.advance(0); f.advance(1000);
  expect(f.notice().phase).toBe("draining");
  f.ctx.sender = f.owner;
  f.run(server.setReleaseWindow, { ...f.notice(), phase: "cancelled" });
  f.advance(13000);
  expect(f.db.powerResetRun.id.find(2)).toBeNull();
  expect(progressOf(f, f.player).damage).toBe(1000);
});

it("waits a bounded time for missing acknowledgements and cancels before writes if a duel is active", () => {
  const f = setup();
  f.schedule(); f.advance(0); f.advance(12_000);
  expect(f.notice().phase).toBe("updating");
  const busy = setup();
  busy.seed("duel", { id: 1n, status: "active", challenger: busy.player, opponent: identity("b") });
  busy.schedule(); busy.advance(0); busy.advance(12_000);
  expect(busy.notice().phase).toBe("cancelled");
  expect(busy.db.powerResetRun.id.find(2)).toBeNull();
});
