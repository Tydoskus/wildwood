import { Timestamp, type Identity, type Infer } from "spacetimedb";
import { table, t } from "spacetimedb/server";
import { STARTUP_TELEMETRY_MAX_BATCH, normalizeStartupTelemetrySample } from "../../shared/startup-telemetry";
import type { ModuleReducerCtx } from "./index";
import { requireSupportedSessionProtocol } from "./session-guards";
import {
  nextStartupTelemetryRateState,
  startupTelemetryIdsToDelete,
  STARTUP_TELEMETRY_RATE_WINDOW_MICROS,
} from "./startup-telemetry-policy";

// Operational startup samples are intentionally anonymous at rest. The
// private rate row temporarily retains sender identity only to bound abuse.
const startupTelemetryEvent = table(
  { name: "startup_telemetry_event", public: false },
  {
    id: t.u64().primaryKey().autoInc(),
    stage: t.string(),
    outcome: t.string(),
    issueCode: t.string(),
    durationMs: t.u32(),
    attempt: t.u16(),
    clientVersion: t.string(),
    protocolVersion: t.u32(),
    connectivity: t.string(),
    recordedAt: t.timestamp(),
  },
);

const startupTelemetryRateLimit = table(
  { name: "startup_telemetry_rate_limit", public: false },
  {
    sender: t.identity().primaryKey(),
    windowStartedAt: t.timestamp(),
    sampleCount: t.u8(),
  },
);

export const StartupTelemetrySample = t.object("StartupTelemetrySample", {
  stage: t.string(),
  outcome: t.string(),
  issueCode: t.string(),
  durationMs: t.u32(),
  attempt: t.u16(),
  clientVersion: t.string(),
  connectivity: t.string(),
});

export const startupTelemetryTables = { startupTelemetryEvent, startupTelemetryRateLimit };

export function recordStartupSamples(ctx: ModuleReducerCtx, samples: readonly Infer<typeof StartupTelemetrySample>[]) {
  const session = requireSupportedSessionProtocol(ctx);
  const normalized = samples
    .slice(0, STARTUP_TELEMETRY_MAX_BATCH)
    .map(normalizeStartupTelemetrySample)
    .filter((sample) => sample !== null);
  if (!normalized.length) return;

  const currentRate = ctx.db.startupTelemetryRateLimit.sender.find(ctx.sender);
  const nextRate = nextStartupTelemetryRateState(
    ctx.timestamp.microsSinceUnixEpoch,
    normalized.length,
    currentRate
      ? {
        windowStartedAtMicros: currentRate.windowStartedAt.microsSinceUnixEpoch,
        sampleCount: currentRate.sampleCount,
      }
      : undefined,
  );
  if (nextRate.acceptedCount <= 0) return;

  const rateRow = {
    sender: ctx.sender,
    windowStartedAt: new Timestamp(nextRate.windowStartedAtMicros),
    sampleCount: nextRate.sampleCount,
  };
  if (currentRate) ctx.db.startupTelemetryRateLimit.sender.update(rateRow);
  else ctx.db.startupTelemetryRateLimit.insert(rateRow);

  // Retention and the row cap are enforced by the 15-minute cleanup.
  // Recording a startup batch must never scan the telemetry history.
  for (const sample of normalized.slice(0, nextRate.acceptedCount)) {
    ctx.db.startupTelemetryEvent.insert({
      id: 0n,
      ...sample,
      protocolVersion: session.protocolVersion,
      recordedAt: ctx.timestamp,
    });
  }
}

/** The scheduled sweep is the only path that scans the history. */
export function pruneStartupTelemetry(ctx: ModuleReducerCtx) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const rows = [...ctx.db.startupTelemetryEvent.iter()]
    .map(row => ({ id: row.id, recordedAtMicros: row.recordedAt.microsSinceUnixEpoch }));
  for (const id of startupTelemetryIdsToDelete(rows, now)) {
    ctx.db.startupTelemetryEvent.id.delete(id);
  }

  const expiredSenders: Identity[] = [];
  for (const rate of ctx.db.startupTelemetryRateLimit.iter()) {
    const startedAt = rate.windowStartedAt.microsSinceUnixEpoch;
    if (now < startedAt || now - startedAt >= STARTUP_TELEMETRY_RATE_WINDOW_MICROS) {
      expiredSenders.push(rate.sender);
    }
  }
  for (const sender of expiredSenders) ctx.db.startupTelemetryRateLimit.sender.delete(sender);
}
