import { DUNGEON_ATTACKS, type DungeonAttack, type DungeonAttackKind } from "./dungeon";

/**
 * The Rootbound King's ranks. Each win brings him back a rank higher with one more trick, never with more health;
 * the highest rank beaten is the rank of the roots that fight for the player (KING_ROOTS).
 */
export const KING_TRICKS: readonly string[] = Object.freeze([
  "Roots and a Leap",
  "Faster Roots",
  "Roots Twice in a Row",
  "Roots That Chase You",
  "Roots Burst Where He Lands",
  "Shorter Rests",
  "Five Roots at Once",
  "A Longer Chase",
  "Two Bursts Where He Lands",
  "Everything, Faster",
]);
export const KING_MAX_RANK = KING_TRICKS.length;

const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));
export const kingRank = (value: unknown) => Math.max(1, Math.min(KING_MAX_RANK, whole(value)));
/** The King to fight next: one past the best beaten, or the last once he is mastered. */
export const nextKingRank = (best: unknown) => kingRank(whole(best) + 1);
/** The rank a player meets: the one they picked when it is open, else the next. */
export const enteredKingRank = (best: unknown, picked: unknown) => {
  const rank = whole(picked), next = nextKingRank(best);
  return rank >= 1 && rank <= next ? rank : next;
};

/** Share of a player's health one of his plain hits takes, past what armor stops. */
export const kingBite = (rank: number) => .12 + .02 * kingRank(rank);
/** At the last rank he fights from the start as he does below half his health. */
export const kingEnraged = (foe: { hp: number; maxHp: number }, rank: number) => rank >= KING_MAX_RANK || foe.hp <= foe.maxHp / 2;

const KING_ATTACKS: ReadonlySet<DungeonAttackKind> = new Set(["roots", "crush", "chase", "star", "starTurned"]);
const pace = (rank: number) => rank >= 10 ? .78 : rank >= 2 ? .88 : 1;
const restFactor = (rank: number) => rank >= 6 ? .7 : 1;

/** An attack as it plays at this rank; the pack's are the same at every one. */
export function attackAt(kind: DungeonAttackKind, rank: number): DungeonAttack {
  const attack = DUNGEON_ATTACKS[kind];
  if (rank <= 1 || !KING_ATTACKS.has(kind)) return attack;
  return { ...attack, windup: attack.windup * pace(rank), rest: attack.rest * restFactor(rank) };
}

/** His attacks in order, over and over. */
export function kingPattern(rank: number, enraged: boolean): readonly DungeonAttackKind[] {
  const roots: DungeonAttackKind[] = rank >= 3 ? ["roots", "roots"] : ["roots"];
  const leap: DungeonAttackKind[] = ["crush", ...(rank >= 9 ? ["star", "starTurned"] as const : rank >= 5 ? ["star"] as const : [])];
  const chase = Array<DungeonAttackKind>(rank >= 8 ? 5 : rank >= 4 ? 3 : 0).fill("chase");
  return [...roots, ...leap, ...(enraged ? leap : []), ...chase];
}
export const kingAttack = (count: number, rank: number, enraged: boolean) => {
  const pattern = kingPattern(rank, enraged);
  return pattern[count % pattern.length];
};

/** Seconds between two attacks that belong together; null when he rests between them. */
export function kingLink(attack: DungeonAttackKind, next: DungeonAttackKind): number | null {
  if (attack === "chase" && next === "chase") return .05;
  if (attack === "crush" && (next === "star" || next === "crush")) return next === "star" ? .15 : .25;
  if (attack === "star" && next === "starTurned") return .2;
  if (attack === "starTurned" && next === "crush" || attack === "star" && next === "crush") return .4;
  return attack === "roots" && next === "roots" ? .3 : null;
}

/** The King's roots as the player's own: they strike by themselves wherever the player fights. */
export const KING_ROOTS = Object.freeze({
  /** Seconds between strikes, and the warning before one lands. */
  every: 4, warning: .4,
  radius: 120, targets: 8,
  /** Each rank's hit on every enemy struck, in seconds of the player's own damage. */
  secondsPerRank: .2,
});
const rootsRank = (rank: unknown) => Math.min(KING_MAX_RANK, whole(rank));
/** A strike's hit on one enemy, from the player's damage a second. */
export const kingRootsHit = (rank: unknown, dps: number) => rootsRank(rank) * KING_ROOTS.secondsPerRank * dps;
/** What the roots add on one enemy, as a share of the player's damage. */
export const kingRootsShare = (rank: unknown) => rootsRank(rank) * KING_ROOTS.secondsPerRank / KING_ROOTS.every;
/**
 * The most the roots add to a kill bound's reach: every strike on all the enemies it can hit. The second part is for
 * enemies one strike kills, however slowly the weapon swings.
 */
export const kingRootsReach = (rank: unknown, attackInterval: number, projectiles: number) => rootsRank(rank) === 0 ? 0
  : KING_ROOTS.targets * (kingRootsShare(rank) + attackInterval / Math.max(1, projectiles) / KING_ROOTS.every);
