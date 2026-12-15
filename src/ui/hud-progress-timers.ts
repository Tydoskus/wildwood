import { formatTimerMs } from "../../shared/timer-format";
import { RESEARCH_DEFINITIONS } from "../../shared/research";
import { isUpgradeSlot, UPGRADE_SLOT_LABELS } from "../../shared/slot-upgrades";
import type { ActiveItemUpgrade } from "../wildstat-coop";
import type { ActiveResearch } from "./tech-tree-controller";
import { setAttr, setHidden, setText } from "./dom-write";

type TimerElements = {
  research: HTMLElement;
  slotOne: HTMLElement;
  slotTwo: HTMLElement;
  slotThree: HTMLElement;
};

type TimerSources = {
  connected: () => boolean;
  research: () => ActiveResearch | null;
  upgrades: () => ActiveItemUpgrade[];
  visible: () => { research: boolean; slotOne: boolean; slotTwo: boolean; slotThree: boolean };
  nowMs?: () => number;
};

export function hudProgressTimers(
  connected: boolean,
  research: ActiveResearch | null,
  upgrades: readonly ActiveItemUpgrade[],
  nowMs: number,
) {
  const active = connected ? upgrades : [];
  const slot = (number: 1 | 2 | 3) => {
    const job = active.find((upgrade) => upgrade.slot === number);
    if (!job) return null;
    const remaining = job.paused ? job.remainingMs : job.completesAtMs - nowMs;
    return { remaining: formatTimerMs(remaining), paused: job.paused };
  };
  return {
    research: connected && research ? formatTimerMs(research.completesAtMs - nowMs) : null,
    slotOne: slot(1),
    slotTwo: slot(2),
    slotThree: slot(3),
  };
}

export function createHudProgressTimers(elements: TimerElements, sources: TimerSources) {
  const render = (element: HTMLElement, label: string, remaining: string | null, paused = false) => {
    setHidden(element, remaining === null);
    if (remaining === null) return;
    if (!element.firstElementChild) element.replaceChildren(document.createElement("span"), document.createElement("strong"));
    setText(element.firstElementChild!, label + " ");
    setText(element.lastElementChild!, `${paused ? "Paused " : ""}${remaining}`);
    setAttr(element, "aria-label", `${label} ${paused ? "paused with" : "finishes in"} ${remaining}`);
  };

  function tick() {
    const research = sources.research(), upgrades = sources.upgrades();
    const timers = hudProgressTimers(sources.connected(), research, upgrades, (sources.nowMs ?? Date.now)());
    const visible = sources.visible();
    const inTasks = elements.research.parentElement?.parentElement?.id === "upgradeWork";
    const topic = inTasks && research && RESEARCH_DEFINITIONS[research.researchId];
    render(elements.research, topic && research ? `${topic.title} Lv ${research.targetRank}` : "Research", inTasks || visible.research ? timers.research : null);
    for (const [key, slot] of [["slotOne", 1], ["slotTwo", 2], ["slotThree", 3]] as const) {
      const job = inTasks && upgrades.find(item => item.slot === slot);
      const label = job && isUpgradeSlot(job.itemId) ? `${UPGRADE_SLOT_LABELS[job.itemId]} +${job.targetLevel}` : `Queue ${slot}`;
      const timer = timers[key];
      render(elements[key], label, inTasks || visible[key] ? timer?.remaining ?? null : null, timer?.paused);
    }
  }

  tick();
  return { tick };
}
