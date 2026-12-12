import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertCompatible, committedBaselines, compatibility, json, mobile, root, writeJson } from './common.mjs';

// AAB manifests are aapt2 XmlNode protobufs. Read only the root's attributes
// so a version override in Gradle is captured even on an archived build.
function fields(data, number) {
  let i = 0;
  function uint() {
    let n = 0;
    for (let shift = 0; shift <= 28 && i < data.length; shift += 7) {
      const byte = data[i++];
      n += (byte & 127) * 2 ** shift;
      if (byte < 128) return n;
    }
    throw new Error('Invalid Android manifest integer.');
  }
  const values = [];
  while (i < data.length) {
    const tag = uint();
    if ((tag & 7) === 0) { uint(); continue; }
    if ((tag & 7) !== 2) throw new Error('Unsupported Android manifest encoding.');
    const length = uint();
    if (i + length > data.length) throw new Error('Truncated Android manifest.');
    if (tag >>> 3 === number) values.push(data.subarray(i, i + length));
    i += length;
  }
  return values;
}
export function attributes(bytes) {
  const [element] = fields(bytes, 1);
  if (fields(element, 3)[0]?.toString() !== 'manifest') throw new Error('Missing manifest.');
  return Object.fromEntries(fields(element, 4).map(attr => [
    fields(attr, 2)[0].toString(), fields(attr, 3)[0]?.toString(),
  ]));
}

function verifyUpload(file, expected) {
  const bundled = resolve(mobile, '.build/jdk21/Contents/Home');
  const home = process.env.JAVA_HOME || (existsSync(bundled) ? bundled : '');
  const java = (tool, args) => execFileSync(home ? resolve(home, 'bin', tool) : tool,
    ['-J-Duser.language=en', ...args], { encoding: 'utf8' });
  const check = java('jarsigner', ['-verify', file]);
  const cert = java('keytool', ['-printcert', '-jarfile', file]);
  const sha = cert.match(/SHA256:\s*([0-9A-F:]+)/i)?.[1].replaceAll(':', '').toLowerCase();
  if (!check.includes('jar verified.') || check.includes('unsigned entries') || sha !== expected) {
    throw new Error('Expected a fully signed WildStat release AAB with the configured upload certificate.');
  }
}

export async function recordAndroidBaseline(file, expectedBuild) {
  const support = await json(resolve(mobile, 'ota/android-support.json'));
  verifyUpload(file, support.uploadCertificateSha256);
  const read = path => execFileSync('unzip', ['-p', file, 'base/' + path]);
  const asset = name => JSON.parse(read('assets/' + name + '.json'));
  const manifest = attributes(read('manifest/AndroidManifest.xml'));
  const config = asset('capacitor.config');
  const key = (await json(resolve(mobile, 'ota/public-key.json'))).pem;
  const build = Number(manifest.versionCode);
  if (!Number.isSafeInteger(build) || build < 1 || (expectedBuild && expectedBuild !== build)
    || manifest.package !== 'com.wildstatmmo.preview' || config.appId !== manifest.package
    || config.plugins?.LiveUpdate?.publicKey !== key) throw new Error('Unexpected Android build, app ID or OTA key.');
  const staged = asset('public/ota-build');
  if (staged.testPurchasesEnabled !== false || asset('public/native-build').testPurchasesEnabled !== false
    || !staged.version || staged.version !== manifest.versionName || staged.version !== asset('public/version').version) {
    throw new Error('Test purchases or inconsistent AAB versions.');
  }
  const current = await compatibility(resolve(root, 'public/version.json'));
  // An archived legacy fingerprint must match the entire tree before migration.
  assertCompatible({ ...staged, platform: 'android' }, current);
  const { runtime, saveFormat, protocol, nativeFingerprint, version } = staged;
  const baseline = { runtime, saveFormat, protocol, nativeFingerprint, androidFingerprint: current.androidFingerprint,
    version, platform: 'android', build };
  const path = resolve(committedBaselines, 'android-' + build + '.json');
  if (existsSync(path)) {
    const previous = await json(path);
    assertCompatible(previous, baseline);
    if (previous.version !== version || previous.build !== build || previous.protocol !== protocol) {
      throw new Error('Existing baseline belongs to another build.');
    }
  }
  await writeJson(path, baseline);
  console.log(`Recorded Android ${version} (${build}) from signed AAB. Include ${path} in the release commit.`);
}
