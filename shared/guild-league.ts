import type { GuildFighter } from "./guild-combat";
import type { OreId } from "./refine";

export type GuildRankId = "iron" | "bronze" | "silver" | "gold" | "mithril" | "eternal";
export type GuildSizeGroup = "small" | "medium" | "large";

export interface GuildRankDef {
  id: GuildRankId;
  label: string;
  minRating: number;
  weeklySeals: number;
}

export const GUILD_STARTING_RATING = 1000;
export const GUILD_MIN_RATING = 600;
export const GUILD_MAX_RATING = 3500;
export const GUILD_RALLY_LOSSES = 2;
export const GUILD_RALLY_BONUS = 0.10;

export const GUILD_RANKS: readonly GuildRankDef[] = [
  { id: "iron", label: "Iron", minRating: 0, weeklySeals: 40 },
  { id: "bronze", label: "Bronze", minRating: 1000, weeklySeals: 70 },
  { id: "silver", label: "Silver", minRating: 1200, weeklySeals: 110 },
  { id: "gold", label: "Gold", minRating: 1450, weeklySeals: 160 },
  { id: "mithril", label: "Mithril", minRating: 1700, weeklySeals: 225 },
  { id: "eternal", label: "Eternal", minRating: 2000, weeklySeals: 300 },
] as const;

export function guildRankForRating(rating: number): GuildRankDef {
  const safe = Number.isFinite(rating) ? rating : GUILD_STARTING_RATING;
  let best = GUILD_RANKS[0];
  for (const rank of GUILD_RANKS) {
    if (safe >= rank.minRating) best = rank;
  }
  return best;
}

export function guildRankById(id: unknown): GuildRankDef {
  return GUILD_RANKS.find(rank => rank.id === id) ?? GUILD_RANKS[1];
}

export function guildSizeGroup(members: number): GuildSizeGroup {
  if (members <= 6) return "small";
  if (members <= 13) return "medium";
  return "large";
}

export function guildSizeGroupLabel(group: GuildSizeGroup): string {
  return group === "small" ? "Small" : group === "medium" ? "Medium" : "Large";
}

export function applyGuildRally(fighters: GuildFighter[], active: boolean): GuildFighter[] {
  if (!active) return fighters;
  const scale = 1 + GUILD_RALLY_BONUS;
  return fighters.map(entry => ({
    ...entry,
    fighter: {
      ...entry.fighter,
      maxHp: Math.max(1, Math.round(entry.fighter.maxHp * scale)),
      damage: Math.max(1, Math.round(entry.fighter.damage * scale)),
    },
  }));
}

export interface GuildMatchAssessment {
  ratingGap: number;
  sameSizeGroup: boolean;
  upsetTarget: boolean;
  weakTarget: boolean;
  fairMatch: boolean;
  matchDistance: number;
}

export function assessGuildMatch(
  attackerRating: number,
  defenderRating: number,
  attackerSize: number,
  defenderSize: number,
): GuildMatchAssessment {
  const ratingGap = defenderRating - attackerRating;
  const sameSizeGroup = guildSizeGroup(attackerSize) === guildSizeGroup(defenderSize);
  const sizeDiff = attackerSize - defenderSize;
  const upsetTarget = ratingGap >= 100 || (defenderSize - attackerSize >= 4 && ratingGap >= -50);
  const weakTarget = ratingGap <= -200 || (sizeDiff >= 5 && ratingGap <= 0);
  const fairMatch = sameSizeGroup && Math.abs(ratingGap) <= 175 && !weakTarget;
  // Lower matchDistance sorts higher on the Opponents tab.
  const sizePenalty = sameSizeGroup ? 0 : Math.abs(attackerSize - defenderSize) * 35;
  const weakPenalty = weakTarget ? 450 : 0;
  const upsetBonus = upsetTarget ? -40 : 0;
  const matchDistance = Math.abs(ratingGap) + sizePenalty + weakPenalty + upsetBonus;
  return { ratingGap, sameSizeGroup, upsetTarget, weakTarget, fairMatch, matchDistance };
}

export interface GuildRatingUpdate {
  attackerDelta: number;
  defenderDelta: number;
  attackerRatingAfter: number;
  defenderRatingAfter: number;
  upset: boolean;
  weakTarget: boolean;
}

const clampRating = (value: number) => Math.max(GUILD_MIN_RATING, Math.min(GUILD_MAX_RATING, Math.round(value)));

export function guildRatingUpdate(
  attackerRating: number,
  defenderRating: number,
  outcome: "VICTORY" | "DEFEAT" | "DRAW",
  attackerSize: number,
  defenderSize: number,
): GuildRatingUpdate {
  const match = assessGuildMatch(attackerRating, defenderRating, attackerSize, defenderSize);
  const expected = 1 / (1 + Math.pow(10, (defenderRating - attackerRating) / 400));
  const actual = outcome === "VICTORY" ? 1 : outcome === "DRAW" ? 0.5 : 0;
  const k = 36;
  const raw = Math.round(k * (actual - expected));

  let attackerDelta = raw;
  let defenderDelta = -raw;
  const upset = outcome === "VICTORY" && match.upsetTarget;

  if (outcome === "VICTORY") {
    if (match.weakTarget) {
      attackerDelta = Math.max(2, Math.round(Math.max(4, raw) * 0.5));
      defenderDelta = -Math.max(1, Math.round(Math.max(2, raw) * 0.5));
    } else if (upset) {
      attackerDelta = Math.max(12, raw) + 6;
      defenderDelta = -Math.max(8, Math.abs(raw));
    } else {
      attackerDelta = Math.max(6, raw);
      defenderDelta = -Math.max(4, Math.abs(raw));
    }
  } else if (outcome === "DEFEAT") {
    // Defense pays: winning a defense always rewards Rating.
    const defenderUnderdog = -match.ratingGap >= 100 || (attackerSize - defenderSize >= 4 && match.ratingGap <= 50);
    defenderDelta = Math.max(6, -raw) + (defenderUnderdog ? 6 : 0);
    attackerDelta = -Math.max(4, Math.abs(raw));
  } else {
    // Draw: underdog gains a small bump.
    if (match.ratingGap >= 75) {
      attackerDelta = Math.max(3, raw);
      defenderDelta = -Math.max(1, Math.abs(raw));
    } else if (match.ratingGap <= -75) {
      defenderDelta = Math.max(3, -raw);
      attackerDelta = -Math.max(1, Math.abs(raw));
    }
  }

  const attackerRatingAfter = clampRating(attackerRating + attackerDelta);
  const defenderRatingAfter = clampRating(defenderRating + defenderDelta);
  return {
    attackerDelta: attackerRatingAfter - attackerRating,
    defenderDelta: defenderRatingAfter - defenderRating,
    attackerRatingAfter,
    defenderRatingAfter,
    upset,
    weakTarget: match.weakTarget,
  };
}

export interface GuildBattleRewardPlan {
  attackerSeals: number;
  defenderSeals: number;
  attackerHallFund: number;
  defenderHallFund: number;
  upset: boolean;
  weakTarget: boolean;
}

export function guildBattleRewardPlan(
  attackerRating: number,
  defenderRating: number,
  outcome: "VICTORY" | "DEFEAT" | "DRAW",
  attackerSize: number,
  defenderSize: number,
): GuildBattleRewardPlan {
  const match = assessGuildMatch(attackerRating, defenderRating, attackerSize, defenderSize);
  const upset = outcome === "VICTORY" && match.upsetTarget;
  const defenderUnderdog = -match.ratingGap >= 100 || (attackerSize - defenderSize >= 4 && match.ratingGap <= 50);

  if (outcome === "VICTORY") {
    const attackerSeals = match.weakTarget ? 12 : upset ? 34 : 24;
    const defenderRank = guildRankForRating(defenderRating);
    const defenderSeals = defenderRank.minRating >= 1200 || match.ratingGap <= 100 ? 6 : 4;
    const attackerHallFund = match.weakTarget ? 8 : upset ? 22 : 15;
    const defenderHallFund = 3;
    return { attackerSeals, defenderSeals, attackerHallFund, defenderHallFund, upset, weakTarget: match.weakTarget };
  }

  if (outcome === "DRAW") {
    const attackerSeals = match.upsetTarget ? 18 : 14;
    const defenderSeals = defenderUnderdog ? 16 : 12;
    return { attackerSeals, defenderSeals, attackerHallFund: 8, defenderHallFund: 6, upset: false, weakTarget: match.weakTarget };
  }

  // Attacker DEFEAT = Defender VICTORY.
  const attackerSeals = 8;
  const defenderSeals = defenderUnderdog ? 28 : 20;
  return {
    attackerSeals,
    defenderSeals,
    attackerHallFund: 4,
    defenderHallFund: defenderUnderdog ? 16 : 12,
    upset: false,
    weakTarget: match.weakTarget,
  };
}

export interface GuildOpponentPreview {
  winSeals: number;
  hallFund: number;
  upset: boolean;
  fairMatch: boolean;
  weakTarget: boolean;
  matchDistance: number;
}

export function guildOpponentPreview(
  attackerRating: number,
  defenderRating: number,
  attackerSize: number,
  defenderSize: number,
): GuildOpponentPreview {
  const match = assessGuildMatch(attackerRating, defenderRating, attackerSize, defenderSize);
  const plan = guildBattleRewardPlan(attackerRating, defenderRating, "VICTORY", attackerSize, defenderSize);
  return {
    winSeals: plan.attackerSeals,
    hallFund: plan.attackerHallFund,
    upset: match.upsetTarget,
    fairMatch: match.fairMatch,
    weakTarget: match.weakTarget,
    matchDistance: match.matchDistance,
  };
}

export type GuildShopReward =
  | { kind: "ore"; oreId: OreId; count: number }
  | { kind: "card_pack"; count: number }
  | { kind: "gold"; amount: number };

export interface GuildShopItemDef {
  id: string;
  name: string;
  detail: string;
  cost: number;
  weeklyLimit: number;
  reward: GuildShopReward;
}

export const GUILD_SHOP_ITEMS: readonly GuildShopItemDef[] = [
  { id: "starshard_pack", name: "Starshards ×5", detail: "Refining material (+11 and up)", cost: 45, weeklyLimit: 4, reward: { kind: "ore", oreId: "starshard", count: 5 } },
  { id: "mithril_pack", name: "Mithril Ore ×20", detail: "Grade 3 refining ore", cost: 35, weeklyLimit: 4, reward: { kind: "ore", oreId: "mithril_ore", count: 20 } },
  { id: "arcane_pack", name: "Arcane Crystals ×20", detail: "Crafting crystal", cost: 35, weeklyLimit: 4, reward: { kind: "ore", oreId: "arcane_crystal", count: 20 } },
  { id: "star_arrows", name: "Star Arrows ×250", detail: "High-damage crafted arrows", cost: 30, weeklyLimit: 5, reward: { kind: "ore", oreId: "star_arrow", count: 250 } },
  { id: "piercing_arrows", name: "Piercing Arrows ×250", detail: "Armor-piercing arrows", cost: 30, weeklyLimit: 5, reward: { kind: "ore", oreId: "piercing_arrow", count: 250 } },
  { id: "card_pack", name: "Card Pack", detail: "1 random shop card", cost: 60, weeklyLimit: 3, reward: { kind: "card_pack", count: 1 } },
  { id: "gold_pouch", name: "Gold Pouch", detail: "25,000 Gold", cost: 25, weeklyLimit: 6, reward: { kind: "gold", amount: 25_000 } },
] as const;

export function guildShopItemById(id: string): GuildShopItemDef | null {
  return GUILD_SHOP_ITEMS.find(item => item.id === id) ?? null;
}

export interface GuildBattleRewards {
  attackerRatingDelta: number;
  defenderRatingDelta: number;
  attackerSeals: number;
  defenderSeals: number;
  attackerHallFund: number;
  defenderHallFund: number;
  upset?: boolean;
  attackerRally?: boolean;
  defenderRally?: boolean;
}

export interface GuildShopItemView {
  id: string;
  name: string;
  detail: string;
  cost: number;
  bought: number;
  limit: number;
}

export interface GuildWeeklyRewardView {
  ready: boolean;
  claimed: boolean;
  week: number;
  rank: GuildRankId;
  rankLabel: string;
  seals: number;
}
