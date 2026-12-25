import { ScheduleAt, type Identity } from "spacetimedb";
import { SenderError, table, t } from "spacetimedb/server";
import type db from "./index";
import type { ModuleReducerCtx as Ctx } from "./index";
import type { FightStrength } from "../../shared/dungeon-stats";
import { WORLD_BOSS, RAID_ACTION, advanceRaid, newRaider, raidRewards, rollRaidGear, worldBossClock } from "../../shared/world-boss";
import { GRADE_EQUIPMENT_IDS, gradeOf } from "../../shared/grade-equipment";
import { itemDisplayName } from "../../shared/items";
import { isSkillWeapon, rollWeaponSkills } from "../../shared/weapon-skills";
import { EXCHANGE_NAME } from "../../shared/exchange";
import { MAX_GEM_BALANCE } from "../../shared/gems";
import { DRAGON_MAP, inDragonReach } from "../../shared/dragon-field";
import { playerWithMotion } from "./presence-runtime";
import { addGold } from "./gold";
import { addOres, oreCount } from "./item-refine";
import { applyGemBalanceChange } from "./gem-wallet";
import { toCollect } from "./exchange";
import { inventoryForProgress, restoreItemToProgress } from "./progress-helpers";
import { writeProgressAndPresentation } from "./player-power";
import { luckInPlay } from "./luck-research";
import { sendPersonalMail } from "./dev-review-mail";
import { insertChatMessage } from "./chat-runtime";
import { markChatAnnouncement } from "./chat-announcement";

const leader = t.object("WorldBossLeader", {
  identity: t.identity(),
  damage: t.f64(),
  lane: t.u8(),
  hp: t.u8(),
});
const worldBoss = table(
  { name: "world_boss" },
  {
    id: t.u8().primaryKey(),
    round: t.u32(),
    hp: t.f64(),
    second: t.u32(),
    count: t.u32(),
    leaders: t.array(leader),
    gearWinner: t.string(),
    gearName: t.string(),
    inCollection: t.bool(),
  },
);
const worldBossMember = table(
  { name: "world_boss_member" },
  {
    identity: t.identity().primaryKey(),
    round: t.u32().index("btree"),
    lane: t.u8(),
    hp: t.u8(),
    recoverAt: t.u32(),
    damage: t.f64(),
    seconds: t.u32(),
    dodges: t.u32(),
    power: t.f64(),
    guard: t.f64(),
    heartbeat: t.i64(),
    gold: t.u32(),
    starshards: t.u32(),
    gems: t.u32(),
    wonGear: t.bool(),
  },
);
export const worldBossTables = { worldBoss, worldBossMember };

const snapshot = t.object("WorldBossState", {
  round: t.u32(),
  hp: t.f64(),
  count: t.u32(),
  second: t.u32(),
  leaders: t.array(
    t.object("WorldBossStanding", {
      name: t.string(),
      damage: t.f64(),
      lane: t.u8(),
      hp: t.u8(),
      mine: t.bool(),
      networkId: t.u32(),
      skinTone: t.u32(),
      headItem: t.string(),
      chestItem: t.string(),
      feetItem: t.string(),
      rightHandItem: t.string(),
      leftHandItem: t.string(),
    }),
  ),
  joined: t.bool(),
  lane: t.u8(),
  health: t.u8(),
  recoverAt: t.u32(),
  damage: t.f64(),
  seconds: t.u32(),
  dodges: t.u32(),
  gold: t.u32(),
  starshards: t.u32(),
  gems: t.u32(),
  gearWinner: t.string(),
  gearName: t.string(),
  wonGear: t.bool(),
  inCollection: t.bool(),
});

type Deps = {
  requireControllingPlayerRow: (ctx: Ctx) => { mapId: string };
  activeDuelFor: (ctx: Ctx, id: Identity) => unknown;
  combatBoundForReport: (ctx: Ctx) => { strength(): FightStrength | null };
};
const clock = (ctx: Ctx) => worldBossClock(Number(ctx.timestamp.microsSinceUnixEpoch / 1000n));
const lease = BigInt(WORLD_BOSS.presence) * 1_000_000n;

/** Clear an old round in one transaction before accepting the first entrant of the next. */
function currentRound(ctx: Ctx, round: number, elapsed: number) {
  const old = ctx.db.worldBoss.id.find(1);
  if (old?.round === round) return old;
  if (old) {
    for (const p of [...ctx.db.worldBossMember.round.filter(old.round)]) ctx.db.worldBossMember.identity.delete(p.identity);
    ctx.db.worldBoss.id.delete(1);
  }
  return ctx.db.worldBoss.insert({
    id: 1,
    round,
    hp: WORLD_BOSS.hp,
    second: Math.floor(elapsed),
    count: 0,
    leaders: [],
    gearWinner: "",
    gearName: "",
    inCollection: false,
  });
}

/** The original byte on the wire now distinguishes entering, striking and leaving.
 * The saved member's byte counts unspent seconds of weapon activity. A slow
 * starter weapon can take 1.56 seconds between hits. Faster hits never stack. */
export function worldBossAction(ctx: Ctx, round: number, lane: number, deps: Deps) {
  const player = deps.requireControllingPlayerRow(ctx);
  const now = clock(ctx);
  if (!now.open || now.round !== round) throw new SenderError("This world boss has ended.");
  const previous = ctx.db.worldBossMember.identity.find(ctx.sender);
  if (lane === RAID_ACTION.leave) {
    if (previous?.round === round) ctx.db.worldBossMember.identity.update({ ...previous, heartbeat: 0n, lane: 0 });
    return;
  }
  if (lane !== RAID_ACTION.present && lane !== RAID_ACTION.strike) throw new SenderError("Unknown boss action.");
  if (player.mapId !== DRAGON_MAP || deps.activeDuelFor(ctx, ctx.sender)) throw new SenderError("Enter the Dragon's map first.");
  const boss = currentRound(ctx, round, now.elapsed);
  if (!boss.hp) throw new SenderError("The Dragon has fallen.");
  const heartbeat = ctx.timestamp.microsSinceUnixEpoch;
  const strike = lane === RAID_ACTION.strike && inDragonReach(playerWithMotion(ctx, ctx.db.player.identity.find(ctx.sender)));
  if (previous?.round === round) {
    const credit = strike && !previous.recoverAt ? 2 : previous.heartbeat && heartbeat - previous.heartbeat <= lease ? previous.lane : 0;
    if (credit === previous.lane && heartbeat - previous.heartbeat < 120_000n) return;
    ctx.db.worldBossMember.identity.update({ ...previous, lane: credit, heartbeat });
  } else {
    const stats = deps.combatBoundForReport(ctx).strength();
    if (!stats) throw new SenderError("Load your character first.");
    ctx.db.worldBossMember.insert({
      identity: ctx.sender,
      round,
      ...newRaider(stats),
      lane: strike ? 2 : 0,
      heartbeat,
      gold: 0,
      starshards: 0,
      gems: 0,
      wonGear: false,
    });
  }
  if (!ctx.db.worldBossTick.count()) scheduleNextSecond(ctx);
}

// All clients telegraph the same integer UTC second, regardless of when the first person joined.
function scheduleNextSecond(ctx: Ctx) {
  const next = ctx.timestamp.microsSinceUnixEpoch / 1_000_000n + 1n;
  ctx.db.worldBossTick.insert({ scheduledId: 0n, scheduledAt: ScheduleAt.time(next * 1_000_000n) });
}

/** A full wallet or ore stack must never block the victory transaction for everyone else. */
function payVictory(ctx: Ctx, identity: Identity, round: number, seconds: number) {
  const rewards = raidRewards({ seconds });
  addGold(ctx, identity, rewards.gold);
  if (rewards.starshards) {
    const before = oreCount(ctx, identity, "starshard");
    addOres(ctx, identity, "starshard", rewards.starshards);
    rewards.starshards = oreCount(ctx, identity, "starshard") - before;
  }
  if (rewards.gems) {
    const balance = ctx.db.playerGemWallet.identity.find(identity)?.balance ?? 0n;
    rewards.gems = Math.max(0, Math.min(rewards.gems, Number(MAX_GEM_BALANCE - balance)));
    if (rewards.gems)
      applyGemBalanceChange(ctx, {
        identity,
        delta: BigInt(rewards.gems),
        kind: "world_boss",
        note: WORLD_BOSS.name,
        externalReference: `world-boss:${round}:${identity.toHexString()}`,
      });
  }
  return rewards;
}

const eternalGear = GRADE_EQUIPMENT_IDS.filter((id) => gradeOf(id) === "eternal");

/** Preserve the exact copy, refine and skill rolls even when its owner is offline or out of bag space. */
function awardGear(ctx: Ctx, round: number, identity: Identity, refine: number) {
  const id = eternalGear[Math.floor(ctx.random() * eternalGear.length)];
  const roll = isSkillWeapon(id) ? rollWeaponSkills(id, () => ctx.random(), luckInPlay(ctx, identity).skillLuck) : {};
  const location = toCollect(
    ctx,
    { inventoryForProgress, restoreItemToProgress, writeProgressAndPresentation },
    identity,
    id,
    0,
    JSON.stringify(roll),
    refine,
  );
  const gearName =
    itemDisplayName(id)
      .toLowerCase()
      .replace(/\b[a-z]/g, (letter) => letter.toUpperCase()) + (refine ? " ★" + refine : "");
  const gearWinner = ctx.db.playerProfile.identity.find(identity)?.displayName || "Player";
  const inCollection = location === "collection";
  const where = inCollection ? "Collect it at the " + EXCHANGE_NAME + " in Town." : "It’s in your bag.";
  sendPersonalMail(ctx, {
    key: "world-boss-" + round,
    identity,
    title: WORLD_BOSS.name,
    body: "You won " + gearName + "! " + where,
  });
  // Use the awarded copy's name and the public chat sender field, including in compact chat.
  const message = insertChatMessage(ctx, identity, gearWinner, `Won ${gearName} from the ${WORLD_BOSS.name}!`);
  markChatAnnouncement(ctx, message.id, "world-boss");
  return { gearName, gearWinner, inCollection };
}

/** Resolve one simultaneous second. A delayed tick never awards a backlog of unattended attacks. */
export function stepWorldBoss(ctx: Ctx, activeDuelFor: Deps["activeDuelFor"]) {
  if (!ctx.sender.isEqual(ctx.databaseIdentity)) throw new SenderError("Scheduler required");
  const now = clock(ctx),
    second = Math.floor(now.elapsed);
  const boss = ctx.db.worldBoss.id.find(1);
  if (!boss || boss.round !== now.round || !now.open || !boss.hp) return;
  if (second <= boss.second) return;
  const all = [...ctx.db.worldBossMember.round.filter(boss.round)];
  const active = all.filter((p) => {
    if (!p.heartbeat) return false;
    if (
      ctx.timestamp.microsSinceUnixEpoch - p.heartbeat <= lease &&
      ctx.db.player.identity.find(p.identity)?.mapId === DRAGON_MAP &&
      !activeDuelFor(ctx, p.identity)
    )
      return true;
    p.heartbeat = 0n;
    p.lane = 0;
    ctx.db.worldBossMember.identity.update(p);
    return false;
  });
  const fighters = active.map(raider => {
    const { x, y } = playerWithMotion(ctx, ctx.db.player.identity.find(raider.identity));
    const attacking = raider.lane > 0 && inDragonReach({ x, y });
    raider.lane = Math.max(0, raider.lane - (second - boss.second));
    return { raider, x, y, attacking };
  });
  const hp = advanceRaid(boss.round, second, boss.hp, fighters);
  for (const p of active) if (p.recoverAt) p.lane = 0;
  if (!hp) {
    // The zero-HP transition and all payouts commit together. The winning hit has no special award.
    const contributors = all.filter((p) => p.seconds > 0 && ctx.db.playerProfile.identity.find(p.identity));
    const prize = rollRaidGear(contributors, () => ctx.random());
    for (const p of contributors) {
      ctx.db.worldBossMember.identity.update({
        ...p,
        ...payVictory(ctx, p.identity, boss.round, p.seconds),
        wonGear: p === prize?.winner,
      });
    }
    if (prize) Object.assign(boss, awardGear(ctx, boss.round, prize.winner.identity, prize.refine));
  } else for (const p of active) ctx.db.worldBossMember.identity.update(p);
  const leaders = (hp ? active : all)
    .sort((a, b) => b.damage - a.damage)
    .slice(0, 8)
    .map(({ identity, damage, hp, lane }) => ({ identity, damage, hp, lane }));
  ctx.db.worldBoss.id.update({ ...boss, second, hp, count: active.length, leaders });
  if (hp && active.length) scheduleNextSecond(ctx);
}

export function registerWorldBoss(module: typeof db, deps: Deps) {
  const playWorldBoss = module.reducer({ round: t.u32(), lane: t.u8() }, (ctx, args) =>
    worldBossAction(ctx, args.round, args.lane, deps),
  );
  const myWorldBoss = module.view({ public: true }, t.option(snapshot), (ctx) => {
    const b = ctx.db.worldBoss.id.find(1);
    if (!b) return undefined;
    const me = ctx.db.worldBossMember.identity.find(ctx.sender);
    return {
      round: b.round,
      hp: b.hp,
      count: b.count,
      second: b.second,
      leaders: b.leaders.map(({ identity, damage, hp, lane }) => {
        const look = ctx.db.playerMotionIdentity.identity.find(identity);
        return {
          name: look?.displayName ?? ctx.db.playerProfile.identity.find(identity)?.displayName ?? "Player",
          networkId: look?.networkId ?? 0,
          skinTone: look?.skinTone ?? 0,
          headItem: look?.headItem ?? "",
          chestItem: look?.chestItem ?? "",
          feetItem: look?.feetItem ?? "",
          rightHandItem: look?.rightHandItem ?? "",
          leftHandItem: look?.leftHandItem ?? "",
          mine: identity.isEqual(ctx.sender),
          damage,
          hp,
          lane,
        };
      }),
      joined: Boolean(me && me.heartbeat > 0n),
      lane: me?.lane ?? 2,
      health: me?.hp ?? 100,
      recoverAt: me?.recoverAt ?? 0,
      damage: me?.damage ?? 0,
      seconds: me?.seconds ?? 0,
      dodges: me?.dodges ?? 0,
      gold: me?.gold ?? 0,
      starshards: me?.starshards ?? 0,
      gems: me?.gems ?? 0,
      gearName: b.gearName,
      gearWinner: b.gearWinner,
      wonGear: me?.wonGear ?? false,
      inCollection: Boolean(me?.wonGear && b.inCollection),
    };
  });
  return { playWorldBoss, myWorldBoss };
}
