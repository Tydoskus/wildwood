import { afterEach, describe, expect, it, vi } from "vitest";
import { parseHTML } from "linkedom";
import { createExchangeController } from "./exchange-window";
import { createOxShopController } from "./ox-shop-controller";
import { createSmithController } from "./smith-window";
import { bindNonModalEscape, mountNonModalSheet, openNonModalDialog } from "./non-modal-sheet";

afterEach(() => { vi.unstubAllGlobals(); });

function stubDom() {
  const { document, window } = parseHTML('<html><head><base href="https://wildstatmmo.com/"></head><body><div id="hud"></div></body></html>');
  if (!document.baseURI) Object.defineProperty(document, "baseURI", { value: "https://wildstatmmo.com/", configurable: true });
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", window);
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  vi.stubGlobal("HTMLInputElement", window.HTMLInputElement);
  const hud = document.getElementById("hud")!;
  const mockDialog = (dialog: HTMLDialogElement) => {
    const show = vi.fn(() => { dialog.setAttribute("open", ""); dialog.open = true; });
    const showModal = vi.fn(() => { dialog.setAttribute("open", ""); dialog.open = true; });
    const close = vi.fn(() => { dialog.removeAttribute("open"); dialog.open = false; });
    Object.assign(dialog, { show, showModal, close });
    return { show, showModal, close };
  };
  const escapeEvent = () => Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: "Escape" });
  return { document, window, hud, mockDialog, escapeEvent };
}

describe("non-modal Town station sheets", () => {
  it("mounts sheets inside #hud and auto-closes sibling sheets unless kept open", () => {
    const { document, hud, mockDialog, escapeEvent } = stubDom();
    const first = document.createElement("dialog");
    const second = document.createElement("dialog");
    const sub = document.createElement("dialog");
    mountNonModalSheet(first, second, sub);
    const m1 = mockDialog(first), m2 = mockDialog(second), mSub = mockDialog(sub);

    expect(first.parentElement).toBe(hud);
    expect(first.classList.contains("non-modal-sheet")).toBe(true);

    openNonModalDialog(first);
    expect(first.open).toBe(true);
    expect(m1.show).toHaveBeenCalledTimes(1);
    expect(m1.showModal).not.toHaveBeenCalled();

    // Opening a sub-sheet with keepOpen leaves its parent open.
    openNonModalDialog(sub, { keepOpen: [first] });
    expect(first.open).toBe(true);
    expect(sub.open).toBe(true);
    expect(mSub.showModal).not.toHaveBeenCalled();

    // Opening another station sheet closes previously open sheets.
    openNonModalDialog(second);
    expect(first.open).toBe(false);
    expect(sub.open).toBe(false);
    expect(second.open).toBe(true);
    expect(m2.showModal).not.toHaveBeenCalled();

    const onEsc = vi.fn();
    bindNonModalEscape(second, onEsc);
    second.dispatchEvent(escapeEvent());
    expect(onEsc).toHaveBeenCalledTimes(1);
  });

  it("opens Trade Chrysanthemum non-modally so confirmations and item inspection are never trapped behind showModal", () => {
    const { document, hud, mockDialog, escapeEvent } = stubDom();
    const inspect = vi.fn();
    const exchange = createExchangeController({
      inTown: () => true,
      identity: () => "me",
      supporter: () => false,
      gold: () => 5000n,
      ores: () => ({}),
      gear: () => [],
      offers: () => [],
      myOffers: () => [],
      listings: () => [],
      myListings: () => [],
      collect: () => [],
      prices: () => [],
      follow: () => {},
      watch: () => {},
      place: async () => ({ ok: true }),
      cancelOffer: async () => ({ ok: true }),
      list: async () => ({ ok: true }),
      buyListing: async () => ({ ok: true }),
      cancelListing: async () => ({ ok: true }),
      collectAll: async () => ({ ok: true }),
      showMessage: () => {},
      inspect,
    });
    const dialog = document.querySelector<HTMLDialogElement>("dialog.exchange-sheet")!;
    const mocks = mockDialog(dialog);

    expect(dialog.parentElement).toBe(hud);
    exchange.open({ kind: "pick", side: "buy" });
    expect(exchange.isOpen()).toBe(true);
    expect(mocks.show).toHaveBeenCalledTimes(1);
    expect(mocks.showModal).not.toHaveBeenCalled();

    // First Escape steps back from Buy to Slots; second closes the sheet.
    dialog.dispatchEvent(escapeEvent());
    expect(exchange.isOpen()).toBe(true);
    expect(dialog.dataset.screen).toBe("slots");
    dialog.dispatchEvent(escapeEvent());
    expect(exchange.isOpen()).toBe(false);
    exchange.destroy();
  });

  it("opens The Smith non-modally inside #hud and closes on Escape", () => {
    const { document, hud, mockDialog, escapeEvent } = stubDom();
    const smith = createSmithController({
      inTown: () => true,
      items: () => [],
      ores: () => ({}),
      refineLevel: () => 0,
      slotTier: () => 0,
      refine: async () => ({ ok: true }),
      showMessage: () => {},
    });
    const dialog = document.querySelector<HTMLDialogElement>("dialog.smith-sheet")!;
    const mocks = mockDialog(dialog);

    expect(dialog.parentElement).toBe(hud);
    smith.open();
    expect(smith.isOpen()).toBe(true);
    expect(mocks.show).toHaveBeenCalledTimes(1);
    expect(mocks.showModal).not.toHaveBeenCalled();

    dialog.dispatchEvent(escapeEvent());
    expect(smith.isOpen()).toBe(false);
    smith.destroy();
  });

  it("keeps Ox Shop non-modal during gem-spend confirmation without showModal", async () => {
    const { document, hud, mockDialog } = stubDom();
    const confirmGemSpend = vi.fn(async () => true);
    const buy = vi.fn(async () => ({ ok: true }));
    const ox = createOxShopController({
      inTown: () => true,
      gemBalance: () => 1000n,
      owns: () => false,
      buy,
      showMessage: () => {},
      confirmGemSpend,
    });
    const dialog = document.querySelector<HTMLDialogElement>("dialog.ox-shop-sheet")!;
    const mocks = mockDialog(dialog);

    expect(dialog.parentElement).toBe(hud);
    ox.open();
    expect(mocks.show).toHaveBeenCalledTimes(1);
    expect(mocks.showModal).not.toHaveBeenCalled();

    const buyBtn = dialog.querySelector<HTMLButtonElement>(".ox-shop-buy")!;
    buyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(confirmGemSpend).toHaveBeenCalledTimes(1);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(mocks.showModal).not.toHaveBeenCalled();
    expect(ox.isOpen()).toBe(true);
    ox.destroy();
  });
});
