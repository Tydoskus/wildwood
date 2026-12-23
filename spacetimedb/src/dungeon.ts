// The Rootbound Hollow: each player's own cave, its enemies run here a few times a second while someone is inside.
import { ScheduleAt } from "spacetimedb";
import { SenderError, table, t } from "spacetimedb/server";
import type spacetimedbType from "./index";
import type { ModuleReducerCtx } from "./index";
import {
  DUNGEON_ARRIVAL, DUNGEON_BOSS_INDEX, DUNGEON_DOOR, DUNGEON_DOOR_MAP_ID, DUNGEON_LOOK, DUNGEON_LOOT, DUNGEON_RUN_KEPT_MS,
  DUNGEON_SPAWNS, dungeonMapIdFor, isDungeonMap, keepInCave, type DungeonAttackKind, type DungeonFoeKind,
} from "../../shared/dungeon";
import { dungeonGateOpen, spawnDungeonFoe, stepDungeon, type DungeonFoe, type DungeonFoeState, type DungeonPlayer } from "../../shared/dungeon-simulation";
import { dungeonFoeReward, dungeonFoeSize, type FightStrength } from "../../shared/dungeon-stats";
import { dungeonDay, endlessDepth, kingWinPays, repeatsLeft, STARSHARD_REPEATS } from "../../shared/dungeon-depth";
import { enteredKingRank, KING_MAX_RANK, kingRank, nextKingRank } from "../../shared/king-ranks";
import { campaignComplete } from "../../shared/prestige";
import { CAMPAIGN_MAPS } from "../../shared/campaign-registry";
import { highestCampaignMap } from "../../shared/equipment-access";
import { mapGoldFactor } from "../../shared/gold";
import { PLAYER_RADIUS } from "../../shared/rules";
import { portalArrival } from "../../shared/map-gateways";
import { GRADE_ORES, tierGrade } from "../../shared/refine";
import { keepsCombatProfile } from "./combat-profile";
import { awardDrops } from "./enemy-loot-award";
import { dungeonFoeRows as foeRows } from "./dungeon-places";
import { addGold } from "./gold";
import { addOres } from "./item-refine";
import { ensurePlayerLifetime } from "./player-power";
import { requireScheduler } from "./presence-runtime";
import { updateSnapshotRow } from "./snapshot-row-writes";
import { readPlayerProgress } from "./wide-stats";

type Ctx = any;
const TICK_MICROS = 200_000n;
/** The longest straight walk the cave has room for. */
const MOST_WALKED_SECONDS = 12;
const now = (ctx: Ctx): bigint => ctx.timestamp.microsSinceUnixEpoch;

const dungeonRun = table({ name: "dungeon_run", public: true }, {
  mapId: t.string().primaryKey(),
  owner: t.identity().unique(),
  /** The furthest campaign map its owner had open: what its kills pay by. */
  level: t.u32(),
  startedAt: t.u64(),
  steppedAt: t.u64(),
  clearedAt: t.u64(),
  /** The King's rank in it, and its owner's furthest Endless map when it started (0 before Endless). */
  depth: t.u32().default(0),
  own: t.u32().default(0),
});
/** The highest King's rank each player has beaten: the rank of the roots that fight for them. Kept through Prestige. */
const playerKingRank = table({ name: "player_king_rank", public: true }, {
  identity: t.identity().primaryKey(),
  rank: t.u32(),
  reachedAt: t.timestamp(),
  /** The UTC day of the last repeat that paid Starshards, and how many did that day. */
  repeatDay: t.u32().default(0),
  repeats: t.u32().default(0),
});
/** The relic the cave's first version gave: no longer raised, still worn by those who have one. */
const playerDungeonRelic = table({ name: "player_dungeon_relic", public: true }, {
  identity: t.identity().primaryKey(),
  level: t.u32(),
  /** The deepest cleared. */
  deepest: t.u32(),
  reachedAt: t.timestamp(),
  /** The UTC day of the last repeat that paid Starshards, and how many did that day. */
  repeatDay: t.u32().default(0),
  repeats: t.u32().default(0),
});
/** The King's rank a player picked at the door, until the cave starts at it. */
const dungeonPick = table({ name: "dungeon_pick", public: false }, {
  identity: t.identity().primaryKey(),
  depth: t.u32(),
});
const dungeonFoe = table({ name: "dungeon_foe", public: true }, {
  key: t.string().primaryKey(),
  mapId: t.string().index("btree"),
  index: t.u8(),
  hp: t.f64(),
  maxHp: t.f64(),
  damage: t.f64(),
  rewardType: t.string(),
  rewardAmount: t.f64(),
  x: t.f32(),
  y: t.f32(),
  state: t.string(),
  attack: t.string(),
  aimX: t.f32(),
  aimY: t.f32(),
  attackCount: t.u32(),
  /** When its wind-up or rest ends, and when it may attack again. */
  until: t.u64(),
  readyAt: t.u64(),
});
/** Everyone inside, and how much damage each may still report. */
const dungeonMember = table({ name: "dungeon_member", public: false }, {
  identity: t.identity().primaryKey(),
  mapId: t.string().index("btree"),
  budget: t.f64(),
  budgetAt: t.u64(),
});
/** What the boss gave each player inside, kept until the cave starts over. */
const dungeonLoot = table({ name: "dungeon_loot", public: true }, {
  key: t.string().primaryKey(),
  mapId: t.string().index("btree"),
  identity: t.identity(),
  gold: t.u32(),
  oreId: t.string(),
  ore: t.u32(),
  itemId: t.string(),
  starshards: t.u32().default(0),
  /** The King's rank just beaten for the first time, or 0. */
  relicLevel: t.u32().default(0),
});
const dungeonTick = (step: () => any) => table({ name: "dungeon_tick", scheduled: step }, {
  scheduledId: t.u64().primaryKey().autoInc(),
  scheduledAt: t.scheduleAt(),
  mapId: t.string().index("btree"),
});
export const dungeonTables = (step: () => any) => ({ dungeonRun, playerKingRank, playerDungeonRelic, dungeonPick, dungeonFoe, dungeonMember, dungeonLoot, dungeonTick: dungeonTick(step) });

const foeKey = (mapId: string, index: number) => `${mapId}:${index}`;
const seconds = (until: bigint, at: bigint) => until > at ? Number(until - at) / 1e6 : 0;

function loadFoe(row: any, at: bigint): DungeonFoe {
  return { index: row.index, kind: DUNGEON_SPAWNS[row.index].kind, state: row.state as DungeonFoeState, x: row.x, y: row.y, hp: row.hp, maxHp: row.maxHp,
    timer: seconds(row.until, at), cooldown: seconds(row.readyAt, at), attack: row.attack as DungeonAttackKind | "", aimX: row.aimX, aimY: row.aimY,
    attackCount: row.attackCount };
}
/** A time kept as it was unless the step really moved it, so a resting foe's row is not written every step. */
const keptTime = (left: number, before: bigint, at: bigint) => {
  if (left <= 0) return before > at ? at : before;
  const next = at + BigInt(Math.round(left * 1e6)), moved = next - before;
  return moved > -50_000n && moved < 50_000n ? before : next;
};

function clearRun(ctx: Ctx, mapId: string) {
  for (const row of foeRows(ctx, mapId)) ctx.db.dungeonFoe.key.delete(row.key);
  for (const row of [...ctx.db.dungeonLoot.mapId.filter(mapId)]) ctx.db.dungeonLoot.key.delete(row.key);
  for (const row of [...ctx.db.dungeonTick.mapId.filter(mapId)]) ctx.db.dungeonTick.scheduledId.delete(row.scheduledId);
  ctx.db.dungeonRun.mapId.delete(mapId);
}

/** The furthest Endless map open to this player; 0 before Endless. */
function endlessFor(ctx: Ctx, identity: any) {
  const progress = readPlayerProgress(ctx, identity);
  return endlessDepth(progress && campaignComplete(progress.bossRewardClaims) ? (ctx.db.proceduralProgress.identity.find(identity)?.completed ?? 0) + 1 : 0);
}
const bestKingRank = (ctx: Ctx, identity: any): number => ctx.db.playerKingRank.identity.find(identity)?.rank ?? 0;

const FALLBACK_STRENGTH: FightStrength = Object.freeze({ dps: 10, bossDamage: 1, maxHp: 100, armor: 0, regen: 0 });
/** Set as the module loads: entering the cave reads the player's strength as a hit report does. */
let combatFor: DungeonDeps["combatBoundForReport"] | null = null;

function startRun(ctx: Ctx, mapId: string, rank: number) {
  const level = highestCampaignMap(readPlayerProgress(ctx, ctx.sender) ?? {}), at = now(ctx), own = endlessFor(ctx, ctx.sender);
  const strength = combatFor?.(ctx).strength() ?? FALLBACK_STRENGTH;
  ctx.db.dungeonRun.insert({ mapId, owner: ctx.sender, level, startedAt: at, steppedAt: at, clearedAt: 0n, depth: rank, own });
  const stats = new Map<DungeonFoeKind, ReturnType<typeof dungeonFoeSize> & ReturnType<typeof dungeonFoeReward>>();
  DUNGEON_SPAWNS.forEach(({ kind }, index) => {
    if (!stats.has(kind)) stats.set(kind, { ...dungeonFoeSize(kind, strength, rank), ...dungeonFoeReward(kind, level, own) });
    const { hp, damage, rewardType, rewardAmount } = stats.get(kind)!, foe = spawnDungeonFoe(index, hp);
    ctx.db.dungeonFoe.insert({ key: foeKey(mapId, index), mapId, index, hp, maxHp: hp, damage, rewardType, rewardAmount, x: foe.x, y: foe.y,
      state: foe.state, attack: "", aimX: 0, aimY: 0, attackCount: 0, until: 0n, readyAt: 0n });
  });
}

/** How much stronger than its foes were sized to a player may get before the foes grow with them. */
const OUTGROWN = 1.2;
/** Grows the foes still standing when a player got stronger since they came in, so walking in unarmed gains nothing. */
function growFoes(ctx: Ctx, rows: any[], strength: FightStrength | null, rank: number) {
  if (!strength) return;
  for (const row of rows) {
    if (row.state === "dead") continue;
    const { hp, damage } = dungeonFoeSize(DUNGEON_SPAWNS[row.index].kind, strength, rank);
    if (hp <= row.maxHp * OUTGROWN) continue;
    ctx.db.dungeonFoe.key.update(Object.assign(row, { hp: row.hp * hp / row.maxHp, maxHp: hp, damage: Math.max(row.damage, damage) }));
  }
}

/** Counts the caller in, and starts the cave's clock when nobody else has. */
function joinRun(ctx: Ctx, mapId: string) {
  const member = ctx.db.dungeonMember.identity.find(ctx.sender);
  const row = { identity: ctx.sender, mapId, budget: 0, budgetAt: now(ctx) };
  if (!member) ctx.db.dungeonMember.insert(row);
  else if (member.mapId !== mapId) ctx.db.dungeonMember.identity.update(row);
  if (ctx.db.dungeonTick.mapId.filter(mapId)[Symbol.iterator]().next().done) {
    const run = ctx.db.dungeonRun.mapId.find(mapId);
    if (run) ctx.db.dungeonRun.mapId.update({ ...run, steppedAt: now(ctx) });
    ctx.db.dungeonTick.insert({ scheduledId: 0n, scheduledAt: ScheduleAt.interval(TICK_MICROS), mapId });
  }
}

type TravelDeps = {
  transitionPlayerMap: (ctx: Ctx, current: any, mapId: string, arrival: { x: number; y: number }) => any;
  persistWorldLocation: (ctx: Ctx, player: any) => void;
};

/** `change_map` into the caller's own cave, from its door outside the Town. */
export function enterDungeon(ctx: Ctx, current: any, mapId: string, x: number, y: number, deps: TravelDeps) {
  if (mapId !== dungeonMapIdFor(ctx.sender.toHexString())) throw new SenderError("That cave is someone else's.");
  if (current.hp <= 0) throw new SenderError("Respawn before travelling.");
  if (current.mapId !== DUNGEON_DOOR_MAP_ID || Math.hypot(x - DUNGEON_DOOR.x, y - DUNGEON_DOOR.y) > DUNGEON_DOOR.serverReach) throw new SenderError("Move closer to the cave.");
  const run = ctx.db.dungeonRun.mapId.find(mapId), picked = ctx.db.dungeonPick.identity.find(ctx.sender)?.depth ?? 0;
  const rank = enteredKingRank(bestKingRank(ctx, ctx.sender), picked);
  if (picked) ctx.db.dungeonPick.identity.delete(ctx.sender);
  // A cave left half done goes on, unless another rank was picked. One from before the King had ranks starts over.
  const over = run && (run.clearedAt > 0n || now(ctx) - run.steppedAt > BigInt(DUNGEON_RUN_KEPT_MS) * 1000n || run.depth < 1 || run.depth > KING_MAX_RANK);
  if (over || run && picked && run.depth !== rank) clearRun(ctx, mapId);
  if (!ctx.db.dungeonRun.mapId.find(mapId)) startRun(ctx, mapId, rank);
  deps.transitionPlayerMap(ctx, current, mapId, DUNGEON_ARRIVAL);
  joinRun(ctx, mapId);
  deps.persistWorldLocation(ctx, ctx.db.player.identity.find(ctx.sender));
}

/** Out of the cave: always back in front of its door, at the point the client works out too. */
export function leaveDungeon(ctx: Ctx, current: any, mapId: string, x: number, y: number, deps: TravelDeps) {
  if (mapId !== DUNGEON_DOOR_MAP_ID) throw new SenderError("Maps are not connected.");
  if (current.hp <= 0) throw new SenderError("Respawn before travelling.");
  deps.transitionPlayerMap(ctx, current, DUNGEON_DOOR_MAP_ID, portalArrival(DUNGEON_DOOR, { x, y }));
}

/** Caves nobody has been in for their kept time. */
export function pruneIdleDungeons(ctx: Ctx) {
  const limit = now(ctx) - BigInt(DUNGEON_RUN_KEPT_MS) * 1000n;
  for (const run of [...ctx.db.dungeonRun.iter()] as any[]) {
    if (run.steppedAt < limit && ![...ctx.db.dungeonMember.mapId.filter(run.mapId)].some(member => ctx.db.player.identity.find(member.identity)?.mapId === run.mapId)) clearRun(ctx, run.mapId);
  }
  // Foes whose run went with its owner's account.
  for (const foe of [...ctx.db.dungeonFoe.iter()] as any[]) if (!ctx.db.dungeonRun.mapId.find(foe.mapId)) ctx.db.dungeonFoe.key.delete(foe.key);
}

/** Where a player is now: a walking one sends nothing until they turn or stop, so they are walked on from there, to the wall at most. */
function standsAt(motion: any, at: bigint, open: boolean) {
  const ahead = motion.moving ? Math.min(MOST_WALKED_SECONDS, Math.max(0, Number(at - motion.lastInputAt.microsSinceUnixEpoch) / 1e6)) : 0;
  return keepInCave(motion.x + motion.vx * ahead, motion.y + motion.vy * ahead, PLAYER_RADIUS, open);
}

/** Where each player inside stands now; those who left are taken off the list. */
function membersInside(ctx: Ctx, mapId: string, open: boolean) {
  const inside: { identity: any; at: DungeonPlayer }[] = [], at = now(ctx);
  for (const member of [...ctx.db.dungeonMember.mapId.filter(mapId)] as any[]) {
    const player = ctx.db.player.identity.find(member.identity), motion = ctx.db.playerMotion.identity.find(member.identity);
    if (player?.mapId !== mapId || !motion || motion.mapId !== mapId) { ctx.db.dungeonMember.identity.delete(member.identity); continue; }
    inside.push({ identity: member.identity, at: { ...standsAt(motion, at, open), alive: player.hp > 0 } });
  }
  return inside;
}

function stepRun(ctx: Ctx, mapId: string, schedule: any) {
  const run = ctx.db.dungeonRun.mapId.find(mapId), at = now(ctx), rows = run ? foeRows(ctx, mapId) : [];
  const inside = run ? membersInside(ctx, mapId, dungeonGateOpen(rows)) : [];
  if (!run || !inside.length) { ctx.db.dungeonTick.scheduledId.delete(schedule.scheduledId); return; }
  const elapsed = Math.min(.5, Math.max(.02, Number(at - run.steppedAt) / 1e6));
  ctx.db.dungeonRun.mapId.update({ ...run, steppedAt: at });
  if (run.clearedAt > 0n) return;
  const foes = rows.map(row => loadFoe(row, at - BigInt(Math.round(elapsed * 1e6))));
  stepDungeon(foes, inside.map(member => member.at), elapsed, kingRank(run.depth));
  foes.forEach((foe, i) => {
    const row = rows[i];
    const next = { ...row, hp: foe.hp, x: foe.x, y: foe.y, state: foe.state, attack: foe.attack, aimX: foe.aimX, aimY: foe.aimY, attackCount: foe.attackCount,
      until: keptTime(foe.timer, row.until, at), readyAt: keptTime(foe.cooldown, row.readyAt, at) };
    const moved = Math.abs(next.x - row.x) + Math.abs(next.y - row.y) > .5;
    if (moved || (["hp", "state", "attack", "attackCount", "until", "readyAt"] as const).some(field => next[field] !== row[field])) ctx.db.dungeonFoe.key.update(next);
  });
}

export type DungeonDeps = {
  requireControllingPlayerRow: (ctx: Ctx) => any;
  activeDuelFor: (ctx: Ctx, identity: any) => any;
  combatBoundForReport: (ctx: Ctx) => any;
  playerWithMotion: (ctx: Ctx, player: any) => any;
  syncPlayerMotionIdentity: (ctx: Ctx, player: any) => any;
};

/** The most a report may bank: a few seconds of the caller's best damage, with room for a late packet. */
const BUDGET_SECONDS = 3;
const BUDGET_SLACK = 1.5;
/** How far from a foe its attacker may stand. */
const HIT_REACH = 1_200;

/** One kill's stats for one player, through the same bonuses a map kill gets. */
function payStat(ctx: Ctx, type: string, amount: number, deps: DungeonDeps, combat = deps.combatBoundForReport(ctx)) {
  const reward = { type, amount, count: 1 };
  if (amount > 0) { combat.preview(reward); combat.commit(reward); }
  const next = amount > 0 ? combat.rewardedProgress() : null, player = ctx.db.player.identity.find(ctx.sender);
  if (next) updateSnapshotRow(ctx, "playerProgress", next);
  if (next && player) {
    const strong = { ...deps.playerWithMotion(ctx, player), ...combat.powerFields(next) };
    updateSnapshotRow(ctx, "player", strong);
    deps.syncPlayerMotionIdentity(ctx, deps.playerWithMotion(ctx, strong));
  }
  const lifetime = ensurePlayerLifetime(ctx);
  ctx.db.playerLifetime.identity.update({ ...lifetime, enemyKills: lifetime.enemyKills + 1n });
}

function payBoss(ctx: Ctx, mapId: string, run: { level: number; depth: number }) {
  const { level, depth: rank } = run, record = ctx.db.playerKingRank.identity.find(ctx.sender), nowMs = Number(now(ctx) / 1000n);
  const left = repeatsLeft(record, nowMs), pays = kingWinPays(rank, record?.rank ?? 0, endlessFor(ctx, ctx.sender) > 0, left);
  const map = CAMPAIGN_MAPS[Math.min(level, CAMPAIGN_MAPS.length - 1)], oreId = GRADE_ORES[tierGrade(level + 1)];
  const gold = Math.round(DUNGEON_LOOT.gold * mapGoldFactor(map.id)), itemId = ctx.random() * DUNGEON_LOOT.lookOneIn < 1 ? DUNGEON_LOOK : "";
  addGold(ctx, ctx.sender, gold);
  addOres(ctx, ctx.sender, oreId, DUNGEON_LOOT.ore);
  if (pays.starshards) addOres(ctx, ctx.sender, "starshard", pays.starshards);
  if (pays.newRank) {
    const next = { repeatDay: 0, repeats: 0, ...record, identity: ctx.sender, rank, reachedAt: ctx.timestamp };
    if (record) ctx.db.playerKingRank.identity.update(next); else ctx.db.playerKingRank.insert(next);
  } else if (record && pays.starshards) {
    ctx.db.playerKingRank.identity.update({ ...record, repeatDay: dungeonDay(nowMs), repeats: STARSHARD_REPEATS - left + 1 });
  }
  if (itemId) awardDrops(ctx, new Map([[itemId, 1]]));
  const row = { key: `${mapId}:${ctx.sender.toHexString()}`, mapId, identity: ctx.sender, gold: Math.min(gold, 0xffff_ffff), oreId, ore: DUNGEON_LOOT.ore, itemId,
    starshards: pays.starshards, relicLevel: pays.newRank ? rank : 0 };
  if (ctx.db.dungeonLoot.key.find(row.key)) ctx.db.dungeonLoot.key.update(row); else ctx.db.dungeonLoot.insert(row);
}

/** Damage the caller says it dealt since its last report, never past what its gear and stats could. */
export function hitDungeonFoesFor(ctx: Ctx, hits: readonly { index: number; damage: number }[], deps: DungeonDeps) {
  const player = deps.requireControllingPlayerRow(ctx), mapId = player.mapId;
  if (!isDungeonMap(mapId) || deps.activeDuelFor(ctx, ctx.sender)) return;
  const member = ctx.db.dungeonMember.identity.find(ctx.sender), run = ctx.db.dungeonRun.mapId.find(mapId), at = now(ctx);
  if (!run || run.clearedAt > 0n || member?.mapId !== mapId || !hits.length || hits.length > DUNGEON_SPAWNS.length) return;
  const combat = deps.combatBoundForReport(ctx), bound = combat.preview({ type: "damage", amount: 0, count: 0 }), strength = combat.strength();
  const perSecond = (bound.dps * (bound.reach ?? 1) * (strength?.bossDamage ?? 1) + (bound.reflectDps ?? 0)) * BUDGET_SLACK;
  const most = perSecond * Math.max(BUDGET_SECONDS, bound.attackInterval * 2);
  let budget = Math.min(most, member.budget + perSecond * Math.min(BUDGET_SECONDS, Math.max(.1, Number(at - member.budgetAt) / 1e6)));
  const rows = foeRows(ctx, mapId), open = dungeonGateOpen(rows), motion = ctx.db.playerMotion.identity.find(ctx.sender);
  const from = motion && standsAt(motion, at, open);
  growFoes(ctx, rows, strength, kingRank(run.depth));
  for (const hit of hits) {
    const row = rows.find(foe => foe.index === hit.index);
    if (!row || row.state === "dead" || row.state === "return" || !(hit.damage > 0) || !Number.isFinite(hit.damage)) continue;
    if (row.index === DUNGEON_BOSS_INDEX && !open) continue;
    if (from && Math.hypot(from.x - row.x, from.y - row.y) > HIT_REACH) continue;
    const dealt = Math.min(hit.damage, budget, row.hp);
    if (!(dealt > 0)) continue;
    budget -= dealt;
    row.hp -= dealt;
    const dead = row.hp <= row.maxHp * 1e-9;
    ctx.db.dungeonFoe.key.update(dead ? Object.assign(row, { hp: 0, state: "dead", attack: "" }) : row);
    if (!dead) continue;
    const boss = row.index === DUNGEON_BOSS_INDEX;
    if (boss) ctx.db.dungeonRun.mapId.update({ ...ctx.db.dungeonRun.mapId.find(mapId), clearedAt: at });
    for (const { identity } of membersInside(ctx, mapId, open)) {
      // The random source is a getter, which a copy leaves behind.
      const theirs = { ...ctx, random: ctx.random, sender: identity };
      payStat(theirs, row.rewardType, row.rewardAmount, deps);
      if (boss) payBoss(theirs, mapId, run);
    }
  }
  if (ctx.db.dungeonMember.identity.find(ctx.sender)) ctx.db.dungeonMember.identity.update({ ...member, budget: Math.max(0, budget), budgetAt: at });
}

const DungeonHit = t.object("DungeonHit", { index: t.u8(), damage: t.f64() });

export function registerDungeon(spacetimedb: typeof spacetimedbType, deps: DungeonDeps) {
  combatFor = deps.combatBoundForReport;
  const hitDungeonFoes = spacetimedb.reducer({ hits: t.array(DungeonHit) }, (ctx: ModuleReducerCtx, { hits }) => hitDungeonFoesFor(ctx, hits, deps));
  /** Sent on finding oneself in a cave after a reconnect: its clock stops when the last player goes. */
  const resumeDungeon = spacetimedb.reducer({}, keepsCombatProfile((ctx: Ctx) => {
    const { mapId } = deps.requireControllingPlayerRow(ctx);
    if (isDungeonMap(mapId) && ctx.db.dungeonRun.mapId.find(mapId)) joinRun(ctx, mapId);
  }));
  /** The door's window: which of the King's ranks to meet next. Named for the depths it once picked. */
  const pickDungeonDepth = spacetimedb.reducer({ depth: t.u32() }, keepsCombatProfile((ctx: Ctx, { depth }: { depth: number }) => {
    deps.requireControllingPlayerRow(ctx);
    if (depth < 1 || depth > nextKingRank(bestKingRank(ctx, ctx.sender))) throw new SenderError("Beat the King's last rank first.");
    const row = { identity: ctx.sender, depth };
    if (ctx.db.dungeonPick.identity.find(ctx.sender)) ctx.db.dungeonPick.identity.update(row); else ctx.db.dungeonPick.insert(row);
  }));
  return { hitDungeonFoes, resumeDungeon, pickDungeonDepth };
}

/** The repeats two joined accounts keep: the later day's count, so linking a guest gives no fresh ones. */
function joinedRepeats(one: any, two: any) {
  const repeatDay = Math.max(one.repeatDay, two.repeatDay);
  return { repeatDay, repeats: Math.max(...[one, two].filter(row => row.repeatDay === repeatDay).map(row => row.repeats)) };
}

/** A guest's King's rank and relic moving onto their account: the better of the two. */
export function mergeDungeonProgress(ctx: Ctx, from: any, into: any) {
  const king = ctx.db.playerKingRank.identity.find(from), theirs = ctx.db.playerKingRank.identity.find(into);
  if (king) {
    ctx.db.playerKingRank.identity.delete(from);
    if (!theirs) ctx.db.playerKingRank.insert({ ...king, identity: into });
    else ctx.db.playerKingRank.identity.update({ ...(king.rank > theirs.rank ? king : theirs), identity: into, ...joinedRepeats(king, theirs) });
  }
  const relic = ctx.db.playerDungeonRelic.identity.find(from), target = ctx.db.playerDungeonRelic.identity.find(into);
  if (!relic) return;
  ctx.db.playerDungeonRelic.identity.delete(from);
  if (!target) ctx.db.playerDungeonRelic.insert({ ...relic, identity: into });
  else {
    ctx.db.playerDungeonRelic.identity.update({ ...target, level: Math.max(relic.level, target.level), deepest: Math.max(relic.deepest, target.deepest), ...joinedRepeats(relic, target) });
  }
}

/** One step of the cave a schedule row belongs to. */
export function stepDungeonRun(ctx: Ctx, schedule: any) {
  requireScheduler(ctx);
  stepRun(ctx, schedule.mapId, schedule);
}
