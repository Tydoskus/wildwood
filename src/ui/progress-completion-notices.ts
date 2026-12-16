import { RESEARCH_DEFINITIONS } from "../../shared/research";
import { isUpgradeSlot, UPGRADE_SLOT_LABELS } from "../../shared/slot-upgrades";
import type { ActiveItemUpgrade } from "../wildstat-coop";
import { setAttr, setHidden, setText } from "./dom-write";
import type { createSlotUpgradesController } from "./slot-upgrades-controller";
import type { ActiveResearch } from "./tech-tree-controller";

type ProgressSession = {
  localIdentity?: () => string;
  isConnected?: () => boolean;
};

type ShowCompletion = (kind: "Research" | "Slot Upgrade", detail: string, icon: string, color: string) => void;

export function createProgressCompletionNotices(
  upgradeNotice: HTMLElement,
  session: () => ProgressSession | null | undefined,
  showCompletion: ShowCompletion,
) {
  type Upgrades = Pick<ReturnType<typeof createSlotUpgradesController>,
    "finishedUpgradeWaiting" | "finishedUpgradeLabel" | "dismissFinishedUpgrade">;
  let upgrades: Upgrades | undefined;
  upgradeNotice.addEventListener("click", () => {
    upgrades?.dismissFinishedUpgrade();
    setHidden(upgradeNotice, true);
  });
  return {
    researchHooks: {
      localIdentity: () => session()?.localIdentity?.() ?? "",
      isConnected: () => Boolean(session()?.isConnected?.()),
      onResearchFinished: (job: ActiveResearch) => {
        const definition = RESEARCH_DEFINITIONS[job.researchId];
        showCompletion("Research", `${definition.title} Lv ${job.targetRank}`, definition.icon, "#f3a6ce");
      },
    },
    onUpgradeFinished: (job: ActiveItemUpgrade) => {
      const slotName = isUpgradeSlot(job.itemId) ? UPGRADE_SLOT_LABELS[job.itemId] : "Slot";
      showCompletion("Slot Upgrade", `${slotName} +${job.targetLevel}`, "◆", "#f3cf70");
    },
    poll(
      techTree: { updateNotice: () => void },
      slotUpgrades: Upgrades,
    ) {
      techTree.updateNotice();
      upgrades = slotUpgrades;
      const waiting = upgrades.finishedUpgradeWaiting(Boolean(session()?.isConnected?.()));
      if (waiting) {
        const detail = upgrades.finishedUpgradeLabel();
        setText(upgradeNotice, detail + "  ×");
        setAttr(upgradeNotice, "aria-label", "Dismiss " + detail);
      }
      setHidden(upgradeNotice, !waiting);
    },
  };
}
