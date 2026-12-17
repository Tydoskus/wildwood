import { afterEach, expect, it, vi } from "vitest";
import { parseHTML } from "linkedom";
import { createTravelController, travelEntries, type TravelSource } from "./travel-controller";
import type { CampaignAccess } from "../../shared/equipment-access";
import type { MapId } from "../game/world";

let destroy: (() => void) | undefined;
afterEach(() => { destroy?.(); destroy = undefined; vi.unstubAllGlobals(); });

function setup(progress: CampaignAccess = {}, endless = { unlocked: false, completed: 0 }, departure: MapId | null = null, guildHall: MapId | null = null) {
  const { document, window } = parseHTML("<html><body></body></html>");
  vi.stubGlobal("window", window); vi.stubGlobal("document", document); vi.stubGlobal("HTMLElement", window.HTMLElement);
  const source: TravelSource = {
    savedProgress: () => progress,
    proceduralMapUnlocked: mapId => endless.unlocked && Number(mapId.split("_")[1]) <= endless.completed + 1,
    proceduralCompleted: () => endless.completed,
  };
  let atHome = true;
  const travel = vi.fn(async (_mapId: MapId) => true);
  const pause = vi.fn(), clearInput = vi.fn();
  const picker = createTravelController({ source: () => source, travel, departure: () => departure, atHome: () => atHome, pause, clearInput, guildHall: () => guildHall });
  destroy = picker.destroy;
  const dialog = document.querySelector<HTMLDialogElement>("dialog")!;
  const showModal = vi.fn(() => { dialog.open = true; });
  Object.assign(dialog, { show() { dialog.open = true; }, showModal, close() { dialog.open = false; } });
  const click = (selector: string) => document.querySelector(selector)!.dispatchEvent(new window.Event("click", { bubbles: true }));
  const rows = () => [...document.querySelectorAll<HTMLButtonElement>(".travel-map")];
  const names = () => rows().map(row => row.querySelector("strong")!.textContent);
  const selected = () => document.querySelector('[aria-pressed="true"]')?.getAttribute("data-map") ?? null;
  const go = () => document.querySelector<HTMLButtonElement>(".travel-go")!;
  return { document, window, dialog, picker, travel, pause, clearInput, click, rows, names, selected, go,
    leaveHome: () => { atHome = false; } };
}

it("lists unlocked maps in campaign order with their zone numbers, then the next locked map", () => {
  const s = setup({ desertUnlocked: true, snowlandsUnlocked: true });
  s.picker.open();
  expect(s.names()).toEqual(["Tutorial Forest", "Beginner Desert", "Intermediate Snowlands", "Advanced Lava Lake"]);
  expect(s.rows().map(row => row.querySelector(".farm-enemy-mark")!.textContent)).toEqual(["1", "2", "3", "4"]);
  const locked = s.rows()[3];
  expect(locked.disabled).toBe(true);
  expect(locked.classList.contains("is-locked")).toBe(true);
  expect(locked.textContent).toContain("Defeat Frostclaw in Intermediate Snowlands to unlock");
  expect(locked.hasAttribute("data-map")).toBe(false);
  expect(s.selected()).toBe("intermediate_snowlands");
});

it("offers a new player the first map and the Dragon as the next goal", () => {
  const { entries, endlessHighest } = travelEntries({ savedProgress: () => ({}) });
  expect(entries.map(entry => [entry.key, entry.locked])).toEqual([
    ["tutorial_forest", null], ["beginner_desert", "Defeat the Dragon in Tutorial Forest to unlock"]]);
  expect(endlessHighest).toBe(0);
});

it("chooses a map and travels there, closing and unpausing first", async () => {
  const s = setup({ desertUnlocked: true });
  s.picker.open();
  expect(s.dialog.open).toBe(true);
  expect(s.pause).toHaveBeenLastCalledWith(true);
  s.click('[data-map="tutorial_forest"]');
  expect(s.selected()).toBe("tutorial_forest");
  s.click(".travel-go");
  expect(s.dialog.open).toBe(false);
  expect(s.pause).toHaveBeenLastCalledWith(false);
  await vi.waitFor(() => expect(s.travel).toHaveBeenCalledWith("tutorial_forest"));
  expect(s.dialog.open).toBe(false);
});

it("reopens with a message when the server refuses, unless the player already left Home", async () => {
  const s = setup();
  s.travel.mockResolvedValueOnce(false);
  s.picker.open(); s.click(".travel-go");
  await vi.waitFor(() => expect(s.dialog.open).toBe(true));
  expect(s.document.querySelector(".farm-selection")!.textContent).toBe("Travel unavailable. Try again.");
  s.travel.mockResolvedValueOnce(false);
  s.leaveHome(); s.click(".travel-go");
  await vi.waitFor(() => expect(s.travel).toHaveBeenCalledTimes(2));
  await Promise.resolve();
  expect(s.dialog.open).toBe(false);
});

it("Back and Escape close without travelling", () => {
  const s = setup({ desertUnlocked: true });
  s.picker.open(); s.click(".window-back-button");
  expect(s.dialog.open).toBe(false);
  expect(s.pause).toHaveBeenLastCalledWith(false);
  expect(s.clearInput).toHaveBeenCalled();
  s.picker.open();
  const cancel = new s.window.Event("cancel", { cancelable: true });
  s.dialog.dispatchEvent(cancel);
  expect(cancel.defaultPrevented).toBe(true);
  expect(s.dialog.open).toBe(false);
  expect(s.travel).not.toHaveBeenCalled();
});

it("marks where the player left and preselects it", () => {
  const s = setup({ desertUnlocked: true, snowlandsUnlocked: true }, undefined, "beginner_desert");
  s.picker.open();
  expect(s.selected()).toBe("beginner_desert");
  const row = s.document.querySelector('[data-map="beginner_desert"]')!;
  expect(row.classList.contains("is-departure")).toBe(true);
  expect(row.textContent).toContain("Where you left");
});

const campaignDone: CampaignAccess = { desertUnlocked: true, snowlandsUnlocked: true, lavaUnlocked: true, infernalUnlocked: true,
  waterUnlocked: true, samuraiUnlocked: true, cloudspireUnlocked: true, moonfenUnlocked: true, crystalHollowsUnlocked: true,
  clockworkRuinsUnlocked: true, duskfallOrchardUnlocked: true, neonBastionUnlocked: true, verdantCatacombsUnlocked: true, ionCitadelUnlocked: true,
  bossRewardClaims: (2 ** 24) - 1 };

it("shows Endless as locked behind Voidweaver once every campaign map is open", () => {
  const s = setup(campaignDone);
  s.picker.open();
  expect(s.names()).toHaveLength(26);
  expect(s.rows().at(-1)!.textContent).toContain("Defeat Voidweaver in Eclipse Vault to unlock");
  expect(s.selected()).toBe("eclipse_vault");
  expect(s.document.querySelector(".travel-stage")).toBeNull();
});

it("opens directly on stage 26 after the last campaign boss and travels to the first saved map", async () => {
  const s = setup(campaignDone, { unlocked: true, completed: 0 });
  s.picker.open();
  expect(s.document.querySelector('[data-map="endless"]')!.textContent).toContain("Stage 26 unlocked");
  expect(s.document.querySelector<HTMLInputElement>(".travel-stage")!.value).toBe("26");
  expect(s.document.querySelector<HTMLButtonElement>('[data-step="-1"]')!.disabled).toBe(true);
  expect(s.document.querySelector<HTMLButtonElement>('[data-step="1"]')!.disabled).toBe(true);
  s.click(".travel-go");
  await vi.waitFor(() => expect(s.travel).toHaveBeenCalledWith("endless_1"));
});

it("travels to the highest Endless stage by default and steps to lower ones", async () => {
  const s = setup(campaignDone, { unlocked: true, completed: 4 });
  s.picker.open();
  expect(s.selected()).toBe("endless");
  const stage = s.document.querySelector<HTMLInputElement>(".travel-stage")!;
  expect(stage.value).toBe("30");
  expect(s.document.querySelector('[data-map="endless"]')!.textContent).toContain("Stages 26–30 unlocked");
  expect(s.document.querySelector<HTMLButtonElement>('[data-step="1"]')!.disabled).toBe(true);
  s.click('[data-step="-1"]'); s.click('[data-step="-1"]');
  expect(stage.value).toBe("28");
  stage.value = "99"; stage.dispatchEvent(new s.window.Event("change"));
  expect(stage.value).toBe("30");
  stage.value = "25"; stage.dispatchEvent(new s.window.Event("change"));
  expect(stage.value).toBe("26");
  stage.value = "29"; stage.dispatchEvent(new s.window.Event("change"));
  s.click(".travel-go");
  await vi.waitFor(() => expect(s.travel).toHaveBeenCalledWith("endless_4"));
});

it("returns to the Endless stage the player left from", () => {
  const s = setup(campaignDone, { unlocked: true, completed: 9 }, "endless_7");
  s.picker.open();
  expect(s.selected()).toBe("endless");
  expect(s.document.querySelector<HTMLInputElement>(".travel-stage")!.value).toBe("32");
  expect(s.document.querySelector('[data-map="endless"]')!.textContent).toContain("Where you left");
});

it("offers the player's guild hall first, and travels there", async () => {
  const s = setup({}, undefined, null, "guild_hall_12");
  s.picker.open();
  expect(s.names()).toEqual(["Guild Hall", "Tutorial Forest", "Beginner Desert"]);
  expect(s.rows()[0].querySelector(".farm-reward")!.textContent).toBe("Your guild's hall");
  s.click('[data-map="guild_hall_12"]');
  s.click(".travel-go");
  await Promise.resolve();
  expect(s.travel).toHaveBeenCalledWith("guild_hall_12");
});

it("has no hall row without a guild", () => {
  const s = setup();
  s.picker.open();
  expect(s.names()).not.toContain("Guild Hall");
});

it("opens once on the map the Map Guide's Travel button chose, Endless stage included", () => {
  const s = setup({ desertUnlocked: true, snowlandsUnlocked: true }, { unlocked: false, completed: 0 }, "intermediate_snowlands");
  s.picker.prefer("tutorial_forest" as MapId);
  s.picker.open();
  expect(s.selected()).toBe("tutorial_forest");
  s.picker.close(); s.picker.open();
  expect(s.selected()).toBe("intermediate_snowlands");
  // A map that is not open is not chosen.
  s.picker.close(); s.picker.prefer("advanced_lava_wastes" as MapId); s.picker.open();
  expect(s.selected()).toBe("intermediate_snowlands");
});

it("opens on the Endless stage the Map Guide chose", () => {
  const s = setup(campaignDone, { unlocked: true, completed: 9 });
  s.picker.prefer("endless_3" as MapId);
  s.picker.open();
  expect(s.selected()).toBe("endless");
  expect(s.document.querySelector<HTMLInputElement>(".travel-stage")!.value).toBe("28");
});
