import { nativeUpdates, type NativeUpdateState } from "./native-updates";
import { recordCarriedConnectionDiagnostic, connectionDiagnosticsActive } from "../coop/services/connection-diagnostic-runtime";

/** The installed app's own files, not a downloaded update. */
const INSTALLED = "Installed app";
const REPORT_CHECK_MS = 30_000;
const INSTALLED_KEY = Symbol.for("wildstat.app-update-notice");

/** A downloaded update waiting for the next launch: something to tell the player about. */
export function updateWaiting(state: Pick<NativeUpdateState, "channel" | "pending"> | null | undefined) {
  return Boolean(state && state.channel === "production" && state.pending && state.pending !== INSTALLED);
}

/** One line for the server: what the phone runs, what waits, and what the updater last said. */
export function updateReport(state: NativeUpdateState, launch = "") {
  if (state.build && state.outcome) {
    // Compact enough for the 240-character private diagnostic field. Use a
    // per-launch nonce to distinguish repeated reports from separate boots.
    const id = (value?: string | null) => value && value !== INSTALLED ? value.slice(0, 44) : "-";
    return `ota1 ${state.channel} ${state.build} ${state.outcome} ${state.checkedAt ?? 0} ${launch || "-"} ${id(state.current)} ${id(state.pending)} ${id(state.target)} ${id(state.rollbackId)}`;
  }
  return `current=${state.current} pending=${state.pending ?? "none"} channel=${state.channel} message=${state.message}`.slice(0, 240);
}

/** Once the app opens, show background downloads and leave restart timing to the player. */
export function installAppUpdateNotice(doc: Document = document) {
  // Both coop-client.js (for the start/protocol-refusal screens) and game.js call this; install once per document.
  const markerHost = doc as unknown as Record<symbol, unknown>;
  if (markerHost[INSTALLED_KEY]) return;
  markerHost[INSTALLED_KEY] = true;
  const launch = Math.random().toString(36).slice(2, 12);
  let banner: HTMLElement | null = null, dismissed = "", reported = "";
  function render() {
    const state = nativeUpdates()?.snapshot();
    report(state);
    const downloading = state?.channel === "production" && state.downloading;
    const show = downloading || (updateWaiting(state) && state!.pending !== dismissed);
    if (!show) { if (banner) banner.hidden = true; return; }
    if (!banner) {
      banner = doc.createElement("section");
      banner.id = "appUpdateReadyBanner";
      const message = doc.createElement("span");
      message.setAttribute("role", "status");
      const restart = nativeUpdates()?.applyNow;
      // One tap restarts into it; an older updater without the restart asks for a close and reopen.
      const ok = doc.createElement("button");
      ok.type = "button";
      ok.textContent = restart ? "Later" : "OK";
      ok.addEventListener("click", () => { dismissed = nativeUpdates()?.snapshot().pending ?? ""; render(); });
      if (restart) {
        const now = doc.createElement("button");
        now.type = "button";
        now.textContent = "Restart";
        now.addEventListener("click", () => {
          if (now.disabled) return;
          now.disabled = true;
          void Promise.resolve(nativeUpdates()?.applyNow?.()).catch(() => {}).finally(() => { now.disabled = false; });
        });
        banner.append(message, now, ok);
      } else banner.append(message, ok);
      doc.body.append(banner);
    }
    const label = downloading ? "Downloading update" : "App update ready";
    banner.setAttribute("aria-label", label);
    banner.firstElementChild!.textContent = downloading
      ? state?.percent === undefined ? "Downloading update…" : state.percent === 100 ? "Verifying update…" : `Downloading update · ${state.percent}%`
      : nativeUpdates()?.applyNow ? "Update Ready" : "Update ready · Close and reopen WildStat";
    for (const button of banner.querySelectorAll("button")) button.hidden = Boolean(downloading);
    banner.hidden = false;
  }
  function report(state: NativeUpdateState | undefined) {
    if (!state || state.busy || !connectionDiagnosticsActive()) return;
    const line = updateReport(state, launch);
    if (line === reported) return;
    reported = line;
    recordCarriedConnectionDiagnostic("app-update", { detail: line });
  }
  const view = doc.defaultView;
  view?.addEventListener("wildstat:ota-available", render);
  view?.addEventListener("wildstat:ota-changed", render);
  // Diagnostics start after sign-in: the first state is reported once they can carry it.
  view?.setInterval(() => report(nativeUpdates()?.snapshot()), REPORT_CHECK_MS);
  render();
}
