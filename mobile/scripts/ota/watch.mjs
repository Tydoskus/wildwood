import { verify } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { validateOtaManifest } from '../../../shared/ota-update.ts';
import { compatibility, digest, json, mobile, root, writeJson } from './common.mjs';
import { androidRange } from './android-health.mjs';

const site = 'https://wildstatmmo.com';
const feed = 'ota/production-android.json';
const key = (await json(resolve(mobile, 'ota/public-key.json'))).pem;
const versionFile = resolve(root, 'public/version.json');

export function checkAnnouncement(envelope, { staged, range, expectedId, previous, pin, publicKey = key }) {
  if (typeof envelope?.payload !== 'string' || envelope.payload.length > 16000 ||
      !verify('sha256', Buffer.from(envelope.payload), publicKey, Buffer.from(envelope.signature || '', 'base64'))) {
    throw new Error('Invalid Android manifest signature.');
  }
  const m = JSON.parse(envelope.payload);
  if (m.minBuild !== range.minBuild || m.maxBuild !== range.maxBuild) {
    throw new Error(`Android coverage mismatch. Expected ${range.minBuild}–${range.maxBuild}, live ${m.minBuild}–${m.maxBuild}.`);
  }
  validateOtaManifest(m, { ...staged, channel: 'production', platform: 'android', build: range.minBuild });
  if (previous && (m.sequence < previous.sequence || (m.sequence === previous.sequence && envelope.signature !== previous.signature))) {
    throw new Error('Android announcement sequence regressed or was reused.');
  }
  if (pin) {
    if (pin.signature !== envelope.signature) throw new Error('Live feed differs from the committed rollback.');
  } else {
    if (!m.bundle?.id.startsWith('android-' + staged.version + '-') || m.protocol !== staged.protocol) {
      throw new Error('Android feed is behind or incompatible with ' + staged.version);
    }
    if (expectedId && m.bundle.id !== expectedId) throw new Error('Live OTA differs from the published bundle ' + expectedId);
  }
  return m;
}

async function request(url, method = 'GET') {
  const response = await fetch(url, { method, cache: 'no-store', signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}${new URL(url).pathname}`);
  return response;
}
const live = async path => (await request(site + '/' + path + '?t=' + Date.now())).json();

export async function inspect(previous = {}, expectedId = '') {
  const staged = await compatibility(versionFile);
  const range = await androidRange(staged);
  const pinPath = resolve(root, 'public', feed);
  const pin = existsSync(pinPath) ? await json(pinPath) : null;
  const [website, envelope] = await Promise.all([live('version.json'), live(feed)]);
  if (website.version !== staged.version) throw new Error('Website is not serving expected version ' + staged.version);
  const m = checkAnnouncement(envelope, { staged, range, expectedId, previous, pin });
  const state = { sequence: m.sequence, signature: envelope.signature };
  if (pin && process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, 'Android production is pinned. Automatic updates are paused.\n');
  }
  const b = m.bundle;
  if (b) {
    if (!expectedId && previous.checksum === b.checksum && previous.bundleSignature === b.signature
        && previous.url === b.url && Date.now() - previous.verifiedAt < 86400000) {
      await request(b.url, 'HEAD');
      state.verifiedAt = previous.verifiedAt;
    } else {
      const bytes = Buffer.from(await (await request(b.url)).arrayBuffer());
      if (digest(bytes) !== b.checksum || !verify('sha256', bytes, key, Buffer.from(b.signature, 'base64'))) {
        throw new Error('Android ZIP checksum or signature mismatch.');
      }
      state.verifiedAt = Date.now();
    }
    Object.assign(state, { checksum: b.checksum, bundleSignature: b.signature, url: b.url });
  }
  console.log(`Android ${pin ? 'pinned' : 'production'}: ${b?.id ?? 'installed app'}, builds ${m.minBuild}–${m.maxBuild}, web ${website.version}.`);
  return state;
}

// Keep alerts free of player information, tokens and mentions. No webhook is
// required for the Actions check itself to fail.
export async function notify(message, webhook = process.env.OTA_DISCORD_WEBHOOK) {
  if (!webhook) return false;
  try {
    const response = await fetch(webhook, { method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: message.slice(0, 1800), allowed_mentions: { parse: [] } }) });
    if (!response.ok) throw new Error();
    return true;
  } catch { throw new Error('OTA Discord delivery failed. Check the webhook secret.'); }
}

export async function updateIncident(previous, failure, url, send = notify) {
  const notified = previous.notified || '';
  if (failure === notified) return notified;
  return await send('WildStat Android OTA ' + (failure || 'recovered') + '\n' + url) ? failure : notified;
}

async function run() {
  if (process.argv.includes('--preflight')) {
    const staged = await compatibility(versionFile);
    const range = await androidRange(staged);
    const pinPath = resolve(root, 'public', feed);
    if (existsSync(pinPath)) {
      const pin = await json(pinPath);
      checkAnnouncement(pin, { staged, range, pin });
    }
    console.log(`Android coverage: ${range.minBuild}–${range.maxBuild}`);
    return;
  }
  const path = process.env.OTA_STATE;
  const prior = path && existsSync(path) ? await json(path) : {};
  let next = prior, failure = '';
  const expected = process.env.OTA_EXPECTED_ID || '';
  for (let attempt = 0; attempt < (path ? 3 : 1); attempt++) {
    try {
      if (process.env.OTA_PUBLISH_RESULT === 'failure') throw new Error('Android publishing failed. Check the android-ota job.');
      if (process.env.OTA_AUTO_DISABLED === 'true') throw new Error('Automatic Android publishing is disabled.');
      next = await inspect(prior, expected);
      failure = '';
      break;
    } catch (error) {
      failure = error.message;
      if (process.env.OTA_PUBLISH_RESULT === 'failure') break;
      if (attempt < 2 && path) await delay(15000);
    }
  }
  if (path) {
    const url = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
    const state = { ...next, failure, notified: await updateIncident(prior, failure, url) };
    if (JSON.stringify(state) !== JSON.stringify(prior)) {
      await writeJson(path, state);
      if (process.env.GITHUB_OUTPUT) {
        await appendFile(process.env.GITHUB_OUTPUT, 'changed=yes\n');
      }
    }
  }
  if (failure) throw new Error(failure);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(error => { console.error(error.message); process.exitCode = 1; });
}
