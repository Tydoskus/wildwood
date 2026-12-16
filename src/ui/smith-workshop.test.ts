import { parseHTML } from "linkedom";
import { afterEach, expect, it, vi } from "vitest";
import { createSmithRecipes } from "./smith-recipes";
import { createSmithController } from "./smith-window";
import { GEAR_GRADES } from "../../shared/gear-grades";

afterEach(() => { vi.unstubAllGlobals(); });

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
