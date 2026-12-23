/** The game this long in the background stops receiving other players' movement, until it is looked at again. */
export const BACKGROUND_PAUSE_MS = 60_000;
/** With the eye off, a player standing still this long is shown to players with it on (they cost them nothing). */
export const EYE_OFF_SHOWN_IDLE_MS = 30_000;

/** Calls `setPaused(true)` once the page has been hidden a while, and `setPaused(false)` as soon as it is shown. */
export function watchBackground(doc: Document, setPaused: (paused: boolean) => void) {
  let paused = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function set(value: boolean) {
    if (paused === value) return;
    paused = value;
    setPaused(value);
  }
  function check() {
    clearTimeout(timer);
    if (doc.hidden) timer = setTimeout(() => set(true), BACKGROUND_PAUSE_MS);
    else set(false);
  }
  doc.addEventListener("visibilitychange", check);
  check();
  return () => { clearTimeout(timer); doc.removeEventListener("visibilitychange", check); };
}
