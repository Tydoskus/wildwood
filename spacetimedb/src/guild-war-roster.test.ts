import { CAMPAIGN_MAPS } from "../../shared/campaign-registry";
import { describe, expect, it, vi } from "vitest";
import { crystalFixture, server } from "../../tests/helpers/crystal-hollows-fixture";
import { resolveGuildWarFighter, guildWarSetupViewFor, memberWarSummaryFor } from "./guild-war-roster";
import { progressOf } from "../../tests/helpers/progress";
import { effectivePowerForProgress } from "./player-power";
import { truePower } from "../../shared/true-power";

vi.mock("spacetimedb/server", () => import("../../tests/helpers/spacetime-module"));

describe("guild war build, formation/doctrine, and prestige-safe weekly snapshot", () => {
  it("binds a saved build and preserves the weekly peak snapshot across a mid-week Prestige", () => {
    const f = crystalFixture();
    // Strong pre-Prestige character holding both a bow and a sword, eligible to create a guild and Prestige.
    f.patch("playerProgress", {
      maxHp: 5_000_000,
      damage: 1_000_000,
      armor: 150_000,
      regen: 25_000,
      bossRewardClaims: (2 ** CAMPAIGN_MAPS.length) - 1,
      equippedRightHand: "starter_bow",
      inventoryJson: JSON.stringify(["starter_bow", "wooden_sword"]),
    });
    f.seed("playerPrestige", { identity: f.ctx.sender, level: 1, perkPoints: 0, peakPower: 0, prestigedAt: f.ctx.timestamp });
    f.seed("proceduralProgress", { identity: f.ctx.sender, completed: 12 });

    f.run(server.createGuild, { name: "WARS" });

    // Save Build 0 with starter_bow, then switch live equipped weapon to wooden_sword.
    f.run(server.saveBuild, { slot: 0 });
    f.patch("playerProgress", { equippedRightHand: "wooden_sword" });

    // Bind Build 0 as War Build in Backline with Counter-Ranged doctrine.
    f.run(server.setGuildWarSetup, { buildSlot: 0, formation: "backline", doctrine: "counter_ranged" });

    const prePrestige = resolveGuildWarFighter(f.ctx, f.ctx.sender);
    expect(prePrestige.weaponItem).toBe("starter_bow");
    expect(prePrestige.formation).toBe("backline");
    expect(prePrestige.doctrine).toBe("counter_ranged");
    expect(prePrestige.truePower).toBeGreaterThan(truePower(40_000));
    expect(prePrestige.fighter.maxHp).toBeCloseTo(5_000_000 ** .25);
    expect(prePrestige.moveSpeed).toBeGreaterThan(0);

    // Prestige mid-week: live stats drop to fresh-run defaults.
    f.run(server.prestigeAccount);
    const liveAfterPrestige = effectivePowerForProgress(f.ctx, progressOf(f, f.ctx.sender));
    expect(truePower(liveAfterPrestige)).toBeLessThan(prePrestige.truePower!);

    // The member's weekly war snapshot must NOT be downgraded by Prestiging!
    const postPrestige = resolveGuildWarFighter(f.ctx, f.ctx.sender);
    expect(postPrestige.truePower).toEqual(prePrestige.truePower);
    expect(postPrestige.fighter.maxHp).toBeCloseTo(prePrestige.fighter.maxHp, 3);
    expect(postPrestige.fighter.damage).toBeCloseTo(prePrestige.fighter.damage, 3);
    expect(postPrestige.weaponItem).toBe("starter_bow");

    // Changing formation/doctrine after Prestige updates tactics while still preserving the peak stats.
    f.run(server.setGuildWarSetup, { buildSlot: 0, formation: "flank", doctrine: "focus_backline" });
    const afterTacticChange = resolveGuildWarFighter(f.ctx, f.ctx.sender);
    expect(afterTacticChange.formation).toBe("flank");
    expect(afterTacticChange.doctrine).toBe("focus_backline");
    expect(afterTacticChange.fighter.maxHp).toBeCloseTo(prePrestige.fighter.maxHp, 3);

    const view = guildWarSetupViewFor(f.ctx, f.ctx.sender);
    expect(view.usingWeeklyPeak).toBe(true);
    expect(memberWarSummaryFor(f.ctx, f.ctx.sender).preview?.fighter).toEqual(prePrestige.fighter);
    expect(view.snapshotPower).toBeGreaterThan(view.livePower);
    expect(view.formation).toBe("flank");
    expect(view.doctrine).toBe("focus_backline");

    // The 9k–13k snapshots have no original stats. Use the current build and
    // keep the formation, until the next fight saves a real weekly peak.
    const row = f.db.guildWarSetup.identity.find(f.ctx.sender)!;
    const previous = JSON.parse(row.snapshotJson);
    delete previous.statScale;
    previous.fighter = { damage: 1000, maxHp: 10_000, armor: 100, regen: 25, attackRate: .6 };
    const normalized = JSON.stringify(previous);
    f.patch("guildWarSetup", { snapshotJson: normalized });
    const rebuilt = resolveGuildWarFighter(f.ctx, f.ctx.sender);
    expect(rebuilt.fighter.maxHp).toBeCloseTo(progressOf(f, f.ctx.sender).maxHp ** .25);
    expect(rebuilt.formation).toBe("flank");
    expect(guildWarSetupViewFor(f.ctx, f.ctx.sender).usingWeeklyPeak).toBe(false);
    expect(memberWarSummaryFor(f.ctx, f.ctx.sender).usingWeeklyPeak).toBe(false);
    expect(f.db.guildWarSetup.identity.find(f.ctx.sender)?.snapshotJson).toBe(normalized);
    resolveGuildWarFighter(f.ctx, f.ctx.sender, true);
    expect(JSON.parse(f.db.guildWarSetup.identity.find(f.ctx.sender)!.snapshotJson).fighter).toEqual(rebuilt.fighter);

    // Earlier peaks contain raw, already folded fighter stats.
    delete previous.truePower;
    previous.fighter = { damage: 1e40, maxHp: 2e40, armor: 1e39, regen: 1e38, attackRate: .6 };
    const snapshotJson = JSON.stringify(previous);
    f.patch("guildWarSetup", { snapshotJson, snapshotPower: 4e40 });
    const legacy = resolveGuildWarFighter(f.ctx, f.ctx.sender);
    expect(legacy.truePower).toBe(truePower(4e40));
    expect(legacy.fighter.maxHp).toBeCloseTo((2e40) ** .25);
    expect(legacy.fighter.damage).toBe(1e10);
    expect(legacy.fighter.attackRate).toBe(.6);
    expect(f.db.guildWarSetup.identity.find(f.ctx.sender)?.snapshotJson).toBe(snapshotJson);
  });
});
