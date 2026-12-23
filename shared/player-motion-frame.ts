/**
 * Compact wire format shared by SpacetimeDB and browser clients.
 *
 * Nearby motion samples are 16 bytes:
 *   network id u32 | x deci-units u16 | y deci-units u16 |
 *   vx deci-units/second i16 | vy deci-units/second i16 |
 *   simulation tick u16 | motion epoch u16
 *
 * The independent all-map minimap snapshot stays position-only at 8 bytes:
 *   network id u32 | x deci-units u16 | y deci-units u16
 *
 * The Town and the forest round it reach far past u16 deci-units, and west and
 * north of 0, so their frames carry x and y as i32 (motion samples 20 bytes, map
 * samples 12). A decoder tells the two apart by size: every other map keeps the
 * narrow format.
 *
 * Identity/profile/equipment data travels in a stable map presentation cache.
 * Keeping strings out of movement frames makes each publication cheap even
 * with hundreds of actors.
 */
export const PLAYER_MAP_FRAME_HZ = 1;
export const PLAYER_MOTION_SAMPLE_BYTES = 16;
export const PLAYER_MAP_SAMPLE_BYTES = 8;
export const WIDE_PLAYER_MOTION_SAMPLE_BYTES = 20;
export const WIDE_PLAYER_MAP_SAMPLE_BYTES = 12;
export const PLAYER_POSITION_SCALE = 10;
export const PLAYER_VELOCITY_SCALE = 10;
// The minimap is roughly 120 CSS pixels wide and draws five-pixel player dots.
// More than a 16x16 grid of exact markers is visually redundant, so large maps
// transmit one centroid per occupied cell instead of one sample per player.
export const PLAYER_MAP_FRAME_MAX_SAMPLES = 256;

const UINT16_MAX = 0xffff;
const UINT32_MAX = 0xffffffff;

export type PlayerMotionSample = {
  networkId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  simulationTick: number;
  motionEpoch: number;
};

export type PlayerMapSample = Pick<PlayerMotionSample, "networkId" | "x" | "y">;

type MapSampleBucket = {
  key: number;
  networkId: number;
  x: number;
  y: number;
  count: number;
};

function boundedInteger(value: number, maximum: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(maximum, Math.round(value)));
}

function boundedSignedInteger(value: number, minimum: number, maximum: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

/** A position in tenths, as wide or narrow frames hold it. */
const positionInteger = (value: number, wide: boolean) => wide
  ? boundedSignedInteger(value * PLAYER_POSITION_SCALE, -0x80000000, 0x7fffffff) : boundedInteger(value * PLAYER_POSITION_SCALE, UINT16_MAX);

function wrappedUint16(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value) & UINT16_MAX;
}

/**
 * Keeps exact minimap markers at normal populations and spatially aggregates
 * large maps into a bounded grid. Runtime movement frames remain exact.
 */
export function compactPlayerMapSamples(
  samples: readonly PlayerMapSample[],
  /** The part of the map they crowd in: past it, each keeps their own marker. */
  area: { left: number; top: number; right: number; bottom: number },
  maximum = PLAYER_MAP_FRAME_MAX_SAMPLES,
): readonly PlayerMapSample[] {
  const limit = Number.isFinite(maximum) ? Math.max(1, Math.floor(maximum)) : PLAYER_MAP_FRAME_MAX_SAMPLES;
  if (samples.length <= limit) return samples;
  const worldWidth = area.right - area.left, worldHeight = area.bottom - area.top;
  if (!(worldWidth > 0) || !(worldHeight > 0)) return samples.slice(0, limit);

  const aspect = worldWidth / worldHeight;
  const columns = Math.max(1, Math.min(limit, Math.floor(Math.sqrt(limit * aspect))));
  const rows = Math.max(1, Math.floor(limit / columns));
  const buckets = new Map<number, MapSampleBucket>(), alone: PlayerMapSample[] = [];

  for (const sample of samples) {
    if (sample.x < area.left || sample.x > area.right || sample.y < area.top || sample.y > area.bottom) {
      if (alone.length < limit) alone.push({ networkId: sample.networkId, x: sample.x, y: sample.y });
      continue;
    }
    const column = Math.max(0, Math.min(columns - 1, Math.floor((sample.x - area.left) / worldWidth * columns)));
    const row = Math.max(0, Math.min(rows - 1, Math.floor((sample.y - area.top) / worldHeight * rows)));
    const key = row * columns + column;
    const bucket = buckets.get(key);
    if (!bucket) {
      buckets.set(key, {
        key,
        networkId: sample.networkId,
        x: sample.x,
        y: sample.y,
        count: 1,
      });
      continue;
    }
    bucket.networkId = Math.min(bucket.networkId, sample.networkId);
    bucket.x += sample.x;
    bucket.y += sample.y;
    bucket.count += 1;
  }

  return [...buckets.values()]
    .sort((a, b) => a.key - b.key)
    .map((bucket) => ({
      networkId: bucket.networkId,
      x: bucket.x / bucket.count,
      y: bucket.y / bucket.count,
    }))
    .concat(alone);
}

function writeUint32(bytes: Uint8Array, offset: number, value: number) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = value >>> 8 & 0xff;
  bytes[offset + 2] = value >>> 16 & 0xff;
  bytes[offset + 3] = value >>> 24 & 0xff;
}
const readUint32 = (payload: Uint8Array, offset: number) => (
  payload[offset] | payload[offset + 1] << 8 | payload[offset + 2] << 16 | payload[offset + 3] << 24
) >>> 0;
const readInt32 = (payload: Uint8Array, offset: number) => readUint32(payload, offset) | 0;

/** `wide`: i32 positions, for a map past u16 deci-units reach (the Town's). */
export function encodePlayerMapFrame(samples: readonly PlayerMapSample[], wide = false) {
  const size = wide ? WIDE_PLAYER_MAP_SAMPLE_BYTES : PLAYER_MAP_SAMPLE_BYTES;
  const bytes = new Uint8Array(samples.length * size);
  let offset = 0;
  for (const sample of samples) {
    const networkId = boundedInteger(sample.networkId, UINT32_MAX) >>> 0;
    const x = positionInteger(sample.x, wide), y = positionInteger(sample.y, wide);
    writeUint32(bytes, offset, networkId);
    if (wide) {
      writeUint32(bytes, offset + 4, x);
      writeUint32(bytes, offset + 8, y);
    } else {
      bytes[offset + 4] = x & 0xff;
      bytes[offset + 5] = x >>> 8;
      bytes[offset + 6] = y & 0xff;
      bytes[offset + 7] = y >>> 8;
    }
    offset += size;
  }
  return bytes;
}

export function decodePlayerMapFrame(payload: Uint8Array, playerCount: number): PlayerMapSample[] {
  if (!Number.isSafeInteger(playerCount) || playerCount < 0) throw new RangeError("Invalid player map frame count");
  const expectedBytes = playerCount * PLAYER_MAP_SAMPLE_BYTES;
  const wide = playerCount > 0 && payload.byteLength === playerCount * WIDE_PLAYER_MAP_SAMPLE_BYTES;
  if (payload.byteLength !== expectedBytes && !wide) {
    throw new RangeError(`Invalid player map frame length: expected ${expectedBytes}, received ${payload.byteLength}`);
  }
  const size = wide ? WIDE_PLAYER_MAP_SAMPLE_BYTES : PLAYER_MAP_SAMPLE_BYTES;
  const samples: PlayerMapSample[] = [];
  for (let offset = 0; offset < payload.length; offset += size) {
    samples.push({
      networkId: readUint32(payload, offset),
      x: (wide ? readInt32(payload, offset + 4) : payload[offset + 4] | payload[offset + 5] << 8) / PLAYER_POSITION_SCALE,
      y: (wide ? readInt32(payload, offset + 8) : payload[offset + 6] | payload[offset + 7] << 8) / PLAYER_POSITION_SCALE,
    });
  }
  return samples;
}

/** `wide`: i32 positions, as encodePlayerMapFrame. */
export function encodePlayerMotionFrame(samples: readonly PlayerMotionSample[], wide = false) {
  const size = wide ? WIDE_PLAYER_MOTION_SAMPLE_BYTES : PLAYER_MOTION_SAMPLE_BYTES;
  // Wide samples put x and y in eight bytes; everything after them moves along by four.
  const shift = wide ? 4 : 0;
  const bytes = new Uint8Array(samples.length * size);
  let offset = 0;
  for (const sample of samples) {
    const networkId = boundedInteger(sample.networkId, UINT32_MAX) >>> 0;
    const x = positionInteger(sample.x, wide), y = positionInteger(sample.y, wide);
    const vx = boundedSignedInteger(sample.vx * PLAYER_VELOCITY_SCALE, -0x8000, 0x7fff);
    const vy = boundedSignedInteger(sample.vy * PLAYER_VELOCITY_SCALE, -0x8000, 0x7fff);
    const simulationTick = wrappedUint16(sample.simulationTick);
    const motionEpoch = wrappedUint16(sample.motionEpoch);

    writeUint32(bytes, offset, networkId);
    if (wide) {
      writeUint32(bytes, offset + 4, x);
      writeUint32(bytes, offset + 8, y);
    } else {
      bytes[offset + 4] = x & 0xff;
      bytes[offset + 5] = x >>> 8;
      bytes[offset + 6] = y & 0xff;
      bytes[offset + 7] = y >>> 8;
    }
    bytes[offset + shift + 8] = vx & 0xff;
    bytes[offset + shift + 9] = vx >>> 8 & 0xff;
    bytes[offset + shift + 10] = vy & 0xff;
    bytes[offset + shift + 11] = vy >>> 8 & 0xff;
    bytes[offset + shift + 12] = simulationTick & 0xff;
    bytes[offset + shift + 13] = simulationTick >>> 8;
    bytes[offset + shift + 14] = motionEpoch & 0xff;
    bytes[offset + shift + 15] = motionEpoch >>> 8;
    offset += size;
  }
  return bytes;
}

export function decodePlayerMotionFrame(payload: Uint8Array, playerCount: number): PlayerMotionSample[] {
  if (!Number.isSafeInteger(playerCount) || playerCount < 0) {
    throw new RangeError("Invalid player motion frame count");
  }
  const expectedBytes = playerCount * PLAYER_MOTION_SAMPLE_BYTES;
  const wide = playerCount > 0 && payload.byteLength === playerCount * WIDE_PLAYER_MOTION_SAMPLE_BYTES;
  if (payload.byteLength !== expectedBytes && !wide) {
    throw new RangeError(`Invalid player motion frame length: expected ${expectedBytes}, received ${payload.byteLength}`);
  }

  const size = wide ? WIDE_PLAYER_MOTION_SAMPLE_BYTES : PLAYER_MOTION_SAMPLE_BYTES;
  const shift = wide ? 4 : 0;
  const samples: PlayerMotionSample[] = [];
  for (let offset = 0; offset < payload.length; offset += size) {
    const networkId = readUint32(payload, offset);
    const x = wide ? readInt32(payload, offset + 4) : payload[offset + 4] | payload[offset + 5] << 8;
    const y = wide ? readInt32(payload, offset + 8) : payload[offset + 6] | payload[offset + 7] << 8;
    const vx = (payload[offset + shift + 8] | payload[offset + shift + 9] << 8) << 16 >> 16;
    const vy = (payload[offset + shift + 10] | payload[offset + shift + 11] << 8) << 16 >> 16;
    const simulationTick = payload[offset + shift + 12] | payload[offset + shift + 13] << 8;
    const motionEpoch = payload[offset + shift + 14] | payload[offset + shift + 15] << 8;
    samples.push({
      networkId,
      x: x / PLAYER_POSITION_SCALE,
      y: y / PLAYER_POSITION_SCALE,
      vx: vx / PLAYER_VELOCITY_SCALE,
      vy: vy / PLAYER_VELOCITY_SCALE,
      simulationTick,
      motionEpoch,
    });
  }
  return samples;
}
