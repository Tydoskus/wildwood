import { table, t } from "spacetimedb/server";

// The champion/build columns stay so stored rows still fit the table.
// Membership and combat do not read them.
const guild = table({ name: "guild", public: false }, {
  id: t.u64().primaryKey().autoInc(), directoryId: t.u64().index("btree"), nameKey: t.string().unique(), name: t.string(), leader: t.identity(),
  members: t.u32(), champions: t.u32(), week: t.u32(), score: t.u32(), wins: t.u32(), battles: t.u32(),
  attackDay: t.u32(), attacks: t.u32(), opponents: t.string(),
  emblem: t.i32().default(-1),
});
const guildMember = table({ name: "guild_member", public: false }, {
  identity: t.identity().primaryKey(), guildId: t.u64().index("btree"), name: t.string(),
  joinedAt: t.u64(), eligibleAt: t.u64(), champion: t.bool(), fighter: t.string(), power: t.f64(),
  vicePresident: t.bool().default(false),
});
const guildAccount = table({ name: "guild_account", public: false }, {
  identity: t.identity().primaryKey(), joinAfter: t.u64(), lastAttackDay: t.u32(), attackGuild: t.u64(),
});
// Who left which guild, when they had joined it, and in which quest week they left: rejoining
// the same guild that week restores the join time (and its quest bonus) rather than starting over.
const guildRejoin = table({ name: "guild_rejoin", public: false }, {
  identity: t.identity().primaryKey(), guildId: t.u64(), joinedAt: t.u64(), leftWeek: t.u32(),
});
const guildRank = table({ name: "guild_rank", public: false }, {
  guildId: t.u64().primaryKey(), rankKey: t.string().index("btree"), payload: t.string(),
});
const guildStanding = table({ name: "guild_standing", public: false }, {
  id: t.u8().primaryKey(), week: t.u32(), entries: t.string(),
});
// Bounded ring: ten recent battle reports per guild, indexed for a single guild's panel.
const guildBattleReport = table({ name: "guild_battle_report", public: false }, {
  key: t.string().primaryKey(), guildId: t.u64().index("btree"), sequence: t.u64(), payload: t.string(),
});
// Up to forty identity references per stored report make account erasure indexed.
const guildReportParticipant = table({ name: "guild_report_participant", public: false }, {
  key: t.string().primaryKey(), identity: t.identity().index("btree"),
  reportKey: t.string().index("btree"), side: t.string(), round: t.u8(),
});
const guildBattleCounter = table({ name: "guild_battle_counter", public: false }, { id: t.u8().primaryKey(), next: t.u64() });
const playerNameTag = table({ public: true }, { identity: t.identity().primaryKey(), guildTag: t.string(), showDevTag: t.bool() });

const guildAdmissionPolicy = table({ name: "guild_admission_policy", public: false }, {
  guildId: t.u64().primaryKey(), requestOnly: t.bool(),
});
const guildJoinRequest = table({ name: "guild_join_request", public: false }, {
  identity: t.identity().primaryKey(), guildId: t.u64().index("btree"), requestedAt: t.u64(),
});
// Per-member GvG War Build selection, formation row, battle doctrine, and Prestige-safe weekly peak snapshot.
const guildWarSetup = table({ name: "guild_war_setup", public: false }, {
  identity: t.identity().primaryKey(),
  buildSlot: t.i8(),
  formation: t.string(),
  doctrine: t.string(),
  snapshotWeek: t.u32(),
  snapshotPower: t.f64(),
  snapshotJson: t.string(),
  snapshotLabel: t.string(),
  updatedAt: t.u64(),
});
// Persistent guild Elo rating, Underdog Rally streak, and last-week Rank snapshot for weekly payouts.
const guildLeague = table({ name: "guild_league", public: false }, {
  guildId: t.u64().primaryKey(),
  rating: t.u32(),
  lossStreak: t.u32(),
  activeWeek: t.u32(),
  activeWeekBattles: t.u32(),
  lastWeek: t.u32(),
  lastWeekRank: t.string(),
  lastWeekBattles: t.u32(),
});
// Personal Guild Seals balance and the last week whose Rank payout this player claimed.
const playerGuildSeals = table({ name: "player_guild_seals", public: false }, {
  identity: t.identity().primaryKey(),
  seals: t.u32(),
  claimedWeek: t.u32(),
});
// Weekly-capped Guild Shop purchase counters per player.
const guildShopPurchase = table({ name: "guild_shop_purchase", public: false }, {
  key: t.string().primaryKey(),
  identity: t.identity().index("btree"),
  week: t.u32(),
  itemId: t.string(),
  count: t.u32(),
});
// Appointed officer roles ("captain" | "steward") held by guild members.
const guildOfficer = table({ name: "guild_officer", public: false }, {
  identity: t.identity().primaryKey(),
  guildId: t.u64().index("btree"),
  role: t.string(),
});
// Weekly guild supply progress ("week:guildId") for Food (HP), Ore (DMG), and Wood (Armor).
const guildSupplies = table({ name: "guild_supplies", public: false }, {
  key: t.string().primaryKey(),
  guildId: t.u64().index("btree"),
  week: t.u32(),
  food: t.u32(),
  ore: t.u32(),
  wood: t.u32(),
});
// Daily personal Guild Seal cap tracker for supply donations.
const playerGuildSupplyDay = table({ name: "player_guild_supply_day", public: false }, {
  identity: t.identity().primaryKey(),
  day: t.u32(),
  sealsEarned: t.u32(),
});
// Per-member daily 3v3 skirmish status and last skirmish replay payload.
const playerGuildSkirmish = table({ name: "player_guild_skirmish", public: false }, {
  identity: t.identity().primaryKey(),
  day: t.u32(),
  guildId: t.u64(),
  lastReportJson: t.string(),
});
// Daily guild skirmish score cap tracker ("day:guildId").
const guildSkirmishDay = table({ name: "guild_skirmish_day", public: false }, {
  key: t.string().primaryKey(),
  guildId: t.u64().index("btree"),
  day: t.u32(),
  scoreEarned: t.u32(),
});
// Weekly chosen non-combat guild bonus plus all-time guild trophy record.
const guildWeeklyBonus = table({ name: "guild_weekly_bonus", public: false }, {
  guildId: t.u64().primaryKey(),
  week: t.u32(),
  bonusId: t.string(),
  bestRank: t.string(),
  totalWins: t.u32(),
  totalBattles: t.u32(),
});
// Guild-wide combat formation shape ("line" | "wedge" | "crescent" | "split" | "box" | "phalanx").
const guildFormation = table({ name: "guild_formation", public: false }, {
  guildId: t.u64().primaryKey(),
  shape: t.string(),
});
export const guildTables = {
  guildAdmissionPolicy, guildJoinRequest, guildWarSetup, guildLeague, playerGuildSeals, guildShopPurchase,
  guildOfficer, guildSupplies, playerGuildSupplyDay, playerGuildSkirmish, guildSkirmishDay, guildWeeklyBonus, guildFormation,
  playerNameTag, guild, guildMember, guildAccount, guildRejoin, guildRank, guildStanding, guildBattleReport, guildReportParticipant, guildBattleCounter,
};
