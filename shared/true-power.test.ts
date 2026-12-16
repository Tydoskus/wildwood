import { describe, expect, it } from "vitest";
import { competitiveFighter } from "./competitive-fighter";
import { playerPowerForStats } from "./player-power";
import { powerHitFactor, truePower, truePowerScore } from "./true-power";
import { simulateGuildBattle, simulateGuildBattleWithLedger } from "./guild-combat";
import { weaponTriangleMultiplier } from "./weapon-triangle";

const build = (scale: number) => ({
  damage: 300 * scale, armor: 60 * scale, regen: 10 * scale, maxHp: 1500 * scale, attackRate: .5,
  critChance: .25, critMultiplier: 2,
});

describe("True Power", () => {
  it("makes the relative advantage independent of the era and bounds even an extreme lead", () => {
    for (const low of [100, 1e12, 1e45, 1e200]) {
      expect(truePower(low * 16) / truePower(low)).toBeCloseTo(2);
      expect(powerHitFactor(truePower(low * 10), truePower(low))).toBeCloseTo(1.0625);
      expect(powerHitFactor(truePower(low * 1000), truePower(low))).toBeCloseTo(1.125);
      expect(powerHitFactor(truePower(low), truePower(low * 1e6))).toBe(1);
    }
    expect(truePowerScore(105)).toBe(3.2);
    expect(truePowerScore(3.125e53)).toBe(23643540225079);
    expect(truePowerScore(1.59e30)).toBe(35509886);
    expect(truePowerScore(6.45e42)).toBe(50395287675);
    expect(powerHitFactor(truePower(6.45e42), truePower(1.59e30))).toBeCloseTo(1.2019, 4);
    expect(powerHitFactor(truePower(Number.MAX_VALUE), 0)).toBeLessThan(1.25);
    expect(truePower(0)).toBe(0);
  });

  it("keeps relative builds while raw map stats and crits cannot leak into competitive hits", () => {
    const a = competitiveFighter(build(1), "ion_bow");
    const b = competitiveFighter(build(1e40), "ion_bow");
    expect(a.rating).toBe(truePower(playerPowerForStats(build(1))));
    expect(b.rating / a.rating).toBeCloseTo(1e10, 3);
    for (const key of ["maxHp", "damage", "armor", "regen", "attackRate"] as const) {
      expect(b.fighter[key]).toBeCloseTo(a.fighter[key], 8);
    }
    const tank = competitiveFighter({ ...build(1), maxHp: 1e80 }, "ion_bow");
    expect(tank.fighter.maxHp).toBeGreaterThan(a.fighter.maxHp);
    expect(tank.fighter.maxHp).toBeLessThanOrEqual(13000);
    expect(competitiveFighter(build(1e40), "").fighter.damage).toBe(0);
    expect(competitiveFighter({ ...build(1), damage: 0 }, "ion_bow").fighter.damage).toBe(0);
    const staff = competitiveFighter(build(1), "ion_staff").fighter;
    expect(staff.attackRate).toBeGreaterThan(a.fighter.attackRate);
    expect(staff.damage / staff.attackRate).toBeCloseTo(a.fighter.damage / a.fighter.attackRate);
    const maxLead = powerHitFactor(truePower(Number.MAX_VALUE), 0);
    expect(maxLead * weaponTriangleMultiplier("ion_staff", "ion_bow")).toBeLessThan(weaponTriangleMultiplier("ion_bow", "ion_staff"));
  });

  it("applies the bonus once per opponent in v9 and replays v8 and v7 unchanged", () => {
    const fighter = { maxHp: 1000, damage: 100, armor: 0, regen: 0, attackRate: .5 };
    const higher = [{ name: "A", identity: "a", truePower: 4000000, fighter }];
    const lower = [{ name: "B", identity: "b", truePower: 1000, fighter }];
    const battle = simulateGuildBattle(higher, lower);
    expect(battle.version).toBe(9);
    expect(powerHitFactor(4000, 1000, true)).toBeCloseTo(1 + .25 * 3000 / 3300, 10);
    const old = simulateGuildBattle(higher, lower, undefined, 8);
    expect(simulateGuildBattleWithLedger(old).result).toEqual(old);
    expect(battle.outcome).toBe("VICTORY");
    expect(simulateGuildBattle(lower, higher).outcome).toBe("DEFEAT");
    expect(simulateGuildBattleWithLedger(battle).result).toEqual(battle);
    const legacy = simulateGuildBattle(higher, lower, undefined, 7);
    expect(legacy.outcome).toBe("DRAW");
    expect(simulateGuildBattleWithLedger(legacy).result).toEqual(legacy);
  });
});
