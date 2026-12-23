import { expect, it } from "vitest";
import { kingWinPays, relicMultiplier, repeatsLeft, withRelic } from "./dungeon-depth";
import { DUNGEON_SPAWNS } from "./dungeon";
import { dungeonFoeReward, dungeonFoeSize, type FightStrength } from "./dungeon-stats";
import { enteredKingRank, KING_MAX_RANK, kingRootsHit, kingRootsReach, KING_ROOTS } from "./king-ranks";
import { damageAfterArmor } from "./combat";

it("opens one rank past the best beaten, and never past the last", () => {
  expect(enteredKingRank(0, 0)).toBe(1);
  expect(enteredKingRank(3, 9)).toBe(4);
  expect(enteredKingRank(3, 2)).toBe(2);
  expect(enteredKingRank(KING_MAX_RANK, 0)).toBe(KING_MAX_RANK);
});

it("pays each rank once, and repeats only at the best one with Endless open", () => {
  expect(kingWinPays(1, 0, false, 5)).toEqual({ newRank: true, repeat: false, starshards: 5 });
  expect(kingWinPays(4, 4, true, 1)).toEqual({ newRank: false, repeat: true, starshards: 2 });
  expect(kingWinPays(4, 4, true, 0).starshards).toBe(0);
  expect(kingWinPays(4, 4, false, 5).starshards).toBe(0);
  expect(kingWinPays(3, 4, true, 5).starshards).toBe(0);
  // A cave from before the ranks, or one far past the best, raises nothing.
  expect(kingWinPays(125, 0, true, 5)).toEqual({ newRank: false, repeat: false, starshards: 0 });
});

it("pays five repeats each UTC day", () => {
  const midnight = Date.UTC(2026, 11, 23), day = midnight / 86_400_000;
  expect(repeatsLeft(null, midnight)).toBe(5);
  expect(repeatsLeft({ repeatDay: day - 1, repeats: 5 }, midnight - 1)).toBe(0);
  expect(repeatsLeft({ repeatDay: day - 1, repeats: 5 }, midnight)).toBe(5);
  expect(repeatsLeft({ repeatDay: day, repeats: 2 }, midnight)).toBe(3);
});

it("keeps the old relic's share for those who have one", () => {
  expect(withRelic(null, 0)).toBeNull();
  expect(1 + withRelic(null, 2)!.damage).toBeCloseTo(relicMultiplier(2), 12);
  expect(1 + withRelic({ damage: 1 }, 1)!.damage).toBeCloseTo(2.2, 12);
});

it("sizes every foe to the player: as long a fight and as hard a bite, weak or strong", () => {
  const weak: FightStrength = { dps: 50, bossDamage: 1, maxHp: 1e4, armor: 0, regen: 0 };
  const strong: FightStrength = { dps: 5e40, bossDamage: 1.5, maxHp: 1e42, armor: 1e6, regen: 0 };
  for (const { kind } of DUNGEON_SPAWNS) {
    const [one, two] = [weak, strong].map(player => {
      const foe = dungeonFoeSize(kind, player, 1), boss = kind === "Rootbound King";
      return { seconds: foe.hp / (player.dps * (boss ? player.bossDamage : 1)), bite: damageAfterArmor(foe.damage, player.armor) / player.maxHp };
    });
    expect(two.seconds, kind).toBeCloseTo(one.seconds, 6);
    expect(two.bite, kind).toBeCloseTo(one.bite, 2);
  }
  // A higher rank bites harder and lasts no longer; a kill pays by the map, not by size.
  const [first, last] = [1, KING_MAX_RANK].map(rank => dungeonFoeSize("Rootbound King", weak, rank));
  expect(last.hp).toBe(first.hp);
  expect(last.damage).toBeGreaterThan(first.damage);
  expect(dungeonFoeReward("Rootbound King", 24, 100).rewardAmount).toBe(0);
});

it("allows for every kill the roots can make, and no more reach without them", () => {
  expect(kingRootsReach(0, 1, 1)).toBe(0);
  for (const interval of [.1, .5, 2]) for (const rank of [1, 5, KING_MAX_RANK]) for (const hp of [.01, .3, 1, 7]) {
    // One damage a second: what the roots kill each second against what the bound adds to the weapon's rate.
    const roots = KING_ROOTS.targets / KING_ROOTS.every / Math.max(1, Math.ceil(hp / kingRootsHit(rank, 1)));
    const weapon = 1 / interval / Math.max(1, Math.ceil(hp / interval));
    expect(weapon * kingRootsReach(rank, interval, 1), `${interval} ${rank} ${hp}`).toBeGreaterThanOrEqual(roots * .999);
  }
});
