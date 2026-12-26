/** Installed synchronously by native-commerce.js, before the account shell loads. */
const LAUNCH_KEY = Symbol.for("wildstat.android-launch-update");
type LaunchStatus = { phase: "checking" | "downloading" | "installing"; percent?: number };
type LaunchUpdate = ReturnType<typeof beginLaunchUpdate>;

export function launchUpdate(): LaunchUpdate | undefined {
  return (globalThis as Record<symbol, unknown>)[LAUNCH_KEY] as LaunchUpdate | undefined;
}

export function beginLaunchUpdate() {
  const globals = globalThis as Record<symbol, unknown>;
  let notify: ((state: LaunchStatus) => void) | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let resolve!: () => void;
  let status: LaunchStatus = { phase: "checking" };
  const finished = new Promise<void>(done => { resolve = done; });
  const deadline = Date.now() + 55_000;
  function finish() {
    if (globals[LAUNCH_KEY] !== launch) return;
    clearTimeout(timer);
    delete globals[LAUNCH_KEY];
    notify = undefined;
    resolve();
  }
  function arm() {
    clearTimeout(timer);
    const limit = status.phase === "downloading" ? 15_000 : 5_000;
    timer = setTimeout(finish, Math.min(limit, deadline - Date.now()));
  }
  const launch = {
    finished, finish,
    active: () => globals[LAUNCH_KEY] === launch && Date.now() < deadline,
    subscribe(listener: (state: LaunchStatus) => void) { notify = listener; notify(status); },
    update(next: LaunchStatus) {
      if (!launch.active() || (next.phase === status.phase && next.percent === status.percent)) return;
      status = next;
      arm();
      notify?.(status);
    },
  };
  globals[LAUNCH_KEY] = launch;
  arm();
  return launch;
}

/** Reuse the sign-in loader. A stalled native bridge must never strand the player here. */
export function showLaunchUpdate(launch: LaunchUpdate, doc: Document = document) {
  const panel = doc.getElementById("connectionPanel");
  const choices = doc.getElementById("accountChoicePanel");
  const heading = panel?.querySelector(".loading-heading");
  const fill = doc.getElementById("loadingFill");
  const detail = doc.getElementById("loadingDetail");
  const title = heading?.textContent ?? "";
  if (panel) panel.hidden = false;
  if (choices) choices.hidden = true;
  launch.subscribe(({ phase, percent }) => {
    if (heading) heading.textContent = phase === "checking" ? "CHECKING FOR UPDATES"
      : phase === "installing" ? "INSTALLING UPDATE" : "DOWNLOADING UPDATE";
    if (detail) detail.textContent = phase === "checking" ? "" : phase === "installing" ? "Restarting WildStat…"
      : percent === undefined ? "Downloading…" : percent === 100 ? "Verifying update…" : `${percent}%`;
    if (fill) {
      fill.classList.toggle("is-checking-update", percent === undefined);
      fill.style.width = percent === undefined ? "32%" : `${percent}%`;
    }
  });
  return launch.finished.then(() => {
    if (heading) heading.textContent = title;
    if (detail) detail.textContent = "";
    if (fill) {
      fill.classList.remove("is-checking-update");
      fill.style.removeProperty("width");
    }
  });
}
