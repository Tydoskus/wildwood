import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createStatRewardToast } from "./stat-reward-toast";

beforeEach(() => {
  vi.stubGlobal("document", parseHTML("<html><body></body></html>").document);
});
afterEach(() => vi.unstubAllGlobals());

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
