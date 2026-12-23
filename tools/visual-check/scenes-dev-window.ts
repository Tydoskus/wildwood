// The developer window on each of its tabs, filled with invented players.
import { createDevPanelController } from "../../src/ui/dev-panel-controller";
import { defaultBalanceSettings, resolveMapBalance } from "../../shared/map-balance";
import type { DevConsole, DevPlayerCard } from "../../shared/dev-console";
import type { DevReviewQueue } from "../../shared/dev-review";
import type { ModerationHistoryEntry } from "../../shared/moderation-history";
import type { AnalyticsDashboard } from "../../src/coop/services/analytics-types";
import { gameMarkup, settleCssImages } from "./scenes-dom";
import { GROUND } from "./world";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const id = (index: number) => index.toString(16).padStart(64, "0");
const done = async () => ({ ok: true });
const frame = () => new Promise(resolve => setTimeout(resolve, 400));

function fixtures() {
  const now = Date.now();
  const queue: DevReviewQueue = {
    serverNowMs: now, openReports: 2, openBugs: 1,
    reports: [["chat:1", "Snowfall", "Moss", "Harassment", "you are so bad at this just quit", 12 * MIN], ["chat:2", "Pip", "TheLongestNameAllowed", "Spam", "buy gold buy gold buy gold", 3 * HOUR]].map(([key, reporter, target, reason, text, ago], index) => ({
      key: String(key), status: "open", channel: "world", reporterIdentity: id(1), reporterName: String(reporter), targetIdentity: id(2 + index), targetName: String(target),
      reason: String(reason), text: String(text), reportedAtMs: now - Number(ago), where: "World chat", sentAtMs: now - Number(ago) - MIN,
      context: [{ senderName: "Fern", text: "anyone for the boss?", sentAtMs: now - Number(ago) - 2 * MIN, reported: false }, { senderName: String(target), text: String(text), sentAtMs: now - Number(ago) - MIN, reported: true }],
      canRemoveMessage: true, messageRemoved: false, decisions: [],
    })),
    bugs: [{ id: "7", status: "open", reporterIdentity: id(3), reporterName: "Wren", protocolVersion: 117, message: "The shop button stopped working after I changed maps twice.", reportedAtMs: now - 5 * HOUR, decisions: [] }],
  };
  const consoleData: DevConsole = {
    serverNowMs: now, overview: { pendingReports: 2, openBugs: 1, muted: 1, banned: 1, deletions: 1 },
    muted: [{ identity: id(4), displayName: "Badger", mutedUntilMs: now + 42 * MIN, startedAtMs: now - 18 * MIN, muteCount: 2, source: "automatic", reason: "Filtered language" }],
    banned: [{ identity: id(5), displayName: "Zed", bannedUntilMs: now + 3 * DAY, permanent: false, startedAtMs: now - DAY, reason: "Repeated harassment", by: "Rymel" }],
    deletions: [{ identity: id(6), displayName: "Ash", requestedAtMs: now - 4 * DAY, status: "pending" }],
  };
  const history: ModerationHistoryEntry[] = ["Muted 1 hour", "Message removed", "Warned", "Unmuted", "Banned 24 hours", "Name reset"].map((action, index) => ({
    id: String(40 - index), targetIdentity: id(4), targetName: ["Badger", "Moss", "Pip"][index % 3], channel: "world", messageId: "", action, reason: "Filtered language",
    actorType: index % 2 ? "developer" : "automatic", actorIdentity: "", actorName: index % 2 ? "Rymel" : "", rule: "", reportTable: "", reportId: "", before: "", after: "", recordedAtMs: now - (index + 1) * 7 * HOUR,
  }));
  const summary = { identity: id(4), displayName: "Badger", isGuest: false, online: true, suspendedUntilMs: 0, permanentlySuspended: false, chatMutedUntilMs: now + 42 * MIN, email: "" };
  const card: DevPlayerCard = { summary, pastNames: ["Badger22"], prestigeLevel: 6, power: 184_000, joinedAtMs: now - 60 * DAY, strikes: 1, muteCount: 2, reportsFiled: 0, reportsAgainst: 3,
    history: history.slice(0, 2), recentChat: [{ channel: "world", where: "World chat", text: "anyone for the boss?", sentAtMs: now - 9 * MIN, moderated: false }], serverNowMs: now } as DevPlayerCard;
  const days = Array.from({ length: 12 }, (_, index) => ({ dayKey: String(20_800 + index), dau: 60 + index * 3, wau: 210 + index, mau: 540 + index, newPlayers: 9 + index % 4, returningPlayers: 51 + index, guestPlayers: 20, accountPlayers: 40,
    sessions: 140, sessionsPerPlayer: 2.31, sessionMicros: "0", averageSessionSeconds: 1_840.5 }));
  const analytics = { fromDayKey: "20800", toDayKey: "20811", timezone: "UTC", days,
    retention: days.slice(0, 6).map(day => ({ cohortDayKey: day.dayKey, size: day.newPlayers, d1: 4, d1Rate: 41, d7: 2, d7Rate: 18, d30: null, d30Rate: null })),
    conversion: { total: 23, byDay: {} }, milestones: { firstKill: { a: 80 }, firstBoss: { a: 44 }, firstPrestige: { a: 12 } },
    activity: ["town", "tutorial_forest", "beginner_desert"].map(mapId => ({ mapId, releaseVersion: "0.936.5", players: 41, sessions: 90, sessionMicros: "0", averageSessionSeconds: 920 })) } as AnalyticsDashboard;
  return { queue, consoleData, history, summary, card, analytics };
}

/** Every tab of the developer window, one after another at its real size on this screen. */
export async function devWindow() {
  const doc = await gameMarkup();
  for (const node of doc.body.children) document.body.append(document.importNode(node, true));
  await import("../../src/ui/game-shell");
  const { queue, consoleData, history, summary, card, analytics } = fixtures();
  const settings = defaultBalanceSettings();
  const review = {
    reviewQueue: async () => queue, reviewReport: done, reviewBug: done, setChatMute: done, suspend: done, liftSuspension: done, warn: done, resetDisplayName: done, eraseAccount: done,
    findPlayers: async () => [summary], playerCard: async () => card, console: async () => consoleData, serverNow: () => Date.now(),
  };
  const controller = createDevPanelController({
    teleportPlayer: async () => {}, simulateTimeAway: async () => true, previewPrestigeUnlock: () => {},
    balance: { load: async () => ({ revision: 80, settings, previousRevision: 79 }), preview: async (map, next) => resolveMapBalance(map, next, 80), save: async () => {}, restore: async () => {} },
    review: () => review as never, confirm: async () => false, localIdentity: () => id(9), isDeveloper: () => true,
    getNameTagVisible: () => true, setNameTagVisible: done, getPresenceVisible: () => true, setPresenceVisible: done,
    getVirtualPlayerLoadTest: () => ({ phase: "idle", requested: 0, connected: 0, failures: 0, movementHz: 10, saveIntervalMs: 5_000 }), startVirtualPlayers: done, stopVirtualPlayers: done,
    loadModerationLog: async () => ({ entries: history, beforeId: "0", hasMore: true }), getBugReports: () => [], deleteBugReport: done, loadAnalytics: async () => analytics,
    getMetrics: () => ({ performance: { fps: 60, onePercentLowFps: 52, workFps: 240, workMs: 4.1, frameP50Ms: 16.7, frameP95Ms: 17.9, worstFrameMs: 31, updateMs: 1.8, renderMs: 2.3, longFrames: 2, longestFrameMs: 71 },
      enemies: 24, projectiles: 6, particles: 40, remotePlayers: 5, dpr: 2, canvasWidth: 780, canvasHeight: 1_688, subscriptions: 14 }),
    closeCompetingWindows: () => {}, showMessage: () => {},
  });
  controller.setDeveloperAccess(true);
  document.getElementById("devAuditBtn")!.click();
  await frame();
  const panel = document.getElementById("devAudit")!, modal = panel.querySelector<HTMLElement>(".dev-audit-modal")!;
  const sheet = document.createElement("div");
  sheet.style.cssText = "display:flex;flex-wrap:wrap;gap:14px;justify-content:center;padding:14px 0";
  await new Promise(resolve => setTimeout(resolve, 0));
  const sizes: string[] = [];
  for (const tab of document.querySelectorAll<HTMLElement>("#devAuditTabs [role=tab]")) {
    tab.click();
    await frame();
    if (tab.id === "devPlayersTab") { panel.querySelector<HTMLInputElement>("#devPlayersPanel input")!.value = "Badger"; panel.querySelector<HTMLFormElement>("#devPlayersPanel form")!.requestSubmit(); await frame(); panel.querySelector<HTMLElement>(".dev-player-result")?.click(); await frame(); }
    const box = modal.getBoundingClientRect(), copy = panel.cloneNode(true) as HTMLElement;
    sizes.push(`${tab.textContent} ${Math.round(box.width)}x${Math.round(box.height)}`);
    const values = [...panel.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")];
    copy.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select").forEach((input, index) => { input.value = values[index].value; });
    copy.style.cssText = "position:static;display:block;padding:0;z-index:auto";
    copy.querySelector<HTMLElement>(".dev-audit-modal")!.style.cssText = `width:${box.width}px;height:${box.height}px;margin:0`;
    sheet.append(copy);
  }
  document.body.replaceChildren(sheet);
  document.body.style.cssText = `background:${GROUND};position:static;height:auto;overflow:visible`;
  document.documentElement.style.cssText = "position:static;height:auto;overflow:visible";
  console.info(`dev window sizes: ${sizes.join(", ")}`);
  document.documentElement.dataset.sizes = sizes.join(", ");
  await settleCssImages();
}
