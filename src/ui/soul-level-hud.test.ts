import { parseHTML } from "linkedom";
import { afterEach, expect, it, vi } from "vitest";
import { EMPTY_REWARD_KILLS, soulStatsAtLevel } from "../../shared/soul-dimension";
import { createSoulLevelHud, createSoulPace, soulLevelText } from "./soul-level-hud";
import { createSoulDimensionWindow, type SoulWindowState } from "./soul-dimension-window";

afterEach(() => vi.unstubAllGlobals());

const first = { level: 1, multiplier: 1, xp: 296, needed: 300 };
const second = { level: 2, multiplier: 1.1, xp: 4, needed: 390 };

it("measures XP across level boundaries and drops stale estimates", () => {
  const timing = createSoulPace();
  expect(timing.sample(first, 0)).toBeNull();
  const pace = timing.sample(second, 8_000);
  expect(pace).toEqual({ xpPerMinute: 60, seconds: 386 });
  expect(soulLevelText(second, pace)).toMatchObject({ current: "×1.1", next: "×1.21", time: "~06:26" });
  expect(timing.sample(second, 19_000)).toBeNull();
  timing.reset();
  expect(timing.sample(first, 21_000)).toBeNull();
  expect(soulLevelText({ ...first, xp: 300 }, pace).time).toBe("Syncing…");
});

it("opens the live progress sheet beside the minimap without traveling or moving the timers", () => {
  const { document } = parseHTML('<html><body><div id="hud"><div class="minimap-meta"></div><div hidden><div class="hud-timer-column"></div></div></div></body></html>');
  vi.stubGlobal("document", document);
  const soul = soulStatsAtLevel(null, 1);
  const state: SoulWindowState = {
    inside: true, access: "open", tier: 1,
    kills: EMPTY_REWARD_KILLS, soul, active: soul, soulLevel: first, pace: null, xpBonus: 0,
  };
  const enter = vi.fn(async () => true);
  const sheet = createSoulDimensionWindow({ state: () => state, enter });
  const hud = createSoulLevelHud(() => sheet.open());
  hud.render(first, null);
  const button = document.querySelector<HTMLButtonElement>(".minimap-meta > .hud-soul-level")!;
  expect(button.textContent).toContain("4 XP left");
  button.click();
  expect(sheet.isOpen()).toBe(true);
  const go = document.querySelector<HTMLButtonElement>(".soul-enter")!;
  expect(go.hidden).toBe(true);
  expect(go.disabled).toBe(true);
  expect(document.querySelector("[data-left]")?.textContent).toBe("4 kills left");
  state.soulLevel = second;
  state.pace = { xpPerMinute: 60, seconds: 386 };
  sheet.refresh();
  expect(document.querySelector("[data-current]")?.textContent).toBe("×1.1");
  expect(document.querySelector("[data-time]")?.textContent).toContain("06:26");
  expect(enter).not.toHaveBeenCalled();
  sheet.close();
  hud.render(null, null);
  expect(button.hidden).toBe(true);
  state.inside = false;
  sheet.open();
  expect(go.hidden).toBe(false);
  expect(go.disabled).toBe(false);
  expect(document.querySelectorAll("#soulDimension button")).toHaveLength(2);
  state.access = "locked";
  sheet.refresh();
  expect(go.disabled).toBe(true);
  expect(document.querySelector("#soulDimension .farm-selection")?.textContent).toBe("Prestige once to enter.");
});
