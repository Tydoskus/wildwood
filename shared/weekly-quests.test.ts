import { describe, expect, it } from "vitest";
import { WEEKLY_QUEST_COUNT, activeQuestIndices, applyQuestKills, questKillStat, weeklyQuestCandidates, weeklyQuestsFor, guildQuestBonus, soloQuestBonus, parseWeeklyQuests, questDay, questWeek, questWeekEndsAtMs } from "./weekly-quests";
import { ENEMY_TYPES } from "./enemy-definitions";
import { enemyDefeatDefinition } from "./enemy-defeats";
import { CAMPAIGN_UNLOCK_FIELDS } from "./equipment-access";
import { MAP_IDS } from "./rules";

describe("weekly quests", () => {
  const id = "c200aa";
  it("preserves the definition order used for seeded quest draws across the campaign", () => {
    const progress = { ...Object.fromEntries(CAMPAIGN_UNLOCK_FIELDS.map(field => [field, true])), bossRewardClaims: 2 ** MAP_IDS.length - 1 };
    const expected = MAP_IDS.flatMap(mapId => {
      const stats = new Set(Object.entries(ENEMY_TYPES)
        .filter(([enemy, row]) => !row.elite && enemyDefeatDefinition(mapId, enemy))
        .map(([, row]) => row.reward.type));
      return [...stats].map(stat => ({ mapId, stat }));
    });
    expect(weeklyQuestCandidates(progress)).toEqual(expected);
  });
  it("draws fifteen map-and-stat quests a week, 50 to 100 kills each, the same all week", () => {
    const progress = { desertUnlocked: true, snowlandsUnlocked: true };
    const quests = weeklyQuestsFor(id, 2_857, progress);
    expect(quests).toHaveLength(WEEKLY_QUEST_COUNT);
    // Every map's stats come up once before any repeats.
    const pool = weeklyQuestCandidates(progress).length;
    expect(new Set(quests.map(q => `${q.mapId}:${q.stat}`)).size).toBe(Math.min(pool, WEEKLY_QUEST_COUNT));
    for (const quest of quests) {
      expect(quest.target).toBeGreaterThanOrEqual(50);
      expect(quest.target).toBeLessThanOrEqual(100);
      // A regular enemy on that map gives the stat.
      expect(Object.keys(ENEMY_TYPES).some(enemy => !(ENEMY_TYPES as any)[enemy].elite && questKillStat(enemy) === quest.stat
        && enemyDefeatDefinition(quest.mapId, enemy))).toBe(true);
      expect(["tutorial_forest", "beginner_desert", "intermediate_snowlands"]).toContain(quest.mapId);
    }
    expect(weeklyQuestsFor(id, 2_857, progress)).toEqual(quests);
    expect(weeklyQuestsFor(id, 2_858, progress)).not.toEqual(quests);
    // A new player with one map open still gets a full week.
    expect(weeklyQuestsFor(id, 2_857, {})).toHaveLength(WEEKLY_QUEST_COUNT);
  });

  it("puts three quests on the board at a time, and kills move only those", () => {
    const quest = (enemy: string, progress = 0) => ({ mapId: "tutorial_forest", enemy, target: 10, progress });
    const quests = [quest("Spitter", 10), quest("Brood"), quest("Needle"), quest("Bramble"), quest("Spitter")];
    expect(activeQuestIndices(quests)).toEqual([1, 2, 3]);
    // The fourth open Spitter waits off the board; the finished first one takes nothing.
    const result = applyQuestKills(quests, "tutorial_forest", [{ enemy: "Spitter", count: 10 }, { enemy: "Brood", count: 10 }]);
    expect(result.quests.map(q => q.progress)).toEqual([10, 10, 0, 0, 0]);
    expect(activeQuestIndices(result.quests)).toEqual([2, 3, 4]);
  });

  it("counts any enemy giving a stat quest's stat on its map, and keeps an older quest to its one enemy", () => {
    const forest = Object.keys(ENEMY_TYPES).filter(enemy => enemyDefeatDefinition("tutorial_forest", enemy));
    const stat = questKillStat(forest[0])!;
    const giving = forest.filter(enemy => questKillStat(enemy) === stat), other = forest.find(enemy => questKillStat(enemy) !== stat)!;
    const quests = [{ mapId: "tutorial_forest", stat, target: 50, progress: 0 }, { mapId: "tutorial_forest", enemy: other, target: 50, progress: 0 }];
    const kills = [...giving.map(enemy => ({ enemy, count: 2 })), { enemy: other, count: 3 }];
    const result = applyQuestKills(quests, "tutorial_forest", kills);
    expect(result.quests.map(q => q.progress)).toEqual([2 * giving.length, 3]);
    // Elsewhere, nothing counts.
    expect(applyQuestKills(quests, "beginner_desert", kills).quests.map(q => q.progress)).toEqual([0, 0]);
    // Both kinds read back from storage.
    expect(parseWeeklyQuests(JSON.stringify(quests))).toEqual(quests);
  });

  it("only offers maps the player can reach", () => {
    expect(new Set(weeklyQuestCandidates({}).map(c => c.mapId))).toEqual(new Set(["tutorial_forest"]));
    expect(weeklyQuestCandidates({ ionCitadelUnlocked: true }).some(c => c.mapId === "ion_citadel")).toBe(true);
  });

  it("counts only matching kills on the quest's map, finishing each quest once", () => {
    const quests = [{ mapId: "beginner_desert", enemy: "Venom Guard", target: 50, progress: 45 },
      { mapId: "beginner_desert", enemy: "Dune Raider", target: 60, progress: 0 }];
    const once = applyQuestKills(quests, "beginner_desert", [{ enemy: "Venom Guard", count: 10 }, { enemy: "Dune Archer", count: 30 }]);
    expect(once.completed).toBe(1);
    expect(once.quests[0].progress).toBe(50);
    expect(once.quests[1].progress).toBe(0);
    expect(applyQuestKills(once.quests, "beginner_desert", [{ enemy: "Venom Guard", count: 10 }]).completed).toBe(0);
    expect(applyQuestKills(quests, "tutorial_forest", [{ enemy: "Venom Guard", count: 10 }]).completed).toBe(0);
  });

  it("counts each kill toward one quest, and never toward a quest a leader has taken", () => {
    const quests = [
      { mapId: "tutorial_forest", enemy: "Spitter", target: 50, progress: 45, from: "Ann" },
      { mapId: "tutorial_forest", enemy: "Spitter", target: 60, progress: 0, from: "Bo" },
      { mapId: "tutorial_forest", enemy: "Bramble", target: 60, progress: 0, takenBy: "Cy" },
    ];
    const result = applyQuestKills(quests, "tutorial_forest", [{ enemy: "Spitter", count: 8 }, { enemy: "Bramble", count: 60 }]);
    expect(result.quests.map(quest => quest.progress)).toEqual([50, 3, 0]);
    expect(result.completed).toBe(1);
    expect(parseWeeklyQuests(JSON.stringify(quests)).map(quest => quest.from ?? quest.takenBy)).toEqual(["Ann", "Bo", "Cy"]);
  });

  it("turns weeks on Monday, and pays 0.1% a guild point or 1% a solo quest, up to 15%", () => {
    // 2026-09-28 is a Monday.
    const monday = questDay(BigInt(Date.UTC(2026, 8, 28)) * 1000n), sunday = monday - 1;
    expect(questWeek(monday)).toBe(questWeek(sunday) + 1);
    expect(questWeek(monday + 6)).toBe(questWeek(monday));
    expect(questWeekEndsAtMs(monday + 3)).toBe(Date.UTC(2026, 9, 5));
    expect(guildQuestBonus(300)).toBeCloseTo(1.3);
    expect(soloQuestBonus(15)).toBeCloseTo(1.15);
    expect(soloQuestBonus(40)).toBeCloseTo(1.15);
    expect(guildQuestBonus(0)).toBe(1);
    expect(guildQuestBonus(-5)).toBe(1);
  });

  it("drops malformed stored quests", () => {
    expect(parseWeeklyQuests("nope")).toEqual([]);
    expect(parseWeeklyQuests('[{"mapId":"a","enemy":"b","target":50,"progress":3},{"x":1}]')).toEqual([{ mapId: "a", enemy: "b", target: 50, progress: 3 }]);
  });
});
