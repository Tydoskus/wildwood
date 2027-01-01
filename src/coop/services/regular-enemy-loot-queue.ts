import { REGULAR_KILL_REPORT_SECONDS } from "../../../shared/rules";
import { killReportMap, type EnemyDefeat } from "../../../shared/enemy-defeats";
import { withRequestDeadline } from "./request-deadline";
import { wallClockNowMs } from "../../app/trusted-clock";
import { REGULAR_ENEMY_LOOT_BATCH_MAX } from "../../../shared/regular-map-loot";

// A healthy socket can still have a slow reducer acknowledgement. Keep this
// below the map transition's 30-second deadline, with room for loadout sync.
export const ENEMY_DEFEAT_ACK_TIMEOUT_MS = 15_000;
export const ENEMY_DEFEAT_BATCH_TIMEOUT_MS = 25_000;

/**
 * simulatedMillis is the game time this tab simulated between sealing its
 * previous report and sealing this one. Until a batch is sealed it holds the
 * time so far, so a batch left behind by a closed page still says how much
 * play produced it. Batches saved before it existed read as 0, "unknown".
 */
type Batch = {
  /** Restored batches keep their original stream. New batches use the queue's current stream. */
  streamId?: string;
  sequence: number; mapId: string; count: number; sealed: boolean; enemies: EnemyDefeat[]; autoFarm?: boolean; simulatedMillis?: number;
};
type State = { streamId: string; nextSequence: number; batches: Batch[]; retryAtMs?: number; touchedAtMs?: number };
/**
 * A queue is keyed by tab so two open tabs cannot claim one stream twice, but
 * a closed tab's queue stayed behind with its kills forever. A sibling queue
 * for the same identity that nothing has touched for this long has no live
 * tab behind it, and this tab adopts it: sent as its own stream, so a report
 * whose acknowledgement was lost is still deduplicated by the server cursor.
 */
export const ORPHAN_QUEUE_AFTER_MS = 120_000;
const QUEUE_KEY_PREFIX = "wildstat-enemy-defeats-v2:";
export type EnemyLootRequest = { streamId: string; sequence: bigint; mapId: string; count: number; enemies: EnemyDefeat[]; autoFarm: boolean; simulatedMillis: number };
/** The reducer argument is a u32. */
export const MAX_SIMULATED_MILLIS = 4_294_967_295;
/** Batches begun after a drain started that it still sends. */
export const DRAIN_EXTRA_BATCHES = 2;
/** Game time with no fighting that a report still carries before its first fight: one report's worth. */
export const IDLE_SIMULATION_ALLOWANCE_SECONDS = REGULAR_KILL_REPORT_SECONDS;

function simulatedMillisBetween(fromSeconds: number, toSeconds: number) {
  const millis = Math.round((toSeconds - fromSeconds) * 1_000);
  return Number.isFinite(millis) ? Math.min(MAX_SIMULATED_MILLIS, Math.max(0, millis)) : 0;
}

function validSimulatedMillis(value: unknown) {
  return value === undefined || (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_SIMULATED_MILLIS);
}

/** A refusal leaves a hole in just this stream. Only its unsent tail needs new receipts. */
function restartAfterRefusal(queue: State, refused: Batch, wrongMap: boolean) {
  const sameStream = (batch: Batch) => batch.streamId === refused.streamId;
  if (wrongMap) queue.batches = queue.batches.filter(batch => !sameStream(batch) || batch.mapId !== refused.mapId);
  const replacement = crypto.randomUUID();
  let next = 1;
  for (const batch of queue.batches) {
    if (!sameStream(batch)) continue;
    if (refused.streamId !== undefined) batch.streamId = replacement;
    batch.sequence = next++;
  }
  if (refused.streamId === undefined) {
    queue.streamId = replacement;
    queue.nextSequence = next;
  }
}

/** Persist before sending and retry the same sequence after an interrupted reply. */
export function createRegularEnemyLootQueue(options: {
  identity: () => string;
  tabId: () => string;
  storage: Storage;
  /** "wrong-map": the server takes no kills for that map now, so the rest queued for it go too. */
  send: (request: EnemyLootRequest) => Promise<boolean | "discard" | "wrong-map" | "throttled">;
  /** Seconds of game simulation run so far on this page; monotonic. */
  simulatedSeconds?: () => number;
  /** True while another device or tab holds the session: this page cannot report, so its play time is not this account's. */
  claimsPaused?: () => boolean;
  /** A send that threw or outlived its deadline. The batch stays queued and is retried; this only makes the stall visible. */
  sendFailed?: (error: unknown) => void;
}) {
  let owner = "", key = "", epoch = 0;
  // Where the last sealed report's simulated time ended. Set at the first
  // begin() for each character and deliberately not reset by a reconnect's
  // begin(): kills made before a reconnect are still in the unsealed batch,
  // and the game time that produced them belongs to it.
  let lastSealedSimulatedSeconds: number | null = null;
  let lastBegunOwner = "";
  // The game time the player first fought after that seal: an attack, a hit
  // taken or a kill. A report is charged from no earlier than
  // IDLE_SIMULATION_ALLOWANCE_SECONDS before it. The game runs in menus, at
  // Home and while another device holds the session's reports, and that time
  // says nothing about how fast kills came; but a long fight is play the
  // kills at its end were paid for with, and the server pays kills out of
  // the game time reports claim.
  let engagedAtSimulatedSeconds: number | null = null;
  const begunOwners = new Set<string>();
  // The game keeps running on a page that lost the session, and its clock with it.
  let paused = false;
  const simulatedSecondsNow = () => {
    let seconds = 0;
    try { seconds = options.simulatedSeconds?.() ?? 0; } catch {}
    return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  };
  let state: State | null = null;
  let adopted: { key: string; state: State }[] = [];
  let inFlight: Promise<boolean> | null = null;
  // The server's report budget is the account's, so a "catching up" reply
  // holds every report for that account, whichever epoch sent it: one that
  // lands after a reconnect's begin() still has to stop the next flush.
  let throttledOwner = "", throttledUntilMs = 0;
  let bossRetryTimer: ReturnType<typeof setTimeout> | null = null;
  let bossRetryDelay = 2_000;
  function cancelBossRetry() {
    if (bossRetryTimer !== null) clearTimeout(bossRetryTimer);
    bossRetryTimer = null;
  }
  function scheduleBossRetry() {
    cancelBossRetry();
    if (!owner || !state?.batches.some(batch => batch.enemies.some(entry => entry.enemy === "boss"))) {
      bossRetryDelay = 2_000;
      return;
    }
    const retryEpoch = epoch;
    const throttleDelay = Math.min(30_000, Math.max(0, retryAt() - wallClockNowMs()));
    bossRetryTimer = setTimeout(() => {
      bossRetryTimer = null;
      if (retryEpoch !== epoch) return;
      bossRetryDelay = Math.min(60_000, bossRetryDelay * 2);
      void flush(true);
    }, Math.max(bossRetryDelay, throttleDelay));
  }
  const empty = (): State => ({ streamId: crypto.randomUUID(), nextSequence: 1, batches: [] });
  // The server budget belongs to the account, including adopted tab streams.
  const retryAt = () => Math.max(state?.retryAtMs ?? 0, owner && owner === throttledOwner ? throttledUntilMs : 0,
    ...adopted.map(orphan => orphan.state.retryAtMs ?? 0));
  function noteThrottle(throttled: string) {
    throttledOwner = throttled;
    throttledUntilMs = wallClockNowMs() + 30_000;
    // Saved with this page's stream too, so a reload right after waits as well.
    if (owner === throttled && state) { state.retryAtMs = Math.max(state.retryAtMs ?? 0, throttledUntilMs); persist(); }
  }
  function write(storageKey: string, value: State) {
    value.touchedAtMs = wallClockNowMs();
    try { options.storage.setItem(storageKey, JSON.stringify(value)); } catch {}
  }
  function persist() {
    if (key && state) write(key, state);
  }
  function readState(storageKey: string): State | null {
    try {
      const saved = JSON.parse(options.storage.getItem(storageKey) ?? "null") as State | null;
      if (saved && typeof saved.streamId === "string" && Number.isSafeInteger(saved.nextSequence) &&
          saved.nextSequence > 0 && Array.isArray(saved.batches) && saved.batches.every(batch =>
            (batch.streamId === undefined || typeof batch.streamId === "string") &&
            Number.isSafeInteger(batch.sequence) && batch.sequence > 0 && killReportMap(batch.mapId) &&
            Number.isInteger(batch.count) && batch.count > 0 && batch.count <= REGULAR_ENEMY_LOOT_BATCH_MAX &&
            validSimulatedMillis(batch.simulatedMillis) &&
            (Array.isArray(batch.enemies) && batch.enemies.every(entry => typeof entry.enemy === "string" && Number.isInteger(entry.count) && entry.count > 0) && batch.enemies.reduce((sum, entry) => sum + entry.count, 0) === batch.count))) return saved;
    } catch {}
    return null;
  }
  function adoptOrphans() {
    adopted = [];
    const prefix = `${QUEUE_KEY_PREFIX}${owner}:`, now = wallClockNowMs();
    const siblings: string[] = [];
    try { for (let index = 0; index < options.storage.length; index++) { const candidate = options.storage.key(index); if (candidate && candidate.startsWith(prefix) && candidate !== key) siblings.push(candidate); } } catch {}
    for (const sibling of siblings) {
      const orphan = readState(sibling);
      if (!orphan) continue;
      if (!orphan.batches.length) { try { options.storage.removeItem(sibling); } catch {} continue; }
      if (now - (orphan.touchedAtMs ?? 0) < ORPHAN_QUEUE_AFTER_MS) continue;
      // Stamp it now so a second tab opening in the same moment leaves it to us.
      write(sibling, orphan);
      adopted.push({ key: sibling, state: orphan });
    }
  }
  function begin() {
    cancelBossRetry(); bossRetryDelay = 2_000;
    epoch++;
    inFlight = null;
    owner = options.identity();
    key = owner ? `${QUEUE_KEY_PREFIX}${owner}:${options.tabId()}` : "";
    state = null; adopted = [];
    if (!owner) return;
    // A restored tab can be thousands of receipts behind the server. Its nextSequence
    // would make fresh kills look like retries, even after signing out and back in.
    // Never renumber a saved batch: the server may already have paid it.
    const saved = readState(key);
    state = empty();
    if (saved) {
      state.retryAtMs = saved.retryAtMs;
      state.batches = saved.batches;
      for (const batch of state.batches) batch.streamId ??= saved.streamId;
    }
    if (owner !== lastBegunOwner) {
      // Another character's play on this page is not this one's to report.
      lastBegunOwner = owner;
      lastSealedSimulatedSeconds = simulatedSecondsNow();
      engagedAtSimulatedSeconds = null;
    }
    if (!begunOwners.has(owner)) {
      // This character's first begin on this page. Whatever is still unsealed
      // was simulated by an earlier page, whose clock is gone: seal it with the
      // time it recorded, so this page's first report does not have to cover
      // those kills as well.
      begunOwners.add(owner);
      let sealed = false;
      for (const batch of state.batches) if (!batch.sealed) { batch.sealed = true; sealed = true; }
      if (sealed) persist();
    }
    adoptOrphans();
    scheduleBossRetry();
  }
  /**
   * Seals every unsealed batch of this page's stream at once and splits the
   * game time since the previous seal between them: each keeps the share it
   * recorded (from the end of the batch before it to its own last kill), and
   * the last takes the rest. Sealing one batch per send gave the first the
   * whole interval and every later one only the round trip it waited behind
   * it, so a flush of several full batches reported its kills against almost
   * no game time.
   */
  function sealPending(stream: State) {
    const now = simulatedSecondsNow();
    const total = simulatedMillisBetween(claimStart(now), now);
    const pending = stream.batches.filter(batch => !batch.sealed);
    let given = 0;
    pending.forEach((batch, index) => {
      const left = Math.max(0, total - given);
      batch.simulatedMillis = index === pending.length - 1 ? left : Math.min(left, Math.max(0, batch.simulatedMillis ?? 0));
      given += batch.simulatedMillis;
      batch.sealed = true;
    });
    lastSealedSimulatedSeconds = Math.max(lastSealedSimulatedSeconds ?? now, now);
    engagedAtSimulatedSeconds = null;
  }
  /**
   * Another device took the session, or this page took it back. Either way the
   * time so far ends here: kills already made keep theirs, and the time the
   * other device was the one reporting is never claimed twice. The account's
   * clock counted it there, and claiming it again here made the server scale
   * this page's next reports down.
   */
  function syncControl() {
    let blocked = false;
    try { blocked = Boolean(options.claimsPaused?.()); } catch {}
    if (blocked === paused) return;
    paused = blocked;
    if (owner && state?.batches.some(batch => !batch.sealed)) { sealPending(state); persist(); }
    lastSealedSimulatedSeconds = simulatedSecondsNow();
    engagedAtSimulatedSeconds = null;
  }
  /** Where the next report's game time starts: the last seal, or shortly before the first fight after it. */
  function claimStart(now: number) {
    const sealedAt = lastSealedSimulatedSeconds ?? now;
    return engagedAtSimulatedSeconds === null ? sealedAt
      : Math.max(sealedAt, engagedAtSimulatedSeconds - IDLE_SIMULATION_ALLOWANCE_SECONDS);
  }
  function flush(drain = false): Promise<boolean> {
    if (owner !== options.identity()) begin();
    syncControl();
    if (inFlight) {
      const runEpoch = epoch;
      return drain ? inFlight.then(ok => ok && epoch === runEpoch ? flush(true) : false) : inFlight;
    }
    if (!owner || !state || (!state.batches.length && !adopted.length)) { cancelBossRetry(); return Promise.resolve(true); }
    // Even forced portal/save drains respect a known server throttle. Persist it
    // so rapid refreshes cannot turn the same rejected report into a request loop.
    const retryAtMs = retryAt();
    if (Number.isFinite(retryAtMs) && retryAtMs > wallClockNowMs() && retryAtMs <= wallClockNowMs() + 30_000) { scheduleBossRetry(); return Promise.resolve(false); }
    const current = state, runEpoch = epoch, runOwner = owner;
    const batchLimit = current.batches.length;
    // One stream at a time, oldest first: adopted queues before this tab's own.
    const sendStream = async (stream: State, storageKey: string, limit: number) => {
      let sent = 0;
      // A drain also takes batches begun while it runs, but only a couple: with
      // kills landing every round trip it would otherwise send a report per
      // round trip for as long as the fight went on.
      while (stream.batches.length && sent < (drain ? limit + DRAIN_EXTRA_BATCHES : limit)) {
        const batch = stream.batches[0];
        // An adopted orphan keeps whatever time its own page recorded.
        if (!batch.sealed) {
          if (stream === current) sealPending(stream);
          else batch.sealed = true;
        }
        write(storageKey, stream);
        let accepted: boolean | "discard" | "wrong-map" | "throttled" = false;
        try {
          accepted = await withRequestDeadline(options.send({
            streamId: batch.streamId ?? stream.streamId, sequence: BigInt(batch.sequence), mapId: batch.mapId,
            count: batch.count, enemies: batch.enemies, autoFarm: Boolean(batch.autoFarm), simulatedMillis: batch.simulatedMillis ?? 0,
          }), ENEMY_DEFEAT_BATCH_TIMEOUT_MS);
        } catch (error) { options.sendFailed?.(error); }
        if (accepted === "throttled") noteThrottle(runOwner);
        if (epoch !== runEpoch || options.identity() !== runOwner) return false;
        if (accepted === "throttled") { stream.retryAtMs = wallClockNowMs() + 30_000; write(storageKey, stream); return false; }
        if (!accepted) return false;
        stream.retryAtMs = 0;
        stream.batches.shift();
        if (accepted === "discard" || accepted === "wrong-map") {
          restartAfterRefusal(stream, batch, accepted === "wrong-map");
        }
        sent++;
        write(storageKey, stream);
      }
      return true;
    };
    const run = async () => {
      while (adopted.length) {
        const orphan = adopted[0];
        if (!await sendStream(orphan.state, orphan.key, orphan.state.batches.length)) return false;
        try { options.storage.removeItem(orphan.key); } catch {}
        adopted.shift();
      }
      return sendStream(current, key, batchLimit);
    };
    cancelBossRetry();
    inFlight = run().finally(() => {
      if (epoch !== runEpoch) return;
      inFlight = null;
      // A lost acknowledgement/hydration gap must not leave a boss reward
      // waiting for the five-minute save timer or the player's next boss kill.
      // Retry the same persisted receipt, with backoff, only while a boss waits.
      scheduleBossRetry();
    });
    return inFlight;
  }
  return {
    begin, flush,
    hasPending: () => Boolean(state?.batches.length || adopted.length),
    /** Kills on a map that the server has not taken yet, this page's own, by enemy. */
    pendingKills(mapId: string): EnemyDefeat[] {
      const counts = new Map<string, number>();
      for (const batch of state?.batches ?? []) {
        if (batch.mapId !== mapId) continue;
        for (const entry of batch.enemies) counts.set(entry.enemy, (counts.get(entry.enemy) ?? 0) + entry.count);
      }
      return [...counts].map(([enemy, count]) => ({ enemy, count }));
    },
    record(mapId: string, enemy: string, autoFarm = false) {
      if (owner !== options.identity()) begin();
      syncControl();
      if (!owner || !state || !killReportMap(mapId) || !enemy) return;
      const tail = state.batches.at(-1);
      let target = tail;
      // Both reducers pay the same rewards. Manual movement can override
      // Auto Farm between kills; splitting on each switch turns one camp clear
      // into a burst of tiny reports that exhausts the server's report budget.
      if (tail && tail.streamId === undefined && !tail.sealed && tail.mapId === mapId && tail.count < REGULAR_ENEMY_LOOT_BATCH_MAX) {
        tail.autoFarm = Boolean(tail.autoFarm) && autoFarm;
        tail.count++;
        const entry = tail.enemies.find(entry => entry.enemy === enemy);
        if (entry) entry.count++; else tail.enemies.push({ enemy, count: 1 });
      }
      else state.batches.push(target = { sequence: state.nextSequence++, mapId, count: 1, enemies: [{ enemy, count: 1 }], sealed: false, autoFarm });
      // The time so far, kept only for a reload; sealing replaces it. Earlier
      // unsealed batches already hold their share, so this one takes the rest.
      const now = simulatedSecondsNow();
      engagedAtSimulatedSeconds ??= now;
      const sinceSeal = simulatedMillisBetween(claimStart(now), now);
      const earlier = state.batches.reduce((sum, batch) => batch === target || batch.sealed ? sum : sum + (batch.simulatedMillis ?? 0), 0);
      target!.simulatedMillis = Math.max(0, sinceSeal - earlier);
      persist();
    },
    /** The player is fighting: an attack or a hit taken. Cheap enough to call on every one. */
    engaged() { syncControl(); if (!paused) engagedAtSimulatedSeconds ??= simulatedSecondsNow(); },
    /** Checks whether this page still holds the session; cheap, for a periodic timer. */
    syncControl,
    reset() {
      cancelBossRetry(); bossRetryDelay = 2_000; epoch++; inFlight = null;
      // Orphaned reports adopted from a closed tab also belong to the old run.
      for (const orphan of adopted) { try { options.storage.removeItem(orphan.key); } catch {} }
      adopted = [];
      lastSealedSimulatedSeconds = simulatedSecondsNow();
      engagedAtSimulatedSeconds = null;
      if (owner) { state = empty(); persist(); }
    },
    clear() { cancelBossRetry(); bossRetryDelay = 2_000; epoch++; owner = ""; state = null; adopted = []; key = ""; inFlight = null; },
  };
}
