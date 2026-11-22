import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseHTML } from "linkedom";
import { craftExperienceForLevel } from "../../shared/crafting";
import { fishingExperienceForLevel } from "../../shared/fishing";
import { masteryPointsForLevel } from "../../shared/weapon-mastery";
import { buildProfileSkillGuide } from "./profile-skill-data";
import { closeProfileSkillGuide } from "./profile-skill-guide";
import { profileSkillRows, renderProfileSkills } from "./profile-skills";

beforeEach(() => {
  const dom = parseHTML("<!doctype html><html><body></body></html>");
  globalThis.document = dom.document as unknown as Document;
  globalThis.window = dom.window as unknown as Window & typeof globalThis;
});

afterEach(() => {
  closeProfileSkillGuide();
  document.body.innerHTML = "";
});

describe("profile skills grid & skill guide", () => {
  it("builds complete XP, bonuses, and unlocks for all 10 skills", () => {
    const rows = profileSkillRows(
      {
        mastery: { archery: 22, swordplay: 10, sorcery: 0 },
        mining: 340,
        woodcutting: 60,
        fishing: 35,
        crafts: { smithing: 20, fletching: 15, enchanting: 1, cooking: 48 },
      },
      {
        mastery: {
          archery: masteryPointsForLevel(22) + 500,
          swordplay: masteryPointsForLevel(10),
          sorcery: 0,
        },
        fishing: fishingExperienceForLevel(35) + 400,
        crafts: {
          smithing: craftExperienceForLevel(20) + 100,
          fletching: craftExperienceForLevel(15),
          enchanting: 0,
          cooking: craftExperienceForLevel(48) + 250,
        },
      },
    );

    expect(rows).toHaveLength(10);
    for (const row of rows) {
      const guide = buildProfileSkillGuide(row);
      expect(guide.unlocks.length).toBeGreaterThan(0);
      expect(guide.bonuses.length).toBeGreaterThan(0);
      expect(guide.categories.length).toBeGreaterThanOrEqual(2);
    }

    const archery = buildProfileSkillGuide(rows.find(r => r.kind === "archery")!);
    expect(archery.currentXp).toBe(masteryPointsForLevel(22) + 500);
    expect(archery.xpInto).toBe(500);
    expect(archery.unlocks.some(u => u.name === "Steady Aim" && u.unlocked)).toBe(true);
    expect(archery.unlocks.some(u => u.name === "Volley" && u.unlocked)).toBe(true);
    expect(archery.unlocks.some(u => u.name === "Hunter's Mark" && !u.unlocked)).toBe(true);

    const fishing = buildProfileSkillGuide(rows.find(r => r.kind === "fishing")!);
    expect(fishing.unlocks.filter(u => u.category === "fish")).toHaveLength(16);
    expect(fishing.unlocks.filter(u => u.category === "treasures")).toHaveLength(3);
    expect(fishing.unlocks.filter(u => u.category === "tools")).toHaveLength(10);
    expect(fishing.unlocks.find(u => u.name === "Crown of the Wishing Deep")?.unlocked).toBe(true);
    expect(fishing.unlocks.find(u => u.name === "Golden Koi")?.unlocked).toBe(false);

    const cooking = buildProfileSkillGuide(rows.find(r => r.kind === "cooking")!);
    expect(cooking.unlocks.filter(u => u.category === "fish")).toHaveLength(16);
    expect(cooking.unlocks.filter(u => u.category === "recipes")).toHaveLength(6);
    expect(cooking.unlocks.find(u => u.name === "Captain's Platter")?.unlocked).toBe(true);
    expect(cooking.unlocks.find(u => u.name === "River Feast")?.unlocked).toBe(false);

    const mining = buildProfileSkillGuide(rows.find(r => r.kind === "mining")!);
    expect(mining.isStatSkill).toBe(true);
    expect(mining.unlocks.find(u => u.name === "Mithril Ore")?.unlocked).toBe(true);
    expect(mining.unlocks.find(u => u.name === "Adamant Ore")?.unlocked).toBe(false);
  });

  it("renders a 10-skill grid, opens the skill guide on click, filters categories, and keeps bars hidden for other players", () => {
    const panel = document.createElement("section");
    document.body.append(panel);

    const ownRows = profileSkillRows(
      { mastery: { archery: 15, swordplay: 5, sorcery: 0 }, mining: 120, woodcutting: 40, fishing: 20, crafts: { cooking: 12 } },
      { mastery: { archery: masteryPointsForLevel(15) + 120 }, fishing: fishingExperienceForLevel(20) + 50, crafts: { cooking: craftExperienceForLevel(12) + 10 } },
    );
    renderProfileSkills(panel, ownRows);

    expect(panel.querySelectorAll(".profile-skill-grid > button.profile-skill")).toHaveLength(10);
    expect(panel.querySelector(".profile-skills-total")?.textContent).toBe("Total Level 52");
    expect(panel.querySelectorAll(".profile-skill-bar").length).toBeGreaterThan(0);

    // Click Fishing tile -> opens Skill Guide dialog with XP, bonuses, and category tabs.
    const fishingTile = panel.querySelector<HTMLButtonElement>(".profile-skill-fishing")!;
    fishingTile.click();

    const dialog = document.querySelector<HTMLDialogElement>("dialog.skill-guide-dialog")!;
    expect(dialog).toBeTruthy();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector(".skill-guide-title")?.textContent).toBe("Fishing");
    expect(dialog.querySelector(".skill-guide-level-pill")?.textContent).toBe("Lv 20 / 99");
    expect(dialog.querySelectorAll(".skill-guide-unlock")).toHaveLength(29);

    // Filter to Treasures tab -> shows all 3 fishing treasures with Reedward Cap + Drowned Court Mail unlocked and Crown marked Next.
    const treasuresTab = dialog.querySelector<HTMLButtonElement>('.skill-guide-tab[data-category="treasures"]')!;
    treasuresTab.click();
    const treasureRows = [...dialog.querySelectorAll(".skill-guide-unlock")];
    expect(treasureRows).toHaveLength(3);
    expect(treasureRows.filter(row => row.classList.contains("is-unlocked"))).toHaveLength(2);
    expect(treasureRows.find(row => row.classList.contains("is-next"))?.textContent).toContain("Crown of the Wishing Deep");

    // Live XP tick keeps the open dialog synchronized without switching tabs.
    const updatedRows = profileSkillRows(
      { mastery: { archery: 15, swordplay: 5, sorcery: 0 }, mining: 120, woodcutting: 40, fishing: 35, crafts: { cooking: 12 } },
      { mastery: { archery: masteryPointsForLevel(15) + 120 }, fishing: fishingExperienceForLevel(35), crafts: { cooking: craftExperienceForLevel(12) + 10 } },
    );
    renderProfileSkills(panel, updatedRows);
    expect(dialog.querySelector(".skill-guide-level-pill")?.textContent).toBe("Lv 35 / 99");
    expect(dialog.querySelectorAll(".skill-guide-unlock.is-unlocked")).toHaveLength(3);

    closeProfileSkillGuide();
    expect(dialog.open).toBe(false);

    // Inspecting another player's profile shows levels and zero progress bars, and still opens their skill guide.
    const otherRows = profileSkillRows({ mining: 340, fishing: 10 });
    renderProfileSkills(panel, otherRows, { ownerName: "Bob" });
    expect(panel.querySelectorAll(".profile-skill-bar")).toHaveLength(0);
    expect(panel.querySelector(".profile-skill-mining .profile-skill-level")?.textContent).toBe("340");

    panel.querySelector<HTMLButtonElement>(".profile-skill-mining")!.click();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector(".skill-guide-subtitle")?.textContent).toBe("Bob · Gathering");
  });
});
