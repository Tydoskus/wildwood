import { pinnedMapBalance } from "./map-balance";
import { isProceduralMap } from "../../shared/procedural-maps";
import { isSoulMap, soulEnemyBoundHp } from "../../shared/soul-dimension";
import { soulSpawnsFor } from "./soul-dimension";
import { CAMPAIGN_MAPS } from "../../shared/campaign-registry";
import { ENEMY_TYPES } from "../../shared/enemy-definitions";
import type { EnemyStatReward } from "../../shared/enemy-reward-accumulator";
import { Range, SenderError, table, t } from "spacetimedb/server";
import { defeatBudget, defeatMinRespawnSeconds, enemyDefeatDefinition, isEndlessSite, mapEnemyPopulation, DEFEAT_BUDGET_WINDOW_SECONDS, ENEMY_DEFEAT_BATCH_MAX, SIM_CLOCK_BANK_SECONDS, type EnemyDefeat } from "../../shared/enemy-defeats";
import { enemyRespawnSecondsWithResearch } from "../../shared/utility-research";
import { KILL_REPORT_BURST, KILL_REPORT_REFILL_SECONDS, REGULAR_ENEMY_RESPAWN_SECONDS } from "../../shared/rules";
import { recordModerationAction } from "./moderation-history";
import { advanceStreamCursor, streamCursor } from "./regular-enemy-loot";
import type { GameReducerContext } from "./index";
import { cardStatFactors, respawnSecondsWithCards, type CardTotals } from "../../shared/card-effects";
import { activeCardTotalsFor } from "./active-cards";

type DefeatContext = Pick<GameReducerContext, "db" | "sender" | "timestamp">;

export const enemyDefeatBudget = table({ name: "enemy_defeat_budget" }, {
  key: t.string().primaryKey(), identity: t.identity().index("btree"), tokens: t.f64(), updatedAtMicros: t.u64().index("btree"),
});

/**
 * Each species' spawn bucket on one map for one player, in one row, so a report reads and writes it once
 * however many species it holds (an Endless level's sites are dozens). enemy_defeat_budget held one row a
 * species; its rows move here on first use, and the sweep empties it of the rest within DEFEAT_BUDGET_IDLE_MICROS.
 */
const DefeatBucket = t.object("DefeatBucket", { enemy: t.string(), tokens: t.f64(), updatedAtMicros: t.u64() });
export const enemyDefeatBank = table({ name: "enemy_defeat_bank" }, {
  key: t.string().primaryKey(), identity: t.identity().index("btree"), buckets: t.array(DefeatBucket), updatedAtMicros: t.u64().index("btree"),
});

/** The map each player last left, and when: its kills may still be reported for a while (permittedDefeatMaps). */
export const playerMapDeparture = table({ name: "player_map_departure", public: false }, {
  identity: t.identity().primaryKey(), mapId: t.string(), leftAtMicros: t.u64(),
});
/** How long after leaving a map its kills are still taken: the next report and a slow reply's wait. */
export const MAP_DEPARTURE_GRACE_MICROS = 120_000_000n;

/** Kinds no map has any more (Needle, Striker) and Endless camps past its four. */
const retiredEnemy = (mapId: string, enemy: string) => {
  const reward = (ENEMY_TYPES as Record<string, { reward: { type: string } }>)[enemy]?.reward.type;
  return reward === "speed" || reward === "crit" || (isProceduralMap(mapId) && isEndlessSite(enemy));
};

/** Notes the map a player just left, so a report still on its way for it is paid, not thrown away. */
export function noteMapDeparture(ctx: Pick<GameReducerContext, "db" | "timestamp">, identity: GameReducerContext["sender"], mapId: string) {
  const row = { identity, mapId, leftAtMicros: ctx.timestamp.microsSinceUnixEpoch };
  if (ctx.db.playerMapDeparture.identity.find(identity)) ctx.db.playerMapDeparture.identity.update(row);
  else ctx.db.playerMapDeparture.insert(row);
}

/**
 * The account-wide clocks a kill report spends, one row per player: the report
 * limiter, the simulation clock, the combat clock and the kill-rate watch.
 * A clock at time 0 has never run, which reads as no row did.
 */
export const playerDefeatClock = table({ name: "player_defeat_clock", public: false }, {
  identity: t.identity().primaryKey(),
  reportTokens: t.f64(), reportAt: t.u64(), simTokens: t.f64(), simAt: t.u64(),
  combatTokens: t.f64(), combatAt: t.u64(), rateTokens: t.f64(), rateAt: t.u64(),
});
export type DefeatClockName = "report" | "sim" | "combat" | "rate";
export type DefeatClocks = { identity: any; reportTokens: number; reportAt: bigint; simTokens: number; simAt: bigint;
  combatTokens: number; combatAt: bigint; rateTokens: number; rateAt: bigint };
/** One clock as the arithmetic below reads it; undefined when it has never run. */
export function defeatClock(row: DefeatClocks | null | undefined, name: DefeatClockName) {
  const at = row?.[`${name}At`] ?? 0n;
  return row && at > 0n ? { tokens: row[`${name}Tokens`], updatedAtMicros: at } : undefined;
}
export function withDefeatClock(row: DefeatClocks, name: DefeatClockName, tokens: number, at: bigint): DefeatClocks {
  return { ...row, [`${name}Tokens`]: tokens, [`${name}At`]: at };
}
const emptyClocks = (identity: any): DefeatClocks => ({ identity, reportTokens: 0, reportAt: 0n, simTokens: 0, simAt: 0n,
  combatTokens: 0, combatAt: 0n, rateTokens: 0, rateAt: 0n });
function writeDefeatClocks(ctx: DefeatContext, row: DefeatClocks, exists: boolean) {
  if (exists) ctx.db.playerDefeatClock.identity.update(row); else ctx.db.playerDefeatClock.insert(row);
}

/**
 * A budget row nobody has touched for this long is dropped by the maintenance
 * sweep. Rows are added per player, map and species (every Endless level is
 * its own map), so without it the table grows without end. Dropping one
 * is never looser: a missing spawn bucket starts at the arrival bank, below a
 * full one; the combat clock is full after 15 idle minutes either way; a boss
 * clock restarts at one reward window; the simulation clock and the report
 * limiter are full after five minutes and a minute idle, and start full.
 */
export const DEFEAT_BUDGET_IDLE_MICROS = 6n * 3_600_000_000n;
/** Rows dropped per sweep at most, so one sweep stays cheap however far behind it is. */
export const DEFEAT_BUDGET_PRUNE_BATCH = 5_000;

/** Drops the oldest idle budget rows, read in order from the updatedAtMicros index. Returns how many went. */
export function pruneIdleDefeatBudgets(ctx: Pick<GameReducerContext, "db" | "timestamp">) {
  const cutoff = ctx.timestamp.microsSinceUnixEpoch - DEFEAT_BUDGET_IDLE_MICROS;
  if (cutoff <= 0n) return 0;
  const before = new Range({ tag: "unbounded" }, { tag: "excluded", value: cutoff });
  let pruned = 0;
  for (const table of [ctx.db.enemyDefeatBudget, ctx.db.enemyDefeatBank]) {
    const idle: string[] = [];
    for (const row of table.updatedAtMicros.filter(before)) {
      if (pruned + idle.length === DEFEAT_BUDGET_PRUNE_BATCH) break;
      idle.push(row.key);
    }
    for (const key of idle) table.key.delete(key);
    pruned += idle.length;
  }
  return pruned;
}


/** Combat time a report may draw on at once: one bank shared by every species,
 * long enough for a backlog across several species after a dropped socket. */
export const COMBAT_TIME_BANK_SECONDS = 3 * DEFEAT_BUDGET_WINDOW_SECONDS;
/** Every arrow landing a maximum critical still leaves this much headroom. */
export const PLAUSIBLE_KILL_TOLERANCE = 1.25;

/**
 * The most kills per second this player's combat can produce against one
 * species: one projectile kills at most one enemy, and each enemy needs a whole
 * number of hits. An optimistic bound, not a claim that
 * combat happened.
 */
export function plausibleKillsPerSecond(hp: number, dps: number, attackInterval: number, projectiles = 1) {
  if (![hp, dps, attackInterval, projectiles].every(Number.isFinite) || hp <= 0 || dps <= 0 || attackInterval <= 0 || projectiles < 1) return 0;
  const hitDamage = dps * attackInterval / projectiles;
  const hitsPerKill = Math.max(1, Math.ceil(hp / hitDamage - 1e-9));
  return projectiles / attackInterval / hitsPerKill;
}

/**
 * The maps a report may be for: where the player stands, the map they left in
 * the last two minutes (a portal does not wait for its reports to land), and,
 * while they stand at Home, the combat map they left to get there. A report is sealed on the
 * map it was earned on; a portal drains it first, but a drain that times out or
 * a tab hidden mid-trip leaves it queued while the player is already Home.
 * Rejecting it there would throw those kills away. Every budget below is keyed by
 * the report's own map, so honouring the departed map pays no more than
 * staying on it would have.
 */
export function permittedDefeatMaps(ctx: DefeatContext, player: { mapId: string }, homeMapId: string): string[] {
  const maps = [player.mapId];
  const departed = ctx.db.playerMapDeparture.identity.find(ctx.sender);
  if (departed && ctx.timestamp.microsSinceUnixEpoch - departed.leftAtMicros <= MAP_DEPARTURE_GRACE_MICROS && !maps.includes(departed.mapId)) maps.push(departed.mapId);
  if (player.mapId !== homeMapId) return maps;
  const left = ctx.db.homeReturnLocation.identity.find(ctx.sender)?.mapId;
  return left && left !== homeMapId && !maps.includes(left) ? [...maps, left] : maps;
}

/**
 * The watch's line: paid kills per second that honest play cannot sustain.
 * It scales with the map's respawn, so a faster respawn (research, cards, or
 * a balance change) moves it too. Auto-farm pulling every camp to one
 * standing point is paid the respawn plus each enemy's walk: at a 5 s
 * respawn, up to 4.6/s on the 32 sites of a campaign map or Endless level and
 * up to 5.4/s on the Soul Dimension's 45. The line takes 24 sites per respawn
 * on the first two, 4.8/s at 5 s, and 30 on the Soul Dimension, 6/s. Never
 * below KILL_RATE_WATCH_PER_SECOND. A client edited to claim honest-looking
 * game time is still paid up to the spawn wall, every site each respawn,
 * above it.
 */
export const KILL_RATE_WATCH_PER_SECOND = 2.2;
export const KILL_RATE_WATCH_SITES = { map: 24, soul: 30 };
export function killRateWatchLine(mapId: string, respawnSeconds: number) {
  const sites = isSoulMap(mapId) ? KILL_RATE_WATCH_SITES.soul : KILL_RATE_WATCH_SITES.map;
  return Math.max(KILL_RATE_WATCH_PER_SECOND, Number.isFinite(respawnSeconds) && respawnSeconds > 0 ? sites / respawnSeconds : 0);
}
/** Paid kills above the line before an account is written down: fifteen minutes at 3/s against 2.2. */
export const KILL_RATE_WATCH_EXCESS = 720;
/**
 * How far below zero the bucket may go: time that passed with fewer kills
 * than the line allows, kept as credit for a backlog behind it. Ten minutes,
 * the backlog the simulation clock pays. A backlog flushed after a stall
 * arrives as one report carrying the whole stall and the rest a moment apart;
 * without this the stall's drain would be thrown away on the first and the
 * rest land undrained.
 */
export const KILL_RATE_WATCH_CREDIT_SECONDS = SIM_CLOCK_BANK_SECONDS;
/** Added to the stored level while an episode lasts. */
const KILL_RATE_WATCH_FLAGGED = 1e9;
/** Whether a stored watch value is mid-episode. */
export const killRateWatchFlagged = (tokens: number) => tokens >= KILL_RATE_WATCH_FLAGGED / 2;

/**
 * The watch's arithmetic, on its own so it can be tested: a bucket that paid
 * kills fill and the time they were earned in drains at `perSecond`. It
 * passes KILL_RATE_WATCH_EXCESS only after kills have outrun the line for a
 * long stretch. The time a report's kills were earned in is the longer of
 * the real time since the account's last report and the game time the
 * simulation clock accepted for it: batches sealed together after an outage
 * arrive a moment apart, each carrying its share of the outage. Kills are
 * added and drained over the same interval, and offline progress never
 * passes through here. An episode starts when the level crosses the excess
 * and lasts until it falls under half of it; while it lasts the stored value
 * carries KILL_RATE_WATCH_FLAGGED on top of the level.
 */
export function killRateWatch(previous: { tokens: number; updatedAtMicros: bigint } | null | undefined, nowMicros: bigint, paidKills: number,
  creditedSeconds = 0, perSecond = KILL_RATE_WATCH_PER_SECOND) {
  const stored = previous?.tokens ?? 0;
  const flagged = killRateWatchFlagged(stored);
  const before = flagged ? stored - KILL_RATE_WATCH_FLAGGED : stored;
  const elapsed = previous ? Math.max(0, Number(nowMicros - previous.updatedAtMicros) / 1e6) : 0;
  const earnedOver = Math.max(elapsed, Number.isFinite(creditedSeconds) ? creditedSeconds : 0);
  const level = Math.max(-perSecond * KILL_RATE_WATCH_CREDIT_SECONDS, before + Math.max(0, paidKills) - earnedOver * perSecond);
  const episodeStarted = !flagged && level >= KILL_RATE_WATCH_EXCESS;
  const stillFlagged = (flagged || episodeStarted) && level >= KILL_RATE_WATCH_EXCESS / 2;
  return { level, episodeStarted, tokens: stillFlagged ? level + KILL_RATE_WATCH_FLAGGED : level };
}

/**
 * The pay ceiling: the account's combat clock charging every regular kill at
 * least 1 / killRateWatchLine seconds instead of the map's respawn over its
 * population. Paid kills then cannot be sustained above the line honest play
 * never reaches (about 2.2/s; 2.67/s on Endless at a 7.5 s respawn), where
 * the spawn wall alone lets a client edited to claim honest-looking game time reach
 * 3-4/s. The per-species spawn buckets stay: rewards differ by species, and
 * without them a claim could be all of the best-paying one.
 *
 * Off. Kill-rate watch (below) still names accounts above the line. Before
 * enforcing, update the tests that assumed the spawn-wall floor
 * (bow-skills "pays an honest top-rolled bow its full claim" and "still
 * bounds a script", kill-plausibility "charges every kill at least the map's
 * respawn over its whole population"): they start from a nearly empty clock,
 * where the 900 s bank that absorbs an honest burst in play is missing.
 * Tests switch it on to check enforcement; nothing else writes to it.
 */
export const PAY_CEILING = { enforced: false };

/**
 * Writes an account down, once per episode, when its paid kills outrun
 * anything honest play has reached. It clips and restricts nothing: the
 * moderation line is for a person to read (npm run audit:kill-rates). It
 * catches what the simulation clock cannot, a client edited to report
 * honest-looking game time, which the spawn wall still pays.
 */
function watchKillRate(ctx: DefeatContext, clocks: DefeatClocks, mapId: string, respawnSeconds: number, paidKills: number, creditedSeconds: number) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const line = killRateWatchLine(mapId, respawnSeconds);
  const watch = killRateWatch(defeatClock(clocks, "rate"), now, paidKills, creditedSeconds, line);
  const next = withDefeatClock(clocks, "rate", watch.tokens, now);
  if (!watch.episodeStarted) return next;
  const displayName = ctx.db.playerProfile.identity.find(ctx.sender)?.displayName ?? "";
  const detail = { identity: ctx.sender.toHexString(), displayName, mapId, excessKills: Math.round(watch.level),
    abovePerSecond: Number(line.toFixed(2)) };
  console.warn("Kill rate above honest play", JSON.stringify(detail));
  recordModerationAction(ctx as any, { targetIdentity: detail.identity, targetName: displayName, channel: "account",
    action: "kill_rate_flag", actorType: "automatic", rule: "sustained_kill_rate",
    reason: `Paid kills stayed above ${detail.abovePerSecond}/s long enough to bank ${detail.excessKills} over it on ${mapId}. Nothing was clipped; review with npm run audit:kill-rates.`,
    before: "", after: "" });
  return next;
}

/** The clocks a kill report spent its throttle token from, and whether their row exists yet. */
export type ThrottledClocks = { clocks: DefeatClocks; exists: boolean };

/**
 * The first thing every kill reducer does, before any other read: one report
 * from a bucket of KILL_REPORT_BURST that refills one every
 * KILL_REPORT_REFILL_SECONDS. Every report runs the whole kill reducer
 * whatever it pays, and nothing else stopped a script sending them as fast as
 * the socket allowed.
 *
 * An honest client never gets near it. It reports every 60 seconds, plus a
 * drain before a portal, a boss reward, a hidden tab and an update screen,
 * each a single report. After a dropped socket the backlog goes out back to back, but a
 * tab keeps adding to its unsent batch until it holds a thousand kills, so
 * even five minutes offline is a handful of reports, and orphaned tabs add a
 * few more. Sixteen covers all of that at once, and a minute later it is full
 * again. If it ever were reached, the kills stay queued in the tab and are
 * paid a minute later: nothing is refused, only delayed.
 *
 * A reducer that throws rolls this write back with everything else, so only a
 * report the server actually processed spends from the bucket. A report that
 * throws later (a wrong map, an invalid enemy) is not counted, and costs the
 * reads up to its throw: the session and controller checks and the cursor.
 */
export function throttleKillReports(ctx: DefeatContext): ThrottledClocks {
  const row = ctx.db.playerDefeatClock.identity.find(ctx.sender);
  const previous = defeatClock(row, "report");
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const tokens = previous
    ? Math.min(KILL_REPORT_BURST, previous.tokens + Math.max(0, Number(now - previous.updatedAtMicros) / 1e6) / KILL_REPORT_REFILL_SECONDS)
    : KILL_REPORT_BURST;
  if (tokens < 1 - 1e-9) throw new SenderError("Enemy rewards are catching up.");
  const next = withDefeatClock(row ?? emptyClocks(ctx.sender), "report", Math.max(0, tokens - 1), now);
  // The report goes on to spend the account's other clocks from this same row, and writes it once (acceptEnemyDefeats).
  return { clocks: next, exists: Boolean(row) };
}

/**
 * While a client keeps running ahead, its bank is stored below zero, as
 * -(bank + 1): an episode under way. It ends once the bank has a minute of
 * slack again. A flush's later batches claim almost no time and are not
 * scaled, so "the last report was scaled" would end it after every flush.
 */
export const SIM_CLOCK_EPISODE_RECOVERY_SECONDS = 60;
const storedSimClock = (bank: number, inEpisode: boolean) => inEpisode ? -bank - 1 : bank;
const readSimClock = (stored: number) => stored < 0 ? { bank: Math.max(0, -stored - 1), inEpisode: true } : { bank: stored, inEpisode: false };
/**
 * The arithmetic of the simulation clock, on its own so it can be tested.
 *
 * The client says how many milliseconds of game simulation it ran since it
 * sealed its previous report. The server already knows how much real time
 * passed since that report arrived. An honest client cannot simulate faster
 * than real time: its fixed 60 Hz steps are capped at eight a frame in the
 * foreground and one second per wake in the background. So claimed never
 * exceeds real elapsed plus network jitter, and the bank covers the jitter
 * and a backlog delivered late after a dropped socket (the socket being down
 * is real time too). The bank is capped after this report's time is added
 * and its claim taken off, so a report after a long idle (600 seconds real,
 * 600 simulated) leaves a full bank rather than an empty one.
 *
 * A client whose clock runs fast (a hooked performance.now or
 * requestAnimationFrame) simulates more seconds than the server sees pass.
 * The bank drains, and from then on its kills are scaled to the real-time
 * share, which is what an honest player at the same pace earns. Nothing is
 * refused or restricted; the report is consumed either way.
 *
 * `previous` is the account's clock row; missing means a full bank. A claim
 * of zero means the client could not say, and is never scaled.
 * `episodeStarted` marks the first scaled report of an episode, the one worth
 * a log line.
 */
export function simulationClock(previous: { tokens: number; updatedAtMicros: bigint } | null | undefined, nowMicros: bigint, simulatedMillis: number) {
  const claimed = Math.max(0, simulatedMillis) / 1000;
  // No row: the account's first report on this clock, or its first since the
  // idle sweep dropped the row after six quiet hours. The client counts game
  // time from when its page loaded, which can be long before its first kill
  // (menus, Home, the tutorial, a weak character dying), and there is no
  // earlier report to measure real time from. Measuring it against the bank
  // alone clipped a player who took over five minutes to land a kill. So the
  // first report is paid in full and the bank starts full: a cheater gains one
  // report, still under the spawn wall, per six idle hours.
  if (!previous) return { before: SIM_CLOCK_BANK_SECONDS, credit: Math.max(SIM_CLOCK_BANK_SECONDS, claimed), claimed, scale: 1, bank: SIM_CLOCK_BANK_SECONDS, tokens: SIM_CLOCK_BANK_SECONDS, episodeStarted: false };
  const realSeconds = Math.max(0, Number(nowMicros - previous.updatedAtMicros) / 1e6);
  const { bank: before, inEpisode } = readSimClock(previous.tokens);
  const credit = before + realSeconds;
  const scale = claimed > credit ? credit / claimed : 1;
  const bank = Math.min(SIM_CLOCK_BANK_SECONDS, Math.max(0, credit - claimed));
  const stillAhead = scale < 1 || (inEpisode && bank < SIM_CLOCK_EPISODE_RECOVERY_SECONDS);
  return { before, credit, claimed, scale, bank, tokens: storedSimClock(bank, stillAhead), episodeStarted: scale < 1 && !inEpisode };
}
/**
 * A report's claimed counts after the simulation clock's scale; exactly the
 * counts when unscaled. The report's total is rounded once and handed out by
 * largest remainder, optionally prioritized `first` entries before any other,
 * then the earliest entry on a tie. Flooring each entry took a whole kill off
 * every species under any scale below one; an Endless report with one entry
 * per site could lose all of it. Boss gates bypass scaling entirely.
 */
export function scaledDefeatCounts(counts: readonly number[], scale: number, first: readonly boolean[] = []) {
  if (scale === 1) return [...counts];
  const exact = counts.map(count => Math.max(0, count) * Math.max(0, scale));
  const scaled = exact.map(value => Math.floor(value + 1e-9));
  let left = Math.floor(exact.reduce((sum, value) => sum + value, 0) + .5) - scaled.reduce((sum, value) => sum + value, 0);
  const byRemainder = exact.map((value, index) => ({ index, remainder: value - scaled[index] }))
    .sort((a, b) => Number(Boolean(first[b.index])) - Number(Boolean(first[a.index])) || b.remainder - a.remainder || a.index - b.index);
  for (const { index } of byRemainder) {
    if (left <= 0) break;
    if (scaled[index] < counts[index]) { scaled[index]++; left--; }
  }
  return scaled;
}

/**
 * Reads and advances the account's simulation clock for one report. Returns
 * the payout scale and the game seconds the server accepts as played: the
 * claim, cut to the real-time share when it ran ahead.
 */
function chargeSimulationClock(ctx: DefeatContext, clocks: DefeatClocks, mapId: string, simulatedMillis: number) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const clock = simulationClock(defeatClock(clocks, "sim"), now, simulatedMillis);
  const next = withDefeatClock(clocks, "sim", clock.tokens, now);
  // Once per episode: the first scaled report. Reports while it stays scaled
  // are the same episode and stay quiet.
  if (clock.episodeStarted) {
    const displayName = ctx.db.playerProfile.identity.find(ctx.sender)?.displayName ?? "";
    const ratio = clock.claimed / Math.max(1e-9, clock.credit);
    const detail = { identity: ctx.sender.toHexString(), displayName, mapId,
      claimed: Number(clock.claimed.toFixed(3)), credit: Number(clock.credit.toFixed(3)), ratio: Number(ratio.toFixed(3)) };
    console.warn("Enemy rewards scaled: simulation ahead of server time", JSON.stringify(detail));
    // An audit line for a developer reading the moderation log. The log is
    // developer-only: it restricts nothing and the player never sees it.
    recordModerationAction(ctx as any, { targetIdentity: detail.identity, targetName: displayName, channel: "account",
      action: "rewards_scaled", actorType: "automatic", rule: "simulation_clock_ahead",
      reason: `Simulated ${detail.claimed}s against ${detail.credit}s of server time on ${mapId} (${detail.ratio}x); kill rewards scaled to the real-time share.`,
      before: "", after: "" });
  }
  return { scale: clock.scale, creditedSeconds: clock.claimed * clock.scale, clocks: next };
}

export type EnemyDefeatBatch = { streamId: string; sequence: bigint; mapId: string; enemies: EnemyDefeat[];
  /** Milliseconds the client simulated since its previous report. */
  simulatedMillis: number };

/**
 * O(distinct species), independent of account count; one receipt per batch.
 *
 * What a report is paid, in order:
 *  1. The simulation clock scales each claim back to what
 *     real time allowed, when the client ran ahead of it.
 *  2. The spawn wall: nobody kills a species on a map faster than it respawns.
 *  3. The account's combat clock: one clock across every map and species that
 *     each kill spends from. A kill costs whichever is longer, the time this
 *     player's own combat needs for it or the map's respawn divided by its
 *     whole population (the fastest a player standing at every camp at once
 *     could see enemies come back). The second closes map hopping: each map's
 *     spawn bucket refills while the player is away, but they all draw on one
 *     clock, so rotating maps sustains one map's wall and no more. That clock
 *     refills with the game time the simulation clock accepted (1.), so kills
 *     are paid for with play the server believes.
 *  Boss clears only record gate access; they never enter reward validation.
 */
export function acceptEnemyDefeats(ctx: DefeatContext, batch: EnemyDefeatBatch, activeMapIds: string | readonly string[],
  combat: {
    preview: (reward: EnemyStatReward, soulCombat?: boolean) => { dps: number; attackInterval: number; projectiles?: number; reach?: number; reflectDps?: number; reflectTick?: number };
    commit: (reward: EnemyStatReward) => void;
    /** The active cards, when the caller already read them for this report. */
    wornCards?: () => CardTotals | undefined;
    /** The research row, read once for the report and the bound alike. */
    research?: () => any;
  },
  /** The account's clocks as throttleKillReports left them, still to be written; read here when not given. */
  throttled?: ThrottledClocks) {
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(batch.streamId) || batch.sequence < 1n || !batch.enemies.length)
    throw new SenderError("Invalid enemy defeat batch.");
  const key = `${ctx.sender.toHexString()}:${batch.streamId}`;
  const prior = streamCursor(ctx, key);
  // A report that stops before the clocks below still spent the throttle's token.
  const keepThrottle = () => { if (throttled) writeDefeatClocks(ctx, throttled.clocks, throttled.exists); };
  // A report already consumed is a retry of one whose acknowledgement was
  // lost. Return before anything is charged: it must not spend the simulation
  // clock (or anything else) a second time.
  if (batch.sequence <= (prior?.sequence ?? 0n)) { keepThrottle(); return null; }
  if (!(typeof activeMapIds === "string" ? [activeMapIds] : activeMapIds).includes(batch.mapId)) throw new SenderError("Enemy defeats belong to another map.");
  if (batch.sequence !== (prior?.sequence ?? 0n) + 1n) throw new SenderError("Enemy defeat batches must arrive in order.");
  const total = batch.enemies.reduce((sum, entry) => sum + entry.count, 0);
  if (batch.enemies.every(entry => Number.isInteger(entry.count) && entry.count > 0)
    && total > ENEMY_DEFEAT_BATCH_MAX) {
    advanceStreamCursor(ctx, key, batch.sequence, prior);
    keepThrottle();
    return { rewards: [], kills: [], count: 0, lootCount: 0, restrict: true, violations: [{ enemy: "batch", requested: total, accepted: 0 }], balance: null, bossCleared: false };
  }
  // A boss is a client-side gate. Preserve the existing report/ack protocol,
  // but never run DPS, respawn, loot or kill-currency accounting for its clear.
  const bossEntries = batch.enemies.filter(entry => entry.enemy === "boss");
  const bossCleared = bossEntries.length > 0;
  if (bossCleared && (bossEntries.length !== 1 || !Number.isInteger(bossEntries[0].count) || bossEntries[0].count < 1
    || !(isProceduralMap(batch.mapId) || CAMPAIGN_MAPS.some(map => map.id === batch.mapId)))) {
    throw new SenderError("Invalid enemy for this map.");
  }
  const entries = batch.enemies.filter(entry => entry.enemy !== "boss");
  if (!entries.length) {
    advanceStreamCursor(ctx, key, batch.sequence, prior);
    keepThrottle();
    return { rewards: [], kills: [], count: 0, lootCount: 0, restrict: false, violations: [], balance: null, bossCleared };
  }
  // Scale first, then the bounds below, so the spawn wall and combat clock see
  // only what real time allowed and are not drained by the excess.
  // A caller without throttleKillReports's clocks reads the row here.
  const storedClocks = throttled?.clocks ?? ctx.db.playerDefeatClock.identity.find(ctx.sender);
  const simulation = chargeSimulationClock(ctx, storedClocks ?? emptyClocks(ctx.sender), batch.mapId, batch.simulatedMillis);
  let clocks = simulation.clocks;
  const scale = simulation.scale;
  const balance = pinnedMapBalance(ctx, ctx.sender, batch.mapId);
  const utility = combat.research ? combat.research() : ctx.db.playerResearch.identity.find(ctx.sender);
  // Respawn cards bring the map back sooner, so the spawn wall below comes down with them.
  const regularRespawn = respawnSecondsWithCards(enemyRespawnSecondsWithResearch(balance?.regularRespawnSeconds ?? REGULAR_ENEMY_RESPAWN_SECONDS, utility?.enemyRespawn ?? 0),
    cardStatFactors(combat.wornCards?.() ?? activeCardTotalsFor(ctx, ctx.sender)).respawn);
  const mapPopulation = mapEnemyPopulation(batch.mapId);
  const soulSpawns = isSoulMap(batch.mapId) ? soulSpawnsFor(ctx) : null;
  // The least combat time one kill on this map can cost: the whole map comes
  // back once per respawn, so no player can sustain more than population /
  // respawn kills a second on it, however strong. See 3. above.
  const wallSecondsPerKill = mapPopulation > 0 ? defeatMinRespawnSeconds(regularRespawn) / mapPopulation : 0;
  const seen = new Set<string>();
  let count = 0, lootCount = 0, submittedCount = 0;
  // What was paid, by enemy: daily quests count kills by kind.
  const kills: { enemy: string; count: number }[] = [];
  const now = ctx.timestamp.microsSinceUnixEpoch;
  // One clock for the whole account: a kill spends the seconds this player
  // needs to make it. Per-species buckets let a script claim every species on
  // every map at the full rate at once, each from its own bank.
  const clockPrevious = defeatClock(clocks, "combat");
  // The clock refills with the game time the simulation clock accepted, not
  // the wall clock: kills have to be paid for with play the server believes
  // happened. A report claiming no time (a client that cannot say, or one
  // that has been taken apart to say nothing) gets none, and only the bank
  // pays it.
  let combatSeconds = clockPrevious ? Math.min(COMBAT_TIME_BANK_SECONDS, clockPrevious.tokens + simulation.creditedSeconds) : COMBAT_TIME_BANK_SECONDS;
  let clockSpent = false;
  // The pay ceiling (see PAY_CEILING): the least a kill can cost the clock.
  const ceilingSecondsPerKill = 1 / killRateWatchLine(batch.mapId, defeatMinRespawnSeconds(regularRespawn));
  const rewards: EnemyStatReward[] = [];
  const violations: { enemy: string; requested: number; accepted: number }[] = [];
  const scaledCounts = scaledDefeatCounts(entries.map(entry => Number.isInteger(entry.count) ? entry.count : 0), scale);
  // This map's buckets; one idle past DEFEAT_BUDGET_IDLE_MICROS starts again at the arrival bank, as a pruned row did.
  const hex = ctx.sender.toHexString(), bankKey = `${hex}:${batch.mapId}`;
  const bank = ctx.db.enemyDefeatBank.key.find(bankKey);
  const live = (bucket: { updatedAtMicros: bigint }) => now - bucket.updatedAtMicros < DEFEAT_BUDGET_IDLE_MICROS;
  const buckets = new Map<string, { enemy: string; tokens: number; updatedAtMicros: bigint }>(
    (bank?.buckets ?? []).filter(live).map((bucket: any) => [bucket.enemy, bucket]));
  let banked = false;
  // A species last killed before the bank existed brings its old row's bucket along, written even if this report pays nothing.
  const legacyBucket = (enemy: string) => {
    const row = ctx.db.enemyDefeatBudget.key.find(`${hex}:${batch.mapId}:${enemy}`);
    if (!row) return undefined;
    ctx.db.enemyDefeatBudget.key.delete(row.key);
    if (!live(row)) return undefined;
    const bucket = { enemy, tokens: row.tokens, updatedAtMicros: row.updatedAtMicros };
    buckets.set(enemy, bucket);
    banked = true;
    return bucket;
  };
  for (const [index, entry] of entries.entries()) {
    const definition = enemyDefeatDefinition(batch.mapId, entry.enemy, balance ?? undefined);
    // A tab from before the gear rebalance may still report Needle, Striker or a sixth Endless camp: paid nothing, the rest stands.
    if (!definition && retiredEnemy(batch.mapId, entry.enemy) && !seen.has(entry.enemy)) { seen.add(entry.enemy); continue; }
    if (!definition || seen.has(entry.enemy) || !Number.isInteger(entry.count) || entry.count < 1 || (submittedCount += entry.count) > ENEMY_DEFEAT_BATCH_MAX)
      throw new SenderError("Invalid enemy for this map.");
    seen.add(entry.enemy);
    // Validation above is on the count the client sent; everything below
    // works from what the simulation clock left of it.
    const claimed = scaledCounts[index];
    const population = soulSpawns ? soulSpawns.get(entry.enemy) ?? 0 : definition.population;
    if (!claimed || !population) { violations.push({ enemy: entry.enemy, requested: entry.count, accepted: 0 }); continue; }
    const budget = defeatBudget(population, defeatMinRespawnSeconds(regularRespawn));
    const previous = buckets.get(entry.enemy) ?? legacyBucket(entry.enemy);
    const elapsed = previous ? Math.max(0, Number(now - previous.updatedAtMicros) / 1e6) : 0;
    const tokens = previous ? Math.min(budget.capacity, previous.tokens + elapsed * budget.perSecond) : ((budget as { initial?: number }).initial ?? budget.capacity);
    let acceptedCount = claimed;
    // A sealed batch must be consumable even when it exceeds the maximum
    // bucket (one Endless spawn holds 91 kills; a report can contain 1000).
    // Award only the server-earned allowance, then acknowledge the report so
    // it cannot permanently block saving or travel. Retrying a new stream
    // cannot restore the spent allowance.
    acceptedCount = Math.max(0, Math.min(claimed, Math.floor(tokens + 1e-6)));
    if (acceptedCount < entry.count) violations.push({ enemy: entry.enemy, requested: entry.count, accepted: acceptedCount });
    // The spawn wall above bounds one species on one map. This second bound
    // is the account's combat clock: could this player's own combat have
    // produced these kills, and could any player have seen this many
    // enemies come back in the time? It refills with the game time the tab
    // ran, so a backlog flushed after a dropped socket is honoured, and it
    // never restricts: the payout is bounded and that is all.
    // Kill rewards raise damage and attack speed as they land, and the
    // client fought the whole report with those gains while the saved row
    // still shows the stats from before it. Estimate with the stats this
    // report grants (bounded by the spawn wall above), as the client had
    // them by its last kill; anything less pays a fast-growing farmer at
    // the rate they started the report with.
    // Reports can arrive after a portal crossing. Use the fight's map, even if the player has already left.
    const soulCombat = soulSpawns !== null;
    const bound = combat.preview({ ...definition.reward, count: acceptedCount }, soulCombat);
    // A soul enemy is built at its player's strength: its health follows their weapon's damage,
    // as the client builds it (soulEnemyStats). Reflect is not in it: counting it gave a Reflect
    // build's weak soul enemies the health of a strong one, and refused most of their kills.
    const hp = soulCombat ? soulEnemyBoundHp(bound.dps) : definition.hp;
    // Reflect's own kills add to the weapon's: outside Reflect Only a reflected
    // hit can be as big as max health, so it is no share of the bow's kills.
    const plausibleRate = (plausibleKillsPerSecond(hp, bound.dps, bound.attackInterval, bound.projectiles ?? 1) * (bound.reach ?? 1)
      + (bound.reflectDps ? plausibleKillsPerSecond(hp, bound.reflectDps, bound.reflectTick ?? .1) : 0)) * PLAUSIBLE_KILL_TOLERANCE;
    const floorCost = PAY_CEILING.enforced ? Math.max(wallSecondsPerKill, ceilingSecondsPerKill) : wallSecondsPerKill;
    const costPerKill = plausibleRate > 0 ? Math.max(1 / plausibleRate, floorCost) : Infinity;
    const plausible = Number.isFinite(costPerKill) ? Math.max(0, Math.floor(combatSeconds / costPerKill + 1e-6)) : 0;
    if (acceptedCount > plausible) acceptedCount = plausible;
    if (acceptedCount) combatSeconds = Math.max(0, combatSeconds - acceptedCount * costPerKill);
    clockSpent = true;
    if (!acceptedCount) continue;
    combat.commit({ ...definition.reward, count: acceptedCount });
    buckets.set(entry.enemy, { enemy: entry.enemy, tokens: Math.max(0, tokens - acceptedCount), updatedAtMicros: now });
    banked = true;
    count += acceptedCount;
    rewards.push({ ...definition.reward, count: acceptedCount });
    kills.push({ enemy: entry.enemy, count: acceptedCount });
    if (definition.loot) lootCount += acceptedCount;
  }
  if (banked) {
    const row = { key: bankKey, identity: ctx.sender, buckets: [...buckets.values()], updatedAtMicros: now };
    if (bank) ctx.db.enemyDefeatBank.key.update(row); else ctx.db.enemyDefeatBank.insert(row);
  }
  if (clockSpent || simulation.creditedSeconds > 0) clocks = withDefeatClock(clocks, "combat", combatSeconds, now);
  advanceStreamCursor(ctx, key, batch.sequence, prior);
  if (count > 0) clocks = watchKillRate(ctx, clocks, batch.mapId, defeatMinRespawnSeconds(regularRespawn), count, simulation.creditedSeconds);
  // One write for the simulation clock, the combat clock and the watch.
  writeDefeatClocks(ctx, clocks, throttled ? throttled.exists : Boolean(storedClocks));
  // A clipped claim is bounded, never a session action: the spawn wall clips
  // an honest client too (a portal round-trip re-presents a personal boss the
  // earned-time clock has not paid for yet, and a map change starts a fresh
  // stream against a bucket the last visit drained). Only a report larger than
  // any real client can send still restricts, above. The pinned balance goes
  // back to the caller so the rewards need not read and parse it again.
  return { rewards, kills, count, lootCount, restrict: false, violations, balance, bossCleared };
}
