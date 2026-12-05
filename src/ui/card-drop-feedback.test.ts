import { afterEach, describe, expect, it, vi } from "vitest";
import { markGuildCardPackReveal, watchCardDrops } from "./card-drop-feedback";
import { setCardFoundPopupsEnabled } from "./card-found-setting";

afterEach(() => {
  setCardFoundPopupsEnabled(true);
});

describe("watchCardDrops", () => {
  it("never shows popups when Card Found Popups are disabled, even after a guild pack", async () => {
    setCardFoundPopupsEnabled(false);
    let listener: ((drop: { cardIds: readonly string[] }) => void) | null = null;
    const show = vi.fn();
    const duplicate = vi.fn();
    watchCardDrops(
      { setOnCardDrop: cb => { listener = cb; }, cards: () => ({ bramble_card: 1 }) },
      { show, duplicate, settle: done => done() },
    );
    markGuildCardPackReveal();
    listener!({ cardIds: ["bramble_card"] });
    await Promise.resolve();
    await Promise.resolve();
    expect(show).not.toHaveBeenCalled();
    expect(duplicate).not.toHaveBeenCalled();
  });

  it("shows duplicate drops as lines normally, and full reveals only on explicit guild pack opens", async () => {
    setCardFoundPopupsEnabled(true);
    let listener: ((drop: { cardIds: readonly string[] }) => void) | null = null;
    const show = vi.fn();
    const duplicate = vi.fn();
    watchCardDrops(
      { setOnCardDrop: cb => { listener = cb; }, cards: () => ({ bramble_card: 3 }) },
      { show, duplicate, settle: done => done() },
    );
    // Normal farming duplicate goes to pickup log, not full-screen popup.
    listener!({ cardIds: ["bramble_card"] });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(show).not.toHaveBeenCalled();
    expect(duplicate).toHaveBeenCalledTimes(1);

    // Explicit Guild Shop card pack open reveals the card when popups are enabled.
    markGuildCardPackReveal();
    listener!({ cardIds: ["bramble_card"] });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ cardId: "bramble_card" }));
  });
});
