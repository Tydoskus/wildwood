import { EYE_OFF_SHOWN_IDLE_MS, watchBackground } from "./multiplayer-idle";
import { MULTIPLAYER_TOGGLE_COOLDOWN_MS as COOLDOWN_MS } from "../../shared/multiplayer";

const STORAGE_KEY = "wildstat-show-other-players";

/**
 * The eye remembers its setting on this device, through reloads and updates.
 *
 * A player who turned it on comes back seen, and one who turned it off stays hidden.
 * On, it stays on however long they stand still.
 *
 * A brand new player starts with it off, and finishing the tutorial turns it
 * on once, so they walk out of it and see the others around them.
 */
export function createPlayerVisibilityToggle(options: {
  button: HTMLButtonElement;
  setVisible: (visible: boolean) => void;
  /** Eye on: whether others' movement comes in. Off only while the game sits in the background; the player stays seen. */
  setReceiving: (receiving: boolean) => void;
  /** Eye off: be seen anyway, by players with it on, while idle or autofarming. */
  setShown?: (shown: boolean) => void;
  storage?: Pick<Storage, "getItem" | "setItem">;
}) {
  let lastManualAt = performance.now(), shown = false;
  let stored: string | null = null;
  try { stored = options.storage?.getItem(STORAGE_KEY) ?? null; } catch { /* Storage may be unavailable. */ }
  let enabled = stored === "true";
  /** The tutorial's one automatic switch-on, which never fires twice. */
  let tutorialEnabled = false;
  let cooldownUntil = 0;
  let suspended = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  options.button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="player-visibility-slash" d="m4 3 16 18"/></svg><span class="player-visibility-countdown" aria-hidden="true"></span>`;
  const countdown = options.button.querySelector<HTMLElement>(".player-visibility-countdown")!;
  const stopWatching = watchBackground(options.button.ownerDocument, paused => { if (enabled) options.setReceiving(!paused); });
  function refresh() {
    clearTimeout(timer);
    const seconds = Math.max(0, Math.ceil((cooldownUntil - performance.now()) / 1000));
    options.button.disabled = seconds > 0;
    countdown.textContent = seconds ? String(seconds) : "";
    options.button.setAttribute("aria-pressed", String(enabled));
    options.button.dataset.state = enabled ? "on" : "off";
    const action = enabled ? "Turn multiplayer off" : "Turn multiplayer on";
    const label = seconds ? `${action} — available in ${seconds} seconds` : action;
    options.button.setAttribute("aria-label", label);
    options.button.title = label;
    if (seconds) timer = setTimeout(refresh, Math.min(1000, cooldownUntil - performance.now()));
  }
  const click = () => {
    if (performance.now() < cooldownUntil) return;
    enabled = !enabled;
    cooldownUntil = performance.now() + COOLDOWN_MS;
    try { options.storage?.setItem(STORAGE_KEY, String(enabled)); } catch { /* Keep the session preference. */ }
    refresh();
    options.setVisible(enabled);
  };
  options.button.addEventListener("click", click);
  refresh();
  options.setVisible(enabled);
  return {
    /**
     * An update is about to reload the page. The setting stays as it is, so
     * the next page comes back as seen as this one was.
     */
    suspend() {
      suspended = true;
    },
    /**
     * The tutorial has just been completed. This is the only thing that turns
     * multiplayer on without the player asking, so someone stepping out of
     * their first fight sees the others doing the same.
     */
    enableForTutorial() {
      if (suspended || tutorialEnabled || enabled) return;
      tutorialEnabled = true;
      enabled = true;
      try { options.storage?.setItem(STORAGE_KEY, "true"); } catch { /* Keep the session value. */ }
      refresh();
      options.setVisible(true);
    },
    /**
     * Each frame: whether the player steered by hand, and whether autofarm is
     * farming. Eye off, they are seen while farming or once they have stood
     * still a while, and never while they walk: an eye-off player sends their
     * position only every 30 seconds.
     */
    noteActivity(manual: boolean, farming: boolean) {
      const now = performance.now();
      if (manual) lastManualAt = now;
      const next = !enabled && !suspended && (farming || now - lastManualAt >= EYE_OFF_SHOWN_IDLE_MS);
      if (next !== shown) { shown = next; options.setShown?.(next); }
    },
    dispose() { stopWatching(); clearTimeout(timer); options.button.removeEventListener("click", click); },
  };
}
