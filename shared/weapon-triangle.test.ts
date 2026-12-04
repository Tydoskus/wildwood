import { describe, expect, it } from "vitest";
import {
  WEAPON_TRIANGLE_ADVANTAGE, WEAPON_TRIANGLE_DISADVANTAGE,
  weaponTriangleClass, weaponTriangleMultiplier, weaponTriangleRelation,
} from "./weapon-triangle";
import {
  DUEL_COMBAT_VERSION, DUEL_WEAPON_TRIANGLE_VERSION,
  advanceDuelCombat, initialDuelCombatState, type DuelCombat,
} from "./duel-combat";
import { simulateGuildBattle } from "./guild-combat";
import type { GuildFighter } from "./guild-war";

describe("weapon triangle (Bows > Staffs > Swords > Bows; Daggers neutral)", () => {
  it("classifies real WildStat weapons and computes exact triangle relations", () => {
    expect(weaponTriangleClass("ion_bow")).toBe("bow");
    expect(weaponTriangleClass("ion_staff")).toBe("staff");
    expect(weaponTriangleClass("ion_sword")).toBe("sword");
    expect(weaponTriangleClass("crude_dagger")).toBe("dagger");
    expect(weaponTriangleClass("starter_stone")).toBeNull();

    // Bows > Staffs > Swords > Bows
    expect(weaponTriangleRelation("ion_bow", "ion_staff")).toBe(1);
    expect(weaponTriangleRelation("ion_staff", "ion_bow")).toBe(-1);
    expect(weaponTriangleRelation("ion_staff", "ion_sword")).toBe(1);
    expect(weaponTriangleRelation("ion_sword", "ion_staff")).toBe(-1);
    expect(weaponTriangleRelation("ion_sword", "ion_bow")).toBe(1);
    expect(weaponTriangleRelation("ion_bow", "ion_sword")).toBe(-1);

    // Mirrors & Daggers are neutral
    expect(weaponTriangleMultiplier("ion_bow", "ion_bow")).toBe(1);
    expect(weaponTriangleMultiplier("crude_dagger", "ion_bow")).toBe(1);
    expect(weaponTriangleMultiplier("ion_staff", "crude_dagger")).toBe(1);
    expect(weaponTriangleMultiplier("ion_bow", "ion_staff")).toBe(WEAPON_TRIANGLE_ADVANTAGE);
    expect(weaponTriangleMultiplier("ion_staff", "ion_bow")).toBe(WEAPON_TRIANGLE_DISADVANTAGE);
  });

  it("applies ±15% damage in version 11+ duels while keeping version 10 replays unchanged", () => {
    const base: DuelCombat = {
      combatVersion: DUEL_COMBAT_VERSION, riposteSeed: 12,
      challengerMaxHp: 100_000, challengerDamage: 100, challengerArmor: 0, challengerRegen: 0, challengerAttackRate: 1,
      opponentMaxHp: 100_000, opponentDamage: 100, opponentArmor: 0, opponentRegen: 0, opponentAttackRate: 1,
      challengerWeaponItem: "ion_bow", opponentWeaponItem: "ion_staff",
    };
    expect(DUEL_COMBAT_VERSION).toBeGreaterThanOrEqual(DUEL_WEAPON_TRIANGLE_VERSION);
    const v11 = advanceDuelCombat(base, initialDuelCombatState(base), 0, 1_000_000);
    expect(v11.challengerDamageDealt).toBeCloseTo(100 * WEAPON_TRIANGLE_ADVANTAGE);
    expect(v11.opponentDamageDealt).toBeCloseTo(100 * WEAPON_TRIANGLE_DISADVANTAGE);

    // Historical v10 replay is untouched.
    const v10 = advanceDuelCombat({ ...base, combatVersion: 10 }, initialDuelCombatState({ ...base, combatVersion: 10 }), 0, 1_000_000);
    expect(v10.challengerDamageDealt).toBeCloseTo(100);
    expect(v10.opponentDamageDealt).toBeCloseTo(100);
  });

  it("decides equal-stat guild battles in favor of the Weapon Triangle advantage", () => {
    const make = (identity: string, weaponItem: string): GuildFighter => ({
      identity, name: identity, weaponItem,
      fighter: { maxHp: 5_000, damage: 200, armor: 0, regen: 0, attackRate: 1 },
    });
    expect(simulateGuildBattle([make("bow", "ion_bow")], [make("staff", "ion_staff")]).outcome).toBe("VICTORY");
    expect(simulateGuildBattle([make("staff", "ion_staff")], [make("sword", "ion_sword")]).outcome).toBe("VICTORY");
    expect(simulateGuildBattle([make("sword", "ion_sword")], [make("bow", "ion_bow")]).outcome).toBe("VICTORY");
    // Equal-stat mirror stays a draw.
    expect(simulateGuildBattle([make("a", "ion_bow")], [make("b", "ion_bow")]).outcome).toBe("DRAW");
  });
});
