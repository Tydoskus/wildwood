import { isGuildCrossingMap } from "../../../../shared/guild-crossing";
import { WORLD } from "../../constants";
import { paintStaticTile, type StaticTileScene } from "./static-tile-painter";
import { closeStaticTile, staticImages, type WorldTileSources } from "./world-tile-sources";
import type { WorldRendererOptions } from "./world-renderer";

const STATIC_TILE_MIN_LIMIT = 12;
const STATIC_TILE_CACHE_PADDING = 4;
const STATIC_TILE_MAX_HIGH_WATER = 64;
const STATIC_TILE_WORKER_CONCURRENCY = 2;
type CachedStaticTile = HTMLCanvasElement | ImageBitmap;
type StaticTileWorkerResult =
  | { type: "tile"; generation: number; key: string; bitmap: ImageBitmap }
  | { type: "error"; generation: number; key: string }
  | { type: "unsupported" };
type StaticTileWorkerRequest = {
  generation: number;
  key: string;
  tileX: number;
  tileY: number;
};
export const STATIC_TILE_SIZE = 640;
export function staticWorldTileRange(
  cameraX: number,
  cameraY: number,
  visibleWidth: number,
  visibleHeight: number,
  padding = 1,
  world: { left?: number; top?: number; w: number; h: number } = WORLD,
) {
  const minimumTileX = Math.floor((world.left ?? 0) / STATIC_TILE_SIZE), minimumTileY = Math.floor((world.top ?? 0) / STATIC_TILE_SIZE);
  const maximumTileX = Math.ceil(world.w / STATIC_TILE_SIZE) - 1;
  const maximumTileY = Math.ceil(world.h / STATIC_TILE_SIZE) - 1;
  return {
    startX: Math.max(minimumTileX, Math.floor(cameraX / STATIC_TILE_SIZE) - padding),
    startY: Math.max(minimumTileY, Math.floor(cameraY / STATIC_TILE_SIZE) - padding),
    // Half-open view. A tile beginning exactly at the far edge has no visible pixels.
    endX: Math.min(maximumTileX, Math.ceil((cameraX + visibleWidth) / STATIC_TILE_SIZE) - 1 + padding),
    endY: Math.min(maximumTileY, Math.ceil((cameraY + visibleHeight) / STATIC_TILE_SIZE) - 1 + padding),
  };
}

type TileRange = ReturnType<typeof staticWorldTileRange>;
type View = { width: number; height: number };
type Bounds = Parameters<typeof staticWorldTileRange>[5];
type PendingTile = { tileX: number; tileY: number; key: string; distance: number };

/** An interval of length L touches at most ceil(L / tileSize) + 1 columns.
 * Use half the unused span on each side to prepare neighbors without raising that peak. */
export function groundUploadMargin(span: number) {
  const spare = Math.ceil(span / STATIC_TILE_SIZE) * STATIC_TILE_SIZE - span;
  return Math.min(96, spare / 2);
}

/**
 * Keeps already-painted outer tiles cached up to `maxHighWater` when zooming back in,
 * so zooming out again reuses the existing tiles with zero repaints or GPU re-uploads.
 */
export function nextStaticTileLimit(
  currentLimit: number,
  preloadTileCount: number,
  minLimit: number,
  cachePadding: number,
  maxHighWater = 64,
) {
  const needed = Math.max(minLimit, preloadTileCount + cachePadding);
  return Math.max(needed, Math.min(maxHighWater, currentLimit));
}


export function createWorldTileCache(options: WorldRendererOptions, sources: WorldTileSources,
  invalidateStaticWorld: () => void, drawStaticWorld: () => boolean) {
  const { camera } = options;
  const { actorShadow } = sources;
  const staticTiles = new Map<string, CachedStaticTile>();
  const pendingStaticTiles = new Set<string>();
  const queuedStaticTileRequests: StaticTileWorkerRequest[] = [];
  const activeStaticTileRequests = new Set<string>();
  const staticTileWaiters = new Set<() => void>();
  const staticTileWorker = (() => {
    if (typeof Worker === "undefined") return null;
    try {
      return new Worker(new URL("./static-tile-worker.ts", import.meta.url), { type: "module" });
    } catch {
      return null;
    }
  })();
  let staticTileWorkerEnabled = Boolean(staticTileWorker);
  /** Tree-bounds count the cached tiles were baked with; -1 before any bake. */
  let bakedTreeBoundsCount = -1;
  let staticTileGeneration = 0;
  let configuredWorkerGeneration = -1;
  let sceneGeneration = -1;
  let cachedStaticScene: StaticTileScene | null = null;
  let staticTileLimit = STATIC_TILE_MIN_LIMIT;
  let staticTilePlaceholder: HTMLCanvasElement | null = null;
  let staticTilePlaceholderGeneration = -1;

  function staticScene() {
    if (!cachedStaticScene || sceneGeneration !== staticTileGeneration) {
      cachedStaticScene = sources.sceneFor(options.getMapId(), options, STATIC_TILE_SIZE);
      sceneGeneration = staticTileGeneration;
    }
    return cachedStaticScene;
  }

  // The protected set changes only when a tile edge enters or leaves the movement window.
  // A full cache can still stream forward by recycling only tiles behind this window.
  const protectedKeys = new Set<string>();
  const ahead: PendingTile[] = [];
  let protectedRange: TileRange | null = null;

  function trimStaticTiles() {
    if (staticTiles.size <= staticTileLimit) return;
    for (const [key, tile] of staticTiles) {
      if (protectedKeys.has(key)) continue;
      staticTiles.delete(key);
      closeStaticTile(tile);
      if (staticTiles.size <= staticTileLimit) break;
    }
  }

  function prepareWindow(view: View, world: Bounds) {
    // At 250 units/s this gives 0.64 s (~38 frames at 60 Hz) to paint an approaching row.
    const pad = STATIC_TILE_SIZE / 4;
    const range = staticWorldTileRange(camera.x - pad, camera.y - pad, view.width + 2 * pad, view.height + 2 * pad, 0, world);
    const visible = staticWorldTileRange(camera.x, camera.y, view.width, view.height, 0, world);
    if (protectedRange && protectedRange.startX === range.startX && protectedRange.startY === range.startY
      && protectedRange.endX === range.endX && protectedRange.endY === range.endY) return visible;
    protectedRange = range;
    protectedKeys.clear();
    ahead.length = 0;
    for (let y = range.startY; y <= range.endY; y++) {
      const dy = Math.max(0, y * STATIC_TILE_SIZE - camera.y - view.height, camera.y - (y + 1) * STATIC_TILE_SIZE);
      for (let x = range.startX; x <= range.endX; x++) {
        const key = tileKey(x, y);
        protectedKeys.add(key);
        if (staticTiles.has(key)) {
          touchStaticTile(key);
          continue;
        }
        const dx = Math.max(0, x * STATIC_TILE_SIZE - camera.x - view.width, camera.x - (x + 1) * STATIC_TILE_SIZE);
        ahead.push({ tileX: x, tileY: y, key, distance: dx * dx + dy * dy });
      }
    }
    // Pop nearest first. Visible tiles are fetched directly before any of these.
    ahead.sort((a, b) => b.distance - a.distance);
    staticTileLimit = nextStaticTileLimit(staticTileLimit, protectedKeys.size, STATIC_TILE_MIN_LIMIT,
      STATIC_TILE_CACHE_PADDING, STATIC_TILE_MAX_HIGH_WATER);
    trimStaticTiles();
    return visible;
  }

  function preload(syncBudget: { remaining: number }) {
    if (queuedStaticTileRequests.length) dispatchStaticTileRequests();
    while (ahead.length && syncBudget.remaining > 0) {
      const { key, tileX, tileY } = ahead[ahead.length - 1];
      if (!staticTiles.has(key) && !pendingStaticTiles.has(key)) {
        if (staticTile(tileX, tileY, syncBudget) === staticTilePlaceholder && !pendingStaticTiles.has(key)) return;
      }
      ahead.pop();
    }
  }

  /** Look up only ready sources. Uploading ahead must never trigger another paint. */
  function groundWindow(view: View, visible: TileRange, world: Bounds) {
    const padX = groundUploadMargin(view.width), padY = groundUploadMargin(view.height);
    const range = staticWorldTileRange(camera.x - padX, camera.y - padY, view.width + 2 * padX, view.height + 2 * padY, 0, world);
    const nearby: { key: string; source: CachedStaticTile }[] = [];
    for (let y = range.startY; y <= range.endY; y++) {
      for (let x = range.startX; x <= range.endX; x++) {
        if (x >= visible.startX && x <= visible.endX && y >= visible.startY && y <= visible.endY) continue;
        const key = tileKey(x, y), source = staticTiles.get(key);
        if (source) nearby.push({ key, source });
      }
    }
    const capacity = (Math.ceil(view.width / STATIC_TILE_SIZE) + 1) * (Math.ceil(view.height / STATIC_TILE_SIZE) + 1);
    return { size: STATIC_TILE_SIZE, capacity, nearby };
  }

  function cacheStaticTile(key: string, tile: CachedStaticTile) {
    const previous = staticTiles.get(key);
    if (previous && previous !== tile) closeStaticTile(previous);
    staticTiles.delete(key);
    staticTiles.set(key, tile);
    trimStaticTiles();
    for (const notify of staticTileWaiters) notify();
  }

  function touchStaticTile(key: string) {
    const tile = staticTiles.get(key);
    if (!tile) return;
    staticTiles.delete(key);
    staticTiles.set(key, tile);
  }

  function disableStaticTileWorker() {
    if (!staticTileWorkerEnabled) return;
    staticTileWorkerEnabled = false;
    protectedRange = null;
    staticTileWorker?.terminate();
    pendingStaticTiles.clear();
    queuedStaticTileRequests.length = 0;
    activeStaticTileRequests.clear();
    for (const notify of staticTileWaiters) notify();
  }

  function staticTileRequestId(generation: number, key: string) {
    return `${generation}\u0000${key}`;
  }

  function dispatchStaticTileRequests() {
    if (!staticTileWorkerEnabled || !staticTileWorker || document.hidden) return;
    while (activeStaticTileRequests.size < STATIC_TILE_WORKER_CONCURRENCY && queuedStaticTileRequests.length > 0) {
      const request = queuedStaticTileRequests.shift();
      if (!request || request.generation !== staticTileGeneration) continue;
      if (!protectedKeys.has(request.key)) {
        pendingStaticTiles.delete(request.key);
        continue;
      }
      activeStaticTileRequests.add(staticTileRequestId(request.generation, request.key));
      staticTileWorker.postMessage({ type: "paint", ...request });
    }
  }

  function finishStaticTileRequest(generation: number, key: string) {
    activeStaticTileRequests.delete(staticTileRequestId(generation, key));
  }

  staticTileWorker?.addEventListener("message", ({ data }: MessageEvent<StaticTileWorkerResult>) => {
    if (data.type === "unsupported") {
      disableStaticTileWorker();
      return;
    }
    if (data.type === "error") {
      finishStaticTileRequest(data.generation, data.key);
      if (data.generation === staticTileGeneration) pendingStaticTiles.delete(data.key);
      disableStaticTileWorker();
      return;
    }
    finishStaticTileRequest(data.generation, data.key);
    if (data.generation !== staticTileGeneration) {
      data.bitmap.close();
      dispatchStaticTileRequests();
      return;
    }
    pendingStaticTiles.delete(data.key);
    cacheStaticTile(data.key, data.bitmap);
    dispatchStaticTileRequests();
  });
  staticTileWorker?.addEventListener("error", disableStaticTileWorker);
  if (!options.actorShadowSprite.complete) options.actorShadowSprite.addEventListener("load", invalidateStaticWorld, { once: true });
  if (!options.snowPine.complete) options.snowPine.addEventListener("load", invalidateStaticWorld, { once: true });
  for (const image of options.lavaPools) {
    if (!image.complete) image.addEventListener("load", invalidateStaticWorld, { once: true });
  }

  function configureStaticTileWorker(scene: StaticTileScene) {
    if (!staticTileWorkerEnabled || !staticTileWorker || configuredWorkerGeneration === staticTileGeneration) return;
    staticTileWorker.postMessage({
      type: "configure",
      generation: staticTileGeneration,
      scene,
      shadowUrl: options.actorShadowSprite.currentSrc || options.actorShadowSprite.src,
    });
    configuredWorkerGeneration = staticTileGeneration;
  }

  function createTileCanvas() {
    const tile = document.createElement("canvas");
    tile.width = STATIC_TILE_SIZE;
    tile.height = STATIC_TILE_SIZE;
    return tile;
  }

  function sharedStaticTilePlaceholder(scene: StaticTileScene) {
    if (staticTilePlaceholder && staticTilePlaceholderGeneration === staticTileGeneration) {
      return staticTilePlaceholder;
    }
    if (staticTilePlaceholder) closeStaticTile(staticTilePlaceholder);
    const placeholder = document.createElement("canvas");
    placeholder.width = 1;
    placeholder.height = 1;
    const context = placeholder.getContext("2d");
    if (context) {
      context.fillStyle = scene.colors.ground;
      context.fillRect(0, 0, 1, 1);
    }
    staticTilePlaceholder = placeholder;
    staticTilePlaceholderGeneration = staticTileGeneration;
    return placeholder;
  }

  function tileKey(tileX: number, tileY: number) {
    return `${options.getMapId()}:${tileX}:${tileY}`;
  }

  function staticTile(tileX: number, tileY: number, syncBudget?: { remaining: number }): CachedStaticTile {
    const key = tileKey(tileX, tileY);
    const cached = staticTiles.get(key);
    if (cached) return cached;
    const scene = staticScene();
    const custom = options.customStaticTiles?.(options.getMapId());
    if (custom) {
      if (!custom.ready() || (syncBudget && syncBudget.remaining <= 0)) return sharedStaticTilePlaceholder(scene);
      const tile = createTileCanvas();
      const tileContext = tile.getContext("2d");
      if (!tileContext) return sharedStaticTilePlaceholder(scene);
      tileContext.fillStyle = scene.colors.ground;
      tileContext.fillRect(0, 0, STATIC_TILE_SIZE, STATIC_TILE_SIZE);
      const paintBase = () => paintStaticTile(tileContext, scene, tileX, tileY, actorShadow(), staticImages(options.lavaPools));
      if (!custom.paint(tileContext, tileX, tileY, STATIC_TILE_SIZE, paintBase)) {
        closeStaticTile(tile);
        return sharedStaticTilePlaceholder(scene);
      }
      if (syncBudget) syncBudget.remaining -= 1;
      cacheStaticTile(key, tile);
      return tile;
    }
    if (staticTileWorkerEnabled && staticTileWorker) {
      configureStaticTileWorker(scene);
      if (!pendingStaticTiles.has(key)) {
        pendingStaticTiles.add(key);
        queuedStaticTileRequests.push({ generation: staticTileGeneration, key, tileX, tileY });
      }
      // Also resumes a queue that paused while the page was hidden.
      dispatchStaticTileRequests();
      // A single ground-color pixel is enough while the worker paints; a
      // full-size placeholder per tile would double the visible set in graphics memory.
      return sharedStaticTilePlaceholder(scene);
    }
    if (syncBudget && syncBudget.remaining <= 0) return sharedStaticTilePlaceholder(scene);
    const tile = createTileCanvas();
    const tileContext = tile.getContext("2d");
    if (tileContext) {
      paintStaticTile(tileContext, scene, tileX, tileY, actorShadow(), staticImages(options.lavaPools));
    }
    if (syncBudget) syncBudget.remaining -= 1;
    cacheStaticTile(key, tile);
    return tile;
  }

  /**
   * A sheet's per-variant bounds are measured off-thread, so they arrive after
   * the image loads and can miss the first bake of a map, leaving its trees
   * with no ground shadow. Rebake when the count changes.
   */
  function syncStaticTreeBounds() {
    const count = sources.treeSheetFor(options.getMapId()).bounds.length;
    if (count === bakedTreeBoundsCount) return;
    bakedTreeBoundsCount = count;
    invalidateStaticWorld();
  }

  function waitForStaticTiles(keys: readonly string[], timeoutMs = 1_500) {
    if (!staticTileWorkerEnabled || keys.every((key) => staticTiles.has(key))) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timeout);
        staticTileWaiters.delete(check);
        resolve();
      };
      const check = () => {
        if (!staticTileWorkerEnabled || keys.every((key) => staticTiles.has(key))) finish();
      };
      const timeout = globalThis.setTimeout(finish, timeoutMs);
      staticTileWaiters.add(check);
      check();
    });
  }

  /** Builds the visible spawn tiles first, then lets the movement ring finish in the background. */
  async function warmStaticWorld() {
    if (isGuildCrossingMap(options.getMapId())) return;
    syncStaticTreeBounds();
    if (!options.staticWorldLayer?.active() || options.isArenaScene()) return;
    const view = options.getViewport();
    const visible = { width: view.width / camera.zoom, height: view.height / camera.zoom };
    const world = options.customStaticTiles?.(options.getMapId())?.world;
    const visibleRange = prepareWindow(visible, world);
    const keys: string[] = [];
    for (let tileY = visibleRange.startY; tileY <= visibleRange.endY; tileY += 1) {
      for (let tileX = visibleRange.startX; tileX <= visibleRange.endX; tileX += 1) {
        keys.push(tileKey(tileX, tileY));
        staticTile(tileX, tileY);
      }
    }
    // Only the worker can paint a whole border here without blocking entry.
    if (staticTileWorkerEnabled && !options.customStaticTiles?.(options.getMapId())) preload({ remaining: 1 });
    await waitForStaticTiles(keys);
    // A failed/unsupported worker switches staticTile() to its synchronous
    // Canvas fallback here, still keeping the first gameplay frame warm.
    for (let tileY = visibleRange.startY; tileY <= visibleRange.endY; tileY += 1) {
      for (let tileX = visibleRange.startX; tileX <= visibleRange.endX; tileX += 1) staticTile(tileX, tileY);
    }
    drawStaticWorld();
  }


  function invalidate() {
    for (const tile of staticTiles.values()) closeStaticTile(tile);
    staticTiles.clear();
    protectedKeys.clear();
    protectedRange = null;
    ahead.length = 0;
    staticTileLimit = STATIC_TILE_MIN_LIMIT;
    pendingStaticTiles.clear();
    queuedStaticTileRequests.length = 0;
    if (staticTilePlaceholder) closeStaticTile(staticTilePlaceholder);
    staticTilePlaceholder = null;
    staticTilePlaceholderGeneration = -1;
    staticTileGeneration += 1;
    configuredWorkerGeneration = -1;
    sceneGeneration = -1;
    cachedStaticScene = null;
  }

  return {
    staticTile, tileKey, syncStaticTreeBounds, warmStaticWorld, invalidate, prepareWindow, preload, groundWindow,
    get generation() { return staticTileGeneration; },
    get size() { return staticTiles.size; },
    get placeholder() { return staticTilePlaceholder; },
  };
}
