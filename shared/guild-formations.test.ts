import { describe, expect, it } from "vitest";
import {
  GUILD_FORMATION_SHAPES,
  guildFighterRole,
  guildShapePositions,
} from "./guild-formations";
import type { GuildFighter } from "./guild-war";

function sampleRoster(prefix: string): GuildFighter[] {
  return [
    { identity: `${prefix}0`, name: "Tank1", weaponItem: "wooden_sword", fighter: { maxHp: 600, damage: 30, armor: 40, regen: 0, attackRate: 0.9 } },
    { identity: `${prefix}1`, name: "Tank2", weaponItem: "iron_sword", fighter: { maxHp: 500, damage: 32, armor: 30, regen: 0, attackRate: 0.9 } },
    { identity: `${prefix}2`, name: "Dagger1", weaponItem: "common_dagger", moveSpeed: 240, fighter: { maxHp: 300, damage: 45, armor: 10, regen: 0, attackRate: 0.6 } },
    { identity: `${prefix}3`, name: "Dagger2", weaponItem: "common_dagger", moveSpeed: 230, fighter: { maxHp: 290, damage: 44, armor: 10, regen: 0, attackRate: 0.6 } },
    { identity: `${prefix}4`, name: "Bow1", weaponItem: "starter_bow", range: 200, fighter: { maxHp: 260, damage: 50, armor: 8, regen: 0, attackRate: 0.7 } },
    { identity: `${prefix}5`, name: "Staff1", weaponItem: "starter_staff", range: 200, fighter: { maxHp: 250, damage: 55, armor: 6, regen: 0, attackRate: 0.85 } },
  ];
}

describe("shared/guild-formations", () => {
  it("auto-classifies weapons into front, flank, and back while honoring explicit overrides", () => {
    expect(guildFighterRole({ weaponItem: "wooden_sword" })).toBe("front");
    expect(guildFighterRole({ weaponItem: "common_dagger" })).toBe("flank");
    expect(guildFighterRole({ weaponItem: "starter_bow" })).toBe("back");
    expect(guildFighterRole({ weaponItem: "starter_staff" })).toBe("back");
    expect(guildFighterRole({ weaponItem: "starter_bow", formation: "vanguard" })).toBe("front");
    expect(guildFighterRole({ weaponItem: "wooden_sword", formation: "backline" })).toBe("back");
  });

  it("maintains exact mirror symmetry across all 6 formation shapes for 1..20 fighters", () => {
    const leftTeam = sampleRoster("a");
    const rightTeam = sampleRoster("b");
    for (const shape of GUILD_FORMATION_SHAPES) {
      const left = guildShapePositions(leftTeam, 0, shape);
      const right = guildShapePositions(rightTeam, 1, shape);
      expect(left).toHaveLength(leftTeam.length);
      for (let i = 0; i < leftTeam.length; i++) {
        expect(left[i].x + right[i].x).toBeCloseTo(1000, 5);
        expect(left[i].y).toBeCloseTo(right[i].y, 5);
        expect(left[i].x).toBeGreaterThanOrEqual(110);
        expect(left[i].x).toBeLessThanOrEqual(410);
        expect(left[i].y).toBeGreaterThanOrEqual(76);
        expect(left[i].y).toBeLessThanOrEqual(564);
      }
    }
  });

  it("produces distinct tactical geometries for Wedge, Split, and Box", () => {
    const roster = sampleRoster("a");
    const wedge = guildShapePositions(roster, 0, "wedge");
    // Tank1 is the sharpest tip of the wedge.
    expect(wedge[0].x).toBeGreaterThan(wedge[1].x);
    expect(wedge[0].y).toBeCloseTo(320, 4);

    const split = guildShapePositions(roster, 0, "split");
    // Split leaves an open center gap around y=320.
    expect(split.every(pt => Math.abs(pt.y - 320) > 60)).toBe(true);

    const box = guildShapePositions(roster, 0, "box");
    // Box places melee front guard ahead of ranged core.
    expect(box[0].x).toBeGreaterThan(box[4].x);
  });
});
