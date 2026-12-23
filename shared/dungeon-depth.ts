import { endlessStageNumber } from "./campaign-registry";
import { questDay } from "./weekly-quests";

/** What the cave pays: Starshards for the King. */
const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

/** The furthest Endless map open to a player, by its number (0 before Endless): `openEndless` counts them. */
export const endlessDepth = (openEndless: number) => whole(openEndless) < 1 ? 0 : endlessStageNumber(whole(openEndless));

/** The boss's Starshards for a rank never beaten before, and for beating the best one again. */
export const DUNGEON_STARSHARDS = Object.freeze({ clear: 2, newRank: 5 });
/** Repeats that still pay Starshards, each UTC day. */
export const STARSHARD_REPEATS = 5;
export type DungeonRepeats = { repeatDay: number; repeats: number };

export const dungeonDay = (nowMs: number) => questDay(BigInt(Math.floor(nowMs)) * 1000n);
export const dungeonDayEndsAtMs = (nowMs: number) => (dungeonDay(nowMs) + 1) * 86_400_000;
/** How many repeats still pay today; a count from another day is over. */
export function repeatsLeft(record: DungeonRepeats | null | undefined, nowMs: number) {
  const used = record && record.repeatDay === dungeonDay(nowMs) ? whole(record.repeats) : 0;
  return Math.max(0, STARSHARD_REPEATS - used);
}

/** What beating the King at `rank` pays someone whose best was `best`. Repeats pay once Endless is open. */
export function kingWinPays(rank: number, best: number, endless: boolean, left: number) {
  const newRank = rank === whole(best) + 1, repeat = !newRank && endless && rank > 0 && rank === whole(best);
  return { newRank, repeat, starshards: newRank ? DUNGEON_STARSHARDS.newRank : repeat && left > 0 ? DUNGEON_STARSHARDS.clear : 0 };
}
