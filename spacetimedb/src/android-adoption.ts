import { Range } from 'spacetimedb/server';
import { Timestamp } from 'spacetimedb';
import { androidAdoption } from '../../shared/android-adoption';

// Read on demand only, using the existing private, time-indexed diagnostics.
export function readAndroidAdoption(ctx: any) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const since = new Range({ tag: 'included', value: new Timestamp(now - 86400000000n) });
  function* samples() {
    for (const row of ctx.db.connectionDiagnostic.byReceivedAt.filter(since)) {
      if (row.kind !== 'app-update') continue;
      const event = JSON.parse(row.detailsJson);
      if (event.platform !== 'native-android') continue;
      yield { account: row.identity.toHexString(), at: event.occurredAtMs, version: row.clientVersion, detail: event.detail };
    }
  }
  return androidAdoption(samples(), Number(now / 1000n));
}
