import { campaignLanding } from "../../shared/map-gateways";
import { CAMPAIGN_UNLOCK_FIELDS } from "../../shared/equipment-access";
import { MAP_IDS } from "../../shared/rules";
import { describe, expect, it, vi } from "vitest";
import { Identity } from "spacetimedb";
import { crystalFixture, server, identity } from "../../tests/helpers/crystal-hollows-fixture";
import { generateMap } from "../../shared/procedural-maps";
import { progressOf } from "../../tests/helpers/progress";
vi.mock("spacetimedb/server", () => import("../../tests/helpers/spacetime-module"));

function grant(f: ReturnType<typeof crystalFixture>, enabled = true) {
  const player = f.ctx.sender;
  f.ctx.sender = Identity.fromString("c200383520521c925f3cf6deafb20cd6a7d6168d1c31cb3c0ddb731c197a2d79");
  f.run(server.devSetEndlessTravelAccess, { identity: player, enabled });
  f.ctx.sender = player;
}

describe("developer Endless travel", () => {
  it("denies regular players and self-granted access, and supports revocation", () => {
    const f = crystalFixture();
    expect(() => f.run(server.devTeleportEndless, { number: 40 })).toThrow(/access required/);
    expect(() => f.run(server.devSetEndlessTravelAccess, { identity: f.ctx.sender, enabled: true })).toThrow(/access required/);
    grant(f);
    grant(f, false);
    expect(() => f.run(server.devTeleportEndless, { number: 40 })).toThrow(/access required/);
  });
  it("jumps to 40, resets movement, persists arrival, and leaves stats/unlocks unchanged", () => {
    const f = crystalFixture();
    grant(f);
    const before = progressOf(f, f.ctx.sender);
    f.patch("player", { moving: true, dx: 1, vx: 180, motionEpoch: 3 });
    f.run(server.devTeleportEndless, { number: 40 });
    const arrival = { mapId: "endless_40", ...generateMap("endless_40").arrival };
    expect(f.db.player.identity.find(f.ctx.sender)).toMatchObject({ ...arrival, moving: false, vx: 0, dx: 0, motionEpoch: 4 });
    expect(f.db.playerLastLocation.identity.find(f.ctx.sender)).toMatchObject(arrival);
    expect(progressOf(f, f.ctx.sender)).toEqual(before);
    expect(f.db.proceduralProgress.identity.find(f.ctx.sender)).toBeNull();
    f.run(server.changeMap, { mapId: "town", x: arrival.x, y: arrival.y });
    f.run(server.changeMap, { mapId: "town", x: 0, y: 0 });
    expect(f.db.player.identity.find(f.ctx.sender)).toMatchObject(arrival);
  });
  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("rejects invalid number %s", number => {
    const f = crystalFixture();
    grant(f);
    expect(() => f.run(server.devTeleportEndless, { number })).toThrow(/whole map number/);
  });
  it("requires a live controlling player and scopes the capability view to its caller", () => {
    const f = crystalFixture();
    grant(f);
    expect(server.myEndlessTravelAccess(f.ctx as never)).toEqual({ identity: f.ctx.sender });
    f.patch("player", { hp: 0 });
    expect(() => f.run(server.devTeleportEndless, { number: 40 })).toThrow(/Respawn/);
    f.ctx.sender = identity("2");
    expect(server.myEndlessTravelAccess(f.ctx as never)).toBeUndefined();
    expect(() => f.run(server.devTeleportEndless, { number: 40 })).toThrow();
  });
});

describe("returning to Endless after the campaign grows", () => {
  const location = { mapId: "endless_12", x: 600, y: 900, facing: 1 };
  function returningPlayer() {
    const f = crystalFixture(), identity = f.ctx.sender;
    f.patch("playerProgress", { ...Object.fromEntries(CAMPAIGN_UNLOCK_FIELDS.map(field => [field, true])), bossRewardClaims: 2 ** 20 - 1 });
    f.patch("player", location);
    f.seed("playerLastLocation", { identity, ...location });
    f.seed("proceduralProgress", { identity, completed: 12 });
    f.seed("playerPrestige", { identity, level: 1, perkPoints: 1, peakPower: 0, prestigedAt: f.ctx.timestamp });
    return f;
  }

  it.each(["login", "resume", "town", "reflect", "aggro"])("returns to Map 21 on %s and keeps cleared stages", path => {
    const f = returningPlayer(), identity = f.ctx.sender;
    if (path === "town") {
      f.patch("player", { mapId: "town" });
      f.seed("homeReturnLocation", { identity, ...location });
      f.run(server.changeMap, { mapId: "town", x: 0, y: 0 });
    } else if (path === "reflect" || path === "aggro") {
      f.run(path === "reflect" ? server.startPrestigeChallenge : server.startAggroRun);
      f.run(path === "reflect" ? server.abandonPrestigeChallenge : server.abandonAggroRun);
    } else {
      if (path === "login") f.db.player.identity.delete(identity);
      f.run(server.enterWorld, { tabId: "testtabid" });
    }
    expect(f.db.player.identity.find(identity)).toMatchObject({ mapId: "pyramid_valley", ...campaignLanding("pyramid_valley"), facing: 0 });
    expect(f.db.proceduralProgress.identity.find(identity).completed).toBe(12);
    expect(progressOf(f, identity).bossRewardClaims).toBe(2 ** 20 - 1);
  });

  it("retains a valid location after the new final boss is cleared", () => {
    const f = returningPlayer();
    f.patch("playerProgress", { bossRewardClaims: 2 ** MAP_IDS.length - 1 });
    f.db.player.identity.delete(f.ctx.sender);
    f.run(server.enterWorld, { tabId: "testtabid" });
    expect(f.db.player.identity.find(f.ctx.sender)).toMatchObject(location);
  });
});
