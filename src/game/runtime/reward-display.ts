import { soulScaledReward, type SoulStats } from "../../../shared/soul-dimension";
import type { ItemLevel } from "../../../shared/items";
import type { FoodBuffFactors } from "../../../shared/cooking";
import type { RewardType } from "../../../shared/enemy-definitions";
import type { ResearchRanks } from "../../../shared/research";
import { effectiveRewardAmount } from "../../../shared/reward-display";
import type { RewardLabelContext } from "./reward-labels";

/** Enemies in a camp share their payout. Reuse gear, cards and Soul calculations
 * during one draw only, so even a paused game reflects changes on the next draw. */
export function createFrameRewards(source: {
  rewardAmount?: (type: RewardType, amount: number) => number;
  rewardContext?: () => RewardLabelContext;
}) {
  const last = new Map<RewardType, { frame: number; base: number; amount: number }>();
  let frame = 0, context: RewardLabelContext | undefined;
  const { rewardAmount, rewardContext } = source;
  return {
    begin() { frame++; context = undefined; },
    context: rewardContext && (() => context ??= rewardContext()),
    amount: rewardAmount && ((type: RewardType, base: number) => {
      let entry = last.get(type);
      if (entry?.frame === frame && entry.base === base) return entry.amount;
      if (!entry) last.set(type, entry = { frame, base, amount: 0 });
      entry.frame = frame;
      entry.base = base;
      return entry.amount = rewardAmount(type, base);
    }),
  };
}

type EquippedStats = {
  equippedRightHand: string; equippedLeftHand: string;
  equippedHead: string; equippedChest: string; equippedFeet?: string;
};

export function createRewardDisplay(
  statGain: () => number, ranks: () => ResearchRanks, showBase: () => boolean,
  equipped: () => EquippedStats, upgradeLevel: (itemId: string) => ItemLevel,
  activeCards: () => readonly string[] = () => [],
  soul?: () => SoulStats | null,
  food?: () => FoodBuffFactors | null | undefined,
) {
  const totalAmount = (type: RewardType, amount: number) => {
    const items = equipped();
    const weapon = items.equippedRightHand || items.equippedLeftHand;
    const head = items.equippedHead, chest = items.equippedChest, feet = items.equippedFeet ?? "";
    return effectiveRewardAmount(type, soulScaledReward(type, amount, soul?.()), statGain(), ranks(), {
      weapon, head, chest, feet, food: food?.(),
      weaponLevel: upgradeLevel(weapon), headLevel: upgradeLevel(head), chestLevel: upgradeLevel(chest), feetLevel: upgradeLevel(feet), activeCards: activeCards(),
    });
  };
  return {
    totalAmount,
    displayedAmount: (type: RewardType, amount: number) => showBase() ? amount : totalAmount(type, amount),
    displayedMultiplier: () => showBase() ? 1 : statGain(),
  };
}
