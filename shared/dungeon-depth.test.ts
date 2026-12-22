import { expect, it } from "vitest";
import { dungeonClearPays, dungeonDepths, enteredDepth, relicMultiplier, repeatsLeft, withRelic } from "./dungeon-depth";
import { DUNGEON_SPAWNS } from "./dungeon";
import { dungeonFoeStats } from "./dungeon-stats";

it("opens with Endless, and never offers a relic level below the player's own strength", () => {
  expect(dungeonDepths(0, 40)).toBeNull();
  const own = dungeonDepths(78, 0)!.own;
  expect(dungeonDepths(78, own)!.next).toBe(own + 1);
  // After a Prestige the next depth is still past the deepest clear.
  expect(dungeonDepths(3, own)!.next).toBe(own + 1);
  expect(enteredDepth(dungeonDepths(78, 0)!, own + 5)).toBe(own);
});

it("pays a relic level once per depth, and Starshards only at the player's own strength or deeper", () => {
  expect(dungeonClearPays(0, 0, 0, 5)).toEqual({ newDepth: false, repeat: false, starshards: 0 });
  expect(dungeonClearPays(100, 100, 99, 0)).toEqual({ newDepth: true, repeat: false, starshards: 5 });
  expect(dungeonClearPays(100, 100, 100, 1)).toEqual({ newDepth: false, repeat: true, starshards: 2 });
  expect(dungeonClearPays(100, 100, 100, 0)).toEqual({ newDepth: false, repeat: true, starshards: 0 });
  expect(dungeonClearPays(99, 100, 0, 5)).toEqual({ newDepth: false, repeat: false, starshards: 0 });
});

it("pays five repeats each UTC day", () => {
  const midnight = Date.UTC(2026, 11, 23), day = midnight / 86_400_000;
  expect(repeatsLeft(null, midnight)).toBe(5);
  expect(repeatsLeft({ repeatDay: day - 1, repeats: 5 }, midnight - 1)).toBe(0);
  expect(repeatsLeft({ repeatDay: day - 1, repeats: 5 }, midnight)).toBe(5);
  expect(repeatsLeft({ repeatDay: day, repeats: 2 }, midnight)).toBe(3);
});

it("multiplies the soul's share by the relic, and stands alone without a soul", () => {
  expect(withRelic(null, 0)).toBeNull();
  expect(1 + withRelic(null, 2)!.damage).toBeCloseTo(relicMultiplier(2), 12);
  expect(1 + withRelic({ damage: 1 }, 1)!.damage).toBeCloseTo(2.2, 12);
});

it("makes every foe of each depth stronger than the depth before", () => {
  for (const kind of new Set(DUNGEON_SPAWNS.map(spawn => spawn.kind))) {
    let before = dungeonFoeStats(kind, 24);
    for (let depth = 26; depth < 130; depth++) {
      const foe = dungeonFoeStats(kind, 24, depth);
      expect(foe.hp, `${kind} ${depth}`).toBeGreaterThan(before.hp);
      expect(foe.damage, `${kind} ${depth}`).toBeGreaterThan(before.damage);
      before = foe;
    }
  }
});
