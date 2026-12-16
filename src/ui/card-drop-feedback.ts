import { cardDefinition } from "../../shared/cards";
import { cardName } from "../../shared/card-text";
import { CARD_FRAME_COLORS, cardPortrait } from "./card-portrait";
import { cardFoundPopupsEnabled } from "./card-found-setting";
import { createCardFoundOverlay, type CardFound } from "./card-found-overlay";

type CardDropListener = (drop: { cardIds: readonly string[] }) => void;
/** Optional, so a coop bundle without cards simply never announces one. */
type CardDropSource = { setOnCardDrop?: (listener: CardDropListener | null) => void; cards?: () => Readonly<Record<string, number>> };

let guildPackRevealUntil = 0;

/** Marks an explicit Guild Shop card pack open so its reveal can show even for duplicate cards (only while popups are enabled). */
export function markGuildCardPackReveal() {
  guildPackRevealUntil = Date.now() + 5_000;
}

function consumeGuildCardPackReveal(): boolean {
  if (guildPackRevealUntil <= 0) return false;
  const active = Date.now() <= guildPackRevealUntil;
  guildPackRevealUntil = 0;
  return active;
}

/**
 * The log shows how many dropped in this batch. First discoveries also get a full reveal in discovery order.
 */
export function watchCardDrops(coop: CardDropSource | null | undefined, options: {
  onReveal?: () => void;
  show?: (found: CardFound) => void;
  gain?: (name: string, amount: number, color: string) => void;
  /** After the rest of this update has landed: the find and the new counts arrive together, in either order. */
  settle?: (done: () => void) => void;
} = {}) {
  let announce = options.show;
  let queue = Promise.resolve();
  const settle = options.settle ?? (done => { setTimeout(done, 0); });
  coop?.setOnCardDrop?.(({ cardIds }) => {
    const fromGuildPack = consumeGuildCardPackReveal();
    // Always respect the Card Found Popups setting: when off, finds go straight to the Cards tab with no overlay or portrait work.
    if (!cardFoundPopupsEnabled()) return;
    const found = cardIds.filter(cardId => cardDefinition(cardId));
    if (!found.length) return;
    settle(() => {
      const owned = coop.cards?.() ?? {};
      const dropped = new Map<string, number>();
      for (const cardId of found) dropped.set(cardId, (dropped.get(cardId) ?? 0) + 1);
      if (!fromGuildPack && options.gain) {
        for (const [cardId, count] of dropped) {
          const card = cardDefinition(cardId)!;
          options.gain(cardName(card), count, CARD_FRAME_COLORS[card.rarity].rim);
        }
      }
      // Guild Shop packs explicitly reveal every card, including duplicates.
      const fresh = new Set([...dropped].filter(([cardId, count]) => (owned[cardId] ?? 0) <= count).map(([cardId]) => cardId));
      for (const cardId of found) {
        if (fromGuildPack || fresh.delete(cardId) || !options.gain) {
          announce ??= createCardFoundOverlay().show;
          queue = queue.then(() => cardPortrait(cardId)).then(artSource => {
            options.onReveal?.();
            return announce!({ cardId, artSource });
          }).catch(() => undefined);
        }
      }
    });
  });
}
