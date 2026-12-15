import { describe, expect, it } from "vitest";
import {
  OFFLINE_APPROACH_SECONDS,
  OFFLINE_WINDOW_SECONDS,
  offlineEnemyRoster,
  offlineFarmableMaps,
  resolveOfflineFarming,
  simulateOfflineFarming,
} from "./offline-progress";
import { defaultBalanceSettings, resolveMapBalance } from "./map-balance";
import { referenceBuildForMap } from "./progression";
import { MAP_IDS } from "./rules";

function referenceStats(tier: number) {
  const build = referenceBuildForMap(tier);
  return {
    damage: build.damage,
    maxHp: build.maxHp,
    armor: build.armor,
    regen: build.regen,
    attackRate: build.attackInterval,
  };
}

describe("offline enemy roster", () => {
  it("counts every authored camp spawn on a campaign map", () => {
    const roster = offlineEnemyRoster("beginner_desert");
    expect(roster.length).toBeGreaterThan(1);
    expect(roster.reduce((sum, entry) => sum + entry.population, 0)).toBe(32);
    for (const entry of roster) {
      expect(entry.hp).toBeGreaterThan(0);
      expect(entry.damage).toBeGreaterThan(0);
      expect(entry.attacksPerSecond).toBeGreaterThan(0);
    }
  });

  it("collapses a generated map to its reward lanes", () => {
    const roster = offlineEnemyRoster("endless_5");
    expect(roster.length).toBeGreaterThan(1);
    expect(new Set(roster.map((entry) => entry.enemy)).size).toBe(roster.length);
    expect(roster.every((entry) => entry.hp > 0 && entry.reward.amount > 0)).toBe(true);
  });

  it("never offers a boss as offline prey", () => {
    expect(offlineEnemyRoster("tutorial_forest").some((entry) => entry.enemy === "boss")).toBe(false);
  });
});

describe("offline survivability", () => {
  // The reference build must hold its own map.
  it.each(MAP_IDS.slice(1).map((mapId, tier) => [mapId, tier] as const))(
    "lets the reference build for %s farm it for the full window",
    (mapId, tier) => {
      const outcome = simulateOfflineFarming(mapId, referenceStats(tier), OFFLINE_WINDOW_SECONDS);
      expect(outcome.survivable).toBe(true);
      expect(outcome.kills).toBeGreaterThan(0);
    },
  );

  it("reports how long the map would have taken to kill them", () => {
    const outcome = simulateOfflineFarming("ion_citadel", referenceStats(0), OFFLINE_WINDOW_SECONDS);
    expect(outcome.survivable).toBe(false);
    expect(outcome.kills).toBe(0);
    expect(outcome.rewards).toEqual([]);
    expect(outcome.secondsToDie).toBeGreaterThan(0);
    expect(outcome.secondsToDie).toBeLessThan(OFFLINE_WINDOW_SECONDS);
  });

  it("treats regeneration that outpaces the camp as indefinite", () => {
    const stats = { ...referenceStats(0), regen: Number.MAX_SAFE_INTEGER };
    expect(simulateOfflineFarming("beginner_desert", stats, OFFLINE_WINDOW_SECONDS).secondsToDie).toBe(Infinity);
  });
});

describe("offline throughput", () => {
  it("earns nothing without damage, and nothing for a zero-length window", () => {
    const stats = referenceStats(3);
    expect(simulateOfflineFarming("infernal_depths", { ...stats, damage: 0 }, OFFLINE_WINDOW_SECONDS).kills).toBe(0);
    expect(simulateOfflineFarming("infernal_depths", stats, 0).kills).toBe(0);
  });

  it("splits kills across lanes in proportion to how many of each the map holds", () => {
    const outcome = simulateOfflineFarming("beginner_desert", referenceStats(0), OFFLINE_WINDOW_SECONDS);
    const roster = offlineEnemyRoster("beginner_desert");
    const population = roster.reduce((sum, entry) => sum + entry.population, 0);
    expect(outcome.rewards.reduce((sum, reward) => sum + reward.count, 0)).toBe(outcome.kills);
    const busiest = roster.reduce((best, entry) => entry.population > best.population ? entry : best);
    const share = outcome.rewards
      .filter((reward) => reward.type === busiest.reward.type)
      .reduce((sum, reward) => sum + reward.count, 0);
    expect(share).toBeGreaterThanOrEqual(outcome.kills * busiest.population / population - roster.length);
  });

  it("counts crits, as power does: a crit build kills as fast away as its average hit says (ChunkyChunkster)", () => {
    // A weak hitter that cannot die, so the fights, not the walk, set the pace.
    const stats = { ...referenceStats(3), damage: referenceStats(3).damage / 1000, regen: Number.MAX_SAFE_INTEGER };
    const plain = simulateOfflineFarming("infernal_depths", stats, OFFLINE_WINDOW_SECONDS);
    const crit = simulateOfflineFarming("infernal_depths", { ...stats, critChance: .5, critMultiplier: 21 }, OFFLINE_WINDOW_SECONDS);
    // Half the hits at 21x: an average hit of 11x, so fights take a far smaller share of each kill.
    expect(crit.kills).toBeGreaterThan(plain.kills * 2);
  });

  it("is capped by the walk between camps once damage stops mattering", () => {
    const stats = { ...referenceStats(0), damage: 1e30 };
    const outcome = simulateOfflineFarming("beginner_desert", stats, OFFLINE_WINDOW_SECONDS);
    expect(outcome.killsPerSecond).toBeCloseTo(1 / OFFLINE_APPROACH_SECONDS, 6);
  });

  it("is capped again by how fast the map can put its enemies back", () => {
    // A map slow enough to refill that respawn, not the player, is the bound.
    const stats = { ...referenceStats(0), damage: 1e30 };
    const population = offlineEnemyRoster("beginner_desert").reduce((sum, entry) => sum + entry.population, 0);
    const outcome = simulateOfflineFarming("beginner_desert", stats, OFFLINE_WINDOW_SECONDS, { respawnSeconds: 600 });
    expect(outcome.killsPerSecond).toBeCloseTo(population / 600, 6);
    expect(outcome.kills).toBe(Math.floor(population / 600 * OFFLINE_WINDOW_SECONDS));
  });

  it("scales with the window, not with how long the player was actually away", () => {
    const stats = referenceStats(4);
    const half = simulateOfflineFarming("water_reach", stats, OFFLINE_WINDOW_SECONDS / 2);
    const full = simulateOfflineFarming("water_reach", stats, OFFLINE_WINDOW_SECONDS);
    expect(full.kills).toBeGreaterThan(half.kills);
    expect(full.kills).toBeLessThanOrEqual(half.kills * 2 + 1);
  });
});

describe("choosing the offline map", () => {
  it("lists only earned ground, hardest first", () => {
    const maps = offlineFarmableMaps({ desertUnlocked: true, snowlandsUnlocked: true }, { completed: 0, unlocked: false });
    expect(maps.highestEndless).toBe(0);
    expect(maps.campaign).toEqual(["intermediate_snowlands", "beginner_desert", "tutorial_forest"]);
  });

  it("puts generated maps above the campaign once they are open", () => {
    const access = Object.fromEntries(MAP_IDS.slice(1).map((_, index) => [
      ["desertUnlocked", "snowlandsUnlocked", "lavaUnlocked", "infernalUnlocked", "waterUnlocked", "samuraiUnlocked",
        "cloudspireUnlocked", "moonfenUnlocked", "crystalHollowsUnlocked", "clockworkRuinsUnlocked",
        "duskfallOrchardUnlocked", "neonBastionUnlocked", "verdantCatacombsUnlocked", "ionCitadelUnlocked"][index],
      true,
    ]));
    const maps = offlineFarmableMaps(access, { completed: 2, unlocked: true });
    expect(maps.highestEndless).toBe(3);
    expect(maps.campaign.at(-1)).toBe("tutorial_forest");
  });

  it("keeps all unlocked campaign fallbacks under a bounded Endless range", () => {
    const access = {
      ...Object.fromEntries([
        "desertUnlocked", "snowlandsUnlocked", "lavaUnlocked", "infernalUnlocked", "waterUnlocked", "samuraiUnlocked",
        "cloudspireUnlocked", "moonfenUnlocked", "crystalHollowsUnlocked", "clockworkRuinsUnlocked",
        "duskfallOrchardUnlocked", "neonBastionUnlocked", "verdantCatacombsUnlocked", "ionCitadelUnlocked",
      ].map(flag => [flag, true])),
      bossRewardClaims: (2 ** MAP_IDS.length) - 1,
    };
    const maps = offlineFarmableMaps(access, { completed: 400, unlocked: true });
    expect(maps.highestEndless).toBe(401);
    expect(maps.campaign).toEqual([...MAP_IDS].reverse());
    // The campaign floor is always reachable, so nobody is left with nothing.
    expect(maps.campaign.at(-1)).toBe(MAP_IDS[0]);
  });

  it("falls back down the ladder until it finds ground the player can hold", () => {
    const ladder = [...MAP_IDS].reverse(), stats = referenceStats(0);
    const holds = ladder.find(mapId => simulateOfflineFarming(mapId, stats, OFFLINE_WINDOW_SECONDS).survivable);
    const outcome = resolveOfflineFarming(ladder, stats, OFFLINE_WINDOW_SECONDS);
    expect(holds).not.toBe(ladder[0]);
    expect(outcome?.mapId).toBe(holds);
    expect(outcome?.survivable).toBe(true);
  });

  it("reports the hardest map it tried when the player survives nowhere", () => {
    const weakling = { damage: 1, maxHp: 1, armor: 0, regen: 0, attackRate: 1 };
    const outcome = resolveOfflineFarming(["ion_citadel", "moonfen"], weakling, OFFLINE_WINDOW_SECONDS);
    expect(outcome?.mapId).toBe("ion_citadel");
    expect(outcome?.survivable).toBe(false);
    expect(outcome?.kills).toBe(0);
  });
});

describe("Endless offline fallback", () => {
  const settings = defaultBalanceSettings();
  const stats = { maxHp: 2e39, damage: 2e39, armor: 1e37, regen: 2e35, attackRate: .2 };
  const balanceFor = (id: string) => resolveMapBalance(id, settings, 80);
  const ladder = offlineFarmableMaps({}, { completed: 100, unlocked: true });

  it("recovers the old stage after ten new campaign steps", () => {
    const farm = resolveOfflineFarming(ladder, stats, OFFLINE_WINDOW_SECONDS, { balanceFor });
    expect(farm).toMatchObject({ mapId: "endless_90", kills: 6693 });
    expect(farm?.rewards).toEqual(simulateOfflineFarming("endless_90", stats, OFFLINE_WINDOW_SECONDS,
      { balance: balanceFor("endless_90") }).rewards);
    const locked = offlineFarmableMaps({}, { completed: 100, unlocked: false });
    expect(resolveOfflineFarming(locked, stats, 3600, { balanceFor, lastFarmStage: 115 })?.mapId).toBe(MAP_IDS[0]);
  });

  it("agrees with an exhaustive search even across old pins, changed gear and stale farm hints", () => {
    const all = [...Array.from({ length: 101 }, (_, i) => "endless_" + (101 - i)), ...ladder.campaign];
    for (const pinned of [0, 1, 89, 90, 91, 97, 101]) {
      const pinnedMapId = "endless_" + pinned;
      const resolve = (id: string) => id !== pinnedMapId ? balanceFor(id)
        : { ...balanceFor(pinned <= 90 ? "endless_120" : "endless_12"), mapId: id };
      for (const seconds of [60, 28800]) {
        const options = { balanceFor: resolve, pinnedMapId, lastFarmStage: pinned + 25 };
        expect(resolveOfflineFarming(ladder, stats, seconds, options)).toEqual(resolveOfflineFarming(all, stats, seconds, options));
      }
    }
  });

  it("needs logarithmic work even for a very deep clear record and never repeats a balance lookup", () => {
    const visits: string[] = [];
    const farm = resolveOfflineFarming(offlineFarmableMaps({}, { completed: 100000, unlocked: true }), stats, 28800, {
      balanceFor: id => { visits.push(id); return balanceFor(id); },
    });
    expect(farm?.mapId).toBe("endless_90");
    expect(new Set(visits).size).toBe(visits.length);
    expect(visits.length).toBeLessThan(38);
  });
});
