import { isAppleMobileBrowser } from "./apple-mobile";
import { freezeCopy, frozenCopyOf, thawCopy } from "./frozen-canvas";
import { isGpuSpriteRecording, spriteRecordingFrame } from "./gpu-fx-hint";
import { HUD_WRITER, type HudContext } from "./hud-instances";

/**
 * A few large shared canvases ("pages") that many small pre-drawn images are packed onto, in place of
 * one canvas each. Hundreds of tiny canvases (every enemy's name label and name plate) can run past a
 * browser's limits on GPU canvases: in Firefox some come out blank, and a GPU
 * handles a few big images better than hundreds of small ones anyway.
 *
 * Images are packed in rows ("shelves"). Pages are made only when needed, up to a cap. When every page
 * is full, the next allocation fails (the caller then makes its own canvas) and the atlas
 * starts over at the next resetIfFull(): every page is cleared and every onReset listener drops what
 * it cached, so call resetIfFull() only where nothing from the atlas is held across the call. release()
 * does the same and also lets the pages go, so pages filled on earlier maps are not kept all session.
 * Canvas 2D draws from a frozen bitmap copy once a page has settled. GPU renderers cache the page directly.
 */
export type AtlasImage = {
  canvas: HTMLCanvasElement;
  /** The image's rectangle on its canvas, in canvas pixels; absent for a canvas of its own. */
  sx?: number; sy?: number; sw?: number; sh?: number;
};
export type AtlasRegion = { canvas: HTMLCanvasElement; x: number; y: number; width: number; height: number };

/** Space left between images, so smoothing never blends a neighbour's edge in. */
const GAP = 2;
/** Labels arrive in bursts as a map fills; a page is frozen once none has arrived for this long. */
export const PAGE_SETTLE_MS = 500;

type Page = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D | null; shelfTop: number; shelfHeight: number; cursorX: number;
  settle?: ReturnType<typeof setTimeout> };

export function createCanvasAtlas(options: { pageSize?: number; maxPages?: number; createCanvas?: () => HTMLCanvasElement } = {}) {
  const pageSize = options.pageSize ?? 1024;
  // WebKit uploads the entire page after a single new label. Split the
  // default 4 MiB square into 1 MiB strips with the same width and total budget.
  const strips = options.pageSize === undefined && isAppleMobileBrowser() ? 4 : 1;
  const pageHeight = pageSize / strips;
  const maxPages = (options.maxPages ?? 8) * strips;
  const createCanvas = options.createCanvas ?? (() => document.createElement("canvas"));
  const pages: Page[] = [];
  const resetListeners: (() => void)[] = [];
  let full = false;
  let lastFrame = -1;

  function place(page: Page, width: number, height: number) {
    if (page.cursorX + width > pageSize) {
      page.shelfTop += page.shelfHeight + GAP;
      page.shelfHeight = 0;
      page.cursorX = 0;
    }
    if (page.shelfTop + height > pageHeight) return null;
    const at = { x: page.cursorX, y: page.shelfTop };
    page.cursorX += width + GAP;
    page.shelfHeight = Math.max(page.shelfHeight, height);
    return at;
  }

  /** Room for a width × height image (canvas pixels), or null: too big for a page, or the atlas is full. */
  function allocate(width: number, height: number): AtlasRegion | null {
    const w = Math.ceil(width), h = Math.ceil(height);
    if (!(w > 0) || !(h > 0) || w > pageSize || h > pageHeight) return null;
    for (const page of pages) {
      const at = place(page, w, h);
      if (at) return { canvas: page.canvas, x: at.x, y: at.y, width: w, height: h };
    }
    if (pages.length < maxPages) {
      const canvas = createCanvas();
      canvas.width = pageSize;
      canvas.height = pageHeight;
      const page: Page = { canvas, context: canvas.getContext("2d"), shelfTop: 0, shelfHeight: 0, cursorX: 0 };
      pages.push(page);
      const at = place(page, w, h);
      if (at) return { canvas, x: at.x, y: at.y, width: w, height: h };
    }
    full = true;
    return null;
  }

  /**
   * Draws into a region: `draw` gets the page's context translated to the region's corner and clipped
   * to it. Use transform(), not setTransform(), inside, so the translation holds.
   */
  function drawInto(region: AtlasRegion, draw: (ctx: CanvasRenderingContext2D) => void) {
    const page = pages.find(candidate => candidate.canvas === region.canvas);
    const ctx = page?.context;
    if (!page || !ctx) return false;
    thaw(page);
    ctx.save();
    ctx.beginPath();
    ctx.rect(region.x, region.y, region.width, region.height);
    ctx.clip();
    ctx.translate(region.x, region.y);
    draw(ctx);
    ctx.restore();
    // Recording ends before the timer fires, so decide while the backend is known.
    if (!isGpuSpriteRecording()) {
      page.settle = setTimeout(() => { page.settle = undefined; freezeCopy(page.canvas); }, PAGE_SETTLE_MS);
    }
    return true;
  }

  /** The page is about to change: its frozen copy goes, and a pending freeze waits for it to settle again. */
  function thaw(page: Page) {
    thawCopy(page.canvas);
    if (page.settle !== undefined) clearTimeout(page.settle);
    page.settle = undefined;
  }

  /** Starts over if an allocation found the atlas full: pages cleared, listeners told to drop their caches. */
  function resetIfFull() {
    // GPU draws still refer to the page until the whole frame is submitted.
    // Between labels in one recording, a spill must use the caller's fallback.
    if (isGpuSpriteRecording()) {
      if (lastFrame === spriteRecordingFrame()) return false;
      lastFrame = spriteRecordingFrame();
    }
    if (!full) return false;
    full = false;
    for (const page of pages) {
      thaw(page);
      page.context?.clearRect(0, 0, pageSize, pageHeight);
      page.shelfTop = 0; page.shelfHeight = 0; page.cursorX = 0;
    }
    for (const listener of resetListeners) listener();
    return true;
  }

  /**
   * Gives every page back (a new map needs few of the last one's images): pages emptied and dropped, listeners
   * told to drop what they cached. Same rule as resetIfFull(): nothing from the atlas may be held across it.
   */
  function release() {
    full = false;
    for (const page of pages.splice(0)) {
      thaw(page);
      page.canvas.width = 0;
      page.canvas.height = 0;
    }
    for (const listener of resetListeners) listener();
  }

  return { allocate, drawInto, resetIfFull, release, onReset: (listener: () => void) => { resetListeners.push(listener); }, pageCount: () => pages.length };
}
export type CanvasAtlas = ReturnType<typeof createCanvasAtlas>;

/** A bar, or a horizontal slice of its fill, at whole device coordinates.
 * Keep it in the same draw as the name, digits and reward on mobile. */
export function drawAtlasPixels(ctx: Pick<CanvasRenderingContext2D, "drawImage">, image: AtlasImage,
  left: number, top: number, offset = 0, width = image.sw ?? image.canvas.width) {
  const { canvas, sx = 0, sy = 0, sh = canvas.height } = image;
  if (!canvas.width || !sh) return;
  const write = image.sw !== undefined && (ctx as HudContext)[HUD_WRITER];
  if (write) return write({ canvas, x: sx + offset, y: sy, width, height: sh }, left, top);
  ctx.drawImage(frozenCopyOf(canvas), sx + offset, sy, width, sh, left, top, width, sh);
}

/** Draws an atlas image (or a canvas of its own) at dx, dy, dw × dh. */
export function drawAtlasImage(ctx: Pick<CanvasRenderingContext2D, "drawImage">, image: AtlasImage, dx: number, dy: number, dw: number, dh: number) {
  // A released page is zero-sized, and drawing one would throw.
  if (!image.canvas.width || !image.canvas.height) return;
  const source = frozenCopyOf(image.canvas);
  if (image.sw === undefined || image.sh === undefined) ctx.drawImage(source, dx, dy, dw, dh);
  else ctx.drawImage(source, image.sx ?? 0, image.sy ?? 0, image.sw, image.sh, dx, dy, dw, dh);
}
