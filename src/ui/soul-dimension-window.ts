import {
  SOUL_STAT_DETAILS, SOUL_STAT_ORDER, SOUL_TIER_COUNT, SOUL_TIER_KILL_TYPES,
  soulAttackSpeedBonus, soulTierKillsNeeded, type RewardKillCounts, type SoulStats,
} from "../../shared/soul-dimension";
import { formatCompactNumber } from "../../shared/compact-number";
import { CRIT_DAMAGE_START, CRIT_DAMAGE_TARGET, RATING_MAX } from "../../shared/stat-rating";
import { soulCritDamageBonus } from "../../shared/critical-damage";
import { soulLevelText, type SoulLevelProgress, type SoulPace } from "./soul-level-hud";
import { bindNonModalEscape, closeNonModalDialog, mountNonModalSheet, openNonModalDialog } from "./non-modal-sheet";

export type SoulWindowState = {
  access: "open" | "locked" | "closed";
  developer: boolean;
  open: boolean;
  inside: boolean;
  tier: number;
  kills: RewardKillCounts;
  soul: SoulStats;
  active: SoulStats;
  soulLevel: SoulLevelProgress;
  pace: SoulPace | null;
  xpBonus: number;
};

const coreStats = ["damage", "health", "armor", "regen"] as const;

/** The same sheet works at the Town portal and in the field. Update values in
 * place so a server receipt never interrupts scrolling, taps or keyboard focus. */
export function createSoulDimensionWindow(deps: {
  state: () => SoulWindowState;
  enter: () => Promise<boolean>;
  setOpen: (open: boolean) => Promise<boolean>;
  clearInput?: () => void;
}) {
  const dialog = document.createElement("dialog");
  dialog.id = "soulDimension";
  dialog.className = "farm-sheet travel-sheet soul-sheet";
  dialog.setAttribute("aria-labelledby", "soulDimensionTitle");
  dialog.innerHTML = `<header class="farm-header"><h2 id="soulDimensionTitle" class="window-banner"><span>Soul Dimension</span></h2></header>
    <div class="farm-choices soul-body">
      <section class="soul-progress">
        <div class="soul-pair"><h3 data-level></h3><strong data-xp></strong></div>
        <div class="soul-level-bar" role="progressbar" aria-label="Soul XP" aria-valuemin="0"><span></span></div>
        <div class="soul-pair"><span data-left></span><strong data-time></strong></div>
      </section>
      <section class="soul-boost">
        <div class="soul-step"><div>Now<strong data-current></strong></div>
          <span aria-hidden="true">→</span><div data-upcoming><span></span><strong data-next></strong></div>
        </div>
        <p>Damage, HP, armor and regen double every level. Your level stays after prestige.</p>
        <p data-off hidden></p>
      </section>
      <section class="soul-ratings">
        <div class="soul-pair"><span>Attack Speed</span><strong data-speed></strong></div>
        <div class="soul-pair"><span>Crit Damage</span><strong data-crit></strong></div>
      </section>
      <section>
        <div class="soul-pair"><h3 data-tier></h3><strong data-unlock></strong></div>
        <p data-goal></p><div class="soul-goals"></div>
      </section>
      <button type="button" class="soul-toggle guild-button" hidden>Open to everyone</button>
    </div>
    <footer class="farm-footer"><p class="farm-selection" aria-live="polite" hidden></p>
      <div class="farm-actions"><button type="button" class="window-back-button">Back</button>
        <button type="button" class="farm-start soul-enter guild-button guild-button--primary">Enter</button>
      </div>
    </footer>`;
  mountNonModalSheet(dialog);
  const find = (selector: string) => dialog.querySelector<HTMLElement>(selector)!;
  const body = find(".soul-body"), status = find(".farm-selection");
  const enter = find(".soul-enter") as HTMLButtonElement;
  const back = find(".window-back-button") as HTMLButtonElement;
  const toggle = find(".soul-toggle") as HTMLButtonElement;
  const bar = find(".soul-level-bar"), fill = find(".soul-level-bar span");
  const goals = find(".soul-goals");
  const counts = SOUL_TIER_KILL_TYPES.map(stat => {
    const row = document.createElement("div");
    row.className = "soul-pair";
    const label = document.createElement("span"), value = document.createElement("strong");
    label.textContent = SOUL_STAT_DETAILS[stat].label;
    row.append(label, value);
    goals.append(row);
    return { stat, value };
  });
  let pending = false, error = "";
  const put = (selector: string, value: string) => {
    const node = find(selector);
    if (node.textContent !== value) node.textContent = value;
  };

  function render() {
    const state = deps.state(), level = state.soulLevel;
    const text = soulLevelText(level, state.pace);
    put("[data-level]", "Soul Level " + level.level);
    put("[data-xp]", text.xp);
    fill.style.width = text.fill;
    bar.setAttribute("aria-valuenow", String(level.xp));
    bar.setAttribute("aria-valuemax", String(level.needed));
    const kills = Math.ceil(text.remaining / (1 + state.xpBonus));
    put("[data-left]", (state.xpBonus ? "~" : "") + kills.toLocaleString("en-US") + (kills === 1 ? " kill left" : " kills left"));
    const pace = state.pace;
    put("[data-time]", pace && text.remaining ? Math.round(pace.xpPerMinute) + " XP/min · " + text.time
      : text.time || (state.inside && state.tier ? "Timing kills…" : state.xpBonus ? "+" + Math.round(state.xpBonus * 100) + "% XP" : "1 XP per kill"));
    put("[data-current]", text.current);
    put("[data-upcoming] span", "Level " + (level.level + 1));
    put("[data-next]", text.next);
    const off = coreStats.filter(stat => {
      const key = stat === "health" ? "maxHp" : stat;
      return state.soul[key] > 0 && !state.active[key];
    });
    put("[data-off]", off.length ? "Off · " + off.map(stat => SOUL_STAT_DETAILS[stat].label).join(", ") : "");
    find("[data-off]").hidden = !off.length;
    const { attackSpeed, critDamage } = state.soul;
    const crit = soulCritDamageBonus(critDamage);
    const speedText = attackSpeed >= RATING_MAX ? "Max" : "+" + soulAttackSpeedBonus(attackSpeed).toFixed(3) + "/s";
    const critText = crit >= CRIT_DAMAGE_TARGET - CRIT_DAMAGE_START - .005 ? "Max" : "+" + crit.toFixed(2) + "×";
    put("[data-speed]", speedText + (attackSpeed && !state.active.attackSpeed ? " · Off" : ""));
    put("[data-crit]", critText + (critDamage && !state.active.critDamage ? " · Off" : ""));
    const next = SOUL_STAT_ORDER[state.tier];
    put("[data-tier]", "Enemy Tier " + state.tier + " / " + SOUL_TIER_COUNT);
    put("[data-unlock]", next ? "Next · " + SOUL_STAT_DETAILS[next].label : "All unlocked");
    goals.hidden = !next;
    put("[data-goal]", next ? "Defeat each type in the campaign or Endless." : "All Soul enemies give XP.");
    if (next) {
      const needed = soulTierKillsNeeded(state.tier + 1);
      for (const { stat, value } of counts) {
        const current = state.kills[stat];
        const count = current >= needed ? "Done" : formatCompactNumber(current) + " / " + formatCompactNumber(needed);
        if (value.textContent !== count) value.textContent = count;
      }
    }
    toggle.hidden = !state.developer;
    toggle.setAttribute("aria-pressed", String(state.open));
    put(".soul-toggle", "Open to everyone · " + (state.open ? "On" : "Off"));
    enter.hidden = state.inside;
    enter.disabled = pending || state.inside || state.access !== "open";
    const message = error || (state.access === "locked" ? "Prestige once to enter." : state.access === "closed" ? "Soul Dimension closed." : "");
    status.hidden = !message;
    if (status.textContent !== message) status.textContent = message;
  }

  function close() {
    if (!dialog.open) return false;
    closeNonModalDialog(dialog);
    deps.clearInput?.();
    return true;
  }
  function open(message = "") {
    if (pending) return;
    error = message;
    render();
    deps.clearInput?.();
    openNonModalDialog(dialog);
    body.scrollTop = 0;
    (enter.disabled ? back : enter).focus({ preventScroll: true });
  }
  enter.addEventListener("click", async () => {
    if (pending || enter.disabled || deps.state().inside) return;
    pending = true;
    close();
    let arrived = false;
    try { arrived = await deps.enter(); } catch { arrived = false; }
    pending = false;
    if (!arrived) open("Could not enter. Try again.");
  });
  toggle.addEventListener("click", async () => {
    toggle.disabled = true;
    error = "";
    try { if (!await deps.setOpen(!deps.state().open)) error = "Could not change it. Try again."; }
    catch { error = "Could not change it. Try again."; }
    toggle.disabled = false;
    if (dialog.open) render();
  });
  back.addEventListener("click", close);
  bindNonModalEscape(dialog, close);
  dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
  return { open, close, isOpen: () => dialog.open, refresh: () => { if (dialog.open) render(); } };
}
