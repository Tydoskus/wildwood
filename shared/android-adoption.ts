/** Aggregate locally or in the developer-only Analytics procedure. No player
 * names, identities, arbitrary error strings or device identifiers leave it. */
type Sample = { account: string; at: number; detail: string; version: string };
type Status = 'current' | 'pending' | 'incompatible' | 'failed' | 'rollback' | 'unknown';
type Group = Record<Status, number> & { build: number; version: string; lastCheck: number };
export type AndroidAdoption = { groups: Group[]; alerts: string[] };
const id = /^[a-zA-Z0-9._-]{1,44}$/;

export function androidAdoption(samples: Iterable<Sample>, now: number): AndroidAdoption {
  const latest = new Map<string, Sample & { build: number; outcome: string; target: string; checked: number }>();
  const boots = new Map<string, Set<string>>();
  const rollbacks = new Map<string, Set<string>>();
  function add(map: Map<string, Set<string>>, key: string, value: string) {
    const set = map.get(key) ?? new Set<string>();
    set.add(value);
    map.set(key, set);
  }
  for (const sample of samples) {
    if (sample.at < now - 86400000 || sample.at > now + 300000) continue;
    const [format, channel, code, outcome, time, launch, , , target, rollback] = sample.detail.split(' ');
    if (format !== 'ota1') {
      if (sample.detail.includes('channel=developer')) continue;
      if ((latest.get(sample.account)?.at ?? -1) < sample.at) {
        latest.set(sample.account, { ...sample, build: 0, outcome: 'unknown', checked: 0, target: '-' });
      }
      continue;
    }
    if (channel !== 'production' || !/^\d{1,10}$/.test(code) || !id.test(target ?? '') || !id.test(rollback ?? '')) continue;
    if (rollback !== '-') add(rollbacks, rollback, sample.account);
    if (target !== '-' && launch && launch !== '-') add(boots, sample.account + ':' + target, launch);
    if ((latest.get(sample.account)?.at ?? -1) <= sample.at) {
      latest.set(sample.account, { ...sample, build: Number(code), outcome, target, checked: Number(time) || 0 });
    }
  }
  const groups = new Map<string, Group>();
  const targets = new Map<string, { failed: number; eligible: number; behind: number }>();
  for (const { build, version, checked, outcome, target, account } of latest.values()) {
    const key = build + ':' + version;
    const group = groups.get(key) ?? { build, version, current: 0, pending: 0, incompatible: 0, failed: 0, rollback: 0, unknown: 0, lastCheck: 0 };
    const status: Status = outcome === 'rollback' || outcome === 'blocked' ? 'rollback'
      : outcome === 'starting' || outcome === 'unknown' || !checked ? 'unknown'
      : outcome === 'current' || outcome === 'pending' || outcome === 'incompatible' ? outcome : 'failed';
    group[status]++;
    if (checked <= now + 300000) group.lastCheck = Math.max(group.lastCheck, checked);
    groups.set(key, group);
    if (target === '-') continue;
    const counts = targets.get(target) ?? { failed: 0, eligible: 0, behind: 0 };
    if (status === 'failed') counts.failed++;
    if ((boots.get(account + ':' + target)?.size ?? 0) >= 2) {
      counts.eligible++;
      if (status !== 'current') counts.behind++;
    }
    targets.set(target, counts);
  }
  const alerts = [];
  for (const [bundle, accounts] of rollbacks) {
    if (accounts.size >= 2) alerts.push(`${bundle} · ${accounts.size} players rolled back`);
  }
  for (const [bundle, counts] of targets) {
    if (counts.failed >= 3) alerts.push(`${bundle} · ${counts.failed} players failed to update`);
    if (counts.eligible && counts.behind / counts.eligible > 0.1) {
      alerts.push(`${bundle} · ${counts.behind}/${counts.eligible} players behind after two launches`);
    }
  }
  return { groups: [...groups.values()].sort((a, b) => b.build - a.build), alerts };
}
