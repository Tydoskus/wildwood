import { expect, it } from "vitest";
import { createRegularEnemyLootQueue } from "../../src/coop/services/regular-enemy-loot-queue";
import { enemyDefeatDefinition } from "../../shared/enemy-defeats";
import { questDay } from "../../shared/weekly-quests";
import { memoryStorage } from "./harness/boot-ops";
import { scenarioWorld } from "./harness/server";

it("pays quests, Endless stats and Soul XP after restoring an old tab, without paying a retry twice", async () => {
  const world = scenarioWorld();
  const player = world.join("Ann");
  const { identity, hex } = player;
  const streamId = "restored-stream-0001";
  player.patch("playerProgress", { damage: 1e14 });
  world.setup(({ db, timestamp }) => {
    db.regularEnemyStream.insert({ identity, key: hex + ":" + streamId, sequence: 4000n, updatedAtMicros: timestamp.microsSinceUnixEpoch });
    db.playerPrestige.insert({ identity, level: 1, perkPoints: 0, peakPower: 0, prestigedAt: timestamp });
    db.playerRewardKills.insert({ identity, damage: 25n, health: 25n, armor: 25n, regen: 25n, speed: 0n });
    const quest = { mapId: "tutorial_forest", enemy: "Spitter", target: 50, progress: 0 };
    db.playerDailyQuest.insert({ identity, day: questDay(timestamp.microsSinceUnixEpoch), bonus: 1,
      guildPoints: 0, guildName: "", questsJson: JSON.stringify([quest]) });
  });
  const storage = memoryStorage();
  storage.setItem("wildstat-enemy-defeats-v2:" + hex + ":tab", JSON.stringify({
    streamId, nextSequence: 8, batches: [{ mapId: "tutorial_forest", sequence: 7, sealed: true,
      enemies: [{ enemy: "Spitter", count: 4 }], count: 4, simulatedMillis: 20_000 }],
  }));
  let loseReply = true;
  const restore = () => createRegularEnemyLootQueue({
    identity: () => hex, tabId: () => "tab", storage,
    send: async ({ autoFarm, ...batch }) => {
      player.call(autoFarm ? "reportAutoFarmEnemyDefeats" : "reportEnemyDefeats", batch);
      if (batch.mapId === "endless_1" && loseReply) { loseReply = false; return false; }
      return true;
    },
  });
  const queue = restore();
  player.patch("player", { mapId: "tutorial_forest" });
  queue.record("tutorial_forest", "Spitter");
  expect(await queue.flush()).toBe(true);
  expect(JSON.parse(player.row("playerDailyQuest").questsJson)[0].progress).toBe(1);

  player.patch("player", { mapId: "endless_1" });
  const stat = enemyDefeatDefinition("endless_1", "site:0")!.reward.type;
  const before = player.row("playerRewardKills")[stat];
  queue.record("endless_1", "site:0", true);
  expect(await queue.flush()).toBe(false);
  expect(player.row("playerRewardKills")[stat]).toBe(before + 1n);

  const reload = restore();
  player.patch("player", { mapId: "soul_dimension" });
  reload.record("soul_dimension", "soul:damage", true);
  expect(await reload.flush()).toBe(true);
  expect(player.row("playerRewardKills")[stat]).toBe(before + 1n);
  expect(player.row("playerSoulLevel").xp).toBe(1n);
  expect(player.row("playerLifetime").enemyKills).toBe(3n);
  expect(player.row("defeatSessionRestriction")).toBeFalsy();
});
