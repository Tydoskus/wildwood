import { dragonDanger, dragonMarks } from "./dragon-field";
import type { FightStrength } from "./dungeon-stats";

/** UTC hours are also unique round ids. Only the server decides which round accepts actions. */
export const WORLD_BOSS = {
  name: "Christmas Dragon",
  periodMs: 3_600_000,
  duration: 600,
  notice: 300,
  hp: 36_000,
  beat: 6,
  fullCredit: 20,
  gold: 24,
  starshards: 2,
  gems: 2,
  gearChance: 1 / 5,
  refinedChance: 0.1,
  refinedStars: 10,
  revive: 5,
  presence: 7,
} as const;

export type Raider = {
  hp: number;
  power: number;
  guard: number;
  recoverAt: number;
  damage: number;
  seconds: number;
  dodges: number;
};

export function worldBossClock(nowMs: number) {
  const round = Math.floor(nowMs / WORLD_BOSS.periodMs);
  const start = round * WORLD_BOSS.periodMs;
  const elapsed = (nowMs - start) / 1000;
  return { round, start, elapsed, open: elapsed < WORLD_BOSS.duration, next: start + WORLD_BOSS.periodMs };
}

/**
 * Successive doublings still matter even deep into Endless. Apply the curve to
 * the whole build once, so splitting a hit or speeding up reports gives no bonus.
 */
export function raidStrength(stats: FightStrength) {
  const positive = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
  const dps = positive(stats.dps),
    boss = positive(stats.bossDamage);
  const scaled = (dps * boss) / 10;
  // Keep the logarithm finite when two individually valid Endless values overflow a product.
  const offence = Math.log2(
    1 + (Number.isFinite(scaled) ? Math.log2(1 + scaled) : Math.log2(dps) + Math.log2(boss) - Math.log2(10)),
  );
  const survival = positive(stats.maxHp) / 30 + positive(stats.regen) / 5 + positive(stats.armor) / 30;
  const defence = Math.log2(1 + Math.log2(1 + survival));
  // Characters fighting through reflection still contribute from their defensive investment.
  return {
    power: 100 + 20 * (stats.dps > 0 ? offence : defence) + 5 * defence,
    guard: 1 + 0.05 * defence,
  };
}

export function newRaider(stats: FightStrength): Raider {
  return { ...raidStrength(stats), hp: 100, recoverAt: 0, damage: 0, seconds: 0, dodges: 0 };
}

// Preserve the existing one-byte reducer argument for clients already connected.
export const RAID_ACTION = { present: 0, strike: 1, leave: 5 } as const;

export function dragonAttack(round: number, beat: number) {
  const marks = dragonMarks(round, beat);
  return { marks, rain: marks[0].kind === "pool", impact: beat * WORLD_BOSS.beat };
}

export type FieldFighter = { raider: Raider; x: number; y: number; attacking: boolean };

/** Every currency uses the same time share, rounded down to whole items. */
export function raidRewards(fighter: Pick<Raider, "seconds">) {
  const share = Math.max(0, Math.min(1, fighter.seconds / WORLD_BOSS.fullCredit));
  return {
    gold: Math.floor(WORLD_BOSS.gold * share),
    starshards: Math.floor(WORLD_BOSS.starshards * share),
    gems: Math.floor(WORLD_BOSS.gems * share),
  };
}

export function raidRewardText(rewards: ReturnType<typeof raidRewards>) {
  const { gold, starshards, gems } = rewards;
  return [
    gold + " Gold",
    starshards && starshards + (starshards === 1 ? " Starshard" : " Starshards"),
    gems && gems + (gems === 1 ? " Gem" : " Gems"),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** One draw over the full contributor list, before sorting or truncating the standings. */
export function rollRaidGear<T>(contributors: readonly T[], random: () => number) {
  if (!contributors.length || random() >= WORLD_BOSS.gearChance) return null;
  const winner = contributors[Math.floor(random() * contributors.length)];
  const refine = random() < WORLD_BOSS.refinedChance ? WORLD_BOSS.refinedStars : 0;
  return { winner, refine };
}

/** Every additional fighter speeds up the kill. Never raise HP on a late join. */
export function advanceRaid(round: number, second: number, hp: number, players: readonly FieldFighter[]) {
  const attack = second % WORLD_BOSS.beat === 0 ? dragonAttack(round, second / WORLD_BOSS.beat) : null;
  let sum = 0,
    best = 0;
  for (const actor of players) {
    const p = actor.raider;
    if (p.recoverAt > second) continue;
    if (p.recoverAt) {
      p.hp = 100;
      p.recoverAt = 0;
    }
    if (attack) {
      if (dragonDanger(attack.marks, actor)) {
        p.hp = Math.max(0, p.hp - Math.ceil((attack.rain ? 32 : 44) / p.guard));
        if (!p.hp) {
          p.recoverAt = second + WORLD_BOSS.revive;
          continue;
        }
      } else {
        p.hp = Math.min(100, p.hp + 12);
        p.dodges++;
      }
    }
    if (!actor.attacking) continue;
    p.seconds++;
    sum += p.power;
    best = Math.max(best, p.power);
  }
  if (!sum) return hp;
  // Let groups push harder without letting a packed server skip all the attacks.
  const applied = Math.min(hp, best + 14 * Math.log2(1 + (sum - best) / 40));
  for (const { raider: p, attacking } of players) if (attacking && p.recoverAt <= second) p.damage += applied * (p.power / sum);
  return hp - applied;
}
