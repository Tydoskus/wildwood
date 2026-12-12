import { expect, it } from 'vitest';
import { androidAdoption } from './android-adoption';
import { updateReport } from '../src/app/app-update-notice';
import { normalizeConnectionDiagnostic } from './connection-diagnostics';
import type { OtaHealth } from './ota-update';

const now = 100000000;
function report(account: string, outcome: OtaHealth['outcome'], launch = 'first', target = 'build-a', at = now) {
  const detail = updateReport({ channel: 'production', busy: false, developer: false, message: 'ignored', pending: null,
    current: 'Installed app', target, build: 123, outcome, checkedAt: at, rollbackId: outcome === 'blocked' ? target : undefined }, launch);
  const sample = normalizeConnectionDiagnostic({ detail, eventId: 'event-id', kind: 'app-update' })!;
  return { account, detail: sample.detail, version: '1.0', at };
}
it('counts active players once, ignores developer and stale samples and distinguishes launches', () => {
  const a = report('a', 'pending');
  const result = androidAdoption([a, a, report('a', 'starting', 'first', 'build-a', now - 1),
    { ...a, account: 'b', detail: a.detail.replace('production', 'developer') },
    { ...a, account: 'c', at: 0 }, report('d', 'incompatible')], now);
  expect(result.groups).toEqual([{ build: 123, version: '1.0', pending: 1, incompatible: 1, failed: 0, current: 0, rollback: 0, unknown: 0, lastCheck: now }]);
  expect(result.alerts).toEqual([]);
  expect(androidAdoption([a, report('a', 'pending', 'second')], now).alerts[0]).toContain('two launches');
  expect(androidAdoption([a, report('a', 'current', 'second')], now).alerts).toEqual([]);
});
it('alerts on three distinct failures and two rollbacks per target without exposing identities', () => {
  const failed = ['user-a', 'user-b', 'user-c'].map(id => report(id, 'download'));
  expect(androidAdoption([...failed.slice(1), failed[1], report('x', 'download', 'first', 'build-b')], now).alerts).toEqual([]);
  const result = androidAdoption([...failed, report('d', 'blocked'), report('e', 'blocked')], now);
  expect(result.alerts).toHaveLength(2);
  expect(JSON.stringify(result)).not.toContain('user-');
});
