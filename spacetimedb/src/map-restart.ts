import { ScheduleAt } from "spacetimedb";
import { SenderError, table, t } from "spacetimedb/server";
import type { default as Server, ModuleReducerCtx } from "./index";
import { activeRelease, isMapRestart, parseReleaseWindow } from "../../shared/release-window";
import { MAP_RESTART, resetBatch } from "./power-reset";
import { requireScheduler } from "./presence-runtime";
import { isDatabaseOwnerIdentity } from "./session-guards";
import { writeReleaseWindow } from "./release-control";

export const restartQueue = (advance: () => any) => table({ scheduled: advance }, {
  scheduledId: t.u64().primaryKey().autoInc(), scheduledAt: t.scheduleAt(), releaseId: t.string(),
});

const BATCH_SIZE = 200;
const SAVE_WINDOW_MS = 12_000;

function wake(ctx: ModuleReducerCtx, releaseId: string, atMs: number) {
  ctx.db.mapRestartSchedule.insert({ scheduledId: 0n, releaseId, scheduledAt: ScheduleAt.time(BigInt(atMs) * 1000n) });
}

/** A timer is only a wake-up. Re-read the notice and journal so delayed or cancelled timers do nothing. */
function advance(ctx: ModuleReducerCtx, releaseId: string) {
  requireScheduler(ctx);
  const now = Number(ctx.timestamp.microsSinceUnixEpoch / 1000n);
  const notice = activeRelease(parseReleaseWindow(ctx.db.releaseNotice.id.find(0)?.releaseJson), now);
  if (!notice || notice.id !== releaseId || !isMapRestart(notice)) return;
  const phase = (next: string) => writeReleaseWindow(ctx, { id: notice.id, version: notice.version,
    startsAt: notice.startsAt, reload: notice.reload, phase: next });
  if (notice.phase === "scheduled") {
    if (now < notice.startsAt) return wake(ctx, releaseId, notice.startsAt);
    phase("draining");
    return wake(ctx, releaseId, now + 1000);
  }
  const run = ctx.db.powerResetRun.id.find(MAP_RESTART);
  if (notice.phase === "draining") {
    // Sleepers may never reply. Their old-map reports cannot be paid once their character moves.
    const ready = [...ctx.db.player.iter()].every(({ identity }) =>
      ctx.db.releaseAcknowledgement.identity.find(identity)?.releaseId === releaseId);
    const duel = [...ctx.db.duel.iter()].some(row => ["requested", "countdown", "active", "finishing"].includes(row.status));
    if ((!ready || duel) && now - notice.updatedAt < SAVE_WINDOW_MS) return wake(ctx, releaseId, now + 1000);
    if (duel) return phase("cancelled");
    phase("updating");
    if (!run) resetBatch(ctx, MAP_RESTART, true, 0);
  } else if (notice.phase === "updating" && run) {
    resetBatch(ctx, MAP_RESTART, false, BATCH_SIZE);
    if (ctx.db.powerResetRun.id.find(MAP_RESTART)?.complete) return phase("complete");
    if (now - notice.updatedAt > 20_000) phase("updating");
  } else return;
  wake(ctx, releaseId, now + 75);
}

export function registerMapRestart(server: typeof Server, queue: ReturnType<typeof restartQueue>) {
  const scheduleMapRestart = server.reducer({ seconds: t.u32(), version: t.string() }, (ctx, { seconds, version }) => {
    if (!isDatabaseOwnerIdentity(ctx.sender)) throw new SenderError("Database owner required.");
    if (!ctx.db.powerResetRun.id.find(1)?.complete) throw new SenderError("Finish the initial reset first.");
    if (ctx.db.powerResetRun.id.find(MAP_RESTART)?.complete) throw new SenderError("Map restart already complete.");
    const now = Number(ctx.timestamp.microsSinceUnixEpoch / 1000n);
    const id = `map-reset-${now}`, startsAt = now + seconds * 1000;
    writeReleaseWindow(ctx, { id, version, startsAt, reload: true, phase: "scheduled" });
    wake(ctx, id, startsAt);
  });
  const advanceMapRestart = server.reducer({ schedule: queue.rowType }, (ctx, { schedule }) => advance(ctx, schedule.releaseId));
  return { scheduleMapRestart, advanceMapRestart };
}
