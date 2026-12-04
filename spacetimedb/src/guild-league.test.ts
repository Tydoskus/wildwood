import { describe, expect, it, vi } from "vitest";
import { schema, table, t } from "../../tests/helpers/spacetime-module";
import { Identity, Timestamp, createMemoryDatabase } from "../../tests/helpers/spacetime-memory-db";
import { guildTables } from "./guild-tables";
import { guildHallTables } from "./guild-hall";
import { socialTables } from "./social-tables";
import { playerOre } from "./item-refine";
import { playerGold } from "./gold";
import { playerCard } from "./gear-cards";
import { playerMail } from "./dev-review-mail";
import { createGuildService } from "./guild-service";
import { GUILD_DAY_MICROS } from "../../shared/guilds";
import type { DuelFighter } from "../../shared/duel-combat";

vi.mock("spacetimedb/server", async () => ({
  ...(await import("../../tests/helpers/spacetime-module")),
  Range: class { constructor(public from: any = { tag: "unbounded" }, public to: any = { tag: "unbounded" }) {} },
}));

const id = (n: number) => new Identity(n.toString(16).padStart(64, "0"));
const strongFighter: DuelFighter = { maxHp: 500, damage: 80, armor: 10, regen: 0, attackRate: 1 };
const weakFighter: DuelFighter = { maxHp: 100, damage: 12, armor: 0, regen: 0, attackRate: 1 };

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
  return { db, service, stats, run, makeGuild, advanceDays };
}

describe("guild league rewards, rally, weekly payout, and guild shop", () => {
  it("awards Seals, Rating, and Hall Fund on attacks and defenses, and triggers Rally after 2 losses", () => {
    const f = createFixture();
    f.stats.set(id(1).toHexString(), strongFighter);
    f.stats.set(id(2).toHexString(), strongFighter);
    f.stats.set(id(10).toHexString(), weakFighter);
    f.stats.set(id(11).toHexString(), weakFighter);

    const alpha = f.makeGuild(1, "Alph", [2]);
    const beta = f.makeGuild(10, "Beta", [11]);

    // Alpha attacks Beta and wins.
    f.run(1, c => f.service.challenge(c, beta));
    const alphaSnap = f.run(1, c => f.service.snapshot(c));
    const betaSnap = f.run(10, c => f.service.snapshot(c));

    expect(alphaSnap.guild?.rating).toBeGreaterThan(1000);
    expect(betaSnap.guild?.rating).toBeLessThan(1000);
    expect(alphaSnap.seals).toBeGreaterThan(0);
    expect(f.run(2, c => f.service.snapshot(c)).seals).toBe(alphaSnap.seals);
    expect(betaSnap.seals).toBeGreaterThan(0);
    expect(f.db.guildHall.guildId.find(alpha)?.fund).toBeGreaterThan(0);
    expect(f.db.guildHall.guildId.find(beta)?.fund).toBeGreaterThan(0);
    expect(alphaSnap.battles[0].rewards?.attackerSeals).toBe(alphaSnap.seals);

    // Beta attacks Alpha and loses: defense pays Alpha! Beta now has 2 consecutive losses -> Rally active.
    const alphaSealsBeforeDefense = alphaSnap.seals ?? 0;
    const alphaRatingBeforeDefense = alphaSnap.guild?.rating ?? 1000;
    f.run(10, c => f.service.challenge(c, alpha));
    const alphaAfterDef = f.run(1, c => f.service.snapshot(c));
    const betaAfterLoss2 = f.run(10, c => f.service.snapshot(c));

    expect(alphaAfterDef.seals!).toBeGreaterThan(alphaSealsBeforeDefense);
    expect(alphaAfterDef.guild!.rating!).toBeGreaterThan(alphaRatingBeforeDefense);
    expect(betaAfterLoss2.guild?.lossStreak).toBe(2);
    expect(betaAfterLoss2.guild?.rallyActive).toBe(true);
  });

  it("grants weekly Rank reward after Monday reset once per member and blocks Monday joiners", () => {
    const f = createFixture();
    f.stats.set(id(1).toHexString(), strongFighter);
    f.stats.set(id(10).toHexString(), weakFighter);

    const alpha = f.makeGuild(1, "Alph");
    const beta = f.makeGuild(10, "Beta");
    f.run(1, c => f.service.challenge(c, beta));

    // Same week: no weekly reward ready yet.
    expect(f.run(1, c => f.service.snapshot(c)).weeklyReward).toBeNull();

    // Advance 7 days into the next Monday week.
    f.advanceDays(7);
    // Latecomer joining this week cannot claim last week's reward.
    f.run(3, c => f.service.join(c, alpha));
    expect(f.run(3, c => f.service.snapshot(c)).weeklyReward).toBeNull();
    expect(() => f.run(3, c => f.service.claimWeeklyReward(c))).toThrow("No weekly guild reward");

    const beforeClaim = f.run(1, c => f.service.snapshot(c));
    expect(beforeClaim.weeklyReward?.ready).toBe(true);
    const payout = beforeClaim.weeklyReward!.seals;
    const sealsBefore = beforeClaim.seals ?? 0;

    f.run(1, c => f.service.claimWeeklyReward(c));
    const afterClaim = f.run(1, c => f.service.snapshot(c));
    expect(afterClaim.seals).toBe(sealsBefore + payout);
    expect(afterClaim.weeklyReward?.ready).toBe(false);
    expect(afterClaim.weeklyReward?.claimed).toBe(true);

    // Double claim refused.
    expect(() => f.run(1, c => f.service.claimWeeklyReward(c))).toThrow("already claimed");
  });

  it("enforces Guild Shop Seal cost & weekly limits and delivers Starshards, Gold, and Card Packs", () => {
    const f = createFixture();
    f.stats.set(id(1).toHexString(), strongFighter);
    f.stats.set(id(10).toHexString(), weakFighter);
    const alpha = f.makeGuild(1, "Alph");
    const beta = f.makeGuild(10, "Beta");
    // Give player 1 enough Seals via battles + seeded wallet.
    f.run(1, c => f.service.challenge(c, beta));
    const wallet = f.db.playerGuildSeals.identity.find(id(1));
    f.db.playerGuildSeals.identity.update({ ...wallet, seals: 300 });

    // Buy Starshards x5 (45 Seals) -> delivered to playerOre.
    f.run(1, c => f.service.buyShopItem(c, "starshard_pack"));
    expect(f.db.playerOre.key.find(`${id(1).toHexString()}:starshard`)?.count).toBe(5);
    expect(f.run(1, c => f.service.snapshot(c)).seals).toBe(255);

    // Buy Gold Pouch (25 Seals) -> delivered to playerGold.
    f.run(1, c => f.service.buyShopItem(c, "gold_pouch"));
    expect(f.db.playerGold.identity.find(id(1))?.gold).toBe(25_000n);

    // Buy Card Pack (60 Seals) -> delivered to playerCard.
    f.run(1, c => f.service.buyShopItem(c, "card_pack"));
    expect([...f.db.playerCard.identity.filter(id(1))].length).toBe(1);

    // Buy 2 more Card Packs to hit weeklyLimit (3), then 4th purchase is rejected.
    f.run(1, c => f.service.buyShopItem(c, "card_pack"));
    f.run(1, c => f.service.buyShopItem(c, "card_pack"));
    f.db.playerGuildSeals.identity.update({ ...f.db.playerGuildSeals.identity.find(id(1)), seals: 200 });
    expect(() => f.run(1, c => f.service.buyShopItem(c, "card_pack"))).toThrow("Weekly purchase limit");

    // Weekly cap resets next Monday.
    f.advanceDays(7);
    f.run(1, c => f.service.buyShopItem(c, "card_pack"));
    expect(f.run(1, c => f.service.snapshot(c)).shop?.find(item => item.id === "card_pack")?.bought).toBe(1);
    expect(alpha).toBeTruthy();
  });
});
