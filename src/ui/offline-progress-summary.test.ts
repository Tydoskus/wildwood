import { parseHTML } from "linkedom";
import { expect, it, onTestFinished, vi } from "vitest";
import type { OfflineProgressSummary } from "../coop/services/offline-progress-watch";
import { createOfflineProgressSummary } from "./offline-progress-summary";

it("swaps OK for Later when activity options arrive after the offline report opens", () => {
  const { document } = parseHTML('<html><body><div id="hudTimerColumn"></div></body></html>');
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", { requestAnimationFrame: vi.fn() });
  onTestFinished(() => { vi.unstubAllGlobals(); });

  let pending: OfflineProgressSummary = {
    mapId: "tutorial_forest", seconds: 120, kills: 12, blocked: false,
    damage: 1, health: 0, armor: 0, regen: 0, attackSpeed: 0,
  };
  const acknowledge = vi.fn();
  const report = createOfflineProgressSummary({ pending: () => pending, readyToShow: () => true, acknowledge,
    endless: () => ({ completed: 9, unlocked: true }) });
  const actions = () => [...document.querySelectorAll(".offline-progress-modal > button:not([hidden])")].map(b => b.textContent);

  report.showPending();
  expect(actions()).toEqual(["OK"]);
  pending = {
    ...pending, mapId: "endless_6",
    choice: { rocks: 1, miningGain: 1, mineOres: {}, trees: 0, woodcuttingGain: 0, chopOres: {} },
  };
  report.showPending();
  expect(actions()).toEqual(["Later"]);
  expect(document.body.textContent).toContain("Endless 31");
  expect(document.body.textContent).toContain("Cleared 34 · Farming 31.");
  document.querySelector<HTMLButtonElement>(".offline-progress-later")!.click();
  expect(report.isOpen()).toBe(false);
  expect(document.getElementById("offlineReadyHint")!.hidden).toBe(false);
  expect(acknowledge).not.toHaveBeenCalled();
});
