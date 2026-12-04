import { describe, expect, it } from "vitest";
import {
  GUILD_MAX_RATING, GUILD_MIN_RATING, GUILD_RALLY_BONUS,
  applyGuildRally, assessGuildMatch, guildBattleRewardPlan, guildOpponentPreview,
  guildRankForRating, guildRatingUpdate, guildSizeGroup,
} from "./guild-league";
import type { GuildFighter } from "./guild-combat";

describe("guild league ranks, matchmaking, and rewards", () => {
  it("maps ratings to the 6 Ranks and member counts to 3 Size Groups", () => {
    expect(guildRankForRating(950).id).toBe("iron");
    expect(guildRankForRating(1000).id).toBe("bronze");
    expect(guildRankForRating(1200).id).toBe("silver");
    expect(guildRankForRating(1450).id).toBe("gold");
    expect(guildRankForRating(1700).id).toBe("mithril");
    expect(guildRankForRating(2000).id).toBe("eternal");

    expect(guildSizeGroup(1)).toBe("small");
    expect(guildSizeGroup(6)).toBe("small");
    expect(guildSizeGroup(7)).toBe("medium");
    expect(guildSizeGroup(13)).toBe("medium");
    expect(guildSizeGroup(14)).toBe("large");
    expect(guildSizeGroup(20)).toBe("large");
  });

  it("rewards upsets generously and curbs farming much weaker or smaller guilds", () => {
    const even = guildRatingUpdate(1200, 1200, "VICTORY", 8, 8);
    const upset = guildRatingUpdate(1100, 1350, "VICTORY", 6, 10);
    const farm = guildRatingUpdate(1600, 1100, "VICTORY", 16, 4);

    expect(upset.upset).toBe(true);
    expect(upset.attackerDelta).toBeGreaterThan(even.attackerDelta);
    expect(farm.weakTarget).toBe(true);
    expect(farm.attackerDelta).toBeLessThan(even.attackerDelta);
    expect(Math.abs(farm.defenderDelta)).toBeLessThan(Math.abs(even.defenderDelta));

    const evenRewards = guildBattleRewardPlan(1200, 1200, "VICTORY", 8, 8);
    const upsetRewards = guildBattleRewardPlan(1100, 1350, "VICTORY", 6, 10);
    const farmRewards = guildBattleRewardPlan(1600, 1100, "VICTORY", 16, 4);

    expect(upsetRewards.attackerSeals).toBeGreaterThan(evenRewards.attackerSeals);
    expect(upsetRewards.attackerHallFund).toBeGreaterThan(evenRewards.attackerHallFund);
    expect(farmRewards.attackerSeals).toBeLessThan(evenRewards.attackerSeals);
    expect(farmRewards.attackerHallFund).toBeLessThan(evenRewards.attackerHallFund);
  });

  it("pays defenders rating, Guild Seals, and Hall Fund when defense holds", () => {
    const defWin = guildRatingUpdate(1300, 1150, "DEFEAT", 10, 8);
    const defRewards = guildBattleRewardPlan(1300, 1150, "DEFEAT", 10, 8);
    expect(defWin.defenderDelta).toBeGreaterThan(0);
    expect(defWin.attackerDelta).toBeLessThan(0);
    expect(defRewards.defenderSeals).toBeGreaterThan(defRewards.attackerSeals);
    expect(defRewards.defenderHallFund).toBeGreaterThan(defRewards.attackerHallFund);
    expect(defRewards.attackerSeals).toBeGreaterThan(0);

    const draw = guildBattleRewardPlan(1200, 1200, "DRAW", 8, 8);
    expect(draw.attackerSeals).toBeGreaterThan(0);
    expect(draw.defenderSeals).toBeGreaterThan(0);
  });

  it("clamps rating within bounds and prioritizes fair same-size opponents", () => {
    expect(guildRatingUpdate(GUILD_MIN_RATING, 1500, "DEFEAT", 5, 5).attackerRatingAfter).toBe(GUILD_MIN_RATING);
    expect(guildRatingUpdate(GUILD_MAX_RATING, 1500, "VICTORY", 5, 5).attackerRatingAfter).toBe(GUILD_MAX_RATING);

    const matched = guildOpponentPreview(1250, 1270, 5, 5);
    const weak = guildOpponentPreview(1250, 950, 12, 3);
    expect(matched.fairMatch).toBe(true);
    expect(weak.weakTarget).toBe(true);
    expect(matched.matchDistance).toBeLessThan(weak.matchDistance);
    expect(assessGuildMatch(1200, 1350, 5, 5).upsetTarget).toBe(true);
  });

  it("applies +10% HP and DMG when Underdog Rally is active", () => {
    const roster: GuildFighter[] = [{
      identity: "a",
      name: "Ari",
      fighter: { maxHp: 1000, damage: 200, armor: 50, regen: 10, attackRate: 1 },
    }];
    expect(applyGuildRally(roster, false)[0].fighter.maxHp).toBe(1000);
    const rallied = applyGuildRally(roster, true)[0].fighter;
    expect(rallied.maxHp).toBe(Math.round(1000 * (1 + GUILD_RALLY_BONUS)));
    expect(rallied.damage).toBe(Math.round(200 * (1 + GUILD_RALLY_BONUS)));
    expect(rallied.armor).toBe(50);
  });
});
