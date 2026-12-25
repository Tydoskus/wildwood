import type { GroundTileWindow, StaticWorldTileFrame } from "./world-gpu-types";
import { sourceDimensions } from "./webgpu-image-source";

type TileSlot = {
  layer: number;
  source: HTMLCanvasElement | ImageBitmap;
  lastUsed: number;
};

/**
 * Reusable texture_2d_array pool for fixed-size static ground tiles (640x640).
 * Replaces per-tile GPU texture allocation/destruction while walking with a
 * free-list of array layers so all visible ground tiles draw in 1 instanced call.
 */
export function createWebGPUTilePool(
  device: GPUDevice,
  maxArrayLayers = 128,
  initialArrayLayers = Math.min(maxArrayLayers, 48),
) {
  let texture: GPUTexture | null = null;
  let view: GPUTextureView | null = null;
  let tileWidth = 0;
  let tileHeight = 0;
  let capacity = 0;
  let frame = 0;
  const slots = new Map<string, TileSlot>();
  const freeLayers: number[] = [];

const TILE_TEXTURE_USAGE = typeof GPUTextureUsage !== "undefined"
  ? GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
  : 0x04 | 0x02 | 0x10;

  function createBacking(width: number, height: number, layers: number) {
    texture?.destroy();
    texture = device.createTexture({
      label: "world-ground-tile-array",
      size: { width, height, depthOrArrayLayers: layers },
      format: "rgba8unorm",
      usage: TILE_TEXTURE_USAGE,
    });
    view = texture.createView({ dimension: "2d-array", baseArrayLayer: 0, arrayLayerCount: layers });
    tileWidth = width;
    tileHeight = height;
    capacity = layers;
    slots.clear();
    freeLayers.length = 0;
    for (let layer = layers - 1; layer >= 0; layer -= 1) freeLayers.push(layer);
  }

  function ensureCapacity(width: number, height: number, needed: number) {
    const capLimit = Math.max(1, Math.min(maxArrayLayers, device.limits.maxTextureArrayLayers || 256));
    if (texture && tileWidth === width && tileHeight === height && capacity >= needed) return false;
    const minInitial = Math.min(capLimit, Math.max(1, initialArrayLayers));
    const target = Math.min(capLimit, Math.max(minInitial, Math.ceil(needed * 1.25), needed));
    createBacking(width, height, Math.max(1, target));
    return true;
  }

  /**
   * Synchronizes the visible tiles for one frame. Returns the instance data
   * count and whether the underlying texture view changed (requiring a bind group rebuild).
   */
  function sync(
    tiles: readonly StaticWorldTileFrame[],
    width: number,
    height: number,
    zoom: number,
    outInstances: Float32Array,
    outLayers: Uint32Array,
    nearby?: GroundTileWindow["nearby"],
  ): { count: number; viewChanged: boolean; view: GPUTextureView | null } {
    frame += 1;
    // Filter visible real tiles; 1x1 ground placeholders match the pass clear color and need no upload.
    const visible: { tile: StaticWorldTileFrame; left: number; top: number; right: number; bottom: number }[] = [];
    let expectedW = 0;
    let expectedH = 0;
    for (const tile of tiles) {
      const left = tile.left * zoom;
      const top = tile.top * zoom;
      // Store matching endpoints. Adding a separately rounded width in the shader
      // can put the two sides of a shared edge on opposite sides of a pixel center.
      const right = (tile.left + tile.width) * zoom;
      const bottom = (tile.top + tile.height) * zoom;
      if (right <= 0 || bottom <= 0 || left >= width || top >= height) continue;
      const [sw, sh] = sourceDimensions(tile.source);
      if (sw <= 1 || sh <= 1) continue;
      if (expectedW === 0) { expectedW = sw; expectedH = sh; }
      if (sw !== expectedW || sh !== expectedH) continue;
      visible.push({ tile, left, top, right, bottom });
    }
    if (!visible.length) return { count: 0, viewChanged: false, view };

    const viewChanged = ensureCapacity(expectedW, expectedH, visible.length);
    if (!texture || !view) return { count: 0, viewChanged: false, view: null };

    // Mark all already-resident visible tiles before allocating new layers so LRU eviction
    // keeps off-screen border tiles cached in VRAM (avoiding re-uploads while zooming in/out)
    // and never evicts a tile needed later in this same frame.
    for (const entry of visible) {
      const existing = slots.get(entry.tile.key);
      if (existing) existing.lastUsed = frame;
    }

    let uploaded = false;
    const acquire = (tile: Pick<StaticWorldTileFrame, "key" | "source">) => {
      let slot = slots.get(tile.key);
      if (slot?.source === tile.source) return slot;
      if (!slot) {
        let layer = freeLayers.pop();
        if (layer === undefined) {
          // Capacity hit the hardware layer cap; evict least recently used non-current slot.
          let oldestKey: string | null = null;
          let oldestUsed = Infinity;
          for (const [candidateKey, candidate] of slots) {
            if (candidate.lastUsed < frame && candidate.lastUsed < oldestUsed) {
              oldestUsed = candidate.lastUsed;
              oldestKey = candidateKey;
            }
          }
          if (oldestKey === null) return undefined;
          layer = slots.get(oldestKey)!.layer;
          slots.delete(oldestKey);
        }
        slot = { layer, source: tile.source, lastUsed: frame };
        slots.set(tile.key, slot);
      }
      slot.source = tile.source;
      slot.lastUsed = frame;
      device.queue.copyExternalImageToTexture(
        { source: tile.source },
        { texture: texture!, origin: { x: 0, y: 0, z: slot.layer } },
        { width: expectedW, height: expectedH },
      );
      uploaded = true;
      return slot;
    };

    let count = 0;
    for (const { tile, left, top, right, bottom } of visible) {
      const slot = acquire(tile);
      if (!slot) break;
      // TileInstance layout: 8 x 4 bytes (32 bytes): rect(4f), layer(1u), pad(3u)
      const base = count * 8;
      outInstances[base] = left;
      outInstances[base + 1] = top;
      outInstances[base + 2] = right;
      outInstances[base + 3] = bottom;
      outLayers[base + 4] = slot.layer;
      outLayers[base + 5] = 0;
      outLayers[base + 6] = 0;
      outLayers[base + 7] = 0;
      count += 1;
    }

    // Spare layers only. A neighbor never grows the backing array or adds a draw instance.
    if (!uploaded && nearby && count < capacity) {
      for (const tile of nearby) {
        const slot = slots.get(tile.key);
        if (slot) slot.lastUsed = frame;
      }
      for (const tile of nearby) {
        if (slots.get(tile.key)?.source === tile.source) continue;
        const [w, h] = sourceDimensions(tile.source);
        if (w !== expectedW || h !== expectedH) continue;
        acquire(tile);
        break;
      }
    }

    return { count, viewChanged, view };
  }

  function clear() {
    slots.clear();
    freeLayers.length = 0;
    for (let layer = capacity - 1; layer >= 0; layer -= 1) freeLayers.push(layer);
  }

  function destroy() {
    slots.clear();
    freeLayers.length = 0;
    texture?.destroy();
    texture = null;
    view = null;
    capacity = 0;
  }

  return { sync, clear, destroy, view: () => view, layerCount: () => slots.size };
}
