import { parseHTML } from "linkedom";
import { afterEach, expect, it, vi } from "vitest";
import { createSmithRecipes } from "./smith-recipes";
import { createSmithController } from "./smith-window";
import { GEAR_GRADES } from "../../shared/gear-grades";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function mount() {
  const { document, window } = parseHTML('<html><body><div id="hud"></div></body></html>');
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  return document;
}

it("opens all tiers on demand and remembers the inspected tier for each type", () => {
  const host = mount().createElement("div");
  const render = () => recipes.render(host, "arrow:wood", "crude", 1, false);
  const recipes = createSmithRecipes(() => "", render);
  render();
  const tier = () => host.querySelector<HTMLDetailsElement>(".smith-tier")!;
  expect(tier().hasAttribute("open")).toBe(false);
  expect(tier().querySelectorAll("button")).toHaveLength(GEAR_GRADES.length);
  tier().setAttribute("open", "");
  const locked = tier().querySelector<HTMLButtonElement>('[data-grade="eternal"]')!;
  expect(locked.getAttribute("aria-label")).toContain("requires Fletching");
  locked.click();
  expect(tier().hasAttribute("open")).toBe(false);
  expect(tier().querySelector("strong")!.textContent).toBe("15 · Eternal");
  host.querySelector<HTMLButtonElement>('[data-kind="dagger"]')!.click();
  expect(tier().querySelector("strong")!.textContent).toBe("1 · Crude");
  host.querySelector<HTMLButtonElement>('[data-kind="bow"]')!.click();
  expect(tier().querySelector("strong")!.textContent).toBe("15 · Eternal");
});

it("keeps the equipped copy separate on every bag page and only refines the selected copy", () => {
  const doc = mount();
  const refine = vi.fn(async () => ({ ok: false }));
  const smith = createSmithController({
    inTown: () => true, items: () => Array.from({ length: 8 }, (_, i) =>
      ({ itemId: "crude_bow", copyId: BigInt(i), equipped: i === 0 })),
    ores: () => ({ copper_ore: 1000, iron_ore: 1000, mithril_ore: 1000 }),
    refineLevel: () => 0, slotTier: () => 0, refine, showMessage() {},
  });
  smith.open("refine");
  const view = doc.querySelector<HTMLElement>(".smith-refine-view")!;
  const get = (selector: string) => view.querySelector<HTMLButtonElement>(selector)!;
  const worn = '[aria-label="Equipped"] [data-copy-id="0"]';
  const bag = '[aria-label="Bag"]';
  expect(get(worn).getAttribute("aria-label")).toContain("Equipped");
  expect(get(bag).children).toHaveLength(5);
  expect(get(bag).querySelector('[data-copy-id="0"]')).toBeNull();
  get(worn).click();
  expect(get(".smith-copy-info").textContent).toBe("Equipped");
  expect(get(".smith-auto-start").hidden).toBe(true);
  get(".smith-auto-toggle").click();
  expect(get(".smith-auto-start").hidden).toBe(false);
  expect(refine).not.toHaveBeenCalled();
  get('[aria-label="Next gear"]').click();
  expect(get(worn).getAttribute("aria-selected")).toBe("true");
  get(bag + ' [data-copy-id="6"]').click();
  expect(get(".smith-copy-info").textContent).toContain("Copy #6");
  expect(get(".smith-auto-start").hidden).toBe(true);
  expect(get(worn).getAttribute("aria-selected")).toBe("false");
  get(".smith-refine-actions .smith-refine").click();
  expect(refine).toHaveBeenCalledExactlyOnceWith("crude_bow", 6n, 0);
  smith.destroy();
});

it("keeps expanded details through Auto Refine and updates the next cost after a miss and a success", async () => {
  vi.useFakeTimers();
  const doc = mount();
  const bow = { itemId: "crude_bow", copyId: 0n, equipped: true };
  let level = 9, copper = 3;
  const ores = () => ({ copper_ore: copper, starshard: 1 });
  const refineLevel = () => level;
  const refine = vi.fn(async () => ({ ok: true }));
  const smith = createSmithController({
    inTown: () => true, items: () => [bow], ores, refineLevel, slotTier: () => 0, refine, showMessage() {},
    craft: {
      ores, refineLevel, weapons: () => [{ ...bow, roll: { arrowStorm: 2 } }],
      craftSkills: () => ({}), masteryLevels: () => ({}), bagFull: () => false,
      craft: async () => undefined, reforge: async () => undefined, showMessage() {},
    },
  });
  smith.openCopy(bow);
  const get = (selector: string) => doc.querySelector<HTMLElement>(".smith-focus " + selector)!;
  get(".smith-cost").setAttribute("open", "");
  get(".smith-rolls").setAttribute("open", "");
  get(".smith-auto-toggle").click();
  (get(".smith-auto-amount input") as HTMLInputElement).value = "2";
  get(".smith-auto-start").click();
  expect(refine).toHaveBeenCalledTimes(1);
  copper--;
  smith.showResult({ ...bow, fromLevel: 9, toLevel: 9, succeeded: false });
  expect(get(".smith-cost[open] .craft-materials").textContent).toContain("2 / 1");
  await vi.advanceTimersByTimeAsync(500);
  expect(refine).toHaveBeenCalledTimes(2);
  level++;
  copper--;
  smith.showResult({ ...bow, fromLevel: 9, toLevel: 10, succeeded: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(get(".smith-auto-status").textContent).toContain("Finished");
  expect(get(".smith-cost[open] .craft-materials").textContent).toContain("1 / 1 Starshard");
  expect(get(".smith-rolls").hasAttribute("open")).toBe(true);
  smith.destroy();
});
