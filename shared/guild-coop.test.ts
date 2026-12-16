import { describe, expect, it } from "vitest";
import {
  applyGuildSupplies,
  GUILD_SUPPLY_GOAL,
  guildSupplyBonusFraction,
  guildSupplyDonationFor,
  guildWeeklyBonusById,
  higherGuildRank,
  pickSkirmishRoster,
} from "./guild-coop";
import type { GuildFighter } from "./guild-combat";

describe("shared/guild-coop", () => {
  it("resolves valid food, ore, arrow, and wood donations while rejecting starshards and unknown ids", () => {
    const cooked = guildSupplyDonationFor("cooked_salmon");
    expect(cooked?.kind).toBe("food");
    expect(cooked?.qty).toBe(1);
    expect((cooked?.points ?? 0) >= 10).toBe(true);

    const ore = guildSupplyDonationFor("mithril_ore");
    expect(ore?.kind).toBe("ore");
    expect(ore?.points).toBe(12);

    const arrow = guildSupplyDonationFor("steel_arrow");
    expect(arrow?.kind).toBe("ore");
    expect(arrow?.qty).toBe(25);

    const wood = guildSupplyDonationFor("oak_log");
    expect(wood?.kind).toBe("wood");

    expect(guildSupplyDonationFor("starshard")).toBeNull();
    expect(guildSupplyDonationFor("not_a_resource")).toBeNull();
  });

  it("caps weekly supply bonuses cleanly at +6% and scales fighter stats strictly in guild battles", () => {
    expect(guildSupplyBonusFraction(0)).toBe(0);
    expect(guildSupplyBonusFraction(GUILD_SUPPLY_GOAL / 2)).toBe(0.03);
    expect(guildSupplyBonusFraction(GUILD_SUPPLY_GOAL * 3)).toBe(0.06);

    const base: GuildFighter = {
      identity: "a",
      name: "Alice",
      fighter: { maxHp: 1000, damage: 200, armor: 100, attackRate: 1, critChance: 0.1, critMultiplier: 2, range: 100, moveSpeed: 200 } as GuildFighter["fighter"],
    };
    const [boosted] = applyGuildSupplies([base], { food: 100, ore: 50, wood: 100 });
    expect(boosted.fighter.maxHp).toBe(1060);
    expect(boosted.fighter.damage).toBe(206);
    expect(boosted.fighter.armor).toBe(106);
    const unarmed = { ...base, fighter: { ...base.fighter, maxHp: 3.16, damage: 0 } };
    const [defended] = applyGuildSupplies([unarmed], { food: 0, ore: 0, wood: 100 });
    expect(defended.fighter).toMatchObject({ maxHp: 3.16, damage: 0, armor: 106 });
  });

  it("picks skirmish squads anchored on the challenger and matched in power for defenders", () => {
    const roster = [
      { identity: "low", power: 100 },
      { identity: "mid1", power: 500 },
      { identity: "mid2", power: 520 },
      { identity: "high", power: 2000 },
    ];
    const att = pickSkirmishRoster(roster, { leadIdentity: "low", size: 3 });
    expect(att).toHaveLength(3);
    expect(att[0].identity).toBe("low");
    expect(att.map(m => m.identity)).toEqual(["low", "mid1", "mid2"]);

    const def = pickSkirmishRoster(roster, { targetAvgPower: 510, size: 3 });
    expect(def.map(m => m.identity)).toEqual(["mid2", "mid1", "low"]);
  });

  it("orders guild ranks and looks up weekly bonuses", () => {
    expect(higherGuildRank("bronze", "gold")).toBe("gold");
    expect(higherGuildRank("eternal", "silver")).toBe("eternal");
    expect(guildWeeklyBonusById("gold")?.hallPart).toBe("table");
    expect(guildWeeklyBonusById("gathering")?.hallPart).toBe("courtyard");
    expect(guildWeeklyBonusById("unknown")).toBeNull();
  });
});
