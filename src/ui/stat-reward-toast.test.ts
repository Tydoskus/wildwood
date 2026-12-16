import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createStatRewardToast } from "./stat-reward-toast";
import { createPickupLog } from "./pickup-log";
import { setStatPopupsEnabled } from "./stat-popup-setting";

beforeEach(() => {
  vi.stubGlobal("document", parseHTML("<html><body></body></html>").document);
});
afterEach(() => {
  setStatPopupsEnabled(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps the stat and its value as the only two pieces of a gain popup", () => {
  for (const [reward, label, value, color] of [
    ["+1.25 HP/sec", "Regeneration", "+1.25", "#ff7ccb"],
    ["+10 Damage", "Damage", "+10", "#ff655a"],
    ["+0.1 Soul Regen", "Soul Regen", "+0.1", "#7fe8d8"],
  ]) {
    const line = createStatRewardToast(reward, color);
    expect(line.style.getPropertyValue("--stat-reward-accent")).toBe(color);
    expect(Array.from(line.children, part => part.textContent)).toEqual([label, value]);
    expect(line.getAttribute("aria-label")).toBe(`${label} ${value}`);
  }
});

it("stacks loot below the portrait independently of stat totals and leaves messages alone", () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  const pickupLog = document.createElement("div");
  const pickupNotices = document.createElement("div");
  const hud = createPickupLog({ player: { attackRate: 1 }, elements: { pickupLog, pickupNotices } });
  const lines = () => Array.from(pickupLog.children, line => line.getAttribute("aria-label"));
  hud.logPickup("+1 Copper Ore", "#f98");
  hud.logPickup("+10 Damage", "#f55");
  hud.logPickup("+1 Pine Log", "#a87");
  hud.logPickup("+0 Starshard", "#ffe");
  hud.logPickup("+2 Copper Ore", "#f98");
  hud.logPickup("+4 Damage", "#f55", "base");
  hud.logGain("Bramble", 1, "#629");
  hud.logGain("Gems", 1, "#d999ff");
  hud.logGain("Gems", 2, "#d999ff");
  expect(lines()).toEqual(["Gems +3", "Bramble +1", "Damage +4", "Pine Log +1", "Copper Ore +3"]);
  expect(pickupLog.querySelectorAll(".stat-gain-toast")).toHaveLength(5);
  expect(pickupNotices.children).toHaveLength(0);
  vi.advanceTimersByTime(2100);
  hud.logPickup("+1 Copper Ore", "#f98");
  vi.advanceTimersByTime(300);
  expect(lines()).toEqual(["Copper Ore +4"]);
  setStatPopupsEnabled(false);
  hud.logPickup("+1 Minnow", "#cff");
  hud.logGain("Gold", 15, "#fc3");
  hud.logPickup("The ferryman returns you to the square.", "#fff");
  expect(lines()).toEqual(["Copper Ore +4"]);
  expect(pickupNotices.children).toHaveLength(1);
  vi.advanceTimersByTime(2400);
  expect(lines()).toEqual([]);
  expect(pickupNotices.children).toHaveLength(0);
});
