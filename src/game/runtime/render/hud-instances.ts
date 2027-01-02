import type { AtlasRegion } from "./canvas-atlas";

/** Device-aligned atlas regions share the world's draw order. Both backends
 * consume 16 bytes per rectangle. No new texture, layer or depth sort. */
export type HudInstances = { words: Uint32Array; count: number };
export type HudWriter = (source: AtlasRegion, left: number, top: number) => void;
export const HUD_WRITER = Symbol("hudWriter");
export type HudContext = CanvasRenderingContext2D & { [HUD_WRITER]?: HudWriter };

/** Signed screen x/y, unsigned atlas x/y and size, then full-precision opacity. */
export function createHudInstances() {
  const data: HudInstances = { words: new Uint32Array(1024), count: 0 };
  let floats = new Float32Array(data.words.buffer);
  function append(cell: AtlasRegion, x: number, y: number, alpha: number) {
    const offset = data.count++ * 4;
    if (offset === data.words.length) {
      const grown = new Uint32Array(offset * 2);
      grown.set(data.words);
      data.words = grown;
      floats = new Float32Array(grown.buffer);
    }
    data.words[offset] = (x & 0xffff) | (y << 16);
    data.words[offset + 1] = cell.x | (cell.y << 16);
    data.words[offset + 2] = cell.width | (cell.height << 16);
    floats[offset + 3] = alpha;
  }
  return { data, append };
}

/** Pack a batch into the existing WebGPU metadata buffer. Bit 10 selects
 * HUD geometry. Bits 11..21 and 22..31 hold width and height minus one.
 * Pages are 512², 1024², or 1024×256 on mobile. The high four bits of
 * each source coordinate hold the UV scale in 1/1024 units. */
export function packHudBatch(out: Uint32Array, first: number, flags: number, page: { width: number; height: number },
  data: HudInstances, start: number, count: number) {
  const units = ((1024 / page.width) << 12) | ((1024 / page.height) << 28);
  const input = data.words;
  const end = (first + count) * 4;
  for (let i = first * 4, j = start * 4; i < end; i += 4, j += 4) {
    const size = input[j + 2];
    out[i] = flags | 1024 | (((size & 65535) - 1) << 11) | (((size >>> 16) - 1) << 22);
    out[i + 1] = input[j];
    out[i + 2] = input[j + 1] | units;
    out[i + 3] = input[j + 3];
  }
}
