import { generateKeyPairSync, sign } from 'node:crypto';
import { test, expect } from 'vitest';
import { fingerprints, isCompatible } from './common.mjs';
import { androidRange } from './android-health.mjs';
import { attributes } from './android-baseline.mjs';
import { checkAnnouncement } from './watch.mjs';

const staged = { platform: 'android', nativeFingerprint: 'one', runtime: 'test', version: '1.2', protocol: 116, saveFormat: 1 };
const builds = [1, 3, 5].map(build => ({ ...staged, build }));
const support = { requiredBuilds: [3, 5] };
test('a required store build needs its own matching baseline even inside the range', async () => {
  await expect(androidRange(staged, [builds[0], builds[2]], support)).rejects.toThrow('Missing required');
  await expect(androidRange(staged, [], support)).rejects.toThrow('No compatible');
  await expect(androidRange(staged, [{ ...builds[1], nativeFingerprint: 'old' }, builds[2]], support)).rejects.toThrow('drop supported');
  await expect(androidRange(staged, [...builds, { ...staged, build: 9, saveFormat: 2 }], support)).rejects.toThrow('drop supported');
  expect(await androidRange(staged, builds, support)).toMatchObject({ minBuild: 1, maxBuild: 5 });
});
test('iOS files and iOS config are isolated after verified migration, shared changes still matter', () => {
  const build = (ios, android, shared) => ({ ...staged, ...fingerprints([
    ['mobile/ios/App/main', ios], ['mobile/android/main', android], ['mobile/package-lock.json', shared],
    ['mobile/capacitor.config.json', JSON.stringify({ ios, android })],
  ]) });
  const first = build('1', '1', '1');
  const second = build('2', '1', '1');
  expect(isCompatible(first, second)).toBe(true);
  expect(isCompatible({ ...first, androidFingerprint: undefined }, second)).toBe(false);
  expect(isCompatible(first, build('1', '2', '1'))).toBe(false);
  expect(isCompatible(first, build('1', '1', '2'))).toBe(false);
  expect(isCompatible({ ...first, platform: 'ios' }, { ...second, platform: 'ios' })).toBe(false);
});
test('read Play build overrides from the binary Android manifest', () => {
  const field = (n, value) => Buffer.concat([Buffer.from([n * 8 + 2, value.length]), Buffer.from(value)]);
  const attribute = (name, value) => field(4, Buffer.concat([field(2, name), field(3, value)]));
  const bytes = field(1, Buffer.concat([field(3, 'manifest'), attribute('versionCode', '777'), attribute('versionName', '1.2')]));
  expect(attributes(bytes)).toEqual({ versionCode: '777', versionName: '1.2' });
  expect(() => attributes(bytes.subarray(0, -1))).toThrow('Truncated');
});

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
function envelope(changes = {}) {
  const payload = JSON.stringify({ ...staged, schema: 1, sequence: 10, minBuild: 1, maxBuild: 5, channel: 'production',
    bundle: { id: 'android-1.2-abc', checksum: 'a'.repeat(64), signature: 'b'.repeat(120), url: 'https://example.com/app.zip' }, ...changes });
  return { payload, signature: sign('sha256', Buffer.from(payload), privateKey).toString('base64') };
}
const context = { staged, publicKey, range: { minBuild: 1, maxBuild: 5 } };
test('validates signed coverage, intended release, protocol and monotonic sequence', () => {
  const live = envelope();
  expect(checkAnnouncement(live, context).sequence).toBe(10);
  expect(() => checkAnnouncement({ ...live, payload: live.payload + ' ' }, context)).toThrow('signature');
  expect(() => checkAnnouncement(envelope({ minBuild: 5 }), context)).toThrow('coverage');
  expect(() => checkAnnouncement(envelope({ protocol: 115 }), context)).toThrow('incompatible');
  expect(() => checkAnnouncement(live, { ...context, expectedId: 'other' })).toThrow('differs');
  expect(() => checkAnnouncement(live, { ...context, previous: { sequence: 11 } })).toThrow('regressed');
  expect(() => checkAnnouncement(live, { ...context, previous: { sequence: 10, signature: 'other' } })).toThrow('reused');
});
test('an intentional rollback requires an exact committed pin', () => {
  const pin = envelope({ bundle: null });
  expect(() => checkAnnouncement(pin, context)).toThrow();
  expect(checkAnnouncement(pin, { ...context, pin }).bundle).toBe(null);
  expect(() => checkAnnouncement(envelope(), { ...context, pin })).toThrow('rollback');
});
test('one alert per incident and one recovery, with no lost notification when unconfigured', async () => {
  const { updateIncident } = await import('./watch.mjs');
  const messages = [];
  const send = async message => { messages.push(message); return true; };
  const state = {};
  for (const failure of ['', 'broken', 'broken', '', '']) {
    state.notified = await updateIncident(state, failure, 'link', send);
  }
  expect(messages).toEqual(['WildStat Android OTA broken\nlink', 'WildStat Android OTA recovered\nlink']);
  expect(await updateIncident({}, 'broken', 'link', async () => false)).toBe('');
});
