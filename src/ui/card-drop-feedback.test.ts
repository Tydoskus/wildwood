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
    const gain = vi.fn();
    watchCardDrops(
      { setOnCardDrop: cb => { listener = cb; }, cards: () => ({ bramble_card: 1 }) },
      { show, gain, settle: done => done() },
    );
    markGuildCardPackReveal();
    listener!({ cardIds: ["bramble_card"] });
    await Promise.resolve();
    await Promise.resolve();
    expect(show).not.toHaveBeenCalled();
    expect(gain).not.toHaveBeenCalled();
  });

  it("shows duplicate drops as lines normally, and full reveals only on explicit guild pack opens", async () => {
    setCardFoundPopupsEnabled(true);
    let listener: ((drop: { cardIds: readonly string[] }) => void) | null = null;
    const show = vi.fn();
    const gain = vi.fn();
    watchCardDrops(
      { setOnCardDrop: cb => { listener = cb; }, cards: () => ({ bramble_card: 3 }) },
      { show, gain, settle: done => done() },
    );
    // Normal farming duplicate goes to pickup log, not full-screen popup.
    listener!({ cardIds: ["bramble_card"] });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(show).not.toHaveBeenCalled();
    expect(gain).toHaveBeenCalledTimes(1);
    expect(gain).toHaveBeenCalledWith(expect.any(String), 1, expect.any(String));
    listener!({ cardIds: ["bramble_card", "bramble_card"] });
    expect(gain).toHaveBeenLastCalledWith(expect.any(String), 2, expect.any(String));
    expect(gain).toHaveBeenCalledTimes(2);

    // Explicit Guild Shop card pack open reveals the card when popups are enabled.
    markGuildCardPackReveal();
    listener!({ cardIds: ["bramble_card"] });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ cardId: "bramble_card" }));
  });
});
