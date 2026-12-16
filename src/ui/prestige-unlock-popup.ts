import { setPrestigeBadgeLevel } from "./prestige-badge";
import { prestigeCapped, prestigeEndlessRequirement, prestigeRequirementHint } from "../../shared/prestige";
import {
  PRESTIGE_ARMED_WARNING, PRESTIGE_COST, PRESTIGE_KEEP_ARMED_WARNING, PRESTIGE_KEEP_COST,
  prestigeRewardLabel, submitPrestige, type PrestigeResult,
} from "./prestige-panel";
import { setHidden } from "./dom-write";
import { screenIsBusy } from "./gameplay-windows";

/** One record per identity. Older level-only records predate the map restart. */
export const PRESTIGE_UNLOCK_ANNOUNCED_KEY = "wildstat.prestigeUnlockAnnounced.v2";
export const prestigeUnlockStorageKey = (identity: string) => `${PRESTIGE_UNLOCK_ANNOUNCED_KEY}:${identity}`;

/** The boss's death, its loot and the kill toasts land first; then the window. */
const SETTLE_MS = 1_200;
/**
 * The window arrives unasked, often while the player is tapping to move or
 * fire. Presses this soon after it opens are the tail of that tapping, not a
 * choice, and the second press of a reset must not be the other half of a
 * double tap.
 */
const INPUT_GRACE_MS = 700;
const CONFIRM_GAP_MS = 400;
/**
 * It closes itself this long after opening, unless a prestige is under way.
 * It does not pause the game, so a player idle or autofarming when the
 * unlock arrives plays on.
 */
export const AUTO_CLOSE_MS = 60_000;

/**
 * The level to announce, or 0 for none.
 *
 * The panel and server use the same boss requirement. The stored level
 * prevents a reload or reconnect from repeating an announcement this run.
 */
export function prestigeLevelToAnnounce(state: {
  level: number; campaignComplete: boolean; completedEndless: number; announced: number; expanded?: boolean;
}) {
  const next = Math.max(0, Math.floor(state.level)) + 1;
  if (prestigeCapped(next, state.expanded) || !state.campaignComplete || state.completedEndless < prestigeEndlessRequirement(next)) return 0;
  return state.announced >= next ? 0 : next;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export type PrestigeUnlockPopupDependencies = {
  identity: () => string;
  /**
   * The account's own rows have all arrived: its prestige row, its campaign
   * progress and its Endless count. Before then a missing prestige row reads
   * as level 0, which would announce Prestige 1 to someone long past it.
   */
  ready: () => boolean;
  /** Gameplay paused by another window, a duel: anything the DOM cannot show. */
  blocked?: () => boolean;
  level: () => number;
  runTiming: () => { prestige: number; startPlayedMs: number } | null;
  campaignComplete: () => boolean;
  completedEndless: () => number;
  keepProgress?: () => boolean;
  expanded?: () => boolean;
  /** The prestige panel's own reducer call. */
  runPrestige: () => Promise<PrestigeResult>;
  showMessage?: (text: string) => void;
  storage?: StorageLike | null;
  root?: Document;
  now?: () => number;
  settleMs?: number;
};

/**
 * "Prestige N unlocked": raised once per run per identity, the first time
 * the account meets that level's requirement with nothing else on screen.
 *
 * Built from the prestige window's own pieces — its frame, its footer, its red
 * confirm that arms before it resets — so it reads as that window's doorstep.
 * "Later" only closes it; the prestige panel in the profile stays the place to
 * do it afterwards.
 */
export function createPrestigeUnlockPopup(dependencies: PrestigeUnlockPopupDependencies) {
  const root = dependencies.root ?? document;
  const now = dependencies.now ?? (() => performance.now());
  const settleMs = dependencies.settleMs ?? SETTLE_MS;
  const storage = dependencies.storage === undefined
    ? (typeof localStorage === "undefined" ? null : localStorage)
    : dependencies.storage;
  // Also the fallback when private browsing refuses storage: remembering for
  // this session is the most that is left.
  const remembered = new Map<string, { start: number; level: number }>();

  const overlay = root.createElement("div");
  overlay.id = "prestigeUnlock";
  overlay.hidden = true;
  overlay.innerHTML = `<section class="prestige-window prestige-unlock-window" role="dialog" aria-modal="true" aria-labelledby="prestigeUnlockTitle prestigeUnlockKicker" aria-describedby="prestigeUnlockReward">
    <header class="prestige-header">
      <span class="player-prestige-badge prestige-unlock-badge" aria-hidden="true"></span>
      <h2 id="prestigeUnlockTitle" class="window-banner window-banner--blue"><span></span></h2>
      <div id="prestigeUnlockKicker" class="prestige-unlock-kicker">UNLOCKED</div>
    </header>
    <p id="prestigeUnlockReward" class="prestige-unlock-reward"></p>
    <p class="prestige-cost"></p>
    <p class="prestige-unlock-later">Not now? Prestige waits in your profile until you are ready.</p>
    <div class="prestige-status" role="status" aria-live="polite"></div>
    <footer class="prestige-footer">
      <button type="button" class="prestige-confirm prestige-unlock-confirm">Prestige now</button>
      <button type="button" class="window-back-button game-confirm-cancel prestige-unlock-later-button">Later</button>
    </footer>
  </section>`;
  root.body.append(overlay);
  const badge = overlay.querySelector<HTMLElement>(".prestige-unlock-badge")!;
  const title = overlay.querySelector<HTMLElement>("#prestigeUnlockTitle > span")!;
  const reward = overlay.querySelector<HTMLElement>(".prestige-unlock-reward")!;
  const cost = overlay.querySelector<HTMLElement>(".prestige-cost")!;
  const status = overlay.querySelector<HTMLElement>(".prestige-status")!;
  const confirmButton = overlay.querySelector<HTMLButtonElement>(".prestige-unlock-confirm")!;
  const laterButton = overlay.querySelector<HTMLButtonElement>(".prestige-unlock-later-button")!;

  let open = false, preview = false, armed = false, pending = false;
  let openedAt = 0, armedAt = 0, acceptInputAt = 0;
  /** The level waiting to be announced and when it first became due, so the boss's own moment lands first. */
  let due: { identity: string; start: number; level: number; since: number } | null = null;

  /** Read from storage once per identity; this runs on every HUD tick. */
  function announced(identity: string, start: number) {
    let known = remembered.get(identity);
    if (!known) {
      let saved: string | null = null;
      try { saved = storage?.getItem(prestigeUnlockStorageKey(identity)) ?? null; } catch { /* storage refused */ }
      const [savedStart, level] = (saved ?? "").split(":").map(Number);
      known = { start: savedStart, level: level || 0 };
      remembered.set(identity, known);
    }
    return known.start === start ? known.level : 0;
  }

  function markAnnounced(identity: string, start: number, level: number) {
    remembered.set(identity, { start, level });
    try { storage?.setItem(prestigeUnlockStorageKey(identity), `${start}:${level}`); } catch { /* storage refused */ }
  }

  function disarm() {
    armed = false;
    confirmButton.textContent = "Prestige now";
    confirmButton.classList.remove("is-armed");
  }

  function show(level: number, asPreview: boolean) {
    preview = asPreview;
    disarm();
    setPrestigeBadgeLevel(badge, level);
    title.textContent = `Prestige ${level}`;
    reward.textContent = `You would earn ${prestigeRewardLabel(level - 1)}.`;
    cost.textContent = dependencies.keepProgress?.() ? PRESTIGE_KEEP_COST : PRESTIGE_COST;
    status.textContent = "";
    confirmButton.disabled = laterButton.disabled = false;
    openedAt = now();
    // Protect against stray taps only when the popup first interrupts play.
    if (!open) {
      open = true;
      acceptInputAt = openedAt + INPUT_GRACE_MS;
      overlay.hidden = false;
      laterButton.focus?.();
    }
  }

  function close() {
    if (!open || pending) return;
    open = false;
    overlay.hidden = true;
    disarm();
  }

  function nextUnlock() {
    const identity = dependencies.identity();
    if (!identity || !dependencies.ready()) return null;
    const current = Math.max(0, Math.floor(dependencies.level()));
    // A restart can unlock the very same prestige again. Wait for the run
    // timer and level to agree after a reconnect before trusting either one.
    const run = dependencies.runTiming();
    if (!run || run.prestige !== current) return null;
    const start = run.startPlayedMs;
    const level = prestigeLevelToAnnounce({
      level: current,
      campaignComplete: dependencies.campaignComplete(),
      completedEndless: dependencies.completedEndless(),
      announced: announced(identity, start),
      expanded: dependencies.expanded?.(),
    });
    return level ? { identity, start, level } : null;
  }

  /** Settle the boss rewards before interrupting gameplay with the first unlock. */
  function poll() {
    if (open) { if (!pending && now() - openedAt >= AUTO_CLOSE_MS) close(); return; }
    const next = nextUnlock();
    if (!next) { due = null; return; }
    const { identity, start, level } = next;
    // Back from a panel already showing this level should return to the game.
    if (root.getElementById("prestigeOverlay")?.hidden === false) {
      markAnnounced(identity, start, level);
      due = null;
      return;
    }
    if (due?.identity !== identity || due.start !== start || due.level !== level) due = { identity, start, level, since: now() };
    if (now() - due.since < settleMs) return;
    if (dependencies.blocked?.() || screenIsBusy(root, overlay)) return;
    due = null;
    show(level, false);
    markAnnounced(identity, start, level);
  }

  confirmButton.addEventListener("click", async () => {
    if (!open || pending || now() < acceptInputAt) return;
    if (!preview) {
      const hint = prestigeRequirementHint(dependencies.campaignComplete(), dependencies.completedEndless(),
        dependencies.level() + 1, undefined, dependencies.expanded?.());
      if (hint) { disarm(); status.textContent = hint; return; }
    }
    // Losing every map unlock deserves a second press, not a single tap.
    if (!armed) {
      armed = true;
      armedAt = now();
      confirmButton.textContent = "Yes, prestige";
      confirmButton.classList.add("is-armed");
      status.textContent = dependencies.keepProgress?.() ? PRESTIGE_KEEP_ARMED_WARNING : PRESTIGE_ARMED_WARNING;
      return;
    }
    if (now() - armedAt < CONFIRM_GAP_MS) return;
    if (preview) {
      disarm();
      status.textContent = "Preview only. Nothing was reset.";
      return;
    }
    pending = true; disarm();
    confirmButton.disabled = laterButton.disabled = true;
    status.textContent = "Prestiging…";
    const identity = dependencies.identity(), confirmedLevel = dependencies.level() + 1;
    const outcome = await submitPrestige(dependencies.runPrestige, dependencies.level);
    pending = false;
    confirmButton.disabled = laterButton.disabled = false;
    if (outcome.ok) {
      const next = nextUnlock();
      if (next && next.identity === identity && next.level === confirmedLevel + 1) {
        show(next.level, false);
        markAnnounced(identity, next.start, next.level);
      } else close();
      dependencies.showMessage?.(outcome.message);
    } else {
      status.textContent = outcome.error;
    }
  });
  laterButton.addEventListener("click", () => {
    if (now() < acceptInputAt) return;
    close();
  });
  overlay.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.stopPropagation(); close(); }
  });

  return {
    poll,
    close,
    isOpen: () => open,
    /**
     * Developer preview: the window for the next level, now, whatever the
     * account's progress. It records nothing, and its confirm resets nothing.
     */
    preview() {
      if (open) return;
      show(Math.max(0, Math.floor(dependencies.level())) + 1, true);
    },
  };
}

/** The developer panel row that opens the preview. */
export function createPrestigeUnlockPreviewControl(parent: HTMLElement, dependencies: {
  allowed: () => boolean;
  preview: () => void;
}) {
  const root = parent.ownerDocument;
  const row = root.createElement("div");
  row.className = "setting-row";
  const label = root.createElement("span");
  label.textContent = "PRESTIGE UNLOCK POPUP";
  const button = root.createElement("button");
  button.type = "button";
  button.className = "secondary-button";
  button.textContent = "PREVIEW";
  button.setAttribute("aria-label", "Preview prestige unlock popup");
  row.append(label, button);
  parent.append(row);
  const render = () => { setHidden(row, !dependencies.allowed()); };
  button.addEventListener("click", () => { if (dependencies.allowed()) dependencies.preview(); });
  render();
  return { render, element: row };
}
