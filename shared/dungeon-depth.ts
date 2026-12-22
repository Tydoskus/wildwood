import { endlessStageNumber } from "./campaign-registry";
import { MAX_PLAYER_STAT } from "./rules";
import { cleanSoulStats, type SoulStats } from "./soul-dimension";

/**
 * How deep the cave goes, and the relic it feeds. A depth is as strong as the Endless map of the same number.
 * Depths open with Endless; before that the cave is as strong as the player's furthest map and has no depth.
 */
const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

export type DungeonDepths = {
  /** The shallowest there is. */
  first: number;
  /** As strong as the furthest Endless map the player has open. */
  own: number;
  /** The next to clear for the relic: never one below their own strength. */
  next: number;
};

/** The depths open to a player: `openEndless` is the furthest Endless map they may enter (0 for none). */
export function dungeonDepths(openEndless: number, deepest: number): DungeonDepths | null {
  if (whole(openEndless) < 1) return null;
  const own = endlessStageNumber(whole(openEndless));
  return { first: endlessStageNumber(1), own, next: Math.max(own, whole(deepest) + 1) };
}
/** The depth a player enters: the one they picked when it is open, else the next. */
export const enteredDepth = (depths: DungeonDepths, picked: number) => {
  const depth = whole(picked);
  return depth >= depths.first && depth <= depths.next ? depth : depths.next;
};

/** The boss's Starshards at the player's own strength or deeper, and for a depth never cleared before. */
export const DUNGEON_STARSHARDS = Object.freeze({ clear: 2, newDepth: 5 });
export function dungeonClearPays(depth: number, own: number, deepest: number) {
  const strong = depth > 0 && depth >= own, newDepth = strong && depth > whole(deepest);
  return { newDepth, starshards: newDepth ? DUNGEON_STARSHARDS.newDepth : strong ? DUNGEON_STARSHARDS.clear : 0 };
}

/** Each relic level multiplies damage, health, armor and regen by this much more, as a Soul Level does. */
export const RELIC_PERCENT = 10;
export const relicMultiplier = (level: unknown) => Math.min(MAX_PLAYER_STAT, (1 + RELIC_PERCENT / 100) ** whole(level));

/** The soul stats in play with the relic's share on top, which `relic` keeps so it can be shown on its own. */
export function withRelic(soul: Partial<SoulStats> | null | undefined, level: unknown): SoulStats | null {
  const relic = relicMultiplier(level);
  if (relic <= 1) return soul ? soul as SoulStats : null;
  const clean = cleanSoulStats(soul), raise = (share: number) => (1 + share) * relic - 1;
  return { ...clean, damage: raise(clean.damage), maxHp: raise(clean.maxHp), armor: raise(clean.armor), regen: raise(clean.regen), relic };
}
