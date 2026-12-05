import { simulateDuelBattle } from "./duel-combat";
import { simulateGuildBattle, type GuildBattleResult } from "./guild-combat";
import type { GuildCrossingSummary } from "./guild-crossing";
import type { GuildMemberWarSummary, GuildWarSetupView } from "./guild-war";
import type { GuildBattleRewards, GuildRankId, GuildShopItemView, GuildSizeGroup, GuildWeeklyRewardView } from "./guild-league";
import type { GuildSkirmishView, GuildSuppliesView, GuildTrophyView, GuildWeeklyBonusView } from "./guild-coop";
import type { GuildHallLevels } from "./guild-hall";
import type { GuildFormationShape } from "./guild-formations";
export type { GuildFighter } from "./guild-combat";
export type { GuildDoctrine, GuildFormation, GuildMemberWarSummary, GuildWarSetupView } from "./guild-war";
export type { GuildBattleRewards, GuildRankId, GuildShopItemView, GuildSizeGroup, GuildWeeklyRewardView } from "./guild-league";
export type { GuildOfficerRole, GuildSkirmishView, GuildSuppliesView, GuildTrophyView, GuildWeeklyBonusId, GuildWeeklyBonusView } from "./guild-coop";
export {
  DEFAULT_GUILD_FORMATION_SHAPE, GUILD_FORMATION_SHAPES, GUILD_FORMATION_SHAPE_LIST,
  GUILD_FORMATION_SHAPE_META, isGuildFormationShape, normalizeGuildFormationShape,
  type GuildFormationShape, type GuildFormationShapeMeta, type GuildRoleBucket,
} from "./guild-formations";

/** Guild badges, in sheet order: guild-emblems-v3 holds the first 16, guild-emblems-v4 the next 16. */
export const GUILD_EMBLEMS = ["wolf", "fox", "bear", "owl", "dragon", "lion", "raven", "stag", "swords", "fire", "serpent", "moon", "sun", "tree", "crystal", "leopard",
  "turtle", "boar", "eagle", "bat", "shark", "octopus", "unicorn", "phoenix", "badger", "ram", "spider", "tiger", "mushroom", "anchor", "hammer", "lightning"] as const;
export const GUILD_MEMBER_LIMIT = 20;
/** About a third of the way to Duskfall Orchard's entry power (map 12) on the balance curve. */
export const GUILD_CREATION_MIN_POWER = 2_500_000;
export const GUILD_DAILY_ATTACKS = 3;
export const GUILD_DAY_MICROS = 86_400_000_000n;
export const GUILD_RANKING_LIMIT = 50;
export const guildDay = (now: bigint) => Number(now / GUILD_DAY_MICROS);
// Monday UTC, rather than the Unix epoch's Thursday.
export const guildWeek = (now: bigint) => Math.floor((guildDay(now) + 3) / 7);
export function normalizeGuildName(value: string) {
  const name = value.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (!/^[A-Za-z]{4}$/.test(name)) throw new Error("Use exactly 4 letters (A–Z).");
  return { name, nameKey: name.toLowerCase() };
}
export const resolveGuildBattle = simulateGuildBattle;
/** Retained reports from before whole-guild combat remain readable. */
export type LegacyGuildBattleResult = { version?: undefined; rounds: (ReturnType<typeof simulateDuelBattle> & { attacker: string; defender: string })[]; wins: number; losses: number; outcome: string };
export type GuildReport = { id: string; attackerId: string; defenderId: string; attacker: string; defender: string; at: string; result: GuildBattleResult | LegacyGuildBattleResult;
  /** In a guild snapshot: whether someone has posted this battle to chat. */
  shared?: boolean;
  /** Rating, Guild Seal, and Hall Fund rewards paid for this battle. */
  rewards?: GuildBattleRewards };
export type GuildStanding = { id: string; name: string; emblem?: number; members: number; score: number; wins: number; battles: number; rating?: number; rank?: GuildRankId; sizeGroup?: GuildSizeGroup };
export type GuildPreview = Pick<NonNullable<GuildSnapshot['guild']>, 'id' | 'name' | 'emblem' | 'leader' | 'vicePresident' | 'captain' | 'steward' | 'score' | 'members' | 'requestOnly' | 'rating' | 'rank' | 'sizeGroup' | 'trophies' | 'formation'> & {
  hall?: { fund: number; levels: GuildHallLevels };
  supplies?: { food: number; ore: number; wood: number; goal: number };
};
export type GuildSnapshot = {
  identity: string; serverNow: string; week: number; nextWeekAt: string; joinAfter: string; signedIn: boolean;
  /** Player's personal Guild Seals balance (spent in the Guild Shop). */
  seals?: number;
  /** Last week's Guild Rank payout, claimable once per Monday reset. */
  weeklyReward?: GuildWeeklyRewardView | null;
  /** Weekly-capped Guild Shop items with this player's purchase counts. */
  shop?: GuildShopItemView[];
  pendingRequest?: { guildId: string; name: string } | null;
  guild: null | { id: string; name: string; emblem?: number; leader: string; vicePresident?: string | null; captain?: string | null; steward?: string | null; attacksRemaining: number; score: number; totalPower?: number; requestOnly?: boolean;
    rating?: number; rank?: GuildRankId; sizeGroup?: GuildSizeGroup; lossStreak?: number; rallyActive?: boolean;
    supplies?: GuildSuppliesView | null;
    skirmish?: GuildSkirmishView | null;
    weeklyBonus?: GuildWeeklyBonusView | null;
    trophies?: GuildTrophyView | null;
    formation?: GuildFormationShape;
    requests?: { identity: string; name: string; power: number; prestige: number; profileIcon: number; requestedAt: string; online?: boolean; lastSeenAtMs?: number }[];
    members: { identity: string; name: string; profileIcon?: number; power?: number; prestige?: number; online?: boolean; lastSeenAtMs?: number; eligibleAt: string;
      /** This week's quests done and drawn, and quest points earned for this guild this week. */
      questsDone?: number; questsTotal?: number; questPoints?: number;
      /** Today's quests still unfinished and not yet collected by a leader. */
      questsOpen?: number;
      /** Quests a guildmate took from them, on older records. */
      questsTaken?: number;
      /** Quests they collected from the guild's pool and finished. */
      questsCollected?: number;
      /** Joined this week: quests done on or before their joining day count toward their own bonus, not the guild's. */
      joinedThisWeek?: boolean;
      /** Tactical war setup summary (formation, doctrine, weekly peak status). */
      warSetup?: GuildMemberWarSummary }[];
    /** Whether the viewer may collect members' quests this week (their own fifteen done), and how many more. */
    questCollect?: { ready: boolean; left: number; pool?: number; poolSize?: number } | null;
    /** This week's Glass Crossing cooperative challenge summary. */
    crossing?: GuildCrossingSummary | null;
    /** Viewer's personal War Setup state and saved build choices. */
    warSetup?: GuildWarSetupView | null };
  directory: { id: string; name: string; emblem?: number; members: number; totalPower?: number; requestOnly?: boolean; challengedToday: boolean;
    rating?: number; rank?: GuildRankId; sizeGroup?: GuildSizeGroup; winSeals?: number; hallFund?: number; upset?: boolean; fairMatch?: boolean; weakTarget?: boolean }[]; nextPage: string | null;
  standings: GuildStanding[];
  battles: GuildReport[];
};
