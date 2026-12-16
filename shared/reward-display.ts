import type { RewardType } from "./enemy-definitions";
import { preparePlayerPowerStats } from "./player-power";
import { cardStatGainFactor, cardTotals } from "./card-effects";
import type { ResearchRanks } from "./research";
import type { ItemLevel } from "./items";
import type { FoodBuffFactors } from "./cooking";

type RewardEquipment = {
  weapon: string; head: string; chest: string;
  /** Each worn item's slot tier and refine (items.ts ItemLevel). */
  weaponLevel: ItemLevel; headLevel: ItemLevel; chestLevel: ItemLevel;
  /** Boots and their refine: Warrior Boots multiply armor. */
  feet?: string; feetLevel?: ItemLevel;
  /** The active cards in play (active-cards.ts). */
  activeCards?: readonly string[];
  food?: FoodBuffFactors | null;
};

const ZERO_STATS = { damage: 0, maxHp: 0, attackRate: 1, armor: 0, regen: 0 };
const SCALED_STAT = { damage: "damage", health: "maxHp", armor: "armor", regen: "regen" } as const;

/**
 * The increase in the displayed combat stat from one server-awarded base
 * reward: the base times the stat gain the server pays it at (Tech × Prestige
 * × Guild, as researchRewardMultiplier gives it), times the gear and research
 * factors the profile shows that stat with. Those factors come from
 * preparePlayerPowerStats, the profile's own calculation, so the popup, the
 * labels and the stat they raise cannot drift apart. Vitality multiplies
 * health live, so it is one of those factors.
 */
export function effectiveRewardAmount(
  type: RewardType, baseAmount: number, statGainMultiplier: number,
  research: Partial<ResearchRanks>, equipment: RewardEquipment,
) {
  const { weapon, head, chest, weaponLevel, headLevel, chestLevel, feet = "", feetLevel = 0, activeCards = [] } = equipment;
  // Active Bounty cards add to this type's stat gain.
  const cards = cardTotals(activeCards);
  const amount = baseAmount * statGainMultiplier * cardStatGainFactor(cards, type);
  const field = SCALED_STAT[type as keyof typeof SCALED_STAT];
  // Attack speed has no gear or research factor.
  if (!field) return amount;
  const levelOf = (itemId: string): ItemLevel => itemId === weapon ? weaponLevel : itemId === head ? headLevel : itemId === chest ? chestLevel
    : itemId === feet ? feetLevel : 0;
  const scale = preparePlayerPowerStats({ ...ZERO_STATS, equippedRightHand: weapon, equippedHead: head, equippedChest: chest, equippedFeet: feet },
    research, levelOf, cards, undefined, equipment.food);
  return scale({ ...ZERO_STATS, [field]: amount })[field];
}
