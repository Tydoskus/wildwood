import { createPlayerTravelControl } from "./player-travel-control";
import { createDevBugDot } from "./dev-bug-dot";
import { createOfflineProgressTestControl } from "./offline-progress-test-control";
import { createBossHitboxOverlayControl } from "./boss-hitbox-overlay-control";
import { createPrestigeUnlockPreviewControl } from "./prestige-unlock-popup";
import { createOtaPanel } from './ota-panel';
import { setHidden } from './dom-write';
import { createBalanceEditorPanel, type BalanceEditorDependencies } from "./balance-editor-panel";
import { createDevModerationLog, type ModerationLogLoader } from "./dev-moderation-log";
import { createDevConsolePanels, type DevConsoleApi } from "./dev-console-panels";
import type { DevConsoleOverview } from "../../shared/dev-console";
import { requiredElement } from "../game/runtime/dom";
import { createDevReviewPanel, type DevReviewApi } from "./dev-review-panel";
import { createDevPlayerPanel, type DevPlayerApi } from "./dev-player-panel";
import type { ConfirmPrompt } from "./confirm-dialog";
import type { PerformanceSnapshot } from "../game/runtime/performance-monitor";
import {
  BROWSER_VIRTUAL_PLAYER_LIMIT,
  VIRTUAL_PLAYER_DEFAULT,
  normalizeVirtualPlayerCount,
} from "../../shared/virtual-player-load-test";
import type { AnalyticsDashboard } from "../coop/services/analytics-types";

type DevPanelTab = "reports" | "bugs" | "muted" | "banned" | "deletions" | "players" | "moderation" | "controls" | "balance" | "performance" | "analytics";

type BugReportEntry = { id: bigint; reportedAtMs: number };

type DevPanelMetrics = {
  performance: PerformanceSnapshot;
  enemies: number;
  projectiles: number;
  particles: number;
  remotePlayers: number;
  dpr: number;
  canvasWidth: number;
  canvasHeight: number;
  subscriptions: number;
};

type VirtualPlayerLoadTestState = {
  phase: "idle" | "starting" | "running" | "stopping";
  requested: number;
  connected: number;
  failures: number;
  movementHz: number;
  saveIntervalMs: number;
};

type DevPanelDependencies = {
  teleportPlayer: (query: string) => Promise<void>;
  simulateTimeAway: (seconds: number) => Promise<boolean>;
  offlineWindowRank?: () => number;
  /** Opens the "Prestige N unlocked" window without beating a boss. */
  previewPrestigeUnlock?: () => void;
  balance: BalanceEditorDependencies;
  /** Server calls for the triage tabs; null while disconnected. */
  review: () => (DevReviewApi & DevPlayerApi & DevConsoleApi) | null;
  confirm: ConfirmPrompt;
  /** The server-assigned identity the connection authenticated as. */
  localIdentity: () => string;
  isDeveloper: () => boolean;
  getNameTagVisible: () => boolean;
  setNameTagVisible: (visible: boolean) => Promise<{ ok?: boolean; error?: string } | undefined> | undefined;
  getPresenceVisible: () => boolean;
  setPresenceVisible: (visible: boolean) => Promise<{ ok?: boolean; error?: string } | undefined> | undefined;
  getVirtualPlayerLoadTest: () => VirtualPlayerLoadTestState;
  startVirtualPlayers: (count: number) => Promise<{ ok?: boolean; error?: string; connected?: number; requested?: number } | undefined> | undefined;
  stopVirtualPlayers: () => Promise<{ ok?: boolean; error?: string } | undefined> | undefined;
  loadModerationLog: ModerationLogLoader;
  getBugReports: () => BugReportEntry[];
  deleteBugReport: (id: bigint) => Promise<{ ok?: boolean; error?: string } | undefined> | undefined;
  loadAnalytics: (fromDayKey: string, toDayKey: string) => Promise<AnalyticsDashboard>;
  getMetrics: () => DevPanelMetrics;
  closeCompetingWindows: () => void;
  showMessage: (message: string, color: string) => void;
};

/** Dev-only UI state, tabs, and live diagnostics. Game code only supplies data. */
export function createDevPanelController(dependencies: DevPanelDependencies) {
  const button = requiredElement("devAuditBtn");
  const settingsRow = requiredElement("developerSettingsRow");
  const panel = requiredElement("devAudit");
  const closeButton = requiredElement("closeDevAuditBtn");
  const gate = requiredElement("devAccessGate");
  const tabList = requiredElement("devAuditTabs");
  const tabs: Record<DevPanelTab, HTMLElement> = {
    reports: requiredElement("devReportsTab"),
    bugs: requiredElement("devBugReportsTab"),
    muted: requiredElement("devMutedTab"),
    banned: requiredElement("devBannedTab"),
    deletions: requiredElement("devDeletionsTab"),
    players: requiredElement("devPlayersTab"),
    moderation: requiredElement("devModerationTab"),
    controls: requiredElement("devControlsTab"),
    balance: requiredElement("devBalanceTab"),
    performance: requiredElement("devPerformanceTab"),
    analytics: requiredElement("devAnalyticsTab"),
  };
  const tabPanels: Record<DevPanelTab, HTMLElement> = {
    reports: requiredElement("devReportsPanel"),
    bugs: requiredElement("devBugReportsPanel"),
    muted: requiredElement("devMutedPanel"),
    banned: requiredElement("devBannedPanel"),
    deletions: requiredElement("devDeletionsPanel"),
    players: requiredElement("devPlayersPanel"),
    moderation: requiredElement("devModerationPanel"),
    controls: requiredElement("devControlsPanel"),
    balance: requiredElement("devBalancePanel"),
    performance: requiredElement("devPerformancePanel"),
    analytics: requiredElement("devAnalyticsPanel"),
  };
  const playerTravel = createPlayerTravelControl(tabPanels.controls, { allowed: dependencies.isDeveloper, travel: dependencies.teleportPlayer, showMessage: dependencies.showMessage });
  const offlineProgressTest = createOfflineProgressTestControl(tabPanels.controls, {
    allowed: dependencies.isDeveloper, simulate: dependencies.simulateTimeAway, offlineWindowRank: dependencies.offlineWindowRank, showMessage: dependencies.showMessage,
  });
  const bossHitboxes = createBossHitboxOverlayControl(tabPanels.controls, { allowed: dependencies.isDeveloper });
  const prestigeUnlockPreview = createPrestigeUnlockPreviewControl(tabPanels.controls, {
    allowed: () => dependencies.isDeveloper() && Boolean(dependencies.previewPrestigeUnlock),
    // The popup waits for other windows to clear, so this one steps aside first.
    preview: () => { close(); dependencies.previewPrestigeUnlock?.(); },
  });
  const ota = createOtaPanel(tabPanels.controls);
  const balance = createBalanceEditorPanel(tabPanels.balance, dependencies.balance);
  const moderation = createDevModerationLog(tabPanels.moderation, dependencies.loadModerationLog);
  const players = createDevPlayerPanel(tabPanels.players, {
    api: dependencies.review, confirm: dependencies.confirm, showMessage: dependencies.showMessage, onAccessDenied: denyAccess,
  });
  const reviews = createDevReviewPanel({ reports: tabPanels.reports, bugs: tabPanels.bugs }, {
    api: dependencies.review,
    deleteBug: dependencies.deleteBugReport,
    confirm: dependencies.confirm,
    showMessage: dependencies.showMessage,
    onCounts: ({ reports, bugs }) => showOverview({ ...counts, pendingReports: reports, openBugs: bugs }),
    openPlayer,
  });
  const consolePanels = createDevConsolePanels({ muted: tabPanels.muted, banned: tabPanels.banned, deletions: tabPanels.deletions }, {
    api: dependencies.review, confirm: dependencies.confirm, showMessage: dependencies.showMessage,
    openPlayer, onOverview: showOverview, onAccessDenied: denyAccess,
  });
  // A new bug report shows a red dot on the way to the Bugs tab until it is looked at.
  const settingsButton = document.getElementById("settingsBtn");
  const bugDot = createDevBugDot({ targets: [...(settingsButton ? [settingsButton] : []), button], reports: dependencies.getBugReports, isDeveloper: dependencies.isDeveloper });
  let counts: DevConsoleOverview = { pendingReports: 0, openBugs: 0, muted: 0, banned: 0, deletions: 0 };
  const overviewTabs: [keyof DevConsoleOverview, DevPanelTab, string][] = [
    ["pendingReports", "reports", "Reports"], ["openBugs", "bugs", "Bugs"], ["muted", "muted", "Muted"], ["banned", "banned", "Banned"], ["deletions", "deletions", "Erase"],
  ];

  /** How many wait on each of those tabs, beside its name. */
  function showOverview(next: DevConsoleOverview) {
    counts = next;
    for (const [key, tab, label] of overviewTabs) {
      const count = document.createElement("b");
      count.textContent = String(counts[key]);
      tabs[tab].replaceChildren(label, ...(counts[key] ? [" ", count] : []));
    }
  }

  function openPlayer(identity: string, displayName: string) {
    setTab("players");
    players.open(identity, displayName);
  }
  // Identity the server has confirmed for this panel; "" until a developer-gated
  // read succeeds. The button is only a hint: nothing renders until then.
  let confirmedIdentity = "";
  let openGeneration = 0;
  let bugSignature = "";
  let lastBugReload = 0;
  const nameTagToggle = requiredElement<HTMLButtonElement>("devNameTagToggle");
  const presenceStatus = requiredElement("devPresenceStatus");
  const presenceToggle = requiredElement<HTMLButtonElement>("devPresenceToggle");
  const virtualPlayerStatus = requiredElement("devVirtualPlayerStatus");
  const virtualPlayerCount = requiredElement<HTMLInputElement>("devVirtualPlayerCount");
  const virtualPlayerToggle = requiredElement<HTMLButtonElement>("devVirtualPlayerToggle");
  virtualPlayerCount.max = String(BROWSER_VIRTUAL_PLAYER_LIMIT);
  virtualPlayerCount.setAttribute("aria-label", `Browser virtual player count, 1 to ${BROWSER_VIRTUAL_PLAYER_LIMIT}`);
  virtualPlayerCount.value = String(VIRTUAL_PLAYER_DEFAULT);
  const performanceValues = {
    fps: requiredElement("perfFps"),
    workFps: requiredElement("perfWorkFps"),
    frameP50: requiredElement("perfFrameP50"),
    frameP95: requiredElement("perfFrameP95"),
    frameWorst: requiredElement("perfFrameWorst"),
    longFrames: requiredElement("perfLongFrames"),
    renderMs: requiredElement("perfRenderMs"),
    scriptMs: requiredElement("perfScriptMs"),
    enemies: requiredElement("perfEnemies"),
    projectiles: requiredElement("perfProjectiles"),
    particles: requiredElement("perfParticles"),
    remotePlayers: requiredElement("perfRemotePlayers"),
    canvasDpr: requiredElement("perfCanvasDpr"),
    canvasSize: requiredElement("perfCanvasSize"),
    memory: requiredElement("perfMemory"),
    subscriptions: requiredElement("perfSubscriptions"),
  };

  function setTab(tab: DevPanelTab, reloadQueue = true) {
    // The server is authoritative, but keep a stale or manually-unhidden
    // client panel from even attempting developer actions after access is
    // revoked or the identity changes, or before the server has confirmed it.
    if (!dependencies.isDeveloper() || confirmedIdentity !== dependencies.localIdentity()) {
      close();
      return;
    }
    if (tab === "balance") void balance.open(); else balance.close();
    if (tab === "moderation") moderation.open();
    else moderation.clear();
    consolePanels.setActive(tab === "muted" || tab === "banned" || tab === "deletions");
    for (const [name, element] of Object.entries(tabs) as [DevPanelTab, HTMLElement][]) {
      const selected = name === tab;
      element.classList.toggle("is-active", selected);
      element.setAttribute("aria-selected", String(selected));
      tabPanels[name].hidden = !selected;
    }
    if (tab === "controls") renderControls();
    if (tab === "bugs") bugDot.markSeen();
    if (reloadQueue && (tab === "reports" || tab === "bugs")) void reviews.load().then(result => { if (result.state === "denied") denyAccess(); });
    if (tab === "performance") renderPerformance();
    if (tab === "analytics") void renderAnalytics();
  }

  function renderControls() {
    nameTagToggle.textContent = dependencies.getNameTagVisible() ? "Hide" : "Show";
    nameTagToggle.setAttribute("aria-pressed", String(dependencies.getNameTagVisible()));
    const visible = dependencies.getPresenceVisible();
    presenceStatus.textContent = visible ? "Visible, counted online" : "Invisible, not counted online";
    presenceToggle.textContent = visible ? "Go Invisible" : "Appear Online";
    presenceToggle.setAttribute("aria-pressed", String(visible));

    const loadTest = dependencies.getVirtualPlayerLoadTest();
    if (loadTest.phase === "idle") virtualPlayerStatus.textContent = `Off, up to ${BROWSER_VIRTUAL_PLAYER_LIMIT} from the browser`;
    else if (loadTest.phase === "stopping") virtualPlayerStatus.textContent = "Stopping, erasing test data";
    else {
      const failures = loadTest.failures ? ` · ${loadTest.failures} failed` : "";
      const movementPerSecond = loadTest.connected * loadTest.movementHz;
      const savesPerSecond = loadTest.connected * 1_000 / loadTest.saveIntervalMs;
      virtualPlayerStatus.textContent = `${loadTest.connected}/${loadTest.requested} · ${movementPerSecond} moves/s · ${savesPerSecond.toFixed(1)} saves/s${failures}`;
    }
    virtualPlayerCount.disabled = loadTest.phase !== "idle";
    virtualPlayerToggle.disabled = loadTest.phase === "stopping";
    virtualPlayerToggle.textContent = loadTest.phase === "idle" ? "Start" : loadTest.phase === "stopping" ? "Stopping…" : "Stop + Erase";
    virtualPlayerToggle.setAttribute("aria-pressed", String(loadTest.phase !== "idle"));
  }

  function renderPerformance() {
    if (tabPanels.performance.hidden) return;
    const metrics = dependencies.getMetrics();
    const { performance } = metrics;
    const memory = (globalThis.performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    const megabytes = memory ? `${(memory.usedJSHeapSize / 1_048_576).toFixed(1)} MB` : "—";
    setValue(performanceValues.fps, `${performance.fps} FPS`);
    setValue(performanceValues.workFps, `${performance.workFps} FPS`);
    setValue(performanceValues.frameP50, `${performance.frameP50Ms.toFixed(1)} ms`);
    setValue(performanceValues.frameP95, `${performance.frameP95Ms.toFixed(1)} ms`);
    setValue(performanceValues.frameWorst, `${performance.worstFrameMs.toFixed(1)} ms`);
    setValue(performanceValues.longFrames, `${performance.longFrames} · ${performance.longestFrameMs.toFixed(0)} ms`);
    setValue(performanceValues.renderMs, `${performance.renderMs.toFixed(1)} ms`);
    setValue(performanceValues.scriptMs, `${performance.updateMs.toFixed(1)} ms`);
    setValue(performanceValues.enemies, String(metrics.enemies));
    setValue(performanceValues.projectiles, String(metrics.projectiles));
    setValue(performanceValues.particles, String(metrics.particles));
    setValue(performanceValues.remotePlayers, String(metrics.remotePlayers));
    setValue(performanceValues.canvasDpr, `${metrics.dpr.toFixed(1)}×`);
    setValue(performanceValues.canvasSize, `${metrics.canvasWidth}×${metrics.canvasHeight}`);
    setValue(performanceValues.memory, megabytes);
    setValue(performanceValues.subscriptions, String(metrics.subscriptions));
  }

  let analyticsRequest = 0;
  async function renderAnalytics() {
    const panel = tabPanels.analytics;
    const request = ++analyticsRequest;
    panel.replaceChildren();
    const loading = document.createElement("p");
    loading.className = "dev-audit-help";
    loading.textContent = "Loading…";
    panel.append(loading);
    const today = Math.floor(Date.now() / 86_400_000);
    try {
      const dashboard = await dependencies.loadAnalytics(String(today - 29), String(today));
      if (request !== analyticsRequest || panel.hidden) return;
      panel.replaceChildren(renderAnalyticsDashboard(dashboard));
    } catch (error) {
      if (request !== analyticsRequest || panel.hidden) return;
      const failure = document.createElement("p");
      failure.className = "dev-audit-help dev-analytics-error";
      failure.textContent = error instanceof Error ? error.message : "Couldn't load. Try again.";
      panel.replaceChildren(failure);
    }
  }

  function showGate(message: string | null) {
    gate.hidden = message === null;
    gate.textContent = message ?? "";
    tabList.hidden = message !== null;
    if (message !== null) for (const element of Object.values(tabPanels)) element.hidden = true;
  }

  /**
   * Opens on the pending report queue. That read is developer-gated on the
   * server, so it doubles as the access check: until it succeeds for this
   * identity, no tab renders, whatever local state says.
   */
  async function open() {
    if (!dependencies.isDeveloper()) return;
    loadDeveloperStyles();
    const request = ++openGeneration;
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    dependencies.closeCompetingWindows();
    const identity = dependencies.localIdentity();
    bugSignature = liveBugSignature();
    if (confirmedIdentity === identity) { showGate(null); setTab("reports"); void consolePanels.load(); return; }
    showGate("Checking developer access…");
    const result = await reviews.load();
    if (request !== openGeneration || panel.hidden) return;
    if (result.state === "denied") { denyAccess(); return; }
    if (result.state === "failed") { showGate(`${result.error} Close and reopen to retry.`); return; }
    confirmedIdentity = identity;
    showGate(null);
    setTab("reports", false);
    void consolePanels.load();
  }

  function liveBugSignature() {
    return dependencies.getBugReports().map(entry => entry.id.toString()).sort().join(",");
  }

  function denyAccess() {
    confirmedIdentity = "";
    reviews.clear();
    players.clear();
    consolePanels.clear();
    close();
    dependencies.showMessage("Developer access required.", "#ff9b91");
  }

  function close() {
    openGeneration++;
    balance.close();
    moderation.clear();
    consolePanels.setActive(false);
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
  }

  function setDeveloperAccess(developer: boolean) {
    bugDot.render();
    ota.setDeveloperAccess(developer);
    playerTravel.render();
    offlineProgressTest.render();
    prestigeUnlockPreview.render();
    setHidden(settingsRow, !developer);
    setHidden(button, !developer);
    if (developer) return;
    // Runs every HUD tick: a panel already closed has nothing left to close.
    if (!panel.hidden) close();
    // Drop the triage data once, on the way out, not on every HUD refresh.
    if (!confirmedIdentity) return;
    confirmedIdentity = "";
    reviews.clear();
    players.clear();
    consolePanels.clear();
  }

  button.addEventListener("click", () => {
    if (panel.hidden) void open();
    else close();
  });
  closeButton.addEventListener("click", close);
  for (const [tab, element] of Object.entries(tabs) as [DevPanelTab, HTMLElement][]) {
    element.addEventListener("click", () => setTab(tab));
  }
  nameTagToggle.addEventListener("click", async () => {
    if (!dependencies.isDeveloper()) { close(); return; }
    nameTagToggle.disabled = true;
    try {
      const result = await dependencies.setNameTagVisible(!dependencies.getNameTagVisible());
      if (!result?.ok) dependencies.showMessage(result?.error || "Couldn't change the name tag.", "#ff9b91");
    } finally { nameTagToggle.disabled = false; renderControls(); }
  });
  presenceToggle.addEventListener("click", async () => {
    if (!dependencies.isDeveloper()) { close(); return; }
    const visible = dependencies.getPresenceVisible();
    presenceToggle.disabled = true;
    const result = await dependencies.setPresenceVisible(!visible);
    presenceToggle.disabled = false;
    renderControls();
    dependencies.showMessage(
      result?.ok ? (!visible ? "Visible, now online" : "Invisible, now offline") : result?.error || "Couldn't change presence.",
      result?.ok ? "#72ef58" : "#ff9b91",
    );
  });
  virtualPlayerToggle.addEventListener("click", async () => {
    if (!dependencies.isDeveloper()) { close(); return; }
    const current = dependencies.getVirtualPlayerLoadTest();
    if (current.phase === "stopping") return;
    if (current.phase !== "idle") {
      const pending = dependencies.stopVirtualPlayers();
      renderControls();
      const result = await pending;
      renderControls();
      dependencies.showMessage(
        result?.ok ? "Virtual players stopped, test data erased" : result?.error || "Couldn't clean up the virtual players.",
        result?.ok ? "#72ef58" : "#ff9b91",
      );
      return;
    }

    const count = normalizeVirtualPlayerCount(Number(virtualPlayerCount.value));
    if (count > BROWSER_VIRTUAL_PLAYER_LIMIT) {
      dependencies.showMessage(`At most ${BROWSER_VIRTUAL_PLAYER_LIMIT} here. Use npm run loadtest:virtual for more.`, "#ffdb84");
      return;
    }
    virtualPlayerCount.value = String(count);
    const pending = dependencies.startVirtualPlayers(count);
    renderControls();
    const result = await pending;
    renderControls();
    dependencies.showMessage(
      result?.ok ? `${result.connected ?? count}/${result.requested ?? count} virtual players running` : result?.error || "Couldn't start the virtual players.",
      result?.ok ? "#72ef58" : "#ff9b91",
    );
  });

  return {
    close,
    isOpen: () => !panel.hidden,
    bossHitboxesVisible: () => bossHitboxes.visible(),
    isPerformanceVisible: () => !tabPanels.performance.hidden,
    refresh: () => {
      bugDot.render();
      if (!tabPanels.bugs.hidden && !panel.hidden) bugDot.markSeen();
      if (panel.hidden) return;
      renderControls();
      // A new /bug report arrives on the live developer view; re-read the queue
      // for it, at most every few seconds, while a triage tab is showing.
      const signature = liveBugSignature();
      const triageVisible = !tabPanels.reports.hidden || !tabPanels.bugs.hidden;
      if (signature !== bugSignature && triageVisible && performance.now() - lastBugReload > 5_000) {
        bugSignature = signature;
        lastBugReload = performance.now();
        void reviews.load();
      }
    },
    renderPerformance,
    setDeveloperAccess,
  };
}

function setValue(element: HTMLElement, value: string) {
  if (element.textContent !== value) element.textContent = value;
}

function renderAnalyticsDashboard(data: AnalyticsDashboard) {
  const root = document.createElement("div");
  root.className = "dev-analytics-dashboard";
  const help = document.createElement("p");
  help.className = "dev-audit-help";
  help.textContent = `${formatDay(data.fromDayKey)} to ${formatDay(data.toDayKey)}, UTC`;
  root.append(help);
  const latest = data.days[data.days.length - 1];
  if (latest) root.append(renderAnalyticsCards(latest, data.conversion.total));
  if (data.android) {
    for (const message of data.android.alerts) {
      const alert = document.createElement("p");
      alert.className = "dev-audit-help dev-analytics-error";
      alert.textContent = message;
      root.append(alert);
    }
    const { groups } = data.android;
    root.append(renderAnalyticsTable(groups.length ? "Android Players, Last 24h" : "Android, No Reports in 24h",
      ["Build", "Game", "Current", "Restart", "Incompatible", "Failed", "Rollback", "Unknown", "Last Check"],
      groups.map(row => [row.build || "—", row.version, row.current, row.pending, row.incompatible, row.failed, row.rollback, row.unknown,
        row.lastCheck ? new Date(row.lastCheck).toISOString().slice(11, 16) : "—"])));
  }
  root.append(renderAnalyticsTable("Daily Players", ["Day", "DAU", "WAU", "MAU", "New", "Returning", "Sessions Each", "Avg Session"], data.days.map(day => [formatDay(day.dayKey), day.dau, day.wau, day.mau, day.newPlayers, day.returningPlayers, formatNumber(day.sessionsPerPlayer), formatSeconds(day.averageSessionSeconds)])));
  root.append(renderAnalyticsTable("Retention", ["Joined", "Players", "D1", "D7", "D30"], data.retention.map(cohort => [formatDay(cohort.cohortDayKey), cohort.size, formatRate(cohort.d1, cohort.d1Rate), formatRate(cohort.d7, cohort.d7Rate), formatRate(cohort.d30, cohort.d30Rate)])));
  root.append(renderAnalyticsTable("Maps and Releases", ["Map", "Version", "Players", "Sessions", "Avg Session"], data.activity.slice(0, 40).map(row => [row.mapId, row.releaseVersion, row.players, row.sessions, formatSeconds(row.averageSessionSeconds)])));
  const conversion = document.createElement("p");
  conversion.className = "dev-analytics-note";
  conversion.textContent = `Guests who made an account: ${data.conversion.total}`;
  root.append(conversion);
  const milestone = document.createElement("p");
  milestone.className = "dev-analytics-note";
  milestone.textContent = `First kill ${sumCounts(data.milestones.firstKill)} · First boss ${sumCounts(data.milestones.firstBoss)} · First prestige ${sumCounts(data.milestones.firstPrestige)}`;
  root.append(milestone);
  return root;
}

function renderAnalyticsCards(day: AnalyticsDashboard["days"][number], conversions: number) {
  const cards = document.createElement("div");
  cards.className = "dev-analytics-cards";
  for (const [label, value] of [["DAU", day.dau], ["WAU", day.wau], ["MAU", day.mau], ["Avg Session", formatSeconds(day.averageSessionSeconds)], ["New Accounts", conversions]] as const) {
    const card = document.createElement("div");
    const title = document.createElement("span"); title.textContent = label;
    const number = document.createElement("strong"); number.textContent = String(value);
    card.append(title, number); cards.append(card);
  }
  return cards;
}

function renderAnalyticsTable(title: string, headings: string[], rows: Array<Array<string | number>>) {
  const section = document.createElement("section");
  section.className = "dev-analytics-section";
  const heading = document.createElement("h3"); heading.textContent = title; section.append(heading);
  const table = document.createElement("table"); table.className = "dev-analytics-table";
  const header = document.createElement("tr");
  for (const value of headings) { const cell = document.createElement("th"); cell.textContent = value; header.append(cell); }
  table.append(header);
  for (const row of rows) {
    const tr = document.createElement("tr");
    for (const value of row) { const cell = document.createElement("td"); cell.textContent = String(value); tr.append(cell); }
    table.append(tr);
  }
  section.append(table);
  return section;
}

/** A UTC day number as a short date. */
function formatDay(dayKey: string) {
  return /^\d+$/.test(dayKey) ? new Date(Number(dayKey) * 86_400_000).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" }) : dayKey;
}
function formatSeconds(value: number | null) { return value === null ? "—" : value < 60 ? `${Math.round(value)}s` : `${Math.round(value / 60)}m`; }
function formatNumber(value: number | null) { return value === null ? "—" : value.toFixed(2); }
function formatRate(count: number | null, percentage: number | null) { return count === null ? "—" : `${count} · ${percentage}%`; }
function sumCounts(values: Record<string, number>) { return Object.values(values).reduce((sum, count) => sum + count, 0); }

/** The balance editor's stylesheet loads with the panel, so no player's sign-in waits on it. */
function loadDeveloperStyles(doc: Document = document) {
  if (doc.querySelector("link[data-developer-styles]")) return;
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  link.href = "assets/wildstat/balance-editor.css";
  link.dataset.developerStyles = "";
  doc.head.append(link);
}
