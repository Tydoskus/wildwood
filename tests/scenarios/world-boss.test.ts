import { scenarioWorld, type ScenarioPlayer } from "./harness/server";
import { setGems } from "./harness/economy";
import { BASE_INVENTORY_SLOT_CAPACITY, MAX_GEM_BALANCE } from "../../shared/gems";
import { EQUIPMENT_DROP_ITEM_IDS } from "../../shared/items";
import { GRADE_EQUIPMENT_IDS, gradeOf } from "../../shared/grade-equipment";
import { describe, expect, it, vi } from "vitest";
import * as raid from "../../shared/world-boss";
import { DRAGON_MAP, DRAGON_FIELD, dragonDanger } from "../../shared/dragon-field";
import { TOWN_ARRIVAL } from "../../shared/town";
import { WORLD_BOSS, RAID_ACTION, dragonAttack, worldBossClock } from "../../shared/world-boss";

const start = Date.UTC(2026, 11, 24, 20, 0, 0);
const round = worldBossClock(start).round;
function join(p: ScenarioPlayer, action: number = RAID_ACTION.strike) {
  if (p.row("player").mapId === "town") p.call("changeMap", { mapId: DRAGON_MAP, ...TOWN_ARRIVAL });
  p.call("playWorldBoss", { round, lane: action });
}
function move(p: ScenarioPlayer, second: number, exposed = false) {
  const { marks } = dragonAttack(round, Math.ceil(second / WORLD_BOSS.beat));
  for (const d of [130, 250]) for (let i = 0; i < 32; i++) {
    const x = DRAGON_FIELD.boss.x + d * Math.sin(Math.PI * i / 16);
    const y = DRAGON_FIELD.boss.y + d * Math.cos(Math.PI * i / 16);
    if (dragonDanger(marks, { x, y }) !== exposed) continue;
    p.patch("playerMotion", { x, y, moving: false, vx: 0, vy: 0 });
    return;
  }
  throw new Error("Missing dodge point");
}
const gold = (p: ScenarioPlayer) => Number(p.view("my_gold")[0]?.gold ?? 0);
const gems = (p: ScenarioPlayer) => p.row("playerGemWallet")?.balance ?? 0n;
const shards = (p: ScenarioPlayer) => p.rows("playerOre").find((ore: { oreId: string }) => ore.oreId === "starshard")?.count ?? 0;
const status = (p: ScenarioPlayer) => p.view("my_world_boss")[0];
function town(world: ReturnType<typeof scenarioWorld>, name: string) {
  const p = world.join(name);
  p.patch("player", { mapId: "town", ...TOWN_ARRIVAL });
  return p;
}

describe("server-wide Dragon", () => {
  it("requires Town and a live event, and keeps the previous Fight destination", () => {
    const w = scenarioWorld({ start });
    const p = w.join("Robin");
    const campaign = p.row("player");
    const request = { mapId: DRAGON_MAP, ...TOWN_ARRIVAL };
    expect(p.refusal("changeMap", request)).toBeTruthy();
    p.call("changeMap", { mapId: "town", x: campaign.x, y: campaign.y });
    expect(p.refusal("playWorldBoss", { round, lane: RAID_ACTION.strike })).toBeTruthy();
    join(p, RAID_ACTION.present);
    expect(p.row("playerMotion")).toMatchObject({ mapId: DRAGON_MAP, ...DRAGON_FIELD.arrival });
    p.call("changeMap", { mapId: "town", ...DRAGON_FIELD.arrival });
    expect(p.row("homeReturnLocation")).toMatchObject({ mapId: campaign.mapId, x: campaign.x, y: campaign.y });
    w.advance(601000);
    expect(p.refusal("changeMap", request)).toBeTruthy();
    p.call("changeMap", { mapId: "town", ...TOWN_ARRIVAL });
    expect(p.row("player").mapId).toBe(campaign.mapId);
  });

  it("uses live player positions for poison and gives no damage for watching or attacking from the exit", () => {
    const w = scenarioWorld({ start });
    const p = town(w, "Birch"), q = town(w, "Oak");
    join(p, RAID_ACTION.present);
    join(q, RAID_ACTION.present);
    move(p, 6);
    move(q, 6, true);
    w.advance(6000);
    w.runDue(["worldBossTick"]);
    expect(status(p)).toMatchObject({ health: 100, damage: 0, dodges: 1, seconds: 0 });
    expect(status(q).health).toBeLessThan(100);
    const { x, y } = DRAGON_FIELD.exit;
    p.patch("playerMotion", { x, y });
    join(p);
    w.advance(1000);
    w.runDue(["worldBossTick"]);
    expect(status(p).hp).toBe(WORLD_BOSS.hp);
  });

  it.each(["normal", "refined", "full", "duplicate", "none"])("settles exactly one gear draw even on a retry (%s)", (kind) => {
    const w = scenarioWorld({ start });
    const players = Array.from({ length: 10 }, (_, i) => town(w, "Raider" + i));
    const winner = players[9];
    if (kind === "full") {
      winner.patch("playerProgress", {
        inventoryJson: JSON.stringify(EQUIPMENT_DROP_ITEM_IDS.slice(0, BASE_INVENTORY_SLOT_CAPACITY + 5)),
      });
    } else if (kind === "duplicate") {
      winner.patch("playerProgress", {
        inventoryJson: JSON.stringify(GRADE_EQUIPMENT_IDS.filter((id) => gradeOf(id) === "eternal")),
      });
    }
    players.forEach((p) => join(p));
    w.setup((ctx) => ctx.db.worldBoss.id.update({ ...ctx.db.worldBoss.id.find(1)!, hp: 1 }));
    const refine = kind === "normal" ? 0 : 10;
    const draw = vi.spyOn(raid, "rollRaidGear").mockImplementationOnce((group) => {
      expect(group.length).toBe(players.length);
      return kind === "none"
        ? null
        : { winner: group.find((p) => (p as { identity: typeof winner.identity }).identity.isEqual(winner.identity))!, refine };
    });
    try {
      w.advance(1000);
      w.runDue(["worldBossTick"]);
      w.asModule("pulseWorldBoss");
      expect(draw).toHaveBeenCalledTimes(1);
    } finally {
      draw.mockRestore();
    }
    const result = status(winner);
    expect(players.filter((p) => status(p).wonGear)).toHaveLength(kind === "none" ? 0 : 1);
    expect(players.every((p) => status(p).gearName === result.gearName && status(p).gold === 1)).toBe(true);
    const mail = players.flatMap((p) => p.rows("playerMail")).filter((m) => m.key === "world-boss-" + round);
    const announcements = [...w.db.chatAnnouncement.iter()].filter((row) => row.kind === "world-boss");
    if (kind === "none") {
      expect(result.gearName).toBe("");
      expect(mail).toHaveLength(0);
      expect(announcements).toHaveLength(0);
      expect(w.db.chatMessage.count()).toBe(0n);
      return;
    }
    expect(announcements).toHaveLength(1);
    const line = w.db.chatMessage.id.find(announcements[0].messageId);
    expect(line.sender.isEqual(winner.identity)).toBe(true);
    expect(line.senderName).toBe(result.gearWinner);
    expect(line.message).toBe(`Won ${result.gearName} from the Christmas Dragon!`);
    expect(w.db.publicChatCursor.id.find(0).lastId).toBe(line.id);
    expect(w.db.chatMessage.count()).toBe(1n);
    expect(result.wonGear).toBe(true);
    expect(result.gearName).toMatch(/^Eternal /);
    expect(result.gearName.endsWith(" ★10")).toBe(Boolean(refine));
    expect(mail).toHaveLength(1);
    expect(mail[0].body).toContain(result.gearName);
    if (kind === "full") {
      expect(result.inCollection).toBe(true);
      expect(winner.rows("exchangeCollect")).toMatchObject([{ refine: 10, count: 0 }]);
      winner.patch("playerProgress", { inventoryJson: "[]" });
      winner.call("collectExchange");
      winner.call("collectExchange");
      expect(winner.rows("exchangeCollect")).toHaveLength(0);
    }
    if (kind === "duplicate") {
      expect(winner.rows("playerEquipmentCopy")).toHaveLength(1);
      expect(winner.rows("playerCopyRefine")).toMatchObject([{ level: 10 }]);
    } else {
      const gear = JSON.parse(winner.progress().inventoryJson).filter((id: string) => gradeOf(id) === "eternal");
      expect(gear).toHaveLength(1);
      expect(winner.rows("playerItemRefine").find((r) => r.itemId === gear[0])?.level ?? 0).toBe(refine);
    }
  });

  it("resolves simultaneous hits from fresh and advanced characters and awards each contributor once", () => {
    const w = scenarioWorld({ start });
    const first = town(w, "Anne"),
      last = town(w, "Bob");
    last.patch("playerProgress", { damage: 1e12, maxHp: 1e12 });
    const initial = [gold(first), gold(last)];
    const bonuses = [first, last].map((p) => ({ gems: gems(p), shards: shards(p) }));
    join(first);
    join(last);
    expect(status(first).hp).toBe(WORLD_BOSS.hp);
    let seconds = 0;
    for (; seconds < 450 && status(first).hp > 0; seconds++) {
      w.advance(500);
      for (const player of [first, last]) {
        if ((seconds + 1) % WORLD_BOSS.beat === 0) move(player, seconds + 1);
        join(player);
      }
      w.advance(500);
      w.runDue(["worldBossTick"]);
    }
    const a = status(first),
      b = status(last);
    expect(a.hp).toBe(0);
    expect(a.hp).toBe(b.hp);
    expect(a.damage + b.damage).toBeCloseTo(WORLD_BOSS.hp);
    expect(b.damage).toBeGreaterThan(a.damage);
    expect(a.damage).toBeGreaterThan(WORLD_BOSS.hp * 0.2);
    expect(seconds).toBeGreaterThan(60);
    expect(seconds).toBeLessThan(WORLD_BOSS.duration);
    expect(a.dodges).toBeGreaterThan(0);
    expect(first.refusal("playWorldBoss", { round, lane: 1 })).toBeTruthy();
    expect(w.db.worldBossTick.scheduledId.find(1n)).toBeNull();
    w.asModule("pulseWorldBoss");
    [first, last].forEach((p, i) => {
      expect(gems(p) - bonuses[i].gems).toBe(2n);
      expect(shards(p) - bonuses[i].shards).toBe(2);
      expect(status(p)).toMatchObject({ gold: 24, starshards: 2, gems: 2 });
      expect(w.db.gemTransaction.externalReference.find("world-boss:" + round + ":" + p.hex)?.delta).toBe(2n);
    });
    expect([gold(first) - initial[0], gold(last) - initial[1]]).toEqual([WORLD_BOSS.gold, WORLD_BOSS.gold]);
  });

  it("settles a shared win even when one player has a full Gem wallet", () => {
    const w = scenarioWorld({ start });
    const full = town(w, "Reed"),
      other = town(w, "Willow");
    setGems(w, full, MAX_GEM_BALANCE);
    const before = gems(other);
    join(full);
    join(other);
    for (let i = 0; i < 10; i++) {
      if (i === 9) w.storage.transaction(() => w.db.worldBoss.id.update({ ...w.db.worldBoss.id.find(1)!, hp: 1 }));
      join(full);
      join(other);
      w.advance(1000);
      w.runDue(["worldBossTick"]);
    }
    expect(status(full)).toMatchObject({ hp: 0, gold: 12, starshards: 1, gems: 0 });
    expect(gems(full)).toBe(MAX_GEM_BALANCE);
    expect(status(other)).toMatchObject({ hp: 0, gold: 12, starshards: 1, gems: 1 });
    expect(gems(other) - before).toBe(1n);
  });

  it("never lets the client award hits, advance the clock, reset HP or replay an expired event", () => {
    const w = scenarioWorld({ start }),
      p = town(w, "Lin");
    join(p);
    for (let i = 0; i < 60; i++) join(p);
    expect(p.refusal("pulseWorldBoss", {})).toBeTruthy();
    expect(status(p).hp).toBe(WORLD_BOSS.hp);
    w.advance(1000);
    w.runDue(["worldBossTick"]);
    const hp = status(p).hp;
    expect(hp).toBeLessThan(WORLD_BOSS.hp);
    join(p, RAID_ACTION.leave);
    w.advance(1000);
    w.runDue(["worldBossTick"]);
    expect(status(p).hp).toBe(hp);
    join(p);
    expect(status(p).seconds).toBe(1);
    w.advance(9000);
    w.runDue(["worldBossTick"]);
    expect(status(p).hp).toBe(hp);
    w.advance(600000);
    expect(p.refusal("playWorldBoss", { round, lane: 0 })).toBeTruthy();
    w.advance(WORLD_BOSS.periodMs - 611000);
    p.call("playWorldBoss", { round: round + 1, lane: 0 });
    expect(status(p).hp).toBe(WORLD_BOSS.hp);
    expect(status(p).damage).toBe(0);
    p.patch("player", { mapId: "tutorial_forest" });
    expect(p.refusal("playWorldBoss", { round: round + 1, lane: 2 })).toBeTruthy();
  });

  it("pays a late entrant only for seconds alive and keeps prior credit when a player goes offline", () => {
    const w = scenarioWorld({ start });
    const early = town(w, "Pine"),
      late = town(w, "Fern");
    const before = [gold(early), gold(late)];
    join(early);
    for (let i = 0; i < 25; i++) {
      if ((i + 1) % WORLD_BOSS.beat === 0) move(early, i + 1);
      join(early);
      w.advance(1000);
      w.runDue(["worldBossTick"]);
    }
    const boss = w.db.worldBoss.id.find(1)!;
    w.storage.transaction(() => w.db.worldBoss.id.update({ ...boss, hp: 1 }));
    join(early, RAID_ACTION.leave);
    join(late);
    expect(status(late).hp).toBe(1);
    w.advance(1000);
    w.runDue(["worldBossTick"]);
    expect(status(late).damage).toBe(1);
    expect(status(late)).toMatchObject({ gold: 1, starshards: 0, gems: 0 });
    expect(status(early)).toMatchObject({ gold: 24, starshards: 2, gems: 2 });
    expect(gold(early) - before[0]).toBe(WORLD_BOSS.gold);
    expect(gold(late) - before[1]).toBe(1);
    expect(w.db.worldBossTick.count()).toBe(0n);
  });
});
