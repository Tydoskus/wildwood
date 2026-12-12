import { resolve } from 'node:path';
import { json, mobile, newestCompatibleRange, readBaselines } from './common.mjs';

export async function androidRange(staged, baselines = null, support = null) {
  const builds = baselines ?? await readBaselines('android', { includeLocal: false });
  const { requiredBuilds } = support ?? await json(resolve(mobile, 'ota/android-support.json'));
  const range = newestCompatibleRange(builds, { ...staged, platform: 'android' });
  if (!range) throw new Error('No compatible Android baseline. Build and record a signed Play release.');
  if (!requiredBuilds?.length) throw new Error('No supported Android builds configured.');
  // A compatible numeric interval alone does not establish that a store build was recorded.
  for (const build of new Set([...requiredBuilds, Math.max(...builds.map(b => b.build))])) {
    if (!builds.some(b => b.build === build)) throw new Error('Missing required Android baseline ' + build);
    if (build < range.minBuild || build > range.maxBuild) throw new Error('OTA would drop supported Android build ' + build);
  }
  return range;
}
