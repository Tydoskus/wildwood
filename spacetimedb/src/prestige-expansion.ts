import { table, t } from "spacetimedb/server";

// The launch countdown for prestige past 20 and the new perks. Nothing reads it; the table goes in the next release that breaks clients.
export const prestigeExpansion = table({ name: "prestige_expansion", public: true }, {
  id: t.u8().primaryKey(), launchedAt: t.timestamp(), unlocksAt: t.timestamp(),
});
export const playerPrestigeExpansionPerk = table({ name: "player_prestige_expansion_perk", public: true }, {
  identity: t.identity().primaryKey(), bossSlayer: t.u32(), secondWind: t.u32(), longShot: t.u32(), fleetFoot: t.u32(),
  // Quick Draw: appended with a default, so existing rows stay valid.
  quickDraw: t.u32().default(0),
});

/** The Card Slots perks, in a table of their own so no subscribed row changes shape. No row is all zero. */
export const playerPrestigeCardPerk = table({ name: "player_prestige_card_perk", public: true }, {
  identity: t.identity().primaryKey(), weaponCards: t.u32(), helmetCards: t.u32(), armorCards: t.u32(),
});

/** Utility prestige perks (e.g. Keep Stats & Maps), in a table of their own so no subscribed row changes shape. */
export const playerPrestigeUtilityPerk = table({ name: "player_prestige_utility_perk", public: true }, {
  identity: t.identity().primaryKey(), keepProgress: t.u32(),
});

/** Quest prestige perks (Quick Quests), in a table of their own so no subscribed row changes shape. */
export const playerPrestigeQuestPerk = table({ name: "player_prestige_quest_perk", public: true }, {
  identity: t.identity().primaryKey(), questReduction: t.u32(),
});

/** Economy, offline & research prestige perks (Fortune, Tireless, Scholar), in a table of their own so no subscribed row changes shape. */
export const playerPrestigeBonusPerk = table({ name: "player_prestige_bonus_perk", public: true }, {
  identity: t.identity().primaryKey(), fortune: t.u32(), tireless: t.u32(), scholar: t.u32(),
});

/** Every account gets one respec that refunds perk points but keeps the run's stats. A row means it is spent. */
export const playerFreeRespec = table({ name: "player_free_respec", public: true }, {
  identity: t.identity().primaryKey(), usedAt: t.timestamp(),
});

export const playerPrestige = table({ name: "player_prestige", public: true }, {
  identity: t.identity().primaryKey(), level: t.u32().default(0), perkPoints: t.u32().default(0),
  peakPower: t.f64().default(0), prestigedAt: t.timestamp(),
});
// Perk ranks live apart from the level that bought them. player_prestige is
// public and already subscribed by shipped clients, so its shape is frozen;
// a new table is additive and leaves those clients connected.
export const playerPrestigePerk = table({ name: "player_prestige_perk", public: true }, {
  identity: t.identity().primaryKey(),
  keenEdge: t.u32().default(0), doubleStrike: t.u32().default(0), splitShot: t.u32().default(0), riposte: t.u32().default(0),
});
