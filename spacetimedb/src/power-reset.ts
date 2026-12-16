import { SenderError, table, t } from "spacetimedb/server";
import type { Identity } from "spacetimedb";
import type { ModuleReducerCtx } from "./index";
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
import { playerWithMotion, syncPlayerMotionIdentity } from "./presence-runtime";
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
/** Only accounts whose main run already claimed the first Prestige boss need a new clear. */
export const playerPrestigeGate = table({ name: "player_prestige_gate", public: false }, {
  identity: t.identity().primaryKey(),
});

const perks = ["playerPrestigePerk", "playerPrestigeExpansionPerk", "playerPrestigeCardPerk", "playerPrestigeUtilityPerk",
  "playerPrestigeQuestPerk", "playerPrestigeBonusPerk"] as const;
const runs = ["prestigeChallengeBackup", "prestigeChallengeRun", "aggroChallengeRun"] as const;
const affected = ["playerPrestige", ...perks, ...runs, "playerRunTiming", "playerCardAttackCap", "guildWarSetup"] as const;
type PreviousRows = { [K in typeof affected[number]]: ReturnType<ModuleReducerCtx["db"][K]["identity"]["find"]> };

function resetStats(progress: any, attackRate: number, attackRange: number) {
  return { ...progress, ...PLAYER_STARTING_POWER, attackRate, attackRange, maxHpWide: 0, damageWide: 0, armorWide: 0, regenWide: 0, critRating: 0 };
}

/** Read everything before the first write. The backup and the changes commit together or neither does. */
function applyOne(ctx: ModuleReducerCtx, identity: Identity) {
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
  const beforeJson = JSON.stringify({
    progress: { maxHp, damage, regen, armor, critRating, attackRate, attackRange, maxHpWide, damageWide, armorWide, regenWide },
    ...before,
    player: active && { hp: active.hp, maxHp: active.maxHp, power: active.power, powerLevel: active.powerLevel, speed: active.speed },
  }, (key, value) => key === "identity" ? undefined : typeof value === "bigint" ? value.toString() : value);
  db.powerResetBackup.identity.update({ identity, pending: 0, beforeJson, savedAt: ctx.timestamp });

  // Retain the row as evidence the player has unlocked Souls and challenges. New players have no row.
  if (prestige) db.playerPrestige.identity.update({ ...prestige, level: 0, peakPower: 0, perkPoints: 0 });
  for (const name of perks) if (before[name]) db[name].identity.delete(identity);
  if (prestigeCampaignComplete(main.bossRewardClaims, 1)) db.playerPrestigeGate.insert({ identity });

  // Reflect wins belong to the main run only. Challenge saves keep their own gates, gear and locations.
  const reflect = db.playerPrestigeChallenge.identity.find(identity);
  const wins = reflect && reflectRewardsOn(bonusOffFor(ctx, identity)) ? reflect.completed : 0;
  const base = PLAYER_STARTING_POWER.attackRate;
  const interval = challengeAttackInterval(base, { active: false, completed: wins });
  const range = savedAttackRange(ctx, identity);
  for (const { name, row, parsed } of saved) {
    if (!row) continue;
    const next = resetStats(parsed, name === "prestigeChallengeBackup" ? interval : base, range);
    db[name].identity.update({ ...row, progressJson: JSON.stringify(next) });
  }
  const next = resetStats(progress, saved[0].row ? base : interval, range);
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
    updateSnapshotRow(ctx, "player", player);
    syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, player));
  }
}

/** Start freezes the list only. Subsequent calls drain bounded batches, then rebuild all ranks exactly once. */
export function runPowerReset(ctx: ModuleReducerCtx, { start, limit }: { start: boolean; limit: number }) {
  if (!isDatabaseOwnerIdentity(ctx.sender)) throw new SenderError("Database owner required.");
  const db = ctx.db;
  const run = db.powerResetRun.id.find(1);
  if (start) {
    if (run) throw new SenderError("Power reset already started.");
    let planned = 0;
    for (const { identity } of iterPlayerProgress(ctx)) {
      db.powerResetBackup.insert({ identity, pending: 1, beforeJson: "", savedAt: ctx.timestamp });
      planned++;
    }
    db.powerResetRun.insert({ id: 1, startedAt: ctx.timestamp, planned, applied: 0, complete: false });
    return;
  }
  if (!run) throw new SenderError("No power reset started.");
  if (run.complete) return;
  if (limit < 1 || limit > 500) throw new SenderError("Choose a batch of 1 to 500.");
  const batch: Identity[] = [];
  for (const row of db.powerResetBackup.pending.filter(1)) {
    batch.push(row.identity);
    if (batch.length === limit) break;
  }
  if (batch.length) {
    for (const identity of batch) applyOne(ctx, identity);
    db.powerResetRun.id.update({ ...run, applied: run.applied + batch.length });
    return;
  }
  refreshLeaderboard(ctx);
  db.powerResetRun.id.update({ ...run, complete: true });
}
