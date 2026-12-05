import { describe, expect, it } from "vitest";
import { applyQuestKills, effectiveQuestTarget } from "../../../../shared/weekly-quests";
import type { MapId } from "../../world";
import { autoQuestUnlockedFor, createAutoQuestController, pickAutoQuestBatch, type AutoQuestFarm, type AutoQuestItem } from "./auto-quest-controller";

describe("Quick Quests reduction & Auto Quests controller", () => {
  it("reduces quest kill requirements by 10% per rank up to 50% and preserves completion across respec", () => {
    expect(effectiveQuestTarget(100, 0)).toBe(100);
    expect(effectiveQuestTarget(100, 0.1)).toBe(90);
    expect(effectiveQuestTarget(100, 0.3)).toBe(70);
    expect(effectiveQuestTarget(100, 0.5)).toBe(50);
    expect(effectiveQuestTarget(51, 0.5)).toBe(26);

    const { quests, completed } = applyQuestKills(
      [{ mapId: "tutorial_forest", stat: "damage", target: 100, progress: 0 }],
      "tutorial_forest",
      [{ enemy: "Spitter", count: 50 }],
      0.5,
    );
    expect(completed).toBe(1);
    // Completed quests clamp progress to base target so respeccing never re-opens them.
    expect(quests[0].progress).toBe(100);
  });

  it("unlocks Auto Quests only at max rank (5/5)", () => {
    expect(autoQuestUnlockedFor({ questReduction: 0 })).toBe(false);
    expect(autoQuestUnlockedFor({ questReduction: 4 })).toBe(false);
    expect(autoQuestUnlockedFor({ questReduction: 5 })).toBe(true);
  });

  it("picks the current map first, or the unlocked map with the most active quests", () => {
    const items: AutoQuestItem[] = [
      { mapId: "beginner_desert", stat: "damage", enemy: "", count: 0, target: 50 },
      { mapId: "advanced_lava_wastes", stat: "health", enemy: "", count: 0, target: 40 },
      { mapId: "advanced_lava_wastes", stat: "armor", enemy: "", count: 0, target: 45 },
    ];
    // Prefers the map with 2 quests when away from both.
    expect(pickAutoQuestBatch(items, "tutorial_forest", () => true)).toEqual({
      mapId: "advanced_lava_wastes",
      groups: ["stat:health", "stat:armor"],
    });
    // Stays on current map if it already has an active quest.
    expect(pickAutoQuestBatch(items, "beginner_desert", () => true)).toEqual({
      mapId: "beginner_desert",
      groups: ["stat:damage"],
    });
    // Skips locked maps.
    expect(pickAutoQuestBatch(items, "tutorial_forest", m => m === "beginner_desert")).toEqual({
      mapId: "beginner_desert",
      groups: ["stat:damage"],
    });
  });

  it("travels to quest maps, farms quest groups without saving sliders, advances on completion, and stops cleanly", async () => {
    let currentMap: MapId = "town";
    let farmActive = false;
    let questMode = false;
    let overrideCb: (() => void) | undefined;
    let activeQuests: AutoQuestItem[] = [
      { mapId: "beginner_desert", stat: "damage", enemy: "", count: 0, target: 50 },
      { mapId: "tutorial_forest", stat: "health", enemy: "", count: 0, target: 40 },
    ];
    const startedBatches: { groups: readonly string[]; remember?: boolean }[] = [];
    const travels: MapId[] = [];
    const messages: string[] = [];

    const autoFarm: AutoQuestFarm = {
      start: (groups, remember) => {
        farmActive = true;
        startedBatches.push({ groups, remember });
        return true;
      },
      stop: () => { farmActive = false; },
      setQuestMode: (enabled, onOverride) => {
        questMode = enabled;
        overrideCb = enabled ? onOverride : undefined;
      },
      pauseForQuestTravel: () => { farmActive = false; },
      state: () => ({ active: farmActive }),
    };

    const controller = createAutoQuestController({
      unlocked: () => true,
      activeQuests: () => activeQuests,
      currentMapId: () => currentMap,
      mapUnlocked: () => true,
      travelTo: async mapId => { travels.push(mapId); currentMap = mapId; return true; },
      isTraveling: () => false,
      isBusy: () => false,
      autoFarm,
      showMessage: msg => { messages.push(msg); },
    });

    expect(controller.start()).toBe(true);
    expect(questMode).toBe(true);

    // First tick from Town travels to tutorial_forest (earliest map tie-breaker).
    controller.update(0.1);
    await Promise.resolve();
    expect(travels).toEqual(["tutorial_forest"]);
    expect(currentMap).toBe("tutorial_forest");

    // Next tick on tutorial_forest starts Auto Farm with stat:health and remember = false.
    controller.update(0.1);
    expect(startedBatches).toEqual([{ groups: ["stat:health"], remember: false }]);

    // Quest 1 finishes -> travels to beginner_desert.
    activeQuests = [{ mapId: "beginner_desert", stat: "damage", enemy: "", count: 0, target: 50 }];
    controller.update(0.1);
    await Promise.resolve();
    expect(travels).toEqual(["tutorial_forest", "beginner_desert"]);
    controller.update(0.1);
    expect(startedBatches.at(-1)).toEqual({ groups: ["stat:damage"], remember: false });

    // All quests done -> stops cleanly and turns off questMode.
    activeQuests = [];
    controller.update(0.1);
    expect(controller.isActive()).toBe(false);
    expect(questMode).toBe(false);
    expect(farmActive).toBe(false);
    expect(messages.at(-1)).toBe("All quests complete!");

    // Manual override callback disengages Auto Quests without stopping the player's new farm.
    activeQuests = [{ mapId: "beginner_desert", stat: "damage", enemy: "", count: 0, target: 50 }];
    expect(controller.start()).toBe(true);
    overrideCb?.();
    expect(controller.isActive()).toBe(false);
    expect(questMode).toBe(false);
  });
});
