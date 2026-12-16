import { parseHTML } from "linkedom";
import { afterEach, expect, it, vi } from "vitest";
import { appendBagTileContents } from "./bag-item-tile";
import { createItemInspectionController, itemInspectionTitle } from "./item-inspection-controller";

afterEach(() => vi.unstubAllGlobals());

it("names bag items without repeating tiers or losing the copy's refine and stats", () => {
  const { document } = parseHTML("<html><body></body></html>");
  vi.stubGlobal("document", document);
  const tile = document.createElement("button");
  appendBagTileContents(tile, "eternal_bow", { name: itemInspectionTitle("eternal_bow"), refine: 2 });
  expect(tile.querySelector(".inventory-item-name")?.textContent).toBe("Stormwing Bow");
  expect(tile.querySelector(".item-tier-label")).toBeNull();
  expect(tile.querySelector(".refine-badge")?.textContent).toBe("★2");
  expect(tile.querySelector("[data-stat-kind=damage]")?.textContent).toContain("×");
  const picker = document.createElement("button");
  appendBagTileContents(picker, "eternal_bow");
  expect(picker.querySelector(".item-tier-label")?.textContent).toBe("Eternal");
});

it("keeps the tier in full inspection for crafted and map gear", () => {
  const { document } = parseHTML('<html><body><div class="item-inspection-tools"></div></body></html>');
  vi.stubGlobal("document", document);
  const content = document.createElement("div");
  const title = document.createElement("h2");
  document.body.append(content);
  const inspection = createItemInspectionController({ panel: document.body, content, title, back: document.createElement("button") });
  inspection.open({ itemId: "eternal_bow", refine: 2 });
  expect(title.textContent).toBe("Stormwing Bow ★2");
  expect(content.querySelector(".item-inspection-metadata")?.textContent).toBe("Tier 15 · Eternal");
  inspection.open({ itemId: "starter_stone" });
  expect(title.textContent).toBe("Starter Stone");
  expect(content.querySelector(".item-inspection-metadata")?.textContent).toBe("Tier 1");
  inspection.open({ itemId: "reedward_cap" });
  expect(content.querySelector(".item-inspection-metadata")?.textContent).toBe("Tier 2 · Rare");
});
