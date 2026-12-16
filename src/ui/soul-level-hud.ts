import { formatCompactNumber as compactNumber } from "../../shared/compact-number";
import { soulLevelTotalXp, soulRewardMultiplier, type SoulLevel } from "../../shared/soul-dimension";
import { formatTimer } from "../../shared/timer-format";

export type SoulLevelProgress = SoulLevel & { needed: number; multiplier: number };
export type SoulPace = { xpPerMinute: number; seconds: number };

/** A rolling minute of actual XP, including research and level rollover.
 * Restart on a new visit, a suspended tab or a change of account. */
export function createSoulPace() {
  const samples: { time: number; xp: number }[] = [];
  let lastGain = 0;
  function reset() { samples.length = 0; lastGain = 0; }
  function sample(progress: SoulLevelProgress, now: number): SoulPace | null {
    const xp = soulLevelTotalXp(progress);
    const last = samples.at(-1);
    if (last && (now < last.time || now - last.time > 10_000 || xp < last.xp)) reset();
    if (last && xp > last.xp) lastGain = now;
    if (!samples.length || now - last!.time >= 1_000) samples.push({ time: now, xp });
    while (samples.length > 1 && samples[1].time <= now - 60_000) samples.shift();
    const gained = xp - samples[0].xp, elapsed = now - samples[0].time;
    if (elapsed < 8_000 || gained < 3 || now - lastGain > 20_000) return null;
    const xpPerMinute = gained * 60_000 / elapsed;
    return { xpPerMinute, seconds: Math.ceil(Math.max(0, progress.needed - progress.xp) * 60 / xpPerMinute) };
  }
  return { reset, sample };
}

export function soulMultiplierText(value: number) {
  return "×" + (value < 10_000 ? value.toLocaleString("en-US", { maximumFractionDigits: 2 }) : compactNumber(value));
}

export function soulLevelText(progress: SoulLevelProgress, pace: SoulPace | null) {
  const remaining = Math.max(0, progress.needed - progress.xp);
  return {
    level: "Soul Lv " + progress.level,
    current: soulMultiplierText(progress.multiplier),
    next: soulMultiplierText(soulRewardMultiplier(progress.level + 1)),
    xp: progress.xp.toLocaleString("en-US") + " / " + progress.needed.toLocaleString("en-US") + " XP",
    remaining,
    time: !remaining ? "Syncing…" : pace ? "~" + formatTimer(Math.max(1, pace.seconds)) : "",
    fill: Math.min(100, Math.max(0, progress.xp / progress.needed * 100)) + "%",
  };
}

/** The compact HUD moves normal timers into Upgrade Tasks. Souls stays by the map. */
export function createSoulLevelHud(open: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "hud-soul-level";
  button.hidden = true;
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-controls", "soulDimension");
  const title = document.createElement("span");
  const values = document.createElement("strong");
  const bar = document.createElement("span");
  bar.className = "soul-level-bar";
  const fill = document.createElement("span");
  const remaining = document.createElement("span");
  bar.append(fill);
  button.append(title, values, bar, remaining);
  button.addEventListener("click", open);
  let shown = "";
  function render(progress: SoulLevelProgress | null, pace: SoulPace | null) {
    if (!progress) { button.hidden = true; shown = ""; return; }
    if (!button.isConnected) {
      const meta = document.querySelector(".minimap-meta");
      if (!meta) return;
      meta.insertBefore(button, meta.querySelector(":scope > :is(.hud-timer-column, #enemyRespawnAdBtn)"));
    }
    const key = [progress.level, progress.xp, pace?.seconds].join("/");
    if (shown === key) return;
    shown = key;
    const text = soulLevelText(progress, pace);
    title.textContent = text.level + " ›";
    values.textContent = text.current + " → " + text.next;
    fill.style.width = text.fill;
    remaining.textContent = text.time || compactNumber(text.remaining) + " XP left";
    button.setAttribute("aria-label", [text.level, text.current, "Next " + text.next, text.xp, text.time, "View progress"].join(". "));
    button.hidden = false;
  }
  return { render };
}
