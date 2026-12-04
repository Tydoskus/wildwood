/**
 * Prepares image sources for WebGPU queue.copyExternalImageToTexture(), which
 * accepts ImageBitmap, HTMLCanvasElement, and OffscreenCanvas (not HTMLImageElement).
 */
export type WebGPUExternalSource = ImageBitmap | HTMLCanvasElement | OffscreenCanvas;
export type WebGPUSourceInput = HTMLImageElement | HTMLCanvasElement | ImageBitmap | OffscreenCanvas;

function isHtmlImage(source: WebGPUSourceInput): source is HTMLImageElement {
  return typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement;
}

export function sourceDimensions(source: WebGPUSourceInput): [number, number] {
  if (isHtmlImage(source)) return [source.naturalWidth, source.naturalHeight];
  return [source.width, source.height];
}

/**
 * Converts a raw HTMLImageElement onto a tiny reusable scratch canvas when it
 * has not already been decoded into an ImageBitmap.
 */
export function createExternalSourceBridge() {
  let scratch: HTMLCanvasElement | null = null;
  let scratchCtx: CanvasRenderingContext2D | null = null;

  return {
    resolve(source: WebGPUSourceInput): { external: WebGPUExternalSource; width: number; height: number } | null {
      const [width, height] = sourceDimensions(source);
      if (width <= 0 || height <= 0) return null;
      if (isHtmlImage(source)) {
        if (!source.complete) return null;
        if (!scratch) {
          scratch = document.createElement("canvas");
          scratchCtx = scratch.getContext("2d");
        }
        if (!scratchCtx) return null;
        if (scratch.width !== width || scratch.height !== height) {
          scratch.width = width;
          scratch.height = height;
        } else {
          scratchCtx.clearRect(0, 0, width, height);
        }
        scratchCtx.drawImage(source, 0, 0, width, height);
        return { external: scratch, width, height };
      }
      return { external: source, width, height };
    },
    dispose() {
      if (scratch) {
        scratch.width = 0;
        scratch.height = 0;
        scratch = null;
        scratchCtx = null;
      }
    },
  };
}
