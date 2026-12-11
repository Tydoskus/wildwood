import { CAMPAIGN_MAPS } from "./campaign-registry";
import { campaignMapUnlocked, type CampaignAccess } from "./equipment-access";
import { enemyDefeatDefinition } from "./enemy-defeats";
import { ENEMY_TYPES, type RewardType } from "./enemy-definitions";

/**
 * Weekly quests: fifteen a week, each "on one campaign map, kill 50 to 100
 * enemies that give one stat", three on the board at a time. Finishing
 * one brings the next, so a player can clear all fifteen in a day or spread
 * them over the week. Every completed quest is a point for the player's guild
 * that week, and next week the whole guild's stat rewards grow by 0.1% for
 * each point (a full 20-member week, 300 points, is +30%). Weeks begin on
 * Monday at 00:00 UTC.
 */
export const WEEKLY_QUEST_COUNT = 15;
/** Quests on the board at once; kills count toward these only. */
export const QUEST_ACTIVE_COUNT = 3;
export const WEEKLY_QUEST_MIN_KILLS = 50;
export const WEEKLY_QUEST_MAX_KILLS = 100;
export const GUILD_QUEST_BONUS_PER_POINT = .001;
/**
 * Without a guild, each quest a player finishes is +1% stat gains next week:
 * fifteen quests, +15%, half of what a full guild's week can earn.
 */
export const SOLO_QUEST_BONUS_PER_QUEST = .01;

export type WeeklyQuest = {
  mapId: string; target: number; progress: number;
  /** The stat: any enemy on the map that gives it counts. Quests drawn before stats name one `enemy` instead. */
  stat?: RewardType;
  enemy?: string;
  /** On a leader's board: the member this quest was collected from. */
  from?: string;
  /** On a member's board: the leader who collected it. It does not count here. */
  takenBy?: string;
};

/**
 * Once their own fifteen are done, a member may hold this many quests from the
 * guild's pool at a time, and collect more as they finish them, until the pool
 * is used up. A small guild can reach the whole week's points.
 */
export const GUILD_QUEST_COLLECT_LIMIT = 15;
/**
 * The most a guild earns in a week, whatever its size: a full guild's fifteen
 * each (GUILD_MEMBER_LIMIT 20 x 15 = 300, +30%). A smaller guild reaches it by
 * collecting from the pool, fifteen at a time, once members' own are done.
 */
export const GUILD_WEEK_QUEST_CAP = 20 * WEEKLY_QUEST_COUNT;

/** Effective kill requirement for a quest after Quick Quests perk reduction (0 to 0.5). */
export function effectiveQuestTarget(baseTarget: number, reduction = 0): number {
  const safeTarget = Math.max(1, Math.floor(Number.isFinite(baseTarget) ? baseTarget : 1));
  const clamped = Math.max(0, Math.min(0.5, Number.isFinite(reduction) ? reduction : 0));
  return Math.max(1, Math.ceil(safeTarget * (1 - clamped)));
}

/** A quest of the player's own draw, not one they collected; a collected-away one still counts as theirs. */
export const ownQuest = (quest: WeeklyQuest) => !quest.from;
export const questDone = (quest: WeeklyQuest) => quest.progress >= quest.target;
/** Unfinished and still the player's to finish. */
export const questOpen = (quest: WeeklyQuest) => !questDone(quest) && !quest.takenBy;

const DAY_MICROS = 86_400_000_000n;
export function questDay(micros: bigint) { return Number(micros / DAY_MICROS); }
/** Day 0 (1970-01-01) was a Thursday, so weeks counted from Monday are offset by three days. */
export function questWeek(day: number) { return Math.floor((day + 3) / 7); }
/** When the quest week holding this day ends (Monday 00:00 UTC), in milliseconds since the epoch. */
export function questWeekEndsAtMs(day: number) { return ((questWeek(day) + 1) * 7 - 3) * 86_400_000; }

/** Next week's stat reward multiplier for a guildless player who finished this many quests this week. */
export function soloQuestBonus(lastWeekQuests: number) {
  return 1 + Math.min(WEEKLY_QUEST_COUNT, Math.max(0, Number.isFinite(lastWeekQuests) ? Math.floor(lastWeekQuests) : 0)) * SOLO_QUEST_BONUS_PER_QUEST;
}

/** Next week's stat reward multiplier for a guild that earned these points this week. */
export function guildQuestBonus(lastWeekPoints: number) {
  return 1 + Math.max(0, Number.isFinite(lastWeekPoints) ? Math.floor(lastWeekPoints) : 0) * GUILD_QUEST_BONUS_PER_POINT;
}

const REWARD_TYPES: readonly string[] = ["damage", "health", "speed", "armor", "regen", "crit"];
/** The stat a campaign enemy gives, or null. */
export const questKillStat = (enemy: string): RewardType | null =>
  (ENEMY_TYPES as Record<string, { reward: { type: RewardType } }>)[enemy]?.reward.type ?? null;
/** Whether a kill of this enemy on this map counts toward the quest. */
export const questCounts = (quest: WeeklyQuest, mapId: string, enemy: string) =>
  quest.mapId === mapId && (quest.stat ? questKillStat(enemy) === quest.stat : quest.enemy === enemy);
/** A quest's own key: its stat, or the enemy an older quest names. */
export const questTarget = (quest: WeeklyQuest) => quest.stat ?? quest.enemy ?? "";

type UnlockSource = Record<string, unknown>;
/** Every stat the regular (non-elite) enemies give on each campaign map this player can reach. */
export function weeklyQuestCandidates(progress: UnlockSource) {
  const candidates: { mapId: string; stat: RewardType }[] = [];
  for (const [index, map] of CAMPAIGN_MAPS.entries()) {
    if (!campaignMapUnlocked(index, progress as CampaignAccess)) continue;
    const stats = new Set<RewardType>();
    for (const enemy of Object.keys(ENEMY_TYPES)) {
      if ((ENEMY_TYPES as Record<string, { elite?: boolean }>)[enemy].elite) continue;
      const stat = questKillStat(enemy);
      if (stat && enemyDefeatDefinition(map.id, enemy)) stats.add(stat);
    }
    for (const stat of stats) candidates.push({ mapId: map.id, stat });
  }
  return candidates;
}

/** FNV-1a then mulberry32: the same player on the same day always draws the same quests. */
function seededRandom(seed: string) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  let state = hash >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A player's fifteen quests for a week, from the maps they can reach. Every
 * map's stats come up once before any repeats, so a new player with one map
 * open still gets a full week.
 */
export function weeklyQuestsFor(identityHex: string, week: number, progress: UnlockSource): WeeklyQuest[] {
  const candidates = weeklyQuestCandidates(progress);
  let pool = [...candidates];
  const random = seededRandom(`${identityHex.replace(/^0x/i, "").toLowerCase()}:week:${week}`);
  const quests: WeeklyQuest[] = [];
  while (quests.length < WEEKLY_QUEST_COUNT && candidates.length) {
    if (!pool.length) pool = [...candidates];
    const [pick] = pool.splice(Math.floor(random() * pool.length), 1);
    const target = WEEKLY_QUEST_MIN_KILLS + Math.floor(random() * (WEEKLY_QUEST_MAX_KILLS - WEEKLY_QUEST_MIN_KILLS + 1));
    quests.push({ ...pick, target, progress: 0 });
  }
  return quests;
}

/**
 * The quests on the board: the first three still open, in list order. The
 * player's own come first and collected ones follow, since collecting waits
 * until a player's own fifteen are done.
 */
export function activeQuestIndices(quests: readonly WeeklyQuest[]) {
  const active: number[] = [];
  for (let index = 0; index < quests.length && active.length < QUEST_ACTIVE_COUNT; index++) if (questOpen(quests[index])) active.push(index);
  return active;
}

/** Reads a stored quest list, dropping anything malformed. */
export function parseWeeklyQuests(json: string): WeeklyQuest[] {
  try {
    const list = JSON.parse(json);
    if (!Array.isArray(list)) return [];
    return list.filter(quest => quest && typeof quest.mapId === "string"
      && (REWARD_TYPES.includes(quest.stat) || typeof quest.enemy === "string")
      && Number.isFinite(quest.target) && Number.isFinite(quest.progress))
      .map(quest => ({ mapId: quest.mapId, ...(REWARD_TYPES.includes(quest.stat) ? { stat: quest.stat } : { enemy: quest.enemy }),
        target: quest.target, progress: quest.progress,
        ...(typeof quest.from === "string" && quest.from ? { from: quest.from } : {}),
        ...(typeof quest.takenBy === "string" && quest.takenBy ? { takenBy: quest.takenBy } : {}) }));
  } catch { return []; }
}

/**
 * Applies a kill report to the quests. Each kill counts toward one quest: the
 * first open one it counts for fills before the next, so a player holding two
 * quests for the same stat kills for both. Returns the new list
 * and how many quests this report finished, each of which is a guild point.
 */
export function applyQuestKills(quests: WeeklyQuest[], mapId: string, kills: { enemy: string; count: number }[], reduction = 0) {
  let completed = 0;
  const left = new Map<string, number>();
  for (const kill of kills) left.set(kill.enemy, (left.get(kill.enemy) ?? 0) + Math.max(0, Math.floor(kill.count)));
  // Only the quests on the board move; the rest wait their turn.
  const active = new Set(activeQuestIndices(quests));
  const next = quests.map((quest, index) => {
    if (!active.has(index) || quest.mapId !== mapId) return quest;
    const effective = effectiveQuestTarget(quest.target, reduction);
    let need = Math.max(0, effective - quest.progress), count = 0;
    for (const [enemy, available] of left) {
      if (need <= 0) break;
      if (!available || !questCounts(quest, mapId, enemy)) continue;
      const take = Math.min(available, need);
      left.set(enemy, available - take);
      need -= take; count += take;
    }
    if (count <= 0 && quest.progress < effective) return quest;
    const progress = quest.progress + count;
    if (progress >= effective) {
      completed += 1;
      // Record completed quests at their base target so respeccing never re-opens an already-credited quest.
      return { ...quest, progress: Math.max(progress, quest.target) };
    }
    return { ...quest, progress };
  });
  return { quests: next, completed };
}

/** Completes any active quests whose existing kill count already meets a newly reduced target. */
export function settleQuestReduction(quests: WeeklyQuest[], reduction = 0) {
  if (!(reduction > 0)) return { quests, completed: 0 };
  let completed = 0;
  const active = new Set(activeQuestIndices(quests));
  const next = quests.map((quest, index) => {
    if (!active.has(index)) return quest;
    const effective = effectiveQuestTarget(quest.target, reduction);
    if (quest.progress < effective) return quest;
    completed += 1;
    return { ...quest, progress: Math.max(quest.progress, quest.target) };
  });
  return { quests: next, completed };
}
