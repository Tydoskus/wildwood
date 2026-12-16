import { describe, expect, it } from "vitest";
import { competitiveFighter } from "./competitive-fighter";
import { playerPowerForStats } from "./player-power";
import { legacyGuildHitFactor, truePower, truePowerScore } from "./true-power";
import { simulateGuildBattle, simulateGuildBattleWithLedger } from "./guild-combat";
import { STAFF_BOLT_DAMAGE_FACTOR } from "./staff-skills";

const build = (scale: number) => ({
  damage: 300 * scale, armor: 60 * scale, regen: 10 * scale, maxHp: 1500 * scale, attackRate: .5,
  critChance: .25, critMultiplier: 2,
});

describe("True Power", () => {
  it("doubles True Power for every 16x increase in map power", () => {
    for (const low of [100, 1e12, 1e45, 1e200]) {
      expect(truePower(low * 16) / truePower(low)).toBeCloseTo(2);
    }
    expect(truePowerScore(105)).toBe(3.2);
    expect(truePowerScore(3.125e53)).toBe(23643540225079);
    expect(truePowerScore(1.59e30)).toBe(35509886);
    expect(truePowerScore(6.45e42)).toBe(50395287675);
    expect(truePower(0)).toBe(0);
  });

  it("uses each profile stat once, with crits and weapon timing applied to the hit", () => {
    const a = competitiveFighter(build(1), "ion_bow");
    const b = competitiveFighter(build(1e40), "ion_bow");
    expect(a.rating).toBe(truePower(playerPowerForStats(build(1))));
    expect(b.rating / a.rating).toBeCloseTo(1e10, 3);
    expect(a.fighter.damage).toBeCloseTo(300 ** .25 * 1.25, 8);
    expect(a.fighter.armor).toBeCloseTo(60 ** .25, 8);
    expect(a.fighter.regen).toBeCloseTo(10 ** .25, 8);
    expect(b.fighter.attackRate).toBe(a.fighter.attackRate);
    for (const key of ["maxHp", "damage", "armor", "regen"] as const) {
      expect(b.fighter[key] / a.fighter[key]).toBeCloseTo(1e10, 3);
    }
    const tank = competitiveFighter({ ...build(1), maxHp: 1e80 }, "ion_bow");
    expect(tank.fighter).toEqual({ ...a.fighter, maxHp: 1e20 });
    expect(competitiveFighter(build(1e40), "").fighter.damage).toBe(0);
    expect(competitiveFighter({ ...build(1), damage: 0 }, "ion_bow").fighter.damage).toBe(0);
    const staff = competitiveFighter(build(1), "ion_staff").fighter;
    expect(staff.attackRate).toBeGreaterThan(a.fighter.attackRate);
    expect(staff.damage).toBeCloseTo(a.fighter.damage * STAFF_BOLT_DAMAGE_FACTOR, 8);
  });

  it("counts Swordplay Guard as damage blocked while leaving the HP pool alone", () => {
    const fighter = { maxHp: 1000, damage: 100, armor: 0, regen: 0, attackRate: .5 };
    const battle = simulateGuildBattle([{ name: "A", identity: "a", fighter, skills: { guard: 10 } }],
      [{ name: "B", identity: "b", fighter }]);
    const { ledger } = simulateGuildBattleWithLedger(battle);
    expect(ledger.entries[0]).toMatchObject({ maxHp: 1000, mitigated: 100, hpRemaining: 100 });
    expect(ledger.entries[1].damageDealt).toBe(900);
  });

  it("uses rating bonuses only for saved v8 and v9 guild reports", () => {
    const fighter = { maxHp: 1000, damage: 100, armor: 0, regen: 0, attackRate: .5 };
    const higher = [{ name: "A", identity: "a", truePower: 4000000, fighter }];
    const lower = [{ name: "B", identity: "b", truePower: 1000, fighter }];
    const battle = simulateGuildBattle(higher, lower);
    expect(battle.version).toBe(10);
    expect(battle.outcome).toBe("DRAW");
    expect(legacyGuildHitFactor(4000, 1000, 8)).toBeCloseTo(1 + .25 * 3000 / 3300, 10);
    expect(legacyGuildHitFactor(truePower(6.45e42), truePower(1.59e30), 9)).toBeCloseTo(1.2019, 4);
    for (const version of [8, 9] as const) {
      const old = simulateGuildBattle(higher, lower, undefined, version);
      expect(old.outcome).toBe("VICTORY");
      expect(simulateGuildBattle(lower, higher, undefined, version).outcome).toBe("DEFEAT");
      expect(simulateGuildBattleWithLedger(old).result).toEqual(old);
    }
    expect(simulateGuildBattleWithLedger(battle).result).toEqual(battle);
    const legacy = simulateGuildBattle(higher, lower, undefined, 7);
    expect(legacy.outcome).toBe("DRAW");
    expect(simulateGuildBattleWithLedger(legacy).result).toEqual(legacy);
  });
});
