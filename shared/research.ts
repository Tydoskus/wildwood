export const RESEARCH_RANK_BAND_COUNT = 4;

export const POWER_RESEARCH_IDS = [
  "warcraft",
  "moveSpeed",
  "foraging",
  "vitality",
  "precision",
  "regeneration",
  "prosperity",
  "criticalChance",
  "criticalDamage",
] as const;
export const UTILITY_RESEARCH_IDS = [
  "researchSpeed",
  "slotUpgradeSpeed",
  "enemyRespawn",
  "bossRespawn",
  "offlineWindow",
  "utilityMoveSpeed",
  "utilityAttackRange",
  "critCap",
  "inventorySlots",
  "cardLuck",
  "gearLuck",
  "miningLuck",
  "skillLuck",
  "refineLuck",
  "resourceRespawn",
  "fishingSpeed",
  "foodDuration",
  "fishingYield",
  "cookingSpeed",
  "fishingTreasure",
  "cookingYield",
  "fishingXp",
  "cookingXp",
  "miningSpeed",
  "woodcuttingSpeed",
  "oreYield",
  "logYield",
  "gatherXp",
  "offlineGatherSpeed",
  "arrowYield",
  "craftXp",
  "bossGold",
  "sellValue",
  "masteryGain",
  "soulGain",
] as const;
/** The luck research, stored in player_luck_research rather than player_research. */
export const LUCK_RESEARCH_IDS = ["cardLuck", "gearLuck", "miningLuck", "skillLuck", "refineLuck"] as const;
export type LuckResearchId = typeof LUCK_RESEARCH_IDS[number];
/**
 * Research stored as one player_research_rank row per node (spacetimedb/src/research-rank.ts), not a column.
 * A new node goes here: no table gains a column, so its release needs no client break.
 */
export const RANK_TABLE_RESEARCH_IDS = [
  "resourceRespawn",
  "fishingSpeed",
  "foodDuration",
  "fishingYield",
  "cookingSpeed",
  "fishingTreasure",
  "cookingYield",
  "fishingXp",
  "cookingXp",
  "miningSpeed",
  "woodcuttingSpeed",
  "oreYield",
  "logYield",
  "gatherXp",
  "offlineGatherSpeed",
  "arrowYield",
  "craftXp",
  "bossGold",
  "sellValue",
  "masteryGain",
  "soulGain",
] as const;
export type RankTableResearchId = typeof RANK_TABLE_RESEARCH_IDS[number];
export type RankTableRanks = Record<RankTableResearchId, number>;
export const RESEARCH_IDS = [...POWER_RESEARCH_IDS, ...UTILITY_RESEARCH_IDS] as const;
export type ResearchId = typeof RESEARCH_IDS[number];
export type ResearchRanks = Record<ResearchId, number>;
export type ResearchTree = "power" | "utility";

export type ResearchDefinition = {
  id: ResearchId;
  title: string;
  icon: string;
  ranksPerBand: number;
  maxRank: number;
  effect: string;
  valuePerRank: number;
  unit?: "%" | "s" | "min" | "speed" | "range" | "x" | "slot";
  durationStartMs: number;
  /** Ranks required from connected technologies inside the same rank band. */
  prerequisites?: Partial<Record<ResearchId, number>>;
  /** One rank in any listed technology unlocks this node. */
  prerequisiteAny?: ResearchId[];
  /** Any one listed technology at its stored rank unlocks this node. */
  prerequisiteAnyOf?: Partial<Record<ResearchId, number>>;
  /** The value comes off (a shorter time), shown with a minus. */
  lowers?: boolean;
  /** Stored ranks that open every band past the first, for a node the tree shows again further down. */
  laterBandPrerequisites?: Partial<Record<ResearchId, number>>;
};

function repeatedDefinition(definition: Omit<ResearchDefinition, "maxRank">): ResearchDefinition {
  return { ...definition, maxRank: definition.ranksPerBand * RESEARCH_RANK_BAND_COUNT };
}

export const RESEARCH_DEFINITIONS: Record<ResearchId, ResearchDefinition> = {
  foraging: repeatedDefinition({
    id: "foraging", title: "FORAGING", icon: "✦", ranksPerBand: 5, effect: "STAT GAIN", valuePerRank: 1, durationStartMs: 15_000,
  }),
  warcraft: repeatedDefinition({
    id: "warcraft", title: "WARCRAFT", icon: "⚔", ranksPerBand: 5, effect: "TOTAL DAMAGE", valuePerRank: 2, durationStartMs: 30_000,
    prerequisites: { foraging: 1 },
  }),
  moveSpeed: repeatedDefinition({
    id: "moveSpeed", title: "MOVE SPEED", icon: "➜", ranksPerBand: 5, effect: "MOVE SPEED", valuePerRank: 2, durationStartMs: 30_000,
    prerequisites: { foraging: 1 },
  }),
  vitality: repeatedDefinition({
    id: "vitality", title: "VITALITY", icon: "♥", ranksPerBand: 5, effect: "MAX HEALTH", valuePerRank: 2, durationStartMs: 45_000,
    prerequisites: { warcraft: 1, moveSpeed: 1 },
  }),
  precision: repeatedDefinition({
    id: "precision", title: "PRECISION", icon: "◈", ranksPerBand: 5, effect: "ARMOR", valuePerRank: 2, durationStartMs: 45_000,
    prerequisites: { vitality: 1 },
  }),
  regeneration: repeatedDefinition({
    id: "regeneration", title: "REGENERATION", icon: "✚", ranksPerBand: 5, effect: "REGEN", valuePerRank: 2, durationStartMs: 60_000,
    prerequisites: { vitality: 1 },
  }),
  prosperity: repeatedDefinition({
    id: "prosperity", title: "PROSPERITY", icon: "✧", ranksPerBand: 5, effect: "STAT GAIN", valuePerRank: 2, durationStartMs: 60_000,
    prerequisites: { precision: 1, regeneration: 1 },
  }),
  criticalChance: repeatedDefinition({
    id: "criticalChance", title: "CRITICAL CHANCE", icon: "✦", ranksPerBand: 5, effect: "CRITICAL CHANCE", valuePerRank: 1, durationStartMs: 120_000,
    prerequisites: { prosperity: 1 },
  }),
  criticalDamage: repeatedDefinition({
    id: "criticalDamage", title: "CRITICAL DAMAGE", icon: "✹", ranksPerBand: 5, effect: "CRITICAL DAMAGE", valuePerRank: 5, durationStartMs: 120_000,
    prerequisites: { prosperity: 1 },
  }),
  researchSpeed: { id: "researchSpeed", title: "RESEARCH SPEED", icon: "⏱", ranksPerBand: 5, maxRank: 5,
    effect: "RESEARCH SPEED", valuePerRank: 1, unit: "%", durationStartMs: 45_000 },
  slotUpgradeSpeed: { id: "slotUpgradeSpeed", title: "SLOT SPEED", icon: "⚒", ranksPerBand: 5, maxRank: 5,
    effect: "SLOT UPGRADE SPEED", valuePerRank: 1, unit: "%", durationStartMs: 45_000, prerequisites: { researchSpeed: 1 } },
  // Ranks 6-10 are a second node further down the utility tree, behind Attack Range.
  enemyRespawn: { id: "enemyRespawn", title: "ENEMY RESPAWN", icon: "↻", ranksPerBand: 5, maxRank: 10,
    effect: "ENEMY RESPAWN", valuePerRank: .5, unit: "s", durationStartMs: 60_000, prerequisites: { researchSpeed: 1 },
    laterBandPrerequisites: { utilityAttackRange: 1 } },
  bossRespawn: { id: "bossRespawn", title: "BOSS RESPAWN", icon: "♛", ranksPerBand: 5, maxRank: 5,
    effect: "BOSS RESPAWN", valuePerRank: 1, unit: "s", durationStartMs: 60_000, prerequisiteAny: ["slotUpgradeSpeed", "enemyRespawn"] },
  offlineWindow: { id: "offlineWindow", title: "OFFLINE TIME", icon: "☾", ranksPerBand: 3, maxRank: 3,
    effect: "OFFLINE REWARD TIME", valuePerRank: 80, unit: "min", durationStartMs: 90_000, prerequisites: { bossRespawn: 1 } },
  utilityMoveSpeed: { id: "utilityMoveSpeed", title: "SWIFTNESS", icon: "➜", ranksPerBand: 5, maxRank: 5,
    effect: "MOVE SPEED", valuePerRank: 3, unit: "speed", durationStartMs: 60_000, prerequisites: { bossRespawn: 1 } },
  utilityAttackRange: { id: "utilityAttackRange", title: "ATTACK RANGE", icon: "◎", ranksPerBand: 5, maxRank: 5,
    effect: "ATTACK RANGE", valuePerRank: 10, unit: "range", durationStartMs: 120_000,
    prerequisiteAny: ["offlineWindow", "utilityMoveSpeed"] },
  // Near the end of the utility tree: each rank raises the critical damage cap 1× (shared/critical-damage.ts).
  critCap: { id: "critCap", title: "CRIT CAP", icon: "✸", ranksPerBand: 5, maxRank: 5,
    effect: "CRITICAL DAMAGE CAP", valuePerRank: 1, unit: "x", durationStartMs: 180_000, prerequisites: { utilityAttackRange: 1 } },
  // Below Enemy Respawn's second band and Crit Cap: each rank adds a bag slot on top of the ones bought with Gems (shared/gems.ts).
  inventorySlots: { id: "inventorySlots", title: "BAG SLOTS", icon: "▣", ranksPerBand: 5, maxRank: 5,
    effect: "BAG SLOTS", valuePerRank: 1, unit: "slot", durationStartMs: 180_000, prerequisiteAnyOf: { enemyRespawn: 6, critCap: 1 } },
  // Luck (shared/luck-research.ts). Ranks 6-10 of Card Luck are a second node, behind Mining Luck.
  cardLuck: { id: "cardLuck", title: "CARD LUCK", icon: "♣", ranksPerBand: 5, maxRank: 10,
    effect: "CARD DROP RATE", valuePerRank: 5, unit: "%", durationStartMs: 200_000, prerequisites: { inventorySlots: 1 },
    laterBandPrerequisites: { miningLuck: 1 } },
  gearLuck: { id: "gearLuck", title: "GOLD LUCK", icon: "⛨", ranksPerBand: 5, maxRank: 5,
    effect: "GOLD DROP CHANCE", valuePerRank: 5, unit: "%", durationStartMs: 200_000, prerequisites: { inventorySlots: 1 } },
  miningLuck: { id: "miningLuck", title: "MINING LUCK", icon: "⛏", ranksPerBand: 5, maxRank: 5,
    effect: "SECOND STARSHARD CHANCE", valuePerRank: 10, unit: "%", durationStartMs: 220_000, prerequisiteAny: ["cardLuck", "gearLuck"] },
  skillLuck: { id: "skillLuck", title: "SKILL LUCK", icon: "✪", ranksPerBand: 5, maxRank: 5,
    effect: "WEAPON SKILL CHANCE", valuePerRank: 5, unit: "%", durationStartMs: 240_000, prerequisites: { miningLuck: 1 } },
  refineLuck: { id: "refineLuck", title: "REFINE LUCK", icon: "⚜", ranksPerBand: 5, maxRank: 5,
    effect: "REFINE CHANCE", valuePerRank: 2, unit: "%", durationStartMs: 300_000, prerequisiteAnyOf: { cardLuck: 6, skillLuck: 1 } },
  // Beside Mining Luck: rocks and trees grow back sooner (shared/gather-respawn.ts).
  resourceRespawn: { id: "resourceRespawn", title: "RESOURCE RESPAWN", icon: "↺", ranksPerBand: 5, maxRank: 5,
    effect: "ROCK AND TREE RESPAWN", valuePerRank: 5, unit: "%", lowers: true, durationStartMs: 220_000,
    prerequisiteAny: ["cardLuck", "gearLuck"] },
  // Below Refine Luck: 20 lifeskills, crafting, economy, mastery, and soul utility nodes.
  fishingSpeed: { id: "fishingSpeed", title: "QUICK CAST", icon: "⚓", ranksPerBand: 5, maxRank: 5,
    effect: "FISH BITE WAIT", valuePerRank: 5, unit: "%", lowers: true, durationStartMs: 240_000,
    prerequisites: { refineLuck: 1 } },
  foodDuration: { id: "foodDuration", title: "HEARTY MEALS", icon: "♨", ranksPerBand: 5, maxRank: 5,
    effect: "FOOD BUFF DURATION", valuePerRank: 10, unit: "%", durationStartMs: 240_000,
    prerequisites: { refineLuck: 1 } },
  fishingYield: { id: "fishingYield", title: "FULL NETS", icon: "≈", ranksPerBand: 5, maxRank: 5,
    effect: "EXTRA FISH CHANCE", valuePerRank: 4, unit: "%", durationStartMs: 250_000,
    prerequisites: { fishingSpeed: 1 } },
  cookingSpeed: { id: "cookingSpeed", title: "HOT COALS", icon: "☀", ranksPerBand: 5, maxRank: 5,
    effect: "COOKING TIME", valuePerRank: 5, unit: "%", lowers: true, durationStartMs: 250_000,
    prerequisites: { foodDuration: 1 } },
  fishingTreasure: { id: "fishingTreasure", title: "SUNKEN TREASURE", icon: "❖", ranksPerBand: 5, maxRank: 5,
    effect: "FISHING TREASURE RATE", valuePerRank: 10, unit: "%", durationStartMs: 260_000,
    prerequisites: { fishingYield: 1 } },
  cookingYield: { id: "cookingYield", title: "MASTER CHEF", icon: "✦", ranksPerBand: 5, maxRank: 5,
    effect: "BONUS COOKED PORTION", valuePerRank: 4, unit: "%", durationStartMs: 260_000,
    prerequisites: { cookingSpeed: 1 } },
  fishingXp: { id: "fishingXp", title: "ANGLER'S LORE", icon: "⚓", ranksPerBand: 5, maxRank: 5,
    effect: "FISHING XP", valuePerRank: 10, unit: "%", durationStartMs: 270_000,
    prerequisites: { fishingTreasure: 1 } },
  cookingXp: { id: "cookingXp", title: "CULINARY STUDY", icon: "★", ranksPerBand: 5, maxRank: 5,
    effect: "COOKING XP", valuePerRank: 10, unit: "%", durationStartMs: 270_000,
    prerequisites: { cookingYield: 1 } },
  miningSpeed: { id: "miningSpeed", title: "HEAVY PICK", icon: "⛏", ranksPerBand: 5, maxRank: 5,
    effect: "MINING SPEED", valuePerRank: 4, unit: "%", durationStartMs: 280_000,
    prerequisiteAny: ["fishingXp", "cookingXp"] },
  woodcuttingSpeed: { id: "woodcuttingSpeed", title: "KEEN AXE", icon: "▲", ranksPerBand: 5, maxRank: 5,
    effect: "WOODCUTTING SPEED", valuePerRank: 4, unit: "%", durationStartMs: 280_000,
    prerequisiteAny: ["fishingXp", "cookingXp"] },
  oreYield: { id: "oreYield", title: "RICH VEINS", icon: "◆", ranksPerBand: 5, maxRank: 5,
    effect: "EXTRA ORE CHANCE", valuePerRank: 4, unit: "%", durationStartMs: 290_000,
    prerequisites: { miningSpeed: 1 } },
  logYield: { id: "logYield", title: "TIMBER HAUL", icon: "♣", ranksPerBand: 5, maxRank: 5,
    effect: "EXTRA LOG CHANCE", valuePerRank: 4, unit: "%", durationStartMs: 290_000,
    prerequisites: { woodcuttingSpeed: 1 } },
  gatherXp: { id: "gatherXp", title: "FIELD STUDY", icon: "✦", ranksPerBand: 5, maxRank: 5,
    effect: "MINING & CHOPPING XP", valuePerRank: 8, unit: "%", durationStartMs: 300_000,
    prerequisiteAny: ["oreYield", "logYield"] },
  offlineGatherSpeed: { id: "offlineGatherSpeed", title: "NIGHT SHIFT", icon: "☾", ranksPerBand: 5, maxRank: 5,
    effect: "OFFLINE GATHER SPEED", valuePerRank: 6, unit: "%", durationStartMs: 300_000,
    prerequisiteAny: ["oreYield", "logYield"] },
  arrowYield: { id: "arrowYield", title: "FLETCHER'S QUIVER", icon: "➜", ranksPerBand: 5, maxRank: 5,
    effect: "EXTRA ARROWS CRAFTED", valuePerRank: 10, unit: "%", durationStartMs: 310_000,
    prerequisiteAny: ["gatherXp", "offlineGatherSpeed"] },
  craftXp: { id: "craftXp", title: "CRAFTING STUDY", icon: "⚒", ranksPerBand: 5, maxRank: 5,
    effect: "CRAFTING XP", valuePerRank: 10, unit: "%", durationStartMs: 310_000,
    prerequisiteAny: ["gatherXp", "offlineGatherSpeed"] },
  bossGold: { id: "bossGold", title: "BOSS BOUNTY", icon: "♛", ranksPerBand: 5, maxRank: 5,
    effect: "BOSS GOLD", valuePerRank: 10, unit: "%", durationStartMs: 320_000,
    prerequisiteAny: ["arrowYield", "craftXp"] },
  sellValue: { id: "sellValue", title: "MERCHANT'S EYE", icon: "◈", ranksPerBand: 5, maxRank: 5,
    effect: "NPC SELL GOLD", valuePerRank: 5, unit: "%", durationStartMs: 320_000,
    prerequisiteAny: ["arrowYield", "craftXp"] },
  masteryGain: { id: "masteryGain", title: "WEAPON MASTERY", icon: "✧", ranksPerBand: 5, maxRank: 5,
    effect: "WEAPON MASTERY XP", valuePerRank: 10, unit: "%", durationStartMs: 340_000,
    prerequisiteAny: ["bossGold", "sellValue"] },
  soulGain: { id: "soulGain", title: "SOUL FOCUS", icon: "✸", ranksPerBand: 5, maxRank: 5,
    effect: "SOUL XP", valuePerRank: 10, unit: "%", durationStartMs: 340_000,
    prerequisiteAny: ["bossGold", "sellValue"] },
};

export function emptyRankTableRanks(): RankTableRanks {
  return Object.fromEntries(RANK_TABLE_RESEARCH_IDS.map(id => [id, 0])) as RankTableRanks;
}

export const isRankTableResearchId = (id: string): id is RankTableResearchId =>
  (RANK_TABLE_RESEARCH_IDS as readonly string[]).includes(id);

/** A player's player_research_rank rows as ranks, every other node at zero. */
export function rankTableRanksOf(rows: Iterable<{ researchId: string; rank: unknown }>): RankTableRanks {
  const ranks = emptyRankTableRanks();
  for (const row of rows) if (isRankTableResearchId(row.researchId)) ranks[row.researchId] = normalizedResearchRank(row.rank);
  return ranks;
}

export function researchTreeFor(researchId: ResearchId): ResearchTree {
  return (UTILITY_RESEARCH_IDS as readonly string[]).includes(researchId) ? "utility" : "power";
}

export function utilityMovementSpeedBonus(moveSpeedRank: number) {
  return Math.min(5, normalizedResearchRank(moveSpeedRank)) * 3;
}

export function createEmptyResearchRanks(): ResearchRanks {
  return Object.fromEntries(RESEARCH_IDS.map((id) => [id, 0])) as ResearchRanks;
}

function normalizedResearchRank(rank: unknown) {
  return Number.isFinite(rank) ? Math.max(0, Math.floor(Number(rank))) : 0;
}

/** Foraging adds 1% and Prosperity adds 2% to every permanent stat reward. */
export function researchStatRewardMultiplier(
  ranks: Pick<ResearchRanks, "foraging" | "prosperity"> | null | undefined,
) {
  return 1 + normalizedResearchRank(ranks?.foraging) * .01 + normalizedResearchRank(ranks?.prosperity) * .02;
}

const LEGACY_COMPLETE_RANKS: Partial<Record<ResearchId, number>> = {
  warcraft: 5,
  moveSpeed: 5,
  foraging: 5,
  vitality: 5,
  precision: 5,
  prosperity: 5,
  criticalChance: 5,
  criticalDamage: 4,
};

/** Preserves completion for players who maxed the tree before Regen existed. */
export function shouldBackfillLegacyRegeneration(ranks: ResearchRanks) {
  if (ranks.regeneration >= RESEARCH_DEFINITIONS.regeneration.ranksPerBand) return false;
  return Object.entries(LEGACY_COMPLETE_RANKS)
    .every(([id, requiredRank]) => ranks[id as ResearchId] >= Number(requiredRank));
}

export function researchRankBandStart(researchId: ResearchId, rankBandIndex: number) {
  return RESEARCH_DEFINITIONS[researchId].ranksPerBand * rankBandIndex;
}

export function researchRankBandEnd(researchId: ResearchId, rankBandIndex: number) {
  return researchRankBandStart(researchId, rankBandIndex + 1);
}

export function researchRankBandIndex(researchId: ResearchId, completedRanks: number) {
  const definition = RESEARCH_DEFINITIONS[researchId];
  return Math.min(RESEARCH_RANK_BAND_COUNT - 1, Math.floor(Math.max(0, completedRanks) / definition.ranksPerBand));
}

/** Resolves same-band requirements into cumulative stored-rank thresholds. */
export function researchPrerequisitesForNextRank(researchId: ResearchId, completedRanks: number) {
  const rankBandIndex = researchRankBandIndex(researchId, completedRanks);
  const later = RESEARCH_DEFINITIONS[researchId].laterBandPrerequisites;
  if (later && rankBandIndex > 0) return { ...later };
  const requirements: Partial<Record<ResearchId, number>> = {};
  for (const [requiredId, requiredRank] of Object.entries(RESEARCH_DEFINITIONS[researchId].prerequisites ?? {})) {
    const id = requiredId as ResearchId;
    requirements[id] = researchRankBandStart(id, rankBandIndex) + Number(requiredRank);
  }
  if (researchId === "foraging" && rankBandIndex > 0) {
    for (const id of POWER_RESEARCH_IDS) requirements[id] = researchRankBandEnd(id, rankBandIndex - 1);
  }
  return requirements;
}

export function researchIsAvailable(researchId: ResearchId, ranks: ResearchRanks) {
  const definition = RESEARCH_DEFINITIONS[researchId];
  if (ranks[researchId] >= definition.maxRank) return false;
  if (!Object.entries(researchPrerequisitesForNextRank(researchId, ranks[researchId]))
    .every(([id, rank]) => ranks[id as ResearchId] >= Number(rank))) return false;
  if (definition.prerequisiteAny?.length && !definition.prerequisiteAny.some(id => ranks[id] >= 1)) return false;
  const anyOf = Object.entries(definition.prerequisiteAnyOf ?? {});
  return !anyOf.length || anyOf.some(([id, rank]) => ranks[id as ResearchId] >= Number(rank));
}

export const RESEARCH_DURATION_CAP_MS = 72 * 60 * 60 * 1_000;

/** Every research grows 40% per rank; deeper nodes start at longer server timers. */
export function researchDurationMs(researchId: ResearchId, completedRanks: number, researchSpeedRank = 0, extraSpeedBonus = 0) {
  const base = Math.min(
    RESEARCH_DURATION_CAP_MS,
    Math.round(RESEARCH_DEFINITIONS[researchId].durationStartMs * 1.4 ** Math.max(0, completedRanks)),
  );
  const speed = Math.min(5, normalizedResearchRank(researchSpeedRank)) * .01 + Math.max(0, Number.isFinite(extraSpeedBonus) ? extraSpeedBonus : 0);
  return Math.max(1_000, Math.round(base / (1 + speed)));
}

export function isResearchId(value: string): value is ResearchId {
  return (RESEARCH_IDS as readonly string[]).includes(value);
}
