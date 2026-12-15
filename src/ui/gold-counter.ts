import { formatGemAmount } from "./number-format";

type GoldCounterElements = { hudGoldWallet: HTMLElement; hudGoldBalance: HTMLElement };
type GemCounterElements = { hudGemWallet: HTMLElement; hudGemBalance: HTMLElement };

/** The same balances live in Inventory on Compact and below the profile on Classic. */
export function refreshGoldCounter(elements: GoldCounterElements, gold: bigint) {
  const text = formatGemAmount(gold);
  if (elements.hudGoldBalance.textContent === text) return;
  elements.hudGoldBalance.textContent = text;
  elements.hudGoldWallet.setAttribute("aria-label", `${text} Gold`);
}

/** The gem chip and the gold chip beside it, each written only when its number changed. */
export function refreshWalletCounters(elements: GemCounterElements & GoldCounterElements, gems: bigint, gold: bigint) {
  const text = formatGemAmount(gems);
  if (elements.hudGemBalance.textContent !== text) {
    elements.hudGemBalance.textContent = text;
    elements.hudGemWallet.setAttribute("aria-label", `${text} Gems`);
    const shop = elements.hudGemBalance.ownerDocument?.getElementById("gemShopBalance");
    if (shop && !shop.hidden) shop.textContent = `${text} Gems`;
  }
  refreshGoldCounter(elements, gold);
}
