import { parseHTML } from "linkedom";
import { expect, it, vi } from "vitest";
import { createEquipmentOfferPrompt } from "./equipment-offer-prompt";

it.each([true, false])("returns to a deferred offer and removes an answered count even before the row disappears (keep %s)", async keep => {
  const { document } = parseHTML(`<html><body><button id="inventoryBtn">Inventory</button>
    <div id="inventoryPanel"><div id="inventoryContent"></div></div></body></html>`);
  const resolveEquipmentOffer = vi.fn(async () => ({ ok: true }));
  const onKept = vi.fn();
  const prompt = createEquipmentOfferPrompt({
    root: document, inventory: { itemIds: [] }, onKept,
    showMessage: vi.fn(), renderInventory: vi.fn(),
    coop: {
      serverNowMs: () => 100, resolveEquipmentOffer,
      equipmentOffers: () => [{ id: 7n, itemId: "ion_bow", roll: {}, expiresAtMs: 5000 }],
    },
  });
  try {
    const find = (part: string) => document.querySelector<HTMLElement>(".equipment-offer-" + part)!;
    find("close").click();
    prompt.refresh();
    expect(prompt.isOpen()).toBe(false);
    expect(find("count").textContent).toBe("1");
    find("review").click();
    expect(prompt.isOpen()).toBe(true);
    find(keep ? "keep" : "ignore").click();
    await Promise.resolve();
    prompt.refresh();
    expect(resolveEquipmentOffer).toHaveBeenCalledWith(7n, keep);
    expect(onKept).toHaveBeenCalledTimes(keep ? 1 : 0);
    expect(prompt.isOpen()).toBe(false);
    expect(find("count").hidden).toBe(true);
    expect(find("review").hidden).toBe(true);
  } finally {
    prompt.stop();
  }
});

it("only counts actionable gear and clears Inventory and Review together when it expires", () => {
  const { document } = parseHTML(`<html><body>
    <button id="inventoryBtn" aria-label="Open inventory"><span class="toolbar-label">Inventory</span></button>
    <div id="inventoryPanel"><div id="inventoryContent">
      <section class="bag-section" hidden><div id="inventoryItems"></div></section>
    </div></div></body></html>`);
  let now = 100;
  const prompt = createEquipmentOfferPrompt({
    root: document, ready: () => false, inventory: { itemIds: [] },
    showMessage: vi.fn(), renderInventory: vi.fn(),
    coop: {
      serverNowMs: () => now,
      equipmentOffers: () => [100, 200, 300].map(t => ({ id: BigInt(t), itemId: "bow", roll: {}, expiresAtMs: t })),
    },
  });
  try {
    const button = document.getElementById("inventoryBtn")!;
    const count = button.querySelector<HTMLElement>(".equipment-offer-count")!;
    const review = document.querySelector<HTMLElement>(".equipment-offer-review")!;
    expect(count.textContent).toBe("2");
    expect(button.getAttribute("aria-label")).toBe("Open inventory, 2 items waiting to review");
    expect(review.parentElement).toBe(document.getElementById("inventoryPanel"));
    expect(review.hidden).toBe(false);
    expect(review.textContent).toBe("2 items waiting · Review gear");
    now = 200;
    prompt.refresh();
    expect(count.textContent).toBe("1");
    expect(review.textContent).toBe("1 item waiting · Review gear");
    now = 300;
    prompt.refresh();
    expect(count.hidden).toBe(true);
    expect(review.hidden).toBe(true);
    expect(button.textContent).toBe("Inventory");
    expect(button.getAttribute("aria-label")).toBe("Open inventory");
  } finally {
    prompt.stop();
  }
});
