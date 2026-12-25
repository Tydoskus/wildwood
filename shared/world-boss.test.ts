function position(t: number, danger = false) {
  const marks = dragonAttack(round, Math.ceil(t / WORLD_BOSS.beat)).marks;
  for (const d of [130, 250]) for (let i = 0; i < 32; i++) {
    const angle = Math.PI * i / 16;
    const p = { x: DRAGON_FIELD.boss.x + d * Math.sin(angle), y: DRAGON_FIELD.boss.y + d * Math.cos(angle) };
    if (dragonDanger(marks, p) === danger) return p;
  }
  throw new Error("No matching position for attack");
}

import { describe, expect, it } from "vitest";
import { DRAGON_FIELD, dragonDanger } from "./dragon-field";
import { WORLD_BOSS, advanceRaid, dragonAttack, newRaider, raidRewards, raidStrength, rollRaidGear } from "./world-boss";

const stats = (dps: number) => ({ dps, maxHp: 30, regen: 0, armor: 0, bossDamage: 1 });
const round = 10;
const safe = (t: number) =>
  [0, 1, 2, 3, 4].find((lane) => !dragonAttack(round, Math.ceil(t / WORLD_BOSS.beat)).lanes.includes(lane))!;

describe("World Boss balance", () => {
  it("rolls once per boss, draws equally beyond the top eight, and refines one in ten drops", () => {
    const players = Array.from({ length: 12 }, (_, i) => ({ damage: 2 ** i }));
    expect(rollRaidGear([], () => 0)).toBeNull();
    let rolls = 0;
    expect(
      rollRaidGear(players, () => {
        rolls++;
        return 0.2;
      }),
    ).toBeNull();
    expect(rolls).toBe(1);
    const wins = players.map(() => 0);
    let refined = 0;
    for (let boss = 0; boss < 5; boss++) {
      for (let fighter = 0; fighter < players.length; fighter++) {
        for (let rarity = 0; rarity < 10; rarity++) {
          const samples = [boss / 5, (fighter + 0.5) / players.length, rarity / 10];
          const drop = rollRaidGear(players, () => samples.shift()!);
          if (drop) {
            wins[players.indexOf(drop.winner)]++;
            expect(drop.refine).toBe(rarity === 0 ? 10 : 0);
            if (drop.refine) refined++;
          }
        }
      }
    }
    expect(wins).toEqual(players.map(() => 10));
    expect(refined).toBe(12);
  });

  it("keeps rewarding stats across Endless without letting a veteran erase a fresh player's share", () => {
    let previous = 0;
    for (const dps of [1, 10, 1000, 1e6, 1e12, 1e30, 1e80, 1e200, 1e308]) {
      const { power } = raidStrength({ ...stats(dps), bossDamage: 3 });
      expect(power).toBeGreaterThan(previous);
      expect(power).toBeLessThan(4 * raidStrength(stats(1)).power);
      previous = power;
    }
    expect(raidStrength({ ...stats(0), maxHp: 1e5 }).power).toBeGreaterThan(raidStrength(stats(0)).power);
    expect(raidStrength({ ...stats(10), armor: 50 }).guard).toBeGreaterThan(raidStrength(stats(10)).guard);
  });

  it("gives the same three rewards for time spent fighting at any level", () => {
    expect(raidRewards({ seconds: 0 })).toEqual({ gold: 0, starshards: 0, gems: 0 });
    expect(raidRewards({ seconds: 9 })).toEqual({ gold: 10, starshards: 0, gems: 0 });
    expect(raidRewards({ seconds: 10 })).toEqual({ gold: 12, starshards: 1, gems: 1 });
    for (const seconds of [20, 21, 599]) expect(raidRewards({ seconds })).toEqual({ gold: 24, starshards: 2, gems: 2 });
  });

  it("speeds up for every party size and leaves time to participate", () => {
    let last = Number(WORLD_BOSS.duration);
    for (const n of [1, 2, 8, 50, 500]) {
      const group = Array.from({ length: n }, (_, i) => newRaider(stats(i ? 1e12 : 1)));
      let hp = Number(WORLD_BOSS.hp),
        second = 0;
      while (hp && second < WORLD_BOSS.duration) {
        const point = position(++second);
        hp = advanceRaid(round, second, hp, group.map(raider => ({ raider, ...point, attacking: true })));
      }
      expect(hp).toBe(0);
      expect(second).toBeLessThan(last);
      expect(second).toBeGreaterThan(60);
      expect(group.reduce((sum, p) => sum + p.damage, 0)).toBeCloseTo(WORLD_BOSS.hp);
      expect(group.every((p) => raidRewards(p).gold === WORLD_BOSS.gold)).toBe(true);
      last = second;
    }
  });

  it("holds earned credit through death, skips downed hits and gives partial credit near the end", () => {
    const p = newRaider(stats(10));
    p.hp = 1;
    const hit = { raider: p, ...position(6, true), attacking: true };
    let hp = Number(WORLD_BOSS.hp);
    for (let t = 6; t < 11; t++) hp = advanceRaid(round, t, hp, [hit]);
    expect(hp).toBe(WORLD_BOSS.hp);
    expect(raidRewards(p).gold).toBe(0);
    hp = advanceRaid(round, 11, hp, [hit]);
    expect(p.hp).toBe(100);
    expect(raidRewards(p).gold).toBe(1);
    const late = newRaider(stats(1e12));
    const safe = { ...position(12), attacking: true };
    const solo = advanceRaid(round, 12, hp, [{ raider: { ...p }, ...safe }]);
    expect(advanceRaid(round, 12, hp, [p, late].map(raider => ({ raider, ...safe })))).toBeLessThan(solo);
    expect(raidRewards(late).gold).toBeLessThan(raidRewards(p).gold);
  });
});
