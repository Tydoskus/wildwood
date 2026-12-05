import { describe, expect, it, vi } from "vitest";
import { schema, table, t } from "../../tests/helpers/spacetime-module";
import { Identity, Timestamp, createMemoryDatabase } from "../../tests/helpers/spacetime-memory-db";
import { guildTables } from "./guild-tables";
import { enterGuildHall, guildHallExists, guildHallMember, guildHallMemberLeft, guildHallTables } from "./guild-hall";
import { guildHallMapId } from "../../shared/guild-hall";
import { socialTables } from "./social-tables";
import { addOres, playerOre } from "./item-refine";
import { playerGold } from "./gold";
import { playerCard } from "./gear-cards";
import { playerMail } from "./dev-review-mail";
import { createGuildService } from "./guild-service";
import { resetGuildDailyBattlesFor } from "./guild-coop";
import { guildHallBonusFor } from "./guild-hall-bonus";
import { GUILD_DAY_MICROS } from "../../shared/guilds";
import type { DuelFighter } from "../../shared/duel-combat";

vi.mock("spacetimedb/server", async () => ({
  ...(await import("../../tests/helpers/spacetime-module")),
  Range: class { constructor(public from: any = { tag: "unbounded" }, public to: any = { tag: "unbounded" }) {} },
}));

const id = (n: number) => new Identity(n.toString(16).padStart(64, "0"));
const strongFighter: DuelFighter = { maxHp: 500, damage: 80, armor: 10, regen: 0, attackRate: 1 };
const weakFighter: DuelFighter = { maxHp: 120, damage: 15, armor: 0, regen: 0, attackRate: 1 };

function createFixture() {
  const guildQuestWeek = table({ name: "guild_quest_week", public: false }, {
    key: t.string().primaryKey(),
    points: t.u32(),
  });
  const memory = createMemoryDatabase(schema({
    ...guildTables,
    ...guildHallTables,
    ...socialTables,
    playerOre,
    playerGold,
    playerCard,
    playerMail,
    guildQuestWeek,
  } as unknown as Parameters<typeof schema>[0]));
  const db = memory.db;
  const stats = new Map<string, DuelFighter>();
  const powers = new Map<string, number>();
  const ctx: any = {
    db,
    sender: id(1),
    timestamp: new Timestamp(20_000n * GUILD_DAY_MICROS),
    random: () => 0.25,
  };
  const service = createGuildService({
    fighterFor: (_c, who) => ({
      name: `P${who.toHexString().slice(-2)}`,
      fighter: stats.get(who.toHexString()) ?? weakFighter,
    }),
    powerFor: (_c, who) => powers.get(who.toHexString()) ?? 1000,
  });
  const run = <T>(who: number, fn: (c: any) => T) => {
    ctx.sender = id(who);
    return memory.transaction(() => fn(ctx));
  };
  const makeGuild = (leader: number, name: string, extras: number[] = []) => {
    run(leader, c => service.create(c, name));
    const guildId: bigint = db.guildMember.identity.find(id(leader)).guildId;
    for (const member of extras) run(member, c => service.join(c, guildId));
    return guildId;
  };
  const advanceDays = (days: number) => {
    ctx.timestamp = new Timestamp(ctx.timestamp.microsSinceUnixEpoch + BigInt(days) * GUILD_DAY_MICROS);
  };
  return { db, ctx, service, stats, powers, run, makeGuild, advanceDays };
}

describe("guild phase 3: officers, weekly supplies, daily skirmishes, weekly bonus & trophies", () => {
  it("appoints Captain and Steward, enforces role permissions, and clears officers cleanly", () => {
    const f = createFixture();
    const alpha = f.makeGuild(1, "Alph", [2, 3, 4]);
    const beta = f.makeGuild(10, "Beta", [11]);

    // Regular member 2 cannot challenge.
    expect(() => f.run(2, c => f.service.challenge(c, beta))).toThrow();

    // President appoints 2 as Captain and 3 as Steward.
    f.run(1, c => f.service.setOfficer(c, id(2), "captain", true));
    f.run(1, c => f.service.setOfficer(c, id(3), "steward", true));

    const snap = f.run(1, c => f.service.snapshot(c));
    expect(snap.guild?.captain).toBe(id(2).toHexString());
    expect(snap.guild?.steward).toBe(id(3).toHexString());

    // Captain can start guild battles.
    f.run(2, c => f.service.challenge(c, beta));
    expect(f.run(1, c => f.service.snapshot(c)).guild?.attacksRemaining).toBe(2);

    // Steward can manage admission policy & join requests.
    f.run(3, c => f.service.admission(c, "requestOnly", alpha, id(3)));
    expect(f.run(1, c => f.service.snapshot(c)).guild?.requestOnly).toBe(true);

    // Promoting Captain to Vice President clears Captain role.
    f.run(1, c => f.service.setVicePresident(c, id(2), true));
    const afterVp = f.run(1, c => f.service.snapshot(c));
    expect(afterVp.guild?.vicePresident).toBe(id(2).toHexString());
    expect(afterVp.guild?.captain).toBeNull();

    // Steward leaving clears Steward role.
    f.run(3, c => f.service.leave(c));
    expect(f.run(1, c => f.service.snapshot(c)).guild?.steward).toBeNull();
  });

  it("handles weekly supply donations, daily seal cap, hall fund credit, and weekly reset", () => {
    const f = createFixture();
    const alpha = f.makeGuild(1, "Alph", [2]);

    f.run(1, c => {
      addOres(c, id(1), "copper_ore", 10);
      addOres(c, id(1), "pine_log", 4);
      addOres(c, id(1), "minnow", 4);
    });

    // 4 donations in one day: seals cap at 15/day, supply points & hall fund keep accruing.
    f.run(1, c => f.service.donateSupply(c, "copper_ore")); // +8 ore, +5 seals
    f.run(1, c => f.service.donateSupply(c, "copper_ore")); // +8 ore, +5 seals
    f.run(1, c => f.service.donateSupply(c, "pine_log"));   // +8 wood, +5 seals (15 cap hit)
    f.run(1, c => f.service.donateSupply(c, "minnow"));     // +8 food, +0 seals (capped)

    const snap = f.run(1, c => f.service.snapshot(c));
    expect(snap.seals).toBe(15);
    expect(snap.guild?.supplies?.ore).toBe(16);
    expect(snap.guild?.supplies?.wood).toBe(8);
    expect(snap.guild?.supplies?.food).toBe(8);
    expect(snap.guild?.supplies?.dailySealsEarned).toBe(15);
    expect(f.db.guildHall.guildId.find(alpha)?.fund).toBeGreaterThanOrEqual(20);

    // Next week resets supplies to 0.
    f.advanceDays(7);
    const nextWeek = f.run(1, c => f.service.snapshot(c));
    expect(nextWeek.guild?.supplies?.ore).toBe(0);
    expect(nextWeek.guild?.supplies?.food).toBe(0);
    expect(nextWeek.guild?.supplies?.wood).toBe(0);
  });

  it("runs daily 3v3 skirmishes without changing Elo, caps daily guild score, and stores replay", () => {
    const f = createFixture();
    for (const n of [1, 2, 3, 4]) {
      f.stats.set(id(n).toHexString(), strongFighter);
      f.powers.set(id(n).toHexString(), 2000 + n * 10);
    }
    for (const n of [10, 11, 12, 13]) {
      f.stats.set(id(n).toHexString(), weakFighter);
      f.powers.set(id(n).toHexString(), 500 + n * 10);
    }
    f.makeGuild(1, "Alph", [2, 3, 4]);
    const beta = f.makeGuild(10, "Beta", [11, 12, 13]);

    const ratingBefore = f.run(1, c => f.service.snapshot(c)).guild?.rating;
    f.run(1, c => f.service.skirmish(c, beta));
    // Same member cannot skirmish twice in one day.
    expect(() => f.run(1, c => f.service.skirmish(c, beta))).toThrow();

    const snap1 = f.run(1, c => f.service.snapshot(c));
    expect(snap1.guild?.rating).toBe(ratingBefore);
    expect(snap1.seals).toBe(12);
    expect(snap1.guild?.skirmish?.usedToday).toBe(true);
    expect(snap1.guild?.skirmish?.lastSkirmish?.outcome).toBe("VICTORY");
    expect(snap1.guild?.skirmish?.lastSkirmish?.scoreGain).toBe(2);
    expect(snap1.guild?.score).toBe(2);

    // 3 more members skirmish and win -> guild skirmish score caps at 6/day.
    f.run(2, c => f.service.skirmish(c, beta)); // +2 -> 4
    f.run(3, c => f.service.skirmish(c, beta)); // +2 -> 6
    f.run(4, c => f.service.skirmish(c, beta)); // +0 (capped at 6)
    const snap4 = f.run(4, c => f.service.snapshot(c));
    expect(snap4.guild?.score).toBe(6);
    expect(snap4.guild?.skirmish?.guildScoreToday).toBe(6);
    expect(snap4.guild?.skirmish?.lastSkirmish?.scoreGain).toBe(0);
    expect(snap4.seals).toBe(12); // Personal seals still paid!
  });

  it("unlocks Weekly Guild Bonus after 3 battles, applies it through guildHallBonusFor, and records trophies", () => {
    const f = createFixture();
    f.stats.set(id(1).toHexString(), strongFighter);
    f.stats.set(id(10).toHexString(), weakFighter);
    f.stats.set(id(20).toHexString(), weakFighter);
    f.stats.set(id(30).toHexString(), weakFighter);

    f.makeGuild(1, "Alph", [2]);
    const b1 = f.makeGuild(10, "Beta");
    const b2 = f.makeGuild(20, "Gamm");
    const b3 = f.makeGuild(30, "Delt");

    // Locked before 3 battles.
    expect(() => f.run(1, c => f.service.setWeeklyBonus(c, "gold"))).toThrow();

    f.run(1, c => f.service.challenge(c, b1));
    f.run(1, c => f.service.challenge(c, b2));
    f.run(1, c => f.service.challenge(c, b3));

    // Captain can pick the weekly bonus once unlocked.
    f.run(1, c => f.service.setOfficer(c, id(2), "captain", true));
    f.run(2, c => f.service.setWeeklyBonus(c, "gold"));

    const snap = f.run(1, c => f.service.snapshot(c));
    expect(snap.guild?.weeklyBonus?.unlocked).toBe(true);
    expect(snap.guild?.weeklyBonus?.activeId).toBe("gold");
    expect(snap.guild?.trophies?.totalWins).toBe(3);
    expect(snap.guild?.trophies?.totalBattles).toBe(3);

    // Active gold bonus flows directly through guildHallBonusFor("table").
    expect(f.run(1, c => guildHallBonusFor(c, id(1), "table"))).toBeCloseTo(0.08, 6);
    expect(f.run(1, c => guildHallBonusFor(c, id(1), "courtyard"))).toBe(0);

    // Next week expires the bonus automatically.
    f.advanceDays(7);
    expect(f.run(1, c => guildHallBonusFor(c, id(1), "table"))).toBe(0);
  });

  it("saves guild formation shape for officers and stamps both shapes on v6 battle reports", () => {
    const f = createFixture();
    f.makeGuild(1, "Alph", [2, 3]);
    const beta = f.makeGuild(10, "Beta", [11]);

    // Plain member cannot change formation.
    expect(() => f.run(2, c => f.service.setFormation(c, "wedge"))).toThrow();

    // Captain can set formation.
    f.run(1, c => f.service.setOfficer(c, id(2), "captain", true));
    f.run(2, c => f.service.setFormation(c, "crescent"));
    f.run(10, c => f.service.setFormation(c, "box"));

    expect(f.run(1, c => f.service.snapshot(c)).guild?.formation).toBe("crescent");
    expect(f.run(1, c => f.service.preview(c, beta)).formation).toBe("box");

    f.run(2, c => f.service.challenge(c, beta));
    const report = f.run(1, c => f.service.snapshot(c)).battles[0];
    expect("version" in report.result && report.result.version).toBe(7);
    expect("attackerFormation" in report.result && report.result.attackerFormation).toBe("crescent");
    expect("defenderFormation" in report.result && report.result.defenderFormation).toBe("box");
  });

  it("resets daily guild attacks, opponents, and skirmish locks for testing", () => {
    const f = createFixture();
    f.run(1, c => f.service.create(c, "ALPH"));
    const alpha = BigInt(f.run(1, c => f.service.snapshot(c)).guild!.id);
    f.run(10, c => f.service.create(c, "BETA"));
    const beta = BigInt(f.run(10, c => f.service.snapshot(c)).guild!.id);
    f.advanceDays(1);

    f.run(1, c => f.service.challenge(c, beta));
    f.run(1, c => f.service.skirmish(c, beta));
    const before = f.run(1, c => f.service.snapshot(c)).guild!;
    expect(before.attacksRemaining).toBe(2);
    expect(before.skirmish?.usedToday).toBe(true);
    expect(() => f.run(1, c => f.service.challenge(c, beta))).toThrow(/already challenged/i);
    expect(() => f.run(1, c => f.service.skirmish(c, beta))).toThrow(/already completed/i);

    f.run(1, c => resetGuildDailyBattlesFor(c, alpha));
    const after = f.run(1, c => f.service.snapshot(c)).guild!;
    expect(after.attacksRemaining).toBe(3);
    expect(after.skirmish?.usedToday).toBe(false);
    expect(() => f.run(1, c => f.service.challenge(c, beta))).not.toThrow();
    expect(() => f.run(1, c => f.service.skirmish(c, beta))).not.toThrow();
  });

  it("returns food, ore, and wood donation options even when holding many fish kinds", () => {
    const f = createFixture();
    f.run(1, c => f.service.create(c, "ALPH"));
    const manyFish = [
      "raw_minnow", "cooked_minnow", "raw_perch", "cooked_perch", "raw_trout", "cooked_trout",
      "raw_bass", "cooked_bass", "raw_pike", "cooked_pike", "raw_salmon", "cooked_salmon",
      "raw_catfish", "cooked_catfish",
    ];
    f.run(1, c => {
      for (const fish of manyFish) addOres(c, id(1), fish as any, 5);
      addOres(c, id(1), "copper_ore", 10);
      addOres(c, id(1), "pine_log", 10);
    });
    const options = f.run(1, c => f.service.snapshot(c)).guild!.supplies!.bagOptions;
    const kinds = new Set(options.map(option => option.kind));
    expect(kinds.has("food")).toBe(true);
    expect(kinds.has("ore")).toBe(true);
    expect(kinds.has("wood")).toBe(true);
  });

  it("includes hall upgrades and weekly supplies in guild preview and lets non-members visit other guild halls", () => {
    const f = createFixture();
    const alpha = f.makeGuild(1, "Alph");
    const hallMap = guildHallMapId(alpha);

    f.run(1, c => {
      c.db.guildHall.insert({ guildId: alpha, fund: 320, spent: 400, levels: JSON.stringify({ size: 2, pond: 2, courtyard: 1 }) });
      addOres(c, id(1), "copper_ore", 10);
      f.service.donateSupply(c, "copper_ore");
    });

    // Another player (non-member 9) previews Alph and receives its hall upgrades & supplies.
    const preview = f.run(9, c => f.service.preview(c, alpha));
    expect(preview.hall?.fund).toBeGreaterThanOrEqual(320);
    expect(preview.hall?.levels.size).toBe(2);
    expect(preview.hall?.levels.pond).toBe(2);
    expect(preview.hall?.levels.courtyard).toBe(1);
    expect(preview.supplies?.ore).toBeGreaterThan(0);

    // Non-member 9 is not a member of Alph, but Alph's hall exists and enterGuildHall lets them visit.
    expect(f.run(9, c => guildHallMember(c, id(9), hallMap))).toBe(false);
    expect(f.run(9, c => guildHallExists(c, hallMap))).toBe(true);
    expect(f.run(9, c => guildHallExists(c, guildHallMapId(999999n)))).toBe(false);

    const movedTo: { who: string; mapId: string }[] = [];
    const players = new Map<string, any>([
      [id(9).toHexString(), { identity: id(9), mapId: "town", x: 100, y: 100, hp: 50, facing: 0 }],
    ]);
    const visitCtx = {
      ...f.ctx,
      sender: id(9),
      db: {
        ...f.db,
        player: {
          identity: { find: (who: any) => players.get(who.toHexString()) ?? null },
          iter: () => players.values(),
        },
        homeReturnLocation: {
          identity: { find: () => null, insert: () => {}, update: () => {}, delete: () => {} },
        },
      },
    };
    const deps = {
      transitionPlayerMap: (_c: any, current: any, mapId: string) => {
        current.mapId = mapId;
        movedTo.push({ who: current.identity.toHexString(), mapId });
        return current;
      },
      persistWorldLocation: () => {},
    };

    enterGuildHall(visitCtx, players.get(id(9).toHexString()), hallMap, 100, 100, deps);
    expect(players.get(id(9).toHexString()).mapId).toBe(hallMap);
    expect(() => enterGuildHall(visitCtx, players.get(id(9).toHexString()), guildHallMapId(999999n), 100, 100, deps)).toThrow(/no longer exists/i);

    // Disbanding the guild evicts visitors back to Town.
    guildHallMemberLeft(visitCtx, id(1), alpha, true, deps);
    expect(players.get(id(9).toHexString()).mapId).toBe("town");
    expect(movedTo.at(-1)?.mapId).toBe("town");
  });
});
