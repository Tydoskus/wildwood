import { ARROW_IDS, ARROW_KINDS } from "./arrows";
import { COOKED_FISH_IDS, fishForCookedId } from "./cooking";
import { FISH_IDS, fishById } from "./fishing";
import type { GuildFighter } from "./guild-combat";
import type { GuildHallPart } from "./guild-hall";
import { guildRankById, type GuildRankId } from "./guild-league";
import { REFINE_ORES, type OreId } from "./refine";
import { WOOD_IDS } from "./crafting";

export type GuildOfficerRole = "captain" | "steward";

export const GUILD_OFFICER_ROLES: Readonly<Record<GuildOfficerRole, { id: GuildOfficerRole; label: string; summary: string }>> = Object.freeze({
  captain: { id: "captain", label: "Captain", summary: "Can start guild battles and pick the weekly Guild Bonus." },
  steward: { id: "steward", label: "Steward", summary: "Can manage join requests and upgrade the Guild Hall." },
});

export function isGuildOfficerRole(value: unknown): value is GuildOfficerRole {
  return value === "captain" || value === "steward";
}

export type GuildSupplyKind = "food" | "ore" | "wood";

export const GUILD_SUPPLY_GOAL = 100;
export const GUILD_SUPPLY_MAX_BONUS = 0.06;
export const GUILD_SUPPLY_SEALS_PER_DONATION = 5;
export const GUILD_SUPPLY_HALL_FUND_PER_DONATION = 5;
export const GUILD_SUPPLY_DAILY_SEALS_CAP = 15;

export interface GuildSupplyDefinition {
  id: GuildSupplyKind;
  label: string;
  statLabel: string;
  maxBonus: number;
  goal: number;
}

export const GUILD_SUPPLIES: readonly GuildSupplyDefinition[] = Object.freeze([
  { id: "food", label: "Food", statLabel: "HP", maxBonus: GUILD_SUPPLY_MAX_BONUS, goal: GUILD_SUPPLY_GOAL },
  { id: "ore", label: "Ore", statLabel: "DMG", maxBonus: GUILD_SUPPLY_MAX_BONUS, goal: GUILD_SUPPLY_GOAL },
  { id: "wood", label: "Wood", statLabel: "Armor", maxBonus: GUILD_SUPPLY_MAX_BONUS, goal: GUILD_SUPPLY_GOAL },
]);

export interface GuildSupplyDonationSpec {
  oreId: OreId;
  kind: GuildSupplyKind;
  qty: number;
  points: number;
  label: string;
}

const ORE_SUPPLY_POINTS: Readonly<Partial<Record<OreId, { qty: number; points: number }>>> = Object.freeze({
  copper_ore: { qty: 2, points: 8 },
  iron_ore: { qty: 2, points: 10 },
  mithril_ore: { qty: 1, points: 12 },
  adamant_ore: { qty: 1, points: 16 },
});

const WOOD_SUPPLY_POINTS: Readonly<Partial<Record<OreId, { qty: number; points: number }>>> = Object.freeze({
  pine_log: { qty: 2, points: 8 },
  oak_log: { qty: 2, points: 10 },
  yew_log: { qty: 1, points: 14 },
  elder_log: { qty: 1, points: 18 },
});

/** Resolves a bag resource into its Guild Supply category, donation bundle size, and supply points; null if not donatable. */
export function guildSupplyDonationFor(oreId: string): GuildSupplyDonationSpec | null {
  if ((COOKED_FISH_IDS as readonly string[]).includes(oreId)) {
    const fish = fishForCookedId(oreId as OreId);
    const tier = fish ? Math.min(4, Math.floor(fish.level / 20)) : 0;
    return {
      oreId: oreId as OreId,
      kind: "food",
      qty: 1,
      points: 10 + tier * 3,
      label: REFINE_ORES[oreId as OreId]?.name ?? oreId,
    };
  }
  if ((FISH_IDS as readonly string[]).includes(oreId)) {
    const fish = fishById(oreId);
    const tier = fish ? Math.min(4, Math.floor(fish.level / 20)) : 0;
    return {
      oreId: oreId as OreId,
      kind: "food",
      qty: 2,
      points: 8 + tier * 2,
      label: REFINE_ORES[oreId as OreId]?.name ?? oreId,
    };
  }
  if ((ARROW_IDS as readonly string[]).includes(oreId)) {
    const arrow = ARROW_KINDS[oreId as keyof typeof ARROW_KINDS];
    return {
      oreId: oreId as OreId,
      kind: "ore",
      qty: 25,
      points: oreId === "star_arrow" ? 16 : 10,
      label: arrow?.name ?? REFINE_ORES[oreId as OreId]?.name ?? oreId,
    };
  }
  const oreRule = ORE_SUPPLY_POINTS[oreId as OreId];
  if (oreRule) {
    return {
      oreId: oreId as OreId,
      kind: "ore",
      qty: oreRule.qty,
      points: oreRule.points,
      label: REFINE_ORES[oreId as OreId]?.name ?? oreId,
    };
  }
  if ((WOOD_IDS as readonly string[]).includes(oreId)) {
    const woodRule = WOOD_SUPPLY_POINTS[oreId as OreId] ?? { qty: 2, points: 10 };
    return {
      oreId: oreId as OreId,
      kind: "wood",
      qty: woodRule.qty,
      points: woodRule.points,
      label: REFINE_ORES[oreId as OreId]?.name ?? oreId,
    };
  }
  return null;
}

export interface GuildSupplyTotals {
  food: number;
  ore: number;
  wood: number;
}

export interface GuildSupplyBonuses {
  hpPct: number;
  damagePct: number;
  armorPct: number;
}

export function guildSupplyBonusFraction(points: number): number {
  const clamped = Math.max(0, Math.min(GUILD_SUPPLY_GOAL, Math.floor(Number.isFinite(points) ? points : 0)));
  return Math.round((clamped / GUILD_SUPPLY_GOAL) * GUILD_SUPPLY_MAX_BONUS * 1000) / 1000;
}

export function guildSupplyBonuses(totals: GuildSupplyTotals): GuildSupplyBonuses {
  return {
    hpPct: guildSupplyBonusFraction(totals.food),
    damagePct: guildSupplyBonusFraction(totals.ore),
    armorPct: guildSupplyBonusFraction(totals.wood),
  };
}

/** Applies active weekly Guild Supply bonuses (up to +6% HP, +6% DMG, +6% Armor) strictly inside GvG battles. */
export function applyGuildSupplies(fighters: readonly GuildFighter[], totals: GuildSupplyTotals): GuildFighter[] {
  const bonus = guildSupplyBonuses(totals);
  if (bonus.hpPct <= 0 && bonus.damagePct <= 0 && bonus.armorPct <= 0) return [...fighters];
  return fighters.map(entry => ({
    ...entry,
    fighter: {
      ...entry.fighter,
      maxHp: Math.max(1, Math.round(entry.fighter.maxHp * (1 + bonus.hpPct))),
      damage: Math.max(1, Math.round(entry.fighter.damage * (1 + bonus.damagePct))),
      armor: Math.round(entry.fighter.armor * (1 + bonus.armorPct)),
    },
  }));
}

export interface GuildSuppliesView {
  week: number;
  food: number;
  ore: number;
  wood: number;
  goal: number;
  hpBonusPct: number;
  damageBonusPct: number;
  armorBonusPct: number;
  dailySealsEarned: number;
  dailySealsCap: number;
  /** Up to 3 best donatable stacks currently in the viewer's bag (one per supply kind when held). */
  bagOptions: { kind: GuildSupplyKind; oreId: OreId; label: string; held: number; qty: number; points: number }[];
}

export const GUILD_SKIRMISH_SQUAD_SIZE = 3;
export const GUILD_SKIRMISH_WIN_SEALS = 12;
export const GUILD_SKIRMISH_DRAW_SEALS = 8;
export const GUILD_SKIRMISH_LOSS_SEALS = 5;
export const GUILD_SKIRMISH_WIN_HALL_FUND = 10;
export const GUILD_SKIRMISH_LOSS_HALL_FUND = 4;
export const GUILD_SKIRMISH_DAILY_SCORE_CAP = 6;

export interface GuildSkirmishView {
  usedToday: boolean;
  guildScoreToday: number;
  guildScoreCap: number;
  lastSkirmish?: {
    opponentName: string;
    outcome: "VICTORY" | "DEFEAT" | "DRAW";
    seals: number;
    hallFund: number;
    scoreGain: number;
    at: string;
    reportJson: string;
  } | null;
}

/**
 * Picks up to `size` fighters for a 3v3 member skirmish:
 * - For the attacking squad, always leads with `leadIdentity` and fills with guildmates closest in power.
 * - For the defending squad, picks members closest to `targetAvgPower` so skirmishes stay competitive.
 */
export function pickSkirmishRoster<T extends { identity: string; power: number }>(
  roster: readonly T[],
  options: { leadIdentity?: string; targetAvgPower?: number; size?: number },
): T[] {
  const size = Math.max(1, options.size ?? GUILD_SKIRMISH_SQUAD_SIZE);
  if (roster.length <= size) return [...roster];
  const chosen: T[] = [];
  const used = new Set<string>();
  if (options.leadIdentity) {
    const lead = roster.find(member => member.identity === options.leadIdentity);
    if (lead) {
      chosen.push(lead);
      used.add(lead.identity);
    }
  }
  const referencePower = options.targetAvgPower
    ?? chosen[0]?.power
    ?? roster.reduce((sum, member) => sum + member.power, 0) / Math.max(1, roster.length);
  const rest = roster
    .filter(member => !used.has(member.identity))
    .sort((a, b) => Math.abs(a.power - referencePower) - Math.abs(b.power - referencePower)
      || b.power - a.power
      || a.identity.localeCompare(b.identity));
  for (const member of rest) {
    if (chosen.length >= size) break;
    chosen.push(member);
  }
  return chosen;
}

export type GuildWeeklyBonusId = "gold" | "gathering" | "mastery" | "offline";

export interface GuildWeeklyBonusDefinition {
  id: GuildWeeklyBonusId;
  label: string;
  summary: string;
  hallPart: GuildHallPart;
  value: number;
}

export const GUILD_WEEKLY_BONUS_MIN_BATTLES = 3;

export const GUILD_WEEKLY_BONUSES: readonly GuildWeeklyBonusDefinition[] = Object.freeze([
  { id: "gold", label: "Gold Drops", summary: "+8% Gold Drop Chance", hallPart: "table", value: 0.08 },
  { id: "gathering", label: "Gathering", summary: "+6% Extra Ore, Log & Fish", hallPart: "courtyard", value: 0.06 },
  { id: "mastery", label: "Mastery XP", summary: "+8% Weapon Mastery XP", hallPart: "banners", value: 0.08 },
  { id: "offline", label: "Offline Speed", summary: "+15% Offline Gathering Speed", hallPart: "lights", value: 0.15 },
]);

export function guildWeeklyBonusById(id: unknown): GuildWeeklyBonusDefinition | null {
  if (typeof id !== "string") return null;
  return GUILD_WEEKLY_BONUSES.find(entry => entry.id === id) ?? null;
}

export interface GuildWeeklyBonusView {
  unlocked: boolean;
  battlesCount: number;
  battlesNeeded: number;
  activeId: GuildWeeklyBonusId | null;
  activeLabel: string | null;
  activeSummary: string | null;
  canChoose: boolean;
  options: readonly { id: GuildWeeklyBonusId; label: string; summary: string }[];
}

export interface GuildTrophyView {
  bestRank: GuildRankId;
  bestRankLabel: string;
  totalWins: number;
  totalBattles: number;
}

const RANK_ORDER: readonly GuildRankId[] = ["iron", "bronze", "silver", "gold", "mithril", "eternal"];

export function higherGuildRank(a: GuildRankId, b: GuildRankId): GuildRankId {
  return RANK_ORDER.indexOf(b) > RANK_ORDER.indexOf(a) ? b : a;
}

export function guildTrophyView(bestRank: GuildRankId, totalWins: number, totalBattles: number): GuildTrophyView {
  return {
    bestRank,
    bestRankLabel: guildRankById(bestRank).label,
    totalWins: Math.max(0, Math.floor(totalWins)),
    totalBattles: Math.max(0, Math.floor(totalBattles)),
  };
}
