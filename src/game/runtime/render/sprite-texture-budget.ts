import { canvasVersion } from "./frozen-canvas";
import type { SpriteBatch, SpriteSource } from "./sprite-recorder";
import { sourceDimensions } from "./webgpu-image-source";

type Texture = { usedAt: number; bytes: number; version: number };
const IDLE_FRAMES = 180;

/**
 * Make room before uploading a frame. Releasing old textures after the uploads
 * can briefly hold two maps at once. Protect every source the frame will need,
 * including ones drawn late, and count repeated images only once.
 */
export function createSpriteTextureBudget<T extends Texture>(
  textures: Map<SpriteSource, T>,
  stats: { bytes: () => number; budget: number; evictions: number },
  maxCount: number,
  maxSide: number,
  forget: (source: SpriteSource, entry: T) => void,
) {
  const incoming = new Set<SpriteSource>();
  return function reserve(batches: readonly SpriteBatch[], frame: number) {
    let newBytes = 0;
    for (const { source } of batches) {
      if (!source) continue;
      const entry = textures.get(source);
      if (entry) {
        if (entry.usedAt === frame) continue;
        entry.usedAt = frame;
        if (entry.version === canvasVersion(source)) continue;
      } else if (incoming.has(source)) continue;

      const [width, height] = sourceDimensions(source);
      if (!(width > 0 && height > 0) || width > maxSide || height > maxSide) {
        incoming.clear();
        return false;
      }
      const bytes = width * height * 4;
      if (entry?.bytes === bytes) continue;
      if (entry) forget(source, entry);
      incoming.add(source);
      newBytes += bytes;
    }
    const newCount = incoming.size;
    incoming.clear();

    if (frame % 30 === 0) {
      for (const [source, entry] of textures) {
        if (entry.usedAt < frame && (frame - entry.usedAt >= IDLE_FRAMES || !source.width || !source.height)) forget(source, entry);
      }
    }
    const space = stats.budget - newBytes, slots = maxCount - newCount;
    if (stats.bytes() <= space && textures.size <= slots) return true;
    const idle = [...textures].filter(([, entry]) => entry.usedAt < frame).sort((a, b) => a[1].usedAt - b[1].usedAt);
    for (const [source, entry] of idle) {
      if (stats.bytes() <= space && textures.size <= slots) break;
      forget(source, entry);
      stats.evictions++;
    }
    // A crowd may need many tiny labels. The count limits what stays idle,
    // while the byte budget holds even if this frame alone is too large.
    return stats.bytes() <= space;
  };
}
