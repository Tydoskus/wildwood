import { describe, expect, it } from "vitest";
import { CAMPAIGN_MAPS } from "../../shared/campaign-registry";
import { campaignPopulation } from "../../shared/campaign-combat";
import { cardForBoss, cardDefinition } from "../../shared/cards";
import { offlineEnemyRoster } from "../../shared/offline-progress";
import { proceduralMapId } from "../../shared/procedural-maps";
import { BOSS_REWARD_CLAIM_BITS, MAP_DISPLAY_NAMES } from "../../shared/rules";
import { createSpawnSites } from "../game/world";
import { BOSSES, BOSS_KINDS } from "../game/runtime/boss/boss-registry";
import { BOSS_LOOKS } from "../game/runtime/boss/boss-looks";
import { balanceMapIds, createMapDefinitions } from "./map-model";

describe("campaign parity", () => {
  it("uses every map in play order and puts Endless immediately after it", () => {
    const maps = createMapDefinitions(1);
    const ids = [...CAMPAIGN_MAPS.map(map => map.id), proceduralMapId(1)];
    expect(balanceMapIds(1)).toEqual(ids);
    expect(maps.map(map => map.id)).toEqual(ids);
    expect(Object.keys(BOSSES).sort()).toEqual(CAMPAIGN_MAPS.map(map => map.bossKind).sort());
    for (const [index, map] of CAMPAIGN_MAPS.entries()) {
      const kind = BOSS_KINDS[index];
      const lab = maps[index];
      expect(kind).toBe(map.bossKind);
      expect(BOSSES[kind]).toMatchObject({ mapId: map.id, kind, name: map.bossName });
      expect(BOSS_LOOKS[kind].status.name).toBe(map.bossName);
      expect(cardForBoss(map.id)).toMatchObject({ enemy: map.bossName, tier: index + 1 });
      expect(BOSS_REWARD_CLAIM_BITS[kind]).toBe(2 ** map.claimIndex);
      expect(lab.name).toBe(MAP_DISPLAY_NAMES[map.id]);
      expect(lab.boss).toMatchObject({ kind, name: map.bossName, rewards: [] });
      expect(lab.boss?.hp).toBe(lab.balance?.boss?.hp);
      expect(lab.boss?.hp).toBeGreaterThan(0);
      const sites = createSpawnSites(lab.boss!, BOSSES[kind].mapId);
      const counts = new Map<string, number>();
      for (const site of sites) counts.set(site.type, (counts.get(site.type) ?? 0) + 1);
      expect(counts.size, map.id).toBeGreaterThan(0);
      expect(counts, map.id).toEqual(campaignPopulation(map.id));
      expect(new Map(offlineEnemyRoster(map.id).map(row => [row.enemy, row.population])), map.id).toEqual(counts);
    }
    expect(maps.at(-1)?.boss?.hp).toBeGreaterThan(0);
  });

  it("resolves the original save keys after a boss gets new art", () => {
    expect(cardDefinition("desert_spider_card")?.enemy).toBe("Desert Scorpion");
    expect(cardDefinition("tidewyrm_card")?.enemy).toBe("Carapace Angler");
  });
});
