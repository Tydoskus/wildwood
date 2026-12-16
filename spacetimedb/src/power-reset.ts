import { SenderError, table, t } from "spacetimedb/server";
import type { Identity } from "spacetimedb";
import type { default as Server, ModuleReducerCtx } from "./index";
import { CAMPAIGN_UNLOCK_FIELDS } from "../../shared/equipment-access";
import { PLAYER_SPAWN, TUTORIAL_FOREST_MAP_ID } from "../../shared/rules";
import { clearAutoFarmPuppet } from "./autofarm-puppet";
import { transitionPlayerMap } from "./character-reset";
import { clearProceduralProgress } from "./procedural-maps";
import { PLAYER_STARTING_POWER } from "../../shared/player-power";
import { challengeAttackInterval } from "../../shared/prestige-challenge";
import { prestigeCampaignComplete } from "../../shared/prestige";
import { reflectRewardsOn } from "../../shared/bonus-toggles";
import { cardStatFactors } from "../../shared/card-effects";
import { activeCardTotalsFor } from "./active-cards";
import { bonusOffFor } from "./bonus-toggles";
import { touchCombatProfile } from "./combat-profile";
import { activeDuelFor } from "./duel-runtime";
import { refreshLeaderboard } from "./leaderboard-refresh";
import { effectivePowerStatsForProgress } from "./player-power";
import { powerFieldsFromStats } from "./power-stats";
import { effectiveMovementSpeedForProgress, savedAttackRange } from "./player-speed";
import { persistWorldLocation, playerWithMotion, syncPlayerMotionIdentity } from "./presence-runtime";
import { savedMainRun } from "./prestige-challenge";
import { livePlayedMicros } from "./run-timing";
import { isDatabaseOwnerIdentity } from "./session-guards";
import { updateSnapshotRow } from "./snapshot-row-writes";
import { iterPlayerProgress, readPlayerProgress } from "./wide-stats";

/** One fixed cohort. Publishing the module never starts or repeats this operation. */
export const powerResetRun = table({ name: "power_reset_run", public: false }, {
  id: t.u8().primaryKey(), startedAt: t.timestamp(), planned: t.u32(), applied: t.u32(), complete: t.bool(),
});
export const powerResetBackup = table({ name: "power_reset_backup", public: false }, {
  identity: t.identity().primaryKey(), pending: t.u8().index("btree"), beforeJson: t.string(), savedAt: t.timestamp(),
});
/** Separate journal so the original pre-reset values can never be overwritten. */
export const mapRestartBackup = table({ name: "map_restart_backup", public: false }, {
  identity: t.identity().primaryKey(), pending: t.u8().index("btree"), beforeJson: t.string(), savedAt: t.timestamp(),
});
export const MAP_RESTART = 2;
const forest = { mapId: TUTORIAL_FOREST_MAP_ID, ...PLAYER_SPAWN };
const locked = Object.fromEntries(CAMPAIGN_UNLOCK_FIELDS.map(field => [field, false]));
/** Only accounts whose main run already claimed the first Prestige boss need a new clear. */
export const playerPrestigeGate = table({ name: "player_prestige_gate", public: false }, {
  identity: t.identity().primaryKey(),
});

const perks = ["playerPrestigePerk", "playerPrestigeExpansionPerk", "playerPrestigeCardPerk", "playerPrestigeUtilityPerk",
  "playerPrestigeQuestPerk", "playerPrestigeBonusPerk"] as const;
const runs = ["prestigeChallengeBackup", "prestigeChallengeRun", "aggroChallengeRun"] as const;
const affected = ["playerPrestige", ...perks, ...runs, "playerRunTiming", "playerCardAttackCap", "guildWarSetup"] as const;
type PreviousRows = { [K in typeof affected[number]]: ReturnType<ModuleReducerCtx["db"][K]["identity"]["find"]> };

function resetStats(progress: any, attackRate: number, attackRange: number, restart: boolean) {
  const campaign = restart ? { ...locked, bossRewardClaims: 0, projectileCount: 1 } : {};
  return { ...progress, ...campaign, ...PLAYER_STARTING_POWER, attackRate, attackRange, maxHpWide: 0, damageWide: 0, armorWide: 0, regenWide: 0, critRating: 0 };
}

/** Read everything before the first write. The backup and the changes commit together or neither does. */
function applyOne(ctx: ModuleReducerCtx, identity: Identity, restart: boolean) {
  const db = ctx.db;
  const progress = readPlayerProgress(ctx, identity);
  if (!progress) throw new SenderError("A queued save is missing.");
  const active = db.player.identity.find(identity);
  if (active && activeDuelFor(ctx, identity)) throw new SenderError("A duel is active. Resume when it ends.");
  const before = Object.fromEntries(affected.map(name => [name, db[name].identity.find(identity)])) as PreviousRows;
  const { playerPrestige: prestige, playerRunTiming: timing, guildWarSetup: setup } = before;
  const saved = runs.map(name => {
    const row = before[name];
    const parsed = row && savedMainRun(row.progressJson);
    if (row && !parsed) throw new SenderError("Invalid saved challenge run.");
    return { name, row, parsed };
  });
  const main = saved[0].parsed ?? progress;
  const { maxHp, damage, regen, armor, critRating, attackRate, attackRange, maxHpWide, damageWide, armorWide, regenWide } = progress;
  const routes = restart ? {
    unlocks: Object.fromEntries(CAMPAIGN_UNLOCK_FIELDS.map(field => [field, progress[field]])),
    bossRewardClaims: progress.bossRewardClaims, projectileCount: progress.projectileCount,
    live: active && { mapId: active.mapId, x: active.x, y: active.y, facing: active.facing },
    last: db.playerLastLocation.identity.find(identity), home: db.homeReturnLocation.identity.find(identity),
    departure: db.playerMapDeparture.identity.find(identity), autoFarm: db.playerAutoFarmPuppet.identity.find(identity),
    prestigeGate: !!db.playerPrestigeGate.identity.find(identity), endless: db.proceduralProgress.identity.find(identity),
    contributions: [...db.proceduralContribution.byIdentity.filter(identity)],
    instances: [...db.proceduralInstanceContribution.byIdentity.filter(identity)],
  } : undefined;
  const beforeJson = JSON.stringify({
    routes,
    progress: { maxHp, damage, regen, armor, critRating, attackRate, attackRange, maxHpWide, damageWide, armorWide, regenWide },
    ...before,
    player: active && { hp: active.hp, maxHp: active.maxHp, power: active.power, powerLevel: active.powerLevel, speed: active.speed },
  }, (key, value) => key === "identity" ? undefined : typeof value === "bigint" ? value.toString() : value);
  const backup = restart ? db.mapRestartBackup : db.powerResetBackup;
  backup.identity.update({ identity, pending: 0, beforeJson, savedAt: ctx.timestamp });

  // Retain the row as evidence the player has unlocked Souls and challenges. New players have no row.
  if (prestige) db.playerPrestige.identity.update({ ...prestige, level: 0, peakPower: 0, perkPoints: 0 });
  for (const name of perks) if (before[name]) db[name].identity.delete(identity);
  if (restart) {
    clearProceduralProgress(ctx, identity);
    clearAutoFarmPuppet(ctx, identity);
    db.homeReturnLocation.identity.delete(identity);
    db.playerPrestigeGate.identity.delete(identity);
  } else if (prestigeCampaignComplete(main.bossRewardClaims, 1)) db.playerPrestigeGate.insert({ identity });

  // Reflect wins affect only the main run, including when it's parked behind a challenge.
  const reflect = db.playerPrestigeChallenge.identity.find(identity);
  const wins = reflect && reflectRewardsOn(bonusOffFor(ctx, identity)) ? reflect.completed : 0;
  const base = PLAYER_STARTING_POWER.attackRate;
  const interval = challengeAttackInterval(base, { active: false, completed: wins });
  const range = savedAttackRange(ctx, identity);
  for (const { name, row, parsed } of saved) {
    if (!row) continue;
    const next = resetStats(parsed, name === "prestigeChallengeBackup" ? interval : base, range, restart);
    const landing = restart ? { ...forest, completedEndless: 0 } : {};
    db[name].identity.update({ ...row, ...landing, progressJson: JSON.stringify(next) });
  }
  const next = resetStats(progress, saved[0].row ? base : interval, range, restart);
  updateSnapshotRow(ctx, "playerProgress", next);
  // Extra active cards stay in order, inactive until their perk slots are earned again.
  if (before.playerCardAttackCap || before.playerPrestigeCardPerk) {
    const raise = cardStatFactors(activeCardTotalsFor(ctx, identity)).attackCapRaise;
    if (before.playerCardAttackCap) db.playerCardAttackCap.identity.update({ identity, raise });
    else if (raise) db.playerCardAttackCap.insert({ identity, raise });
  }
  if (timing) db.playerRunTiming.identity.update({
    identity, prestige: 0, startPlayedMicros: livePlayedMicros(ctx, identity), bossClears: "[]", wholeRun: true,
  });
  if (setup) db.guildWarSetup.identity.update({ ...setup, snapshotWeek: 0, snapshotPower: 0, snapshotJson: "", snapshotLabel: "" });
  touchCombatProfile(ctx, identity);
  if (active) {
    const stats = effectivePowerStatsForProgress(ctx, next);
    const player = { ...active, ...powerFieldsFromStats(stats), speed: effectiveMovementSpeedForProgress(ctx, next),
      hp: stats.maxHp, maxHp: stats.maxHp };
    if (restart) transitionPlayerMap(ctx, player, forest.mapId, forest, 0);
    else {
      updateSnapshotRow(ctx, "player", player);
      syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, player));
    }
  }
  if (restart) {
    persistWorldLocation(ctx, { identity, ...forest, facing: 0 });
    // The transition grants the old map two minutes of late reports. End that grace in this transaction.
    db.playerMapDeparture.identity.delete(identity);
  }
}

/** Start freezes the list only. Subsequent calls drain bounded batches, then rebuild all ranks exactly once. */
export function resetBatch(ctx: ModuleReducerCtx, id: 1 | 2, start: boolean, limit: number) {
  const db = ctx.db;
  const restart = id === MAP_RESTART;
  const backup = restart ? db.mapRestartBackup : db.powerResetBackup;
  const run = db.powerResetRun.id.find(id);
  if (start) {
    if (run) throw new SenderError("Power reset already started.");
    let planned = 0;
    for (const { identity } of iterPlayerProgress(ctx)) {
      backup.insert({ identity, pending: 1, beforeJson: "", savedAt: ctx.timestamp });
      planned++;
    }
    db.powerResetRun.insert({ id, startedAt: ctx.timestamp, planned, applied: 0, complete: false });
    return;
  }
  if (!run) throw new SenderError("No power reset started.");
  if (run.complete) return;
  if (limit < 1 || limit > 500) throw new SenderError("Choose a batch of 1 to 500.");
  const batch: Identity[] = [];
  for (const row of backup.pending.filter(1)) {
    batch.push(row.identity);
    if (batch.length === limit) break;
  }
  if (batch.length) {
    for (const identity of batch) applyOne(ctx, identity, restart);
    db.powerResetRun.id.update({ ...run, applied: run.applied + batch.length });
    return;
  }
  if (run.applied !== run.planned) throw new SenderError("Reset count does not match the saved character list.");
  refreshLeaderboard(ctx);
  db.powerResetRun.id.update({ ...run, complete: true });
}

export function registerPowerReset(server: typeof Server) {
  const myPrestigeGate = server.view({ public: true }, t.option(playerPrestigeGate.rowType),
    ctx => ctx.db.playerPrestigeGate.identity.find(ctx.sender) ?? undefined);
  const applyPowerReset = server.reducer({ start: t.bool(), limit: t.u32() }, (ctx, { start, limit }) => {
    if (!isDatabaseOwnerIdentity(ctx.sender)) throw new SenderError("Database owner required.");
    resetBatch(ctx, 1, start, limit);
  });
  return { myPrestigeGate, applyPowerReset };
}
