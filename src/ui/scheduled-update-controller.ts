import { activeRelease, isMapRestart, type ReleaseWindow } from "../../shared/release-window";
import { isNewerGameVersion } from "../app/version";

type UpdateView = { text: string; blocking: boolean; urgent: boolean; countdown?: { clock: string; fraction: number } };
export function createScheduledUpdateController(d: {
  now: () => number;
  release: () => ReleaseWindow | null;
  /** This build. A window for a version it already runs (a client update announced after it loaded) is not for it. */
  version?: string;
  playing: () => boolean;
  forcedUpdateRequired?: () => boolean;
  pause: (paused: boolean) => void;
  save: () => void;
  drain: () => Promise<boolean>;
  acknowledge: (id: string) => Promise<unknown>;
  rememberSession: (version: string) => boolean;
  render: (view: UpdateView) => void;
  checkVersion: () => void;
}) {
  let busy = false, acknowledged = "", retryAt = 0, paused = false, seen = "";
  let generation = 0;
  const release = () => {
    const notice = d.release();
    return notice && d.version && notice.id.startsWith("client-") && !isNewerGameVersion(notice.version, d.version) ? null : notice;
  };
  function pause(value: boolean) { if (paused !== value) { paused = value; d.pause(value); } }
  async function drain() {
    d.save();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([d.drain(), new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 10_000); })]);
    } catch { return false; }
    finally { clearTimeout(timer); }
  }
  async function prepareReload(version: string) {
    if (!d.playing()) return true;
    if (activeRelease(release(), d.now()) || busy) return false;
    busy = true;
    const currentGeneration = generation;
    pause(true);
    d.render({ text: "Saving progress…", blocking: true, urgent: false });
    const saved = await drain();
    // An already-enforced protocol change cannot acknowledge old reducers.
    // Its persisted reward queue must resume in the new client instead of
    // trapping the account on the old build indefinitely.
    const ready = (saved || d.forcedUpdateRequired?.() === true) && currentGeneration === generation && !activeRelease(release(), d.now()) && d.rememberSession(version);
    busy = false;
    if (!ready) {
      pause(false);
      d.render({ text: "Update waiting for progress to sync", blocking: false, urgent: false });
    }
    return ready;
  }
  function tick() {
    const current = release(), now = d.now();
    const active = activeRelease(current, now);
    const key = active ? `${active.id}:${active.phase}` : "";
    if (key !== seen) {
      generation++;
      seen = key;
      if (!active) {
        pause(false);
        if (current?.phase === "complete" && current.reload) d.checkVersion();
      }
    }
    if (!active) {
      if (!busy) d.render({ text: "", blocking: false, urgent: false });
      return;
    }
    const restart = isMapRestart(active);
    if (active.phase === "scheduled") {
      const seconds = Math.max(0, Math.ceil((active.startsAt - now) / 1000));
      // Freeze at the server deadline, even if the next notice is still in transit.
      const stopped = seconds === 0 && d.playing();
      pause(stopped);
      const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
      const duration = Math.max(1, Math.ceil((active.startsAt - active.updatedAt) / 1000));
      d.render({ text: seconds ? (restart ? "Reset to Map 1 in" : "Update in") : "Preparing update…",
        blocking: stopped, urgent: seconds <= 10,
        countdown: seconds ? { clock, fraction: Math.min(1, seconds / duration) } : undefined });
      return;
    }
    if (!d.playing()) {
      d.render({ text: "", blocking: false, urgent: false });
      return;
    }
    pause(true);
    const message = restart ? "Returning everyone to Map 1…" : "Updating… You’ll reconnect automatically.";
    d.render({ text: active.phase === "draining" && acknowledged !== active.id ? "Saving progress…" : message, blocking: true, urgent: false });
    if (active.phase !== "draining" || acknowledged === active.id || busy || now < retryAt) return;
    busy = true;
    const currentGeneration = generation;
    void drain().then(async saved => {
      if (!saved || currentGeneration !== generation || !activeRelease(release(), d.now())) return;
      await d.acknowledge(active.id);
      if (currentGeneration === generation) acknowledged = active.id;
    }).catch(() => {}).finally(() => { busy = false; retryAt = d.now() + 2_000; });
  }
  return { tick, prepareReload, canReload: () => !activeRelease(release(), d.now()) };
}

export function createScheduledUpdateView(screen: { setScheduledUpdate: (text: string) => void }, documentValue = document) {
  const element = documentValue.createElement("div");
  element.className = "scheduled-update";
  element.hidden = true;
  element.setAttribute("role", "status");
  element.setAttribute("aria-live", "polite");
  const text = documentValue.createElement("span");
  const clock = documentValue.createElement("time");
  clock.setAttribute("role", "timer");
  clock.setAttribute("aria-live", "off");
  element.append(text, clock);
  documentValue.body.append(element);
  let previous = "";
  return (view: UpdateView) => {
    const key = JSON.stringify(view);
    if (key === previous) return;
    previous = key;
    // A blocking phase uses the connection screen; the countdown stays a small notice.
    screen.setScheduledUpdate(view.blocking ? view.text : "");
    element.hidden = !view.text || view.blocking;
    element.classList.toggle("scheduled-update--urgent", view.urgent);
    if (text.textContent !== view.text) text.textContent = view.text;
    clock.hidden = !view.countdown;
    clock.textContent = view.countdown?.clock ?? "";
    element.style.setProperty("--time-left", String(view.countdown?.fraction ?? 0));
  };
}
