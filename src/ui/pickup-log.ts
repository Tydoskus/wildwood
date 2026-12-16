import { MIN_ATTACK_INTERVAL } from "../../shared/rules";
import type { AttackCapArg } from "../../shared/stat-rating";
import { statPopupsEnabled } from "./stat-popup-setting";
import {
  createProgressCompletionToast,
  type ProgressCompletionKind,
  createStatRewardToast,
  formatStatRewardToastAmount,
  statRewardToastModel,
  pickupRewardModel,
  type StatRewardToastModel,
  attackSpeedReadsCapped,
} from "./stat-reward-toast";

type ActiveStatReward = {
  entry: HTMLElement;
  total: number;
  fadeTimer: number;
  removeTimer: number;
};

/** One running total per kind of gain. Completion and travel messages keep their own placement. */
export function createPickupLog(dependencies: {
  elements: { pickupLog: HTMLElement; pickupNotices: HTMLElement };
  player: { attackRate: number };
  attackCap?: () => AttackCapArg;
}) {
  const { elements } = dependencies;
  const activeStatRewards = new Map<string, ActiveStatReward>();
  let rewardDisplayMode: "total" | "base" = "total";
  let completionToastId = 0;

  function refreshStatRewardLifetime(stat: string, reward: ActiveStatReward) {
    window.clearTimeout(reward.fadeTimer);
    window.clearTimeout(reward.removeTimer);
    // Extending the hold must not replay the popup's one-time entrance animation.
    reward.entry.classList.remove("is-expiring");
    reward.fadeTimer = window.setTimeout(() => {
      reward.entry.classList.add("is-expiring");
    }, 2_100);
    reward.removeTimer = window.setTimeout(() => {
      if (activeStatRewards.get(stat) === reward) activeStatRewards.delete(stat);
      reward.entry.remove();
    }, 2_400);
  }

  /** `value` is the amount the text shows, unrounded: a popup summing kills adds it rather than re-reading the rounded text. */
  function logPickup(text: string, color: string, mode: "total" | "base" = "total", value?: number) {
    if (text.trim().startsWith("+") && !statPopupsEnabled()) return;
    const capped = attackSpeedReadsCapped(dependencies.player.attackRate, dependencies.attackCap?.() ?? MIN_ATTACK_INTERVAL);
    const model = statRewardToastModel(text, capped);
    if (model && !model.stat.startsWith("pickup:") && mode !== rewardDisplayMode) {
      for (const [key, reward] of activeStatRewards) {
        if (key.startsWith("completion:") || key.startsWith("pickup:")) continue;
        window.clearTimeout(reward.fadeTimer);
        window.clearTimeout(reward.removeTimer);
        reward.entry.remove();
        activeStatRewards.delete(key);
      }
      rewardDisplayMode = mode;
    }
    if (!model) {
      const notice = createStatRewardToast(text, color);
      elements.pickupNotices.appendChild(notice);
      window.setTimeout(() => notice.remove(), 2_400);
      return;
    }
    if (!model.capped && value !== undefined && Number.isFinite(value)) model.value = value;
    showGain(model, color);
  }

  function showGain(model: StatRewardToastModel, color: string) {
    if (!model.capped && !(model.value > 0)) return;
    const active = activeStatRewards.get(model.stat);
    if (active && active.entry.parentElement === elements.pickupLog) {
      active.total = model.capped ? 0 : active.total + model.value;
      const amount = model.capped ? model.amount : formatStatRewardToastAmount(model.stat, active.total);
      active.entry.classList.toggle("is-capped", model.capped);
      active.entry.querySelector<HTMLElement>(".stat-reward-value")!.textContent = amount;
      active.entry.setAttribute("aria-label", `${model.label} ${amount}`);
      refreshStatRewardLifetime(model.stat, active);
      return;
    }

    const entry = createStatRewardToast(model, color);
    elements.pickupLog.prepend(entry);
    const reward = {
      entry,
      total: model.value,
      fadeTimer: 0,
      removeTimer: 0,
    };
    activeStatRewards.set(model.stat, reward);
    refreshStatRewardLifetime(model.stat, reward);
  }

  function showProgressCompletion(kind: ProgressCompletionKind, detail: string, icon: string, color: string) {
    const entry = createProgressCompletionToast(kind, detail, icon, color);
    elements.pickupNotices.appendChild(entry);
    const key = `completion:${++completionToastId}`;
    const reward = { entry, total: 0, fadeTimer: 0, removeTimer: 0 };
    activeStatRewards.set(key, reward);
    refreshStatRewardLifetime(key, reward);
  }

  function logGain(name: string, amount: number, color: string) {
    if (statPopupsEnabled() && Number.isFinite(amount)) showGain(pickupRewardModel(name, amount), color);
  }

  function clear() {
    for (const reward of activeStatRewards.values()) {
      window.clearTimeout(reward.fadeTimer);
      window.clearTimeout(reward.removeTimer);
    }
    activeStatRewards.clear();
    elements.pickupLog.replaceChildren();
    elements.pickupNotices.replaceChildren();
  }

  return { logPickup, logGain, showProgressCompletion, clear };
}
