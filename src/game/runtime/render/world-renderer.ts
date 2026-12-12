import { TOWN_VILLAGE_GROUND } from "../../town-village";
import { WORLD_WIDTH } from "../../../../shared/rules";
import { isSoulMap, SOUL_STAT_DETAILS } from "../../../../shared/soul-dimension";
import { inTownInteriors, isTownMap, TOWN_DOORS, TOWN_INTERIOR_MARGIN, TOWN_VILLAGE_WALK_AREA, TOWN_WALK_AREA } from "../../../../shared/town";
import { TOWN_EXCHANGE_LABEL } from "../../town-exchange";
import { TOWN_EXCHANGE_GROUND, TOWN_EXCHANGE_MAP_RECTS } from "../town/exchange-ground";
import { MINING_NODES } from "../../../../shared/mining";
import { SCHOOL_DETAILS } from "../../../../shared/weapon-mastery";
import { ORE_COLORS } from "../town/ore-rock-renderer";
import { miningScene } from "../town/mining-scene";
import { WOOD_TREE_NODES } from "../../../../shared/woodcutting";
import { LOG_COLORS } from "../town/wood-tree-renderer";
import { woodcuttingScene } from "../town/woodcutting-scene";
import { soulStatOfCampName } from "../../soul-world";
import { residentDrawable } from "./resident-image";
import { decodedImage } from "./decoded-image";
import { biomeGradeForMap } from "./biome-lighting";
import { isWebGPUSpriteRecording, withBiomeGradeBoost, withGpuPortalVortex, withoutBiomeGrade, withWindSway } from "./gpu-fx-hint";
import { drawHomeCourtyard, drawHomeQuestBoard, drawHomeResearchDesk, drawHomeStationSign, drawSchoolWallSign } from "../town/home-courtyard";
import { drawIonRoads } from "./ion-ground";
import { drawVerdantRoads } from "./verdant-ground";
import { drawNeonRoads } from "./neon-ground";
import { TAU, WORLD } from "../../constants";
import { ENEMY_TYPES, REWARD_DATA } from "../../enemies";
import { drawPortalMapMarker, portalDestinationColor, portalDestinationTextColor } from "../../portal-presentation";
import type { MapPlayerMarker } from "../../../wildstat-coop";
import type { Camera } from "./camera";
import type { EnemyState, PlayerState } from "../types";
import { bossForMap, type BossStates } from "../boss/boss-registry";
import {
  NEON_BASTION_MAP_ID, VERDANT_CATACOMBS_MAP_ID, ION_CITADEL_MAP_ID, SAMURAI_GARDEN_MAP_ID,
  EMBER_FOUNDRY_MAP_ID, CRIMSON_KEEP_MAP_ID, SUNKEN_REEF_MAP_ID, STORM_PEAK_MAP_ID, STARFALL_SANCTUM_MAP_ID,
  PYRAMID_VALLEY_MAP_ID, COPPER_CANYON_MAP_ID, MIRROR_GLACIER_MAP_ID, LANTERN_GROVE_MAP_ID, ECLIPSE_VAULT_MAP_ID,
  mapSpawnCamps, type MapId, type WorldDecor, type WorldPath,
} from "../../world";
import type { ExpansionTerrainConfig, ExpansionTerrainStyleId } from "./expansion-terrain";
import type { StaticWorldColorQuadFrame, StaticWorldLayer, StaticWorldSpriteFrame, StaticWorldTileFrame } from "./webgl-static-world-layer";
import {
  paintStaticTile,
  type StaticTileImage,
  type StaticTileScene,
  type StaticTileTreeBounds,
} from "./static-tile-painter";
import { drawScreenSpaceAt, snapWorldRenderCoordinate } from "./render-space";
import { nightGroundShadowsVisible } from "./night-visibility";
import { createTintedImageCanvas } from "./image-tint";
import { decorPaletteColor, mapVisualTheme } from "../../map-design";
import { mapWorldLayout } from "../../map-layout";
import { isGuildHallMap } from "../../../../shared/guild-hall";
import {
  CROSSING_STEPS, GUILD_CROSSING_FINISH_PORTAL, GUILD_CROSSING_FINISH_RECT, GUILD_CROSSING_START_RECT,
  crossingTileRect, isGuildCrossingMap,
} from "../../../../shared/guild-crossing";
import { guildCrossingScene } from "../guild-crossing/guild-crossing-scene";
import { guildHallCameraRegion } from "../../guild-hall";
import { portalTravelScene } from "./portal-glimpse";
import { createShrunkImages, deviceScale } from "./shrunk-image";
import { createPresizedTiles } from "./presized-tiles";
import { freezeEntry, markCanvasChanged, releaseFrozen, type FrozenImage } from "./frozen-canvas";
import { createChangeSignature } from "./change-signature";
import { createGlowCache } from "./glow-cache";

export { snapWorldRenderCoordinate } from "./render-space";

type Viewport = { width: number; height: number };
export type MinimapBounds = { left: number; top: number; width: number; height: number };
type Portal = { x: number; y: number; width: number; height: number; depth: number; destination: MapId; label?: string };
type TreeSpriteBounds = StaticTileTreeBounds;
type OutlinedText = (text: string, x: number, y: number, color: string, strokeWidth?: number) => void;
type DrawShadow = (x: number, y: number, width: number, alpha?: number) => void;
type TreeDecor = Extract<WorldDecor, { type: "tree" }>;
type CactusDecor = Extract<WorldDecor, { type: "cactus" }>;
type SnowPineDecor = Extract<WorldDecor, { type: "snowPine" }>;
type StationDecor = Extract<WorldDecor, { type: "station" }>;
type LavaRockDecor = Extract<WorldDecor, { type: "lavaRock" }>;
type CharredTreeDecor = Extract<WorldDecor, { type: "charredTree" }>;

/** The Weapon Mastery schools' buildings, drawn as a sign on the wall. */
const SCHOOL_BUILDINGS: ReadonlySet<string> = new Set(Object.values(SCHOOL_DETAILS).map(school => school.building));
/** The market's sellers: the line under each one's name. */
const STALL_SIGNS: Readonly<Record<string, string>> = { "Card Seller": "Cards for Ore", "Weapon Seller": "Buy · Sell", "Armor Seller": "Buy · Sell" };
const STATIC_TILE_SIZE = 640;
/** The minimap inside the Town's rooms: a campaign map's 4,800 square, following the player. */
const TOWN_ROOMS_MINIMAP_SPAN = WORLD_WIDTH;
function soulMarkerColor(enemy: EnemyState) {
  const stat = soulStatOfCampName(enemy.campName);
  return stat ? SOUL_STAT_DETAILS[stat].color : null;
}
const PORTAL_TINTED_SHEET_SIZE = 768;
export function staticWorldTileRange(
  cameraX: number,
  cameraY: number,
  visibleWidth: number,
  visibleHeight: number,
  padding = 1,
  world: { w: number; h: number } = WORLD,
) {
  const maximumTileX = Math.ceil(world.w / STATIC_TILE_SIZE) - 1;
  const maximumTileY = Math.ceil(world.h / STATIC_TILE_SIZE) - 1;
  return {
    startX: Math.max(0, Math.floor(cameraX / STATIC_TILE_SIZE) - padding),
    startY: Math.max(0, Math.floor(cameraY / STATIC_TILE_SIZE) - padding),
    endX: Math.min(maximumTileX, Math.floor((cameraX + visibleWidth) / STATIC_TILE_SIZE) + padding),
    endY: Math.min(maximumTileY, Math.floor((cameraY + visibleHeight) / STATIC_TILE_SIZE) + padding),
  };
}

/**
 * The tiles of the movement ring to build ahead this frame, for a map painted on the main thread: at most
 * `budget`, and only into room the cache has to spare. A tile ahead must never push out one in view (or one
 * just walked past), or walking back and forth rebuilds the same tiles over and over.
 */
export function staticTilesToPreload(
  range: { startX: number; startY: number; endX: number; endY: number },
  cached: (tileX: number, tileY: number) => boolean,
  cacheSize: number,
  cacheLimit: number,
  budget: number,
) {
  const tiles: { tileX: number; tileY: number }[] = [];
  const room = Math.min(budget, cacheLimit - cacheSize);
  for (let tileY = range.startY; tileY <= range.endY && tiles.length < room; tileY += 1) {
    for (let tileX = range.startX; tileX <= range.endX && tiles.length < room; tileX += 1) {
      if (!cached(tileX, tileY)) tiles.push({ tileX, tileY });
    }
  }
  return tiles;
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

export function minimapDrawLayout(viewportWidth: number, bounds?: MinimapBounds | null) {
  const fallbackSize = Math.round(Math.min(126, Math.max(118, viewportWidth * .17)));
  if (!bounds || ![bounds.left, bounds.top, bounds.width, bounds.height].every(Number.isFinite)) {
    return { x: viewportWidth - fallbackSize, y: 0, size: fallbackSize };
  }
  const size = Math.round(Math.min(bounds.width, bounds.height));
  if (size <= 0) return { x: viewportWidth - fallbackSize, y: 0, size: fallbackSize };
  return {
    x: Math.round(Math.max(0, Math.min(viewportWidth - size, bounds.left))),
    y: Math.round(Math.max(0, bounds.top)),
    size,
  };
}

export type WorldRendererOptions = {
  ctx: CanvasRenderingContext2D;
  staticWorldLayer?: StaticWorldLayer | null;
  camera: Camera;
  getViewport: () => Viewport;
  getMinimapBounds?: () => MinimapBounds | null;
  /** The Soul Dimension village's baked ground, shown on its minimap. */
  minimapVillageGround?: () => HTMLImageElement | undefined;
  getDevicePixelRatio: () => number;
  getMapId: () => MapId;
  getGameTime: () => number;
  isArenaScene: () => boolean;
  mapName: (mapId: MapId) => string;
  activePortal: () => Portal | null;
  cutscenePortal: () => Portal;
  secondaryPortal: () => Portal | null;
  portalIsUnlocked: (portal: Portal) => boolean;
  portalRevealIntensity: () => number;
  portalDestinationOpacity: () => number;
  infernalMapId: MapId;
  paths: WorldPath[];
  decor: WorldDecor[];
  enemies: EnemyState[];
  player: PlayerState;
  /** Every world boss; the current map's is marked on the minimap. */
  bosses: BossStates;
  duelSpaceBackground: HTMLImageElement;
  treeSpritesheet: HTMLImageElement;
  nightTreeSpritesheet: HTMLImageElement;
  actorShadowSprite: HTMLImageElement;
  cherryTreeSpritesheet: HTMLImageElement;
  treeSpriteBounds: () => TreeSpriteBounds[];
  nightTreeSpriteBounds: () => TreeSpriteBounds[];
  cherryTreeSpriteBounds: () => TreeSpriteBounds[];
  portalArch: HTMLImageElement;
  portalSwirl: HTMLImageElement;
  snowPine: HTMLImageElement;
  workbench: HTMLImageElement;
  slotUpgradesStatus: () => { itemSprite?: HTMLImageElement; timer: string } | null;
  researchStatus?: () => { timer: string } | null;
  /** Today's quests, finished or not, and the line under the board's sign. */
  questBoardStatus?: () => { finished: boolean[]; timer: string } | null;
  /** Draws Ox, the Town's Galaxy seller, with his feet at a screen point. */
  drawOx?: (x: number, y: number) => void;
  /** The Smith, a villager in smith's gear, with his feet at (x, y). */
  drawSmith?: (x: number, y: number) => void;
  /** The Trade Chrysanthemum's clerk, with his feet at (x, y). */
  drawExchangeClerk?: (x: number, y: number) => void;
  lavaPools: HTMLImageElement[];
  lavaRocks: HTMLImageElement[];
  charredTrees: HTMLImageElement[];
  drawShadow: DrawShadow;
  outlinedText: OutlinedText;
  lowPerformance?: () => boolean;
  /**
   * A map whose static tiles are painted here on the main thread (the Town's baked ground), over its ground
   * colour, across its own world. Until it is ready (or when `paint` returns false) the tile is the ground colour, retried later.
   */
  customStaticTiles?: (mapId: MapId) => {
    world: { w: number; h: number };
    /** Whether it can paint yet (its images have loaded). */
    ready: () => boolean;
    /**
     * `paintBase` paints the map's own tile (ground, paths, painted decor) first, for a map that adds to it.
     * `layout` is another visit's paths and decor (a portal's glimpse of the map); the map's own when absent.
     */
    paint: (context: CanvasRenderingContext2D, tileX: number, tileY: number, tileSize: number, paintBase: () => void,
      layout?: { paths: WorldPath[]; decor: WorldDecor[] }) => boolean;
  } | null;
};

/** Tiles of a custom-painted map built ahead of the camera, at most, per frame: walking never waits on a row of them. */
const CUSTOM_STATIC_TILE_PRELOADS_PER_FRAME = 1;
/** A portal's glimpse of its destination: the ground and trees around the arrival, painted once per map. */
const PORTAL_GLIMPSE_WIDTH = 768;
const PORTAL_GLIMPSE_HEIGHT = 512;
/** How close the player comes before a portal's glimpse is painted, so it is ready by the time they look through. */
const PORTAL_GLIMPSE_REACH = 900;
/** Glimpses kept: the maps either side and one spare. Each is a 768×512 canvas, about 1.5 MB. */
const PORTAL_GLIMPSE_LIMIT = 3;
/** How long after stepping through the glimpse may stand in for ground tiles still being painted. */
const PORTAL_ARRIVAL_COVER_MS = 4_000;

/** Maps whose roads are drawn by their own painter instead of the plain path tiles. */
const MAP_ROADS: Partial<Record<MapId, typeof drawNeonRoads>> = {
  [NEON_BASTION_MAP_ID]: drawNeonRoads,
  [VERDANT_CATACOMBS_MAP_ID]: drawVerdantRoads,
  [ION_CITADEL_MAP_ID]: drawIonRoads,
};

export function createWorldRenderer(options: WorldRendererOptions) {
  const { ctx, camera } = options;
  const STATIC_TILE_MIN_LIMIT = 12;
  const STATIC_TILE_CACHE_PADDING = 4;
  const STATIC_TILE_MAX_HIGH_WATER = 64;
  const STATIC_TILE_WORKER_CONCURRENCY = 2;
  const LAVA_ROCK_BUCKET_SIZE = 640;
  const LAVA_ROCK_CULL_PADDING = 200;
  const MINIMAP_FRAME_INTERVAL_MS = 125;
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
  const staticTiles = new Map<string, CachedStaticTile>();
  const pendingStaticTiles = new Set<string>();
  const queuedStaticTileRequests: StaticTileWorkerRequest[] = [];
  const activeStaticTileRequests = new Set<string>();
  const staticTileWaiters = new Set<() => void>();
  // Replaced, never resized: Firefox's GPU canvas copied a canvas that had been made smaller hundreds of times slower, for good.
  let minimapCanvas = document.createElement("canvas");
  let minimapCtx = minimapCanvas.getContext("2d");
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
  let minimapCacheKey = "";
  let nextMinimapFrameAt = 0;
  const minimapInputs = createChangeSignature();
  let staticTileLimit = STATIC_TILE_MIN_LIMIT;
  let staticTilePlaceholder: HTMLCanvasElement | null = null;
  let staticTilePlaceholderGeneration = -1;
  let lavaRockBucketGeneration = -1;
  const lavaRockBuckets = new Map<string, LavaRockDecor[]>();
  const visibleLavaRocks: LavaRockDecor[] = [];
  const gpuWorldSprites: StaticWorldSpriteFrame[] = [];
  const tintedPortalSwirls = new Map<string, FrozenImage>();
  /** More than any one map shows; the rest are rebuilt if a map is revisited. */
  const PORTAL_TINT_CACHE_LIMIT = 6;
  let lavaRocksRenderedByWebGL = false;
  const viewport = () => options.getViewport();
  const visibleSize = () => ({ width: viewport().width / camera.zoom, height: viewport().height / camera.zoom });
  const drawPresizedTile = createPresizedTiles();
  const snapToWorldPixel = (value: number) => snapWorldRenderCoordinate(value, camera.zoom, options.getDevicePixelRatio());
  // Scanned once per rebuild of the world (or change in its decor count), not twice a frame.
  let lavaRocksKnown = { generation: -1, count: -1, found: false };
  const hasLavaRocks = () => {
    if (lavaRocksKnown.generation !== staticTileGeneration || lavaRocksKnown.count !== options.decor.length) {
      lavaRocksKnown = { generation: staticTileGeneration, count: options.decor.length, found: options.decor.some((decor) => decor.type === "lavaRock") };
    }
    return lavaRocksKnown.found;
  };
  const hasLavaPools = () => options.decor.some((decor) => decor.type === "lavaPool");

  function tintedPortalSwirl(destination: MapId) {
    const source = options.portalSwirl;
    if (!source.complete || source.naturalWidth <= 0 || source.naturalHeight <= 0) return null;
    const tint = portalDestinationColor(destination);
    const cached = tintedPortalSwirls.get(tint);
    if (cached) {
      // Most recently used last, so the oldest colour is the first to go.
      tintedPortalSwirls.delete(tint);
      tintedPortalSwirls.set(tint, cached);
      return cached;
    }
    const canvas = createTintedImageCanvas(
      source,
      Math.min(source.naturalWidth, PORTAL_TINTED_SHEET_SIZE),
      Math.min(source.naturalHeight, PORTAL_TINTED_SHEET_SIZE),
      tint,
      true,
    );
    if (canvas) {
      tintedPortalSwirls.set(tint, canvas);
      freezeEntry(tintedPortalSwirls, tint, canvas);
    }
    // Every Endless map has its own colour, and each copy is a 768px canvas,
    // so an unbounded cache grew by about 2 MB per map for the whole session.
    while (tintedPortalSwirls.size > PORTAL_TINT_CACHE_LIMIT) {
      const oldest = tintedPortalSwirls.keys().next().value!;
      releaseFrozen(tintedPortalSwirls.get(oldest));
      tintedPortalSwirls.delete(oldest);
    }
    return canvas;
  }

  function mapColors() {
    return mapVisualTheme(options.getMapId());
  }

/** Maps 16 onward bake biome terrain, roads, and arenas directly into worker static tiles. */
const EXPANSION_TERRAIN_STYLES: Partial<Record<MapId, ExpansionTerrainStyleId>> = {
  [EMBER_FOUNDRY_MAP_ID]: "ember_foundry",
  [CRIMSON_KEEP_MAP_ID]: "crimson_keep",
  [SUNKEN_REEF_MAP_ID]: "sunken_reef",
  [STORM_PEAK_MAP_ID]: "storm_peak",
  [STARFALL_SANCTUM_MAP_ID]: "starfall_sanctum",
  [PYRAMID_VALLEY_MAP_ID]: "pyramid_valley",
  [COPPER_CANYON_MAP_ID]: "copper_canyon",
  [MIRROR_GLACIER_MAP_ID]: "mirror_glacier",
  [LANTERN_GROVE_MAP_ID]: "lantern_grove",
  [ECLIPSE_VAULT_MAP_ID]: "eclipse_vault",
};

function expansionTerrainFor(mapId: MapId): ExpansionTerrainConfig | undefined {
  const style = EXPANSION_TERRAIN_STYLES[mapId];
  if (!style) return undefined;
  return {
    style,
    boss: { x: 4050, y: 4050 },
    courtyard: { x: 2400, y: 2400 },
    camps: mapSpawnCamps(mapId).map(c => ({ x: c.x, y: c.y, radius: c.radius })),
  };
}

  function staticScene() {
    if (cachedStaticScene && sceneGeneration === staticTileGeneration) return cachedStaticScene;
    const lavaRocks = hasLavaRocks();
    const currentMap = options.getMapId();
    cachedStaticScene = {
      tileSize: STATIC_TILE_SIZE,
      homeCourtyard: currentMap === "home_exterior",
      expansionTerrain: expansionTerrainFor(currentMap),
      colors: mapColors(),
      paths: options.paths,
      decor: lavaRocks ? options.decor.filter((decor) => decor.type !== "lavaRock") : options.decor,
      treeBounds: treeSheet().bounds,
      treeShadowsVisible: nightGroundShadowsVisible(options.getMapId(), options.infernalMapId),
      snowPineAspect: options.snowPine.naturalWidth > 0
        ? options.snowPine.naturalWidth / options.snowPine.naturalHeight
        : 0,
      lavaPoolUrls: hasLavaPools() ? options.lavaPools.map((image) => image.currentSrc || image.src).filter(Boolean) : [],
    };
    sceneGeneration = staticTileGeneration;
    return cachedStaticScene;
  }

  function closeStaticTile(tile: CachedStaticTile) {
    if ("close" in tile) {
      tile.close();
      return;
    }
    // Canvas backing stores are graphics resources too. Resizing to zero
    // releases their pixel allocation immediately instead of waiting for GC.
    tile.width = 0;
    tile.height = 0;
  }

  function trimStaticTiles() {
    while (staticTiles.size > staticTileLimit) {
      const oldestKey = staticTiles.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = staticTiles.get(oldestKey);
      staticTiles.delete(oldestKey);
      if (oldest) closeStaticTile(oldest);
    }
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

  function staticImages(images: readonly HTMLImageElement[]): StaticTileImage[] {
    return images.flatMap((image) => image.complete && image.naturalWidth > 0
      ? [{ source: image, width: image.naturalWidth, height: image.naturalHeight }]
      : []);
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

  const actorShadow = () => options.actorShadowSprite.complete && options.actorShadowSprite.naturalWidth > 0 ? options.actorShadowSprite : undefined;

  function staticTile(tileX: number, tileY: number, syncBudget?: { remaining: number }): CachedStaticTile {
    const key = tileKey(tileX, tileY);
    const cached = staticTiles.get(key);
    if (cached) {
      touchStaticTile(key);
      return cached;
    }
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
    const count = treeSheet().bounds.length;
    if (count === bakedTreeBoundsCount) return;
    bakedTreeBoundsCount = count;
    invalidateStaticWorld();
  }

  function drawStaticWorld(
    extraSprites: readonly StaticWorldSpriteFrame[] = [],
    colorQuads: readonly StaticWorldColorQuadFrame[] = [],
  ) {
    syncStaticTreeBounds();
    lavaRocksRenderedByWebGL = false;
    if (options.isArenaScene()) {
      options.staticWorldLayer?.hide();
      drawGround();
      return false;
    }
    const visible = visibleSize();
    const custom = options.customStaticTiles?.(options.getMapId());
    const preloadRange = staticWorldTileRange(camera.x, camera.y, visible.width, visible.height, 1, custom?.world);
    const visibleRange = staticWorldTileRange(camera.x, camera.y, visible.width, visible.height, 0, custom?.world);
    // Keep every tile required by this camera view plus a small movement edge, and retain
    // already-painted outer tiles up to STATIC_TILE_MAX_HIGH_WATER when zooming back in.
    const preloadTileCount = (preloadRange.endX - preloadRange.startX + 1)
      * (preloadRange.endY - preloadRange.startY + 1);
    staticTileLimit = nextStaticTileLimit(
      staticTileLimit,
      preloadTileCount,
      STATIC_TILE_MIN_LIMIT,
      STATIC_TILE_CACHE_PADDING,
      STATIC_TILE_MAX_HIGH_WATER,
    );
    const gpuTiles: StaticWorldTileFrame[] = [];
    const visibleTileKeys: string[] = [];
    let unpainted = false;
    const useWebGL = Boolean(options.staticWorldLayer?.active());
    // Cap synchronous main-thread tile paints (custom maps / worker fallback) once the map
    // is warm so zooming out reveals outer tiles smoothly without blocking a frame.
    const syncBudget = { remaining: staticTiles.size > 0 ? CUSTOM_STATIC_TILE_PRELOADS_PER_FRAME : Infinity };
    // Build the visible working set first so startup and camera movement never
    // wait behind offscreen preload work.
    for (let tileY = visibleRange.startY; tileY <= visibleRange.endY; tileY += 1) {
      for (let tileX = visibleRange.startX; tileX <= visibleRange.endX; tileX += 1) {
        const key = tileKey(tileX, tileY);
        visibleTileKeys.push(key);
        const source = staticTile(tileX, tileY, syncBudget);
        if (source === staticTilePlaceholder) unpainted = true;
        if (useWebGL) {
          // Exact float tile coordinates let adjacent GPU tiles share identical edges (zero seams,
          // zero ±1px width jitter, and locked alignment with buildings, shadows, and water).
          gpuTiles.push({
            key,
            source,
            left: tileX * STATIC_TILE_SIZE - camera.x,
            top: tileY * STATIC_TILE_SIZE - camera.y,
            width: STATIC_TILE_SIZE,
            height: STATIC_TILE_SIZE,
          });
        } else {
          const left = snapToWorldPixel(tileX * STATIC_TILE_SIZE - camera.x);
          const top = snapToWorldPixel(tileY * STATIC_TILE_SIZE - camera.y);
          const right = snapToWorldPixel((tileX + 1) * STATIC_TILE_SIZE - camera.x);
          const bottom = snapToWorldPixel((tileY + 1) * STATIC_TILE_SIZE - camera.y);
          drawPresizedTile(ctx, source, left, top, right - left, bottom - top);
        }
      }
    }
    // The edge ring is useful for movement, but it never needs a placeholder
    // or GPU upload. Queue it only while the worker can fill it off-thread,
    // or, for a map painted here, a tile or so a frame when visible work left budget.
    if (custom && syncBudget.remaining > 0) {
      const ahead = staticTilesToPreload(preloadRange, (tileX, tileY) => staticTiles.has(tileKey(tileX, tileY)),
        staticTiles.size, staticTileLimit, Math.min(CUSTOM_STATIC_TILE_PRELOADS_PER_FRAME, syncBudget.remaining));
      for (const { tileX, tileY } of ahead) staticTile(tileX, tileY, syncBudget);
    } else if (!custom && staticTileWorkerEnabled) {
      for (let tileY = preloadRange.startY; tileY <= preloadRange.endY; tileY += 1) {
        for (let tileX = preloadRange.startX; tileX <= preloadRange.endX; tileX += 1) {
          if (tileX >= visibleRange.startX && tileX <= visibleRange.endX
            && tileY >= visibleRange.startY && tileY <= visibleRange.endY) continue;
          staticTile(tileX, tileY);
        }
      }
    }
    if (unpainted) drawArrivalCover();
    // Ring preloads run after visible work for request priority. Re-touch the
    // visible set so asynchronous cache insertion still evicts distant tiles
    // before anything needed by the current frame.
    for (const key of visibleTileKeys) touchStaticTile(key);
    if (useWebGL) {
      const view = viewport();
      collectVisibleLavaRocks();
      gpuWorldSprites.length = 0;
      for (const rock of visibleLavaRocks) {
        const sprite = lavaRockSpriteFrame(rock);
        if (sprite) gpuWorldSprites.push(sprite);
      }
      for (const sprite of extraSprites) gpuWorldSprites.push(sprite);
      const rendered = options.staticWorldLayer?.render({
        backgroundColor: mapColors().ground,
        width: view.width,
        height: view.height,
        dpr: options.getDevicePixelRatio(),
        zoom: camera.zoom,
        time: options.getGameTime(),
        cameraX: camera.x,
        cameraY: camera.y,
        biomeTint: biomeGradeForMap(options.getMapId()),
        lowPerformance: options.lowPerformance?.() ?? false,
        tiles: gpuTiles,
        sprites: gpuWorldSprites,
        colorQuads,
      });
      lavaRocksRenderedByWebGL = Boolean(rendered);
      if (!rendered) {
        for (const tile of gpuTiles) ctx.drawImage(tile.source, tile.left, tile.top, tile.width, tile.height);
      }
      trimStaticTiles();
      return Boolean(rendered);
    }
    trimStaticTiles();
    return false;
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
    syncStaticTreeBounds();
    if (!options.staticWorldLayer?.active() || options.isArenaScene()) return;
    const visible = visibleSize();
    const world = options.customStaticTiles?.(options.getMapId())?.world;
    const range = staticWorldTileRange(camera.x, camera.y, visible.width, visible.height, 1, world);
    const visibleRange = staticWorldTileRange(camera.x, camera.y, visible.width, visible.height, 0, world);
    const keys: string[] = [];
    const tileCount = (range.endX - range.startX + 1) * (range.endY - range.startY + 1);
    staticTileLimit = Math.max(staticTileLimit, tileCount + STATIC_TILE_CACHE_PADDING);
    for (let tileY = visibleRange.startY; tileY <= visibleRange.endY; tileY += 1) {
      for (let tileX = visibleRange.startX; tileX <= visibleRange.endX; tileX += 1) {
        keys.push(tileKey(tileX, tileY));
        staticTile(tileX, tileY);
      }
    }
    for (let tileY = range.startY; tileY <= range.endY; tileY += 1) {
      for (let tileX = range.startX; tileX <= range.endX; tileX += 1) {
        if (tileX >= visibleRange.startX && tileX <= visibleRange.endX
          && tileY >= visibleRange.startY && tileY <= visibleRange.endY) continue;
        staticTile(tileX, tileY);
      }
    }
    await waitForStaticTiles(keys);
    // A failed/unsupported worker switches staticTile() to its synchronous
    // Canvas fallback here, still keeping the first gameplay frame warm.
    for (let tileY = visibleRange.startY; tileY <= visibleRange.endY; tileY += 1) {
      for (let tileX = visibleRange.startX; tileX <= visibleRange.endX; tileX += 1) staticTile(tileX, tileY);
    }
    drawStaticWorld();
  }

  function invalidateStaticWorld() {
    options.staticWorldLayer?.invalidate();
    for (const tile of staticTiles.values()) closeStaticTile(tile);
    staticTiles.clear();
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
    lavaRockBuckets.clear();
    lavaRockBucketGeneration = -1;
    minimapCacheKey = "";
    nextMinimapFrameAt = 0;
  }

  function drawGround() {
    const visible = visibleSize();
    if (options.isArenaScene()) {
      options.staticWorldLayer?.hide();
      if (options.duelSpaceBackground.complete && options.duelSpaceBackground.naturalWidth > 0) {
        ctx.fillStyle = "#050713";
        ctx.fillRect(0, 0, visible.width, visible.height);
        const rotateForPortrait = visible.height > visible.width;
        const backgroundW = rotateForPortrait ? options.duelSpaceBackground.naturalHeight : options.duelSpaceBackground.naturalWidth;
        const backgroundH = rotateForPortrait ? options.duelSpaceBackground.naturalWidth : options.duelSpaceBackground.naturalHeight;
        const scale = Math.max(visible.width / backgroundW, visible.height / backgroundH);
        const drawW = options.duelSpaceBackground.naturalWidth * scale;
        const drawH = options.duelSpaceBackground.naturalHeight * scale;
        ctx.save();
        ctx.translate(visible.width / 2, visible.height / 2);
        if (rotateForPortrait) ctx.rotate(Math.PI / 2);
        ctx.drawImage(options.duelSpaceBackground, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
        return;
      }
      ctx.fillStyle = "#03050a";
      ctx.fillRect(0, 0, visible.width, visible.height);
      const spacing = 42;
      for (let y = -spacing; y < visible.height + spacing; y += spacing) {
        for (let x = -spacing; x < visible.width + spacing; x += spacing) {
          const seed = ((Math.floor(x / spacing) * 73 + Math.floor(y / spacing) * 151) >>> 0);
          if (seed % 5 !== 0) continue;
          const size = seed % 17 === 0 ? 3 : 2;
          ctx.fillStyle = seed % 11 === 0 ? "#b7c9ff" : "#eef3ff";
          ctx.fillRect(x + (seed % 29), y + ((seed >>> 5) % 31), size, size);
        }
      }
      return;
    }
    const colors = mapColors();
    ctx.fillStyle = colors.ground;
    ctx.fillRect(0, 0, visible.width, visible.height);
    if (options.getMapId() === "home_exterior") {
      ctx.save(); ctx.translate(-camera.x, -camera.y); drawHomeCourtyard(ctx); ctx.restore(); return;
    }
    const drawRoads = MAP_ROADS[options.getMapId()];
    if (drawRoads) { drawRoads(ctx, options.paths, camera, visible); return; }
    for (const path of options.paths) {
      const x = snapToWorldPixel(path.x - camera.x);
      const y = snapToWorldPixel(path.y - camera.y);
      ctx.fillStyle = colors.path;
      ctx.fillRect(x, y, path.w, path.h);
      ctx.fillStyle = colors.pathDetail;
      for (let yy = y + 7; yy < y + path.h; yy += 18) {
        for (let xx = x + ((yy / 18) % 2 ? 4 : 12); xx < x + path.w; xx += 24) ctx.fillRect(xx, yy, 2, 2);
      }
    }
  }

  /** Which spritesheet and per-variant bounds the active map's trees use. */
  function treeSheet() { return treeSheetFor(options.getMapId()); }

  function treeSheetFor(mapId: MapId) {
    if (mapId === SAMURAI_GARDEN_MAP_ID) {
      return { spritesheet: options.cherryTreeSpritesheet, bounds: options.cherryTreeSpriteBounds() };
    }
    // The Soul Dimension is Tutorial Forest in the dark: the Night Forest's trees.
    if (mapId === options.infernalMapId || isSoulMap(mapId)) {
      return { spritesheet: options.nightTreeSpritesheet, bounds: options.nightTreeSpriteBounds() };
    }
    return { spritesheet: options.treeSpritesheet, bounds: options.treeSpriteBounds() };
  }

  function drawTree(tree: TreeDecor) {
    const visible = visibleSize();
    const x = snapToWorldPixel(tree.x - camera.x);
    const y = snapToWorldPixel(tree.y - camera.y);
    const drawSize = Math.round(154 * tree.s);
    const halfWidth = Math.ceil(drawSize / 2);
    const cullPadding = drawSize + 32;
    if (x + halfWidth < -cullPadding || x - halfWidth > visible.width + cullPadding || y < -cullPadding || y - drawSize > visible.height + cullPadding) return;
    const { spritesheet, bounds } = treeSheet();
    if (!spritesheet.complete || spritesheet.naturalWidth <= 0 || bounds.length === 0) return;
    const source = bounds[Math.abs(Math.trunc(tree.variant)) % bounds.length];
    if (!source) return;
    const drawWidth = Math.round(drawSize * source.w / source.h);
    withWindSway(tree.x, tree.y, 2.6 * tree.s, () => {
      ctx.drawImage(spritesheet, source.x, source.y, source.w, source.h, x - drawWidth / 2, y - drawSize, drawWidth, drawSize);
    });
  }

  type PortalGlimpse = { mapId: MapId; canvas: HTMLCanvasElement; left: number; top: number; trees: boolean };
  /** Keyed by map and where the player steps out on it: each portal back leads out somewhere else. */
  const portalGlimpses = new Map<string, PortalGlimpse>();
  let portalGlimpseQueued: string | null = null;

  /** Paints a destination's ground and trees around its arrival, exactly as its tiles will paint them. */
  function paintPortalGlimpse(mapId: MapId, arrival: { x: number; y: number }): PortalGlimpse | null {
    if (isTownMap(mapId) || isGuildHallMap(mapId) || isGuildCrossingMap(mapId) || mapId === "home_exterior") return null;
    const custom = options.customStaticTiles?.(mapId);
    if (custom && !custom.ready()) return null;
    const layout = mapWorldLayout(arrival, mapId);
    const canvas = document.createElement("canvas");
    canvas.width = PORTAL_GLIMPSE_WIDTH;
    canvas.height = PORTAL_GLIMPSE_HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const left = Math.round(arrival.x - PORTAL_GLIMPSE_WIDTH / 2), top = Math.round(arrival.y - PORTAL_GLIMPSE_HEIGHT * .55);
    const sheet = treeSheetFor(mapId);
    const scene: StaticTileScene = {
      tileSize: PORTAL_GLIMPSE_WIDTH,
      colors: mapVisualTheme(mapId),
      paths: layout.paths,
      decor: layout.decor.filter((decor) => decor.type !== "lavaRock"),
      treeBounds: sheet.bounds,
      treeShadowsVisible: nightGroundShadowsVisible(mapId, options.infernalMapId),
      snowPineAspect: options.snowPine.naturalWidth > 0 ? options.snowPine.naturalWidth / options.snowPine.naturalHeight : 0,
    };
    const tileX = left / PORTAL_GLIMPSE_WIDTH, tileY = top / PORTAL_GLIMPSE_WIDTH;
    const paintBase = () => paintStaticTile(context, scene, tileX, tileY, actorShadow(), staticImages(options.lavaPools));
    if (custom) {
      context.fillStyle = scene.colors.ground;
      context.fillRect(0, 0, PORTAL_GLIMPSE_WIDTH, PORTAL_GLIMPSE_HEIGHT);
      if (!custom.paint(context, tileX, tileY, PORTAL_GLIMPSE_WIDTH, paintBase, layout)) return null;
    } else paintBase();
    const sheetReady = sheet.spritesheet.complete && sheet.spritesheet.naturalWidth > 0 && sheet.bounds.length > 0;
    const standing = layout.decor.filter((decor): decor is TreeDecor | SnowPineDecor => decor.type === "tree" || decor.type === "snowPine")
      .filter((decor) => decor.x > left - 120 && decor.x < left + PORTAL_GLIMPSE_WIDTH + 120 && decor.y > top && decor.y < top + PORTAL_GLIMPSE_HEIGHT + 200)
      .sort((a, b) => a.y - b.y);
    for (const decor of standing) {
      const x = decor.x - left, y = decor.y - top;
      if (decor.type === "snowPine") {
        if (!options.snowPine.complete || options.snowPine.naturalWidth <= 0) continue;
        const height = Math.round(185 * decor.s), width = Math.round(height * options.snowPine.naturalWidth / options.snowPine.naturalHeight);
        context.drawImage(residentDrawable(options.snowPine), x - width / 2, y - height, width, height);
        continue;
      }
      const source = sheetReady ? sheet.bounds[Math.abs(Math.trunc(decor.variant)) % sheet.bounds.length] : undefined;
      if (!source) continue;
      const drawSize = Math.round(154 * decor.s), drawWidth = Math.round(drawSize * source.w / source.h);
      context.drawImage(sheet.spritesheet, source.x, source.y, source.w, source.h, x - drawWidth / 2, y - drawSize, drawWidth, drawSize);
    }
    // Done unless a tree in view was left out for want of its sheet.
    return { mapId, canvas, left, top, trees: sheetReady || !standing.some((decor) => decor.type === "tree") };
  }

  /** The destination's glimpse, painted in idle time once the player is near; repainted once its trees load. */
  function portalGlimpse(mapId: MapId, arrival: { x: number; y: number }, paintIfMissing: boolean) {
    const key = `${mapId}@${Math.round(arrival.x)},${Math.round(arrival.y)}`;
    const glimpse = portalGlimpses.get(key);
    if (glimpse && (glimpse.trees || !paintIfMissing)) return glimpse;
    if (!paintIfMissing || portalGlimpseQueued) return glimpse ?? null;
    const sheet = treeSheetFor(mapId);
    if (glimpse && !(sheet.spritesheet.complete && sheet.bounds.length > 0)) return glimpse;
    portalGlimpseQueued = key;
    const paint = () => {
      portalGlimpseQueued = null;
      const painted = paintPortalGlimpse(mapId, arrival);
      if (!painted) return;
      const previous = portalGlimpses.get(key);
      if (previous) closeStaticTile(previous.canvas);
      portalGlimpses.delete(key);
      portalGlimpses.set(key, painted);
      while (portalGlimpses.size > PORTAL_GLIMPSE_LIMIT) {
        const oldest = portalGlimpses.keys().next().value!;
        closeStaticTile(portalGlimpses.get(oldest)!.canvas);
        portalGlimpses.delete(oldest);
      }
    };
    const idle = (globalThis as { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) idle(paint, { timeout: 500 }); else globalThis.setTimeout(paint, 30);
    return glimpse ?? null;
  }

  /**
   * Paints the destination's glimpse once the player is near, for the arrival cover. The swirl stays solid:
   * the destination showing through it read as a see-through portal.
   */
  function preparePortalGlimpse(portal: Portal) {
    const arrival = portalTravelScene.arrival?.(portal.destination, options.getMapId());
    if (!arrival) return;
    const near = Math.hypot(options.player.x - portal.x, options.player.y - portal.y) < PORTAL_GLIMPSE_REACH;
    portalGlimpse(portal.destination, arrival, near);
  }

  /** Just through a portal, the arrival's glimpse covers ground tiles the worker has yet to paint. */
  function drawArrivalCover() {
    if (performance.now() - portalTravelScene.arrivedAt > PORTAL_ARRIVAL_COVER_MS) return;
    const mapId = options.getMapId(), { x, y } = options.player;
    let glimpse: PortalGlimpse | undefined;
    for (const candidate of portalGlimpses.values()) {
      if (candidate.mapId === mapId && x > candidate.left && x < candidate.left + PORTAL_GLIMPSE_WIDTH && y > candidate.top && y < candidate.top + PORTAL_GLIMPSE_HEIGHT) glimpse = candidate;
    }
    if (!glimpse) return;
    ctx.drawImage(glimpse.canvas, snapToWorldPixel(glimpse.left - camera.x), snapToWorldPixel(glimpse.top - camera.y));
  }

  const shrunkImages = createShrunkImages();
  const workbenchItemGlow = createGlowCache();
  function drawPortalAt(portal: Portal, cutscene = false) {
    if (!options.portalArch.complete || options.portalArch.naturalWidth <= 0) return;
    const x = snapToWorldPixel(portal.x - camera.x);
    const y = snapToWorldPixel(portal.y - camera.y);
    // Anchor a single crisp shadow under each stone pillar base (pillars span 5.4%..31.8% and 68.1%..94.5%),
    // leaving the doorway threshold clean.
    const pillarOffset = Math.round(portal.width * .3135);
    const baseY = y - Math.round(portal.height * .024);
    const pillarShadowWidth = Math.round(portal.width * .34);
    for (const side of [-1, 1] as const) {
      options.drawShadow(x + side * pillarOffset, baseY + 1, pillarShadowWidth, .28);
    }
    const cutsceneIntensity = cutscene ? options.portalRevealIntensity() : -1;
    const cutsceneActive = cutsceneIntensity >= 0;
    const portalIntensity = cutsceneActive ? cutsceneIntensity : options.portalIsUnlocked(portal) ? 1 : 0;
    const useWebGPUVortex = isWebGPUSpriteRecording();
    if (portalIntensity > 0 && useWebGPUVortex) {
      const destColor = portalDestinationColor(portal.destination);
      const isVoid = destColor.toLowerCase() === "#000000";
      const glowColor = isVoid ? "#7e6cc9" : destColor;
      // Soft colored light spill onto the ground right in front of the active doorway.
      const glowRadius = Math.round(portal.width * .56);
      const glow = ctx.createRadialGradient(x, baseY + 6, 0, x, baseY + 6, glowRadius);
      glow.addColorStop(0, glowColor);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.save();
      ctx.globalAlpha = portalIntensity * (isVoid ? .18 : .26);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, baseY + 6, glowRadius, 0, TAU);
      ctx.fill();
      ctx.restore();
      // Procedural 60 FPS WGSL swirling vortex sized to tuck cleanly behind the stone arch pillars
      // and keystone (doorway spans x=27.6%..72.4%, inner crown at y=21.4%, outer arch covers x=22.6%..77.4% at y=15%).
      const width = Math.round(portal.width * .54);
      const height = Math.round(portal.height * .82);
      ctx.save();
      ctx.globalAlpha = portalIntensity;
      withGpuPortalVortex(isVoid, portal.x * .01 + portal.y * .01, () => {
        ctx.fillStyle = isVoid ? "#8878c8" : destColor;
        ctx.fillRect(x - width / 2, baseY - height + 2, width, height);
      });
      ctx.restore();
      if (!cutsceneActive && portalIntensity >= 1) preparePortalGlimpse(portal);
    } else {
      const portalSwirl = tintedPortalSwirl(portal.destination);
      if (portalIntensity > 0 && portalSwirl) {
        // Ease through the sprite sequence instead of abruptly reversing at
        // either end, so the swirl settles into and out of each turn.
        const cycle = options.getGameTime() / 3;
        const sweep = .5 - Math.cos(cycle * TAU) * .5;
        const frame = Math.round(sweep * 15);
        const cellWidth = portalSwirl.width / 4;
        const cellHeight = portalSwirl.height / 4;
        const width = Math.round(portal.width * .59 * 1.265 * 1.05);
        const height = Math.round(portal.height * .75 * 1.265);
        ctx.save();
        ctx.globalAlpha = portalIntensity;
        ctx.drawImage(portalSwirl, (frame % 4) * cellWidth, Math.floor(frame / 4) * cellHeight, cellWidth, cellHeight, x - width / 2, y - height - 5, width, height);
        ctx.restore();
        if (!cutsceneActive && portalIntensity >= 1) preparePortalGlimpse(portal);
      }
    }
    const onScreen = deviceScale(ctx);
    const arch = shrunkImages(options.portalArch, portal.width * onScreen, portal.height * onScreen, ctx.imageSmoothingEnabled) ?? options.portalArch;
    // Neutral stone takes slightly stronger biome lighting so the arch blends into warm beaches, snow, lava, and night.
    withBiomeGradeBoost(.75, () => {
      ctx.drawImage(arch, x - portal.width / 2, y - portal.height, portal.width, portal.height);
    });
    const destinationOpacity = cutsceneActive ? options.portalDestinationOpacity() : options.portalIsUnlocked(portal) ? 1 : 0;
    if (destinationOpacity <= 0) return;
    withoutBiomeGrade(() => drawScreenSpaceAt(ctx, camera.zoom, x, y - portal.height, () => {
      ctx.globalAlpha = destinationOpacity;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.font = '900 14px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
      options.outlinedText(portal.label ?? options.mapName(portal.destination), 0, -8 + Math.sin(options.getGameTime() * 2.4) * 3, portalDestinationTextColor(portal.destination), 4);
    }));
  }

  function drawPortal() {
    const portal = options.activePortal();
    if (portal) drawPortalAt(portal);
  }

  function drawCutscenePortal() {
    drawPortalAt(options.cutscenePortal(), true);
  }

  function drawSecondaryPortal() {
    const portal = options.secondaryPortal();
    if (portal) drawPortalAt(portal);
  }

  function drawCactus(cactus: CactusDecor) {
    const visible = visibleSize();
    const x = snapToWorldPixel(cactus.x - camera.x);
    const y = snapToWorldPixel(cactus.y - camera.y);
    if (x < -90 || y < -100 || x > visible.width + 90 || y > visible.height + 50) return;
    const h = Math.round(68 * cactus.s);
    const w = Math.max(10, Math.round(15 * cactus.s));
    const theme = mapColors();
    const dark = cactus.color ?? decorPaletteColor(theme, "cactus", 1, ["#3f8050", "#245a36", "#70a961"]);
    const base = cactus.color ?? decorPaletteColor(theme, "cactus", 0, ["#3f8050", "#245a36", "#70a961"]);
    const highlight = cactus.color ?? decorPaletteColor(theme, "cactus", 2, ["#3f8050", "#245a36", "#70a961"]);
    ctx.fillStyle = dark; ctx.fillRect(x - w / 2 - 2, y - h, w + 4, h);
    ctx.fillStyle = base; ctx.fillRect(x - w / 2, y - h, w - 2, h - 4);
    ctx.fillStyle = highlight; ctx.fillRect(x - w / 2 + 2, y - h + 4, 3, h - 10);
    const armY = y - Math.round(h * .58);
    const direction = cactus.variant % 2 ? -1 : 1;
    ctx.fillStyle = dark;
    ctx.fillRect(x + direction * (w / 2 - 1), armY, direction * Math.round(19 * cactus.s), Math.round(10 * cactus.s));
    ctx.fillRect(x + direction * Math.round(16 * cactus.s), armY - Math.round(18 * cactus.s), Math.round(10 * cactus.s), Math.round(27 * cactus.s));
    ctx.fillStyle = base;
    ctx.fillRect(x + direction * Math.round(14 * cactus.s), armY - Math.round(16 * cactus.s), direction * Math.round(8 * cactus.s), Math.round(23 * cactus.s));
  }

  function drawSnowPine(tree: SnowPineDecor) {
    const visible = visibleSize(); const x = snapToWorldPixel(tree.x - camera.x); const y = snapToWorldPixel(tree.y - camera.y);
    if (x < -150 || y < -230 || x > visible.width + 150 || y > visible.height + 60) return;
    if (!options.snowPine.complete || options.snowPine.naturalWidth <= 0) return;
    const height = Math.round(185 * tree.s);
    const width = Math.round(height * options.snowPine.naturalWidth / options.snowPine.naturalHeight);
    withWindSway(tree.x, tree.y, 2.0 * tree.s, () => {
      ctx.drawImage(residentDrawable(options.snowPine), x - width / 2, y - height, width, height);
    });
  }

  function drawStation(station: StationDecor) {
    const visible = visibleSize();
    const x = snapToWorldPixel(station.x - camera.x);
    const y = snapToWorldPixel(station.y - camera.y);
    if (x < -120 || y < -210 || x > visible.width + 120 || y > visible.height + 210) return;
    if (station.label === "Tech Research") {
      drawHomeResearchDesk(ctx, x, y - 8, options.getGameTime());
      drawHomeStationSign(ctx, x, y, "Tech Research", options.researchStatus?.()?.timer);
      return;
    }
    if (station.label === "Ox") {
      options.drawOx?.(x, y);
      drawScreenSpaceAt(ctx, camera.zoom, x, y - 70, () => {
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        const bob = Math.sin(options.getGameTime() * 2.2) * 2;
        ctx.font = '900 15px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
        options.outlinedText("Ox", 0, -18 + bob, "#ffb347", 4);
        ctx.font = '900 13px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
        options.outlinedText("Galaxy Shop", 0, -2 + bob, "#c9b8ff", 4);
      });
      return;
    }
    if (station.label === "Smith") {
      options.drawSmith?.(x, y);
      drawScreenSpaceAt(ctx, camera.zoom, x, y - 70, () => {
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        const bob = Math.sin(options.getGameTime() * 2.2) * 2;
        ctx.font = '900 15px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
        options.outlinedText("Smith", 0, -18 + bob, "#ffb347", 4);
        ctx.font = '900 13px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
        options.outlinedText("Crafting", 0, -2 + bob, "#ffd75e", 4);
      });
      return;
    }
    if (station.label === "Cooking Fire") {
      drawScreenSpaceAt(ctx, camera.zoom, x, y - 50, () => {
        ctx.textAlign = "center";
        ctx.font = 'bold 13px Arial, sans-serif';
        options.outlinedText("Cooking Fire", 0, 0, "#ffd796", 3);
      });
      return;
    }
    if (station.label === TOWN_EXCHANGE_LABEL) {
      options.drawExchangeClerk?.(x, y);
      // Its name hangs on the hall's lower roof, above its doors.
      drawScreenSpaceAt(ctx, camera.zoom, x, y - 262, () => {
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        const bob = Math.sin(options.getGameTime() * 2.2) * 2;
        ctx.font = '900 15px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
        options.outlinedText(TOWN_EXCHANGE_LABEL, 0, -18 + bob, "#ffb347", 4);
        ctx.font = '900 13px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
        options.outlinedText("Buy · Sell", 0, -2 + bob, "#ffd75e", 4);
      });
      return;
    }
    // The stalls are the village's own art; only each seller's name hangs over its awning.
    const stall = STALL_SIGNS[station.label];
    if (stall) {
      drawScreenSpaceAt(ctx, camera.zoom, x, y - 128, () => {
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        const bob = Math.sin(options.getGameTime() * 2.2) * 2;
        ctx.font = '900 15px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
        options.outlinedText(station.label, 0, -18 + bob, "#ffb347", 4);
        ctx.font = '900 13px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
        options.outlinedText(stall, 0, -2 + bob, "#ffd75e", 4);
      });
      return;
    }
    // A school's building has no station, only its plank sign on the back wall.
    if (SCHOOL_BUILDINGS.has(station.label)) {
      drawSchoolWallSign(ctx, x, y, station.label);
      return;
    }
    if (station.label === "Quest Board") {
      const quests = options.questBoardStatus?.();
      drawHomeQuestBoard(ctx, x, y, options.getGameTime(), quests?.finished ?? []);
      drawHomeStationSign(ctx, x, y + 2, "Weekly Quests", quests?.timer);
      return;
    }
    if (!options.workbench.complete || options.workbench.naturalWidth <= 0) return;
    const width = Math.round(180 * station.s);
    const height = Math.round(width * options.workbench.naturalHeight / options.workbench.naturalWidth);
    // The generated sprite has generous transparent padding below its feet;
    // Lift the shadow into the sprite's padded feet so the workbench stays planted.
    options.drawShadow(x, y - 27, Math.round(width * .75), .2);
    // Drawn mirrored: the sprite faces left as generated.
    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(residentDrawable(options.workbench), -width / 2, y - height, width, height);
    ctx.restore();
    const upgrade = options.slotUpgradesStatus();
    if (upgrade?.itemSprite?.complete && upgrade.itemSprite.naturalWidth > 0) {
      const maxWidth = 88;
      const maxHeight = 68;
      const scale = Math.min(maxWidth / upgrade.itemSprite.naturalWidth, maxHeight / upgrade.itemSprite.naturalHeight);
      const itemWidth = Math.max(1, Math.round(upgrade.itemSprite.naturalWidth * scale));
      const itemHeight = Math.max(1, Math.round(upgrade.itemSprite.naturalHeight * scale));
      // Center the active item over the workbench sprite's flat gray work plate,
      // which the mirrored workbench puts right of center.
      const itemCenterX = x + Math.round(width * .18);
      const itemCenterY = y - height + height * .32 - 6;
      const itemX = itemCenterX - itemWidth / 2, itemY = itemCenterY - itemHeight / 2;
      const item = residentDrawable(upgrade.itemSprite);
      // The glow is baked once; a live shadowBlur made Firefox draw every frame on the CPU.
      workbenchItemGlow(ctx, upgrade.itemSprite, item, itemX, itemY, itemWidth, itemHeight, "rgba(116,225,255,.8)", 8);
      ctx.drawImage(item, itemX, itemY, itemWidth, itemHeight);
    }
    if (options.getMapId() === "town" || options.getMapId() === "home_exterior") {
      drawHomeStationSign(ctx, x, y, "Slot Upgrades", upgrade?.timer); return;
    }
    drawScreenSpaceAt(ctx, camera.zoom, x, y - height, () => {
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.font = '900 13px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
      const labelY = -(upgrade ? 21 : 7) + Math.sin(options.getGameTime() * 2.2) * 2;
      options.outlinedText(station.label, 0, labelY, "#f5e9c4", 4);
      if (upgrade) {
        ctx.font = '900 11px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';
        options.outlinedText(upgrade.timer, 0, labelY + 16, "#8fe7ff", 4);
      }
    });
  }

  function drawLavaRock(rock: LavaRockDecor) {
    const image = options.lavaRocks[rock.variant % options.lavaRocks.length];
    if (!image?.complete || image.naturalWidth <= 0) return;
    const visible = visibleSize();
    const x = snapToWorldPixel(rock.x - camera.x);
    const y = snapToWorldPixel(rock.y - camera.y);
    const width = Math.round(150 * rock.s);
    const height = Math.round(width * image.naturalHeight / image.naturalWidth);
    if (x + width / 2 < -50 || x - width / 2 > visible.width + 50 || y < -50 || y - height > visible.height + 50) return;
    ctx.drawImage(residentDrawable(image), x - width / 2, y - height, width, height);
  }

  function lavaRockSpriteFrame(rock: LavaRockDecor): StaticWorldSpriteFrame | null {
    const source = options.lavaRocks[rock.variant % options.lavaRocks.length];
    if (!source?.complete || source.naturalWidth <= 0) return null;
    const visible = visibleSize();
    const x = snapToWorldPixel(rock.x - camera.x);
    const y = snapToWorldPixel(rock.y - camera.y);
    const width = Math.round(150 * rock.s);
    const height = Math.round(width * source.naturalHeight / source.naturalWidth);
    if (x + width / 2 < -50 || x - width / 2 > visible.width + 50 || y < -50 || y - height > visible.height + 50) return null;
    return { source, left: x - width / 2, top: y - height, width, height };
  }

  function drawCharredTree(tree: CharredTreeDecor) {
    const image = options.charredTrees[tree.variant % options.charredTrees.length];
    if (!image?.complete || image.naturalWidth <= 0) return;
    const visible = visibleSize();
    const x = snapToWorldPixel(tree.x - camera.x);
    const y = snapToWorldPixel(tree.y - camera.y);
    const height = Math.round(150 * tree.s);
    const width = Math.round(height * image.naturalWidth / image.naturalHeight);
    if (x + width / 2 < -50 || x - width / 2 > visible.width + 50 || y < -50 || y - height > visible.height + 50) return;
    withWindSway(tree.x, tree.y, 1.1 * tree.s, () => {
      ctx.drawImage(residentDrawable(image), x - width / 2, y - height, width, height);
    });
  }

  function collectVisibleLavaRocks() {
    visibleLavaRocks.length = 0;
    if (!hasLavaRocks()) return visibleLavaRocks;
    if (lavaRockBucketGeneration !== staticTileGeneration) {
      lavaRockBuckets.clear();
      for (const decor of options.decor) {
        if (decor.type !== "lavaRock") continue;
        const bucketX = Math.floor(decor.x / LAVA_ROCK_BUCKET_SIZE);
        const bucketY = Math.floor(decor.y / LAVA_ROCK_BUCKET_SIZE);
        const key = `${bucketX}:${bucketY}`;
        const bucket = lavaRockBuckets.get(key);
        if (bucket) bucket.push(decor);
        else lavaRockBuckets.set(key, [decor]);
      }
      lavaRockBucketGeneration = staticTileGeneration;
    }
    const visible = visibleSize();
    const startX = Math.floor((camera.x - LAVA_ROCK_CULL_PADDING) / LAVA_ROCK_BUCKET_SIZE);
    const startY = Math.floor((camera.y - LAVA_ROCK_CULL_PADDING) / LAVA_ROCK_BUCKET_SIZE);
    const endX = Math.floor((camera.x + visible.width + LAVA_ROCK_CULL_PADDING) / LAVA_ROCK_BUCKET_SIZE);
    const endY = Math.floor((camera.y + visible.height + LAVA_ROCK_CULL_PADDING) / LAVA_ROCK_BUCKET_SIZE);
    for (let bucketY = startY; bucketY <= endY; bucketY += 1) {
      for (let bucketX = startX; bucketX <= endX; bucketX += 1) {
        const bucket = lavaRockBuckets.get(`${bucketX}:${bucketY}`);
        if (!bucket) continue;
        for (const rock of bucket) visibleLavaRocks.push(rock);
      }
    }
    return visibleLavaRocks;
  }

  function drawDecor() {
    if (!hasLavaRocks() || lavaRocksRenderedByWebGL) return;
    for (const rock of collectVisibleLavaRocks()) drawLavaRock(rock);
  }

  function minimapRoundedRect(target: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
    const corner = Math.min(radius, width / 2, height / 2);
    target.beginPath();
    target.moveTo(x + corner, y);
    target.arcTo(x + width, y, x + width, y + height, corner);
    target.arcTo(x + width, y + height, x, y + height, corner);
    target.arcTo(x, y + height, x, y, corner);
    target.arcTo(x, y, x + width, y, corner);
    target.closePath();
  }

  // A small copy of the village's ground for the minimap, made once: the full image is far too big to scale every frame.
  let townVillageThumbnail: HTMLCanvasElement | null = null;
  function drawTownVillageOnMinimap(draw: CanvasRenderingContext2D, ox: number, oy: number, sx: number, sy: number) {
    const image = options.minimapVillageGround?.();
    if (!townVillageThumbnail && image?.complete && image.naturalWidth > 0) {
      townVillageThumbnail = document.createElement("canvas");
      townVillageThumbnail.width = 256;
      townVillageThumbnail.height = Math.max(1, Math.round(256 * image.naturalHeight / image.naturalWidth));
      townVillageThumbnail.getContext("2d")?.drawImage(decodedImage(image), 0, 0, townVillageThumbnail.width, townVillageThumbnail.height);
    }
    if (!townVillageThumbnail) return;
    const area = TOWN_VILLAGE_GROUND;
    draw.drawImage(townVillageThumbnail, (area.x - ox) * sx, (area.y - oy) * sy, area.w * sx, area.h * sy);
  }

  /**
   * Where the minimap looks on the Town, or null on any other map (it shows the whole world): the walled village,
   * or once the player is out past it, whichever cell of the 3×3 grid they are in: the Copper Hills east, Timberwood west, the market south, countryside elsewhere.
   */
  function townMinimapFrame() {
    // A guild hall's minimap shows only the player's side of its door, the hall in the middle.
    if (isGuildHallMap(options.getMapId())) {
      const area = guildHallCameraRegion(options.player.x), span = Math.max(area.right - area.left, area.bottom - area.top);
      return { x: (area.left + area.right - span) / 2, y: (area.top + area.bottom - span) / 2, span, rooms: false, hills: false, grove: false, crossing: false };
    }
    if (isGuildCrossingMap(options.getMapId())) {
      // Frame the whole south-to-north chasm bridge squarely with the bridge centered.
      return { x: -700, y: 240, span: 3_200, rooms: false, hills: false, grove: false, crossing: true };
    }
    if (!isTownMap(options.getMapId())) return null;
    if (inTownInteriors(options.player.x, options.player.y, TOWN_INTERIOR_MARGIN)) {
      return { x: options.player.x - TOWN_ROOMS_MINIMAP_SPAN / 2, y: options.player.y - TOWN_ROOMS_MINIMAP_SPAN / 2, span: TOWN_ROOMS_MINIMAP_SPAN, rooms: true, hills: false, grove: false, crossing: false };
    }
    // The cell of the 3×3 grid the player is in, with a little of the village's side showing.
    const village = TOWN_VILLAGE_WALK_AREA, walls = TOWN_WALK_AREA;
    const hills = options.player.x > village.right, grove = options.player.x < village.left;
    const north = options.player.y < village.top, south = options.player.y > village.bottom;
    const area = {
      left: hills ? village.right - 300 : grove ? walls.left : village.left,
      right: hills ? walls.right : grove ? village.left + 300 : village.right,
      top: north ? walls.top : south ? village.bottom - 300 : village.top,
      bottom: north ? village.top + 300 : south ? walls.bottom : village.bottom,
    };
    const span = Math.max(area.right - area.left, area.bottom - area.top);
    return { x: (area.left + area.right - span) / 2, y: (area.top + area.bottom - span) / 2, span, rooms: false, hills, grove, crossing: false };
  }

  /** The hills' ore rocks on the minimap: a dot each in its ore's colour, faded while it is bare. */
  function drawOreRocksOnMinimap(draw: CanvasRenderingContext2D, ox: number, oy: number, sx: number, sy: number) {
    for (const node of MINING_NODES) {
      const px = (node.x - ox) * sx, py = (node.y - oy) * sy;
      draw.globalAlpha = miningScene.bare.has(node.id) ? .35 : 1;
      draw.fillStyle = "#101010"; draw.fillRect(px - 2, py - 2, 4, 4);
      draw.fillStyle = ORE_COLORS[node.ore].light; draw.fillRect(px - 1, py - 1, 2, 2);
    }
    draw.globalAlpha = 1;
  }

  /** Timberwood's trees on the minimap: a dot each in its wood's colour, faded while it is a stump. */
  function drawWoodTreesOnMinimap(draw: CanvasRenderingContext2D, ox: number, oy: number, sx: number, sy: number) {
    for (const tree of WOOD_TREE_NODES) {
      const px = (tree.x - ox) * sx, py = (tree.y - oy) * sy;
      draw.globalAlpha = woodcuttingScene.felled.has(tree.id) ? .35 : 1;
      draw.fillStyle = "#101010"; draw.fillRect(px - 2, py - 2, 4, 4);
      draw.fillStyle = LOG_COLORS[tree.log].face; draw.fillRect(px - 1, py - 1, 2, 2);
    }
    draw.globalAlpha = 1;
  }

  /** Glass Crossing bridge silhouette on the minimap: platforms, revealed/shattered panes, frontier, and Victory Portal. */
  function drawCrossingOnMinimap(draw: CanvasRenderingContext2D, ox: number, oy: number, sx: number, sy: number) {
    const snap = guildCrossingScene.snapshot;
    const rect = (r: { left: number; right: number; top: number; bottom: number }, fill: string) => {
      draw.fillStyle = fill;
      draw.fillRect((r.left - ox) * sx, (r.top - oy) * sy, (r.right - r.left) * sx, (r.bottom - r.top) * sy);
    };
    rect(GUILD_CROSSING_START_RECT, "#42546e");
    rect(GUILD_CROSSING_FINISH_RECT, "#5c5138");
    const revealed = snap?.revealed ?? 0;
    const completed = snap?.completed ?? false;
    for (let i = 0; i < CROSSING_STEPS; i++) {
      for (const side of ["left", "right"] as const) {
        const tile = crossingTileRect(i, side);
        const isRev = i < revealed;
        const isFront = i === revealed && !completed;
        const safe = isRev && snap?.revealedSides[i] === side;
        draw.fillStyle = isRev ? (safe ? "#3ee2a8" : "#6b2833") : isFront ? "#ffd86b" : "#3a5672";
        draw.fillRect((tile.left - ox) * sx, (tile.top - oy) * sy, Math.max(2, tile.width * sx), Math.max(2, tile.height * sy));
      }
    }
    draw.fillStyle = "#ffe074";
    draw.beginPath();
    draw.arc((GUILD_CROSSING_FINISH_PORTAL.x - ox) * sx, (GUILD_CROSSING_FINISH_PORTAL.y - oy) * sy, 3.5, 0, Math.PI * 2);
    draw.fill();
  }

  /** Inside a village room the map is that room in the dark, as the world is. */
  function drawSoulRoomsOnMinimap(draw: CanvasRenderingContext2D, size: number, ox: number, oy: number, sx: number, sy: number) {
    draw.fillStyle = "#000"; draw.fillRect(0, 0, size, size);
    draw.fillStyle = "#b98448";
    for (const { room } of TOWN_DOORS) draw.fillRect((room.left - ox) * sx, (room.top - oy) * sy, (room.right - room.left) * sx, (room.bottom - room.top) * sy);
  }

  function renderMinimapFrame(remotePlayers: MapPlayerMarker[], size: number, view: Viewport) {
    if (!minimapCtx) return;
    markCanvasChanged(minimapCanvas);
    const dpr = options.getDevicePixelRatio();
    const cacheKey = `${options.getMapId()}:${size}:${dpr}`;
    const pixelSize = Math.round(size * dpr);
    if (minimapCanvas.width !== pixelSize || minimapCanvas.height !== pixelSize) {
      minimapCanvas = document.createElement("canvas");
      minimapCanvas.width = pixelSize;
      minimapCanvas.height = pixelSize;
      minimapCtx = minimapCanvas.getContext("2d");
      if (!minimapCtx) return;
    } else {
      minimapCtx.setTransform(1, 0, 0, 1, 0, 0);
      minimapCtx.clearRect(0, 0, pixelSize, pixelSize);
    }
    minimapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    minimapCtx.imageSmoothingEnabled = false;
    const draw = minimapCtx;
    draw.save(); minimapRoundedRect(draw, 0, 0, size, size, 4); draw.clip();
    const innerX = 0; const innerY = 0; const innerSize = size;
    // The Town's map is its walled village, not its whole world (most of which is the dark round its rooms);
    // inside a room, it is the stretch of rooms around the player.
    const frame = townMinimapFrame();
    const ox = frame?.x ?? 0, oy = frame?.y ?? 0;
    const sx = innerSize / (frame?.span ?? WORLD.w); const sy = innerSize / (frame?.span ?? WORLD.h);
    const colors = mapColors();
    draw.fillStyle = colors.ground; draw.fillRect(innerX, innerY, innerSize, innerSize);
    if (frame && !frame.rooms && isTownMap(options.getMapId())) {
      drawTownVillageOnMinimap(draw, ox, oy, sx, sy);
      // The road to the Trade Chrysanthemum, its paths and its plaza, in the roads' colour.
      draw.fillStyle = colors.path;
      for (const path of TOWN_EXCHANGE_MAP_RECTS) draw.fillRect(innerX + (path.x - ox) * sx, innerY + (path.y - oy) * sy, path.w * sx, path.h * sy);
      const { plaza } = TOWN_EXCHANGE_GROUND;
      draw.beginPath(); draw.ellipse(innerX + (plaza.x - ox) * sx, innerY + (plaza.y - oy) * sy, plaza.rx * sx, plaza.ry * sy, 0, 0, Math.PI * 2); draw.fill();
    }
    if (frame?.hills) drawOreRocksOnMinimap(draw, ox, oy, sx, sy);
    if (frame?.grove) drawWoodTreesOnMinimap(draw, ox, oy, sx, sy);
    if (frame?.rooms) drawSoulRoomsOnMinimap(draw, innerSize, ox, oy, sx, sy);
    if (frame?.crossing) drawCrossingOnMinimap(draw, ox, oy, sx, sy);
    draw.fillStyle = colors.path; for (const path of options.paths) draw.fillRect(innerX + (path.x - ox) * sx, innerY + (path.y - oy) * sy, path.w * sx, path.h * sy);
    draw.save();
    draw.globalAlpha = options.getMapId() === options.infernalMapId ? .5 : 1;
    // Each enemy in the colour of the stat it pays (the autofarm tiles' colours), outlined so
    // green health dots still read on a green map. Elites and bosses are larger.
    for (const enemy of options.enemies) {
      const definition = enemy.definition ?? ENEMY_TYPES[enemy.type];
      const marker = enemy.generatedBoss || definition.elite ? 5 : 3;
      const ex = innerX + (enemy.x - ox) * sx - 1, ey = innerY + (enemy.y - oy) * sy - 1;
      draw.fillStyle = "#101010"; draw.fillRect(ex - 1, ey - 1, marker + 2, marker + 2);
      draw.fillStyle = soulMarkerColor(enemy) ?? REWARD_DATA[definition.reward.type]?.color ?? "#ff5d5d"; draw.fillRect(ex, ey, marker, marker);
    }
    draw.restore();

    const drawPortalMarker = (portal: Portal) => {
      const px = Math.round(innerX + (portal.x - ox) * sx); const py = Math.round(innerY + (portal.y - oy) * sy);
      const unlocked = options.portalIsUnlocked(portal);
      drawPortalMapMarker(draw, px, py, portal.destination, unlocked);
    };
    const portal = options.activePortal();
    if (portal) drawPortalMarker(portal);
    const secondary = options.secondaryPortal();
    if (secondary) drawPortalMarker(secondary);

    const mapBoss = bossForMap(options.getMapId());
    if (mapBoss) {
      const state = options.bosses[mapBoss.kind];
      const bx = Math.round(innerX + (state.x - ox) * sx); const by = Math.round(innerY + (state.y - oy) * sy);
      draw.save();
      draw.globalAlpha = state.dead ? .46 : 1;
      draw.fillStyle = "#101820"; draw.fillRect(bx - 5, by - 4, 11, 9);
      draw.fillStyle = mapBoss.minimapColor; draw.fillRect(bx - 4, by - 3, 9, 6); draw.fillRect(bx - 3, by - 5, 2, 2); draw.fillRect(bx + 2, by - 5, 2, 2); draw.fillRect(bx - 3, by + 3, 2, 2); draw.fillRect(bx + 2, by + 3, 2, 2);
      draw.fillStyle = "#fff"; draw.fillRect(bx - 2, by - 1, 2, 2); draw.fillRect(bx + 2, by - 1, 2, 2);
      draw.restore();
    }

    // Players are white, so they never read as an enemy's stat colour: others a small outlined square,
    // yourself an outlined diamond on top. Self is drawn from local simulation, even with the eye off.
    for (const player of remotePlayers) {
      const px = innerX + (player.x - ox) * sx, py = innerY + (player.y - oy) * sy;
      draw.fillStyle = "#101010"; draw.fillRect(px - 3, py - 3, 6, 6);
      draw.fillStyle = "#f4f1e8"; draw.fillRect(px - 2, py - 2, 4, 4);
    }
    const selfX = innerX + (options.player.x - ox) * sx, selfY = innerY + (options.player.y - oy) * sy;
    const diamond = (radius: number) => { draw.beginPath(); draw.moveTo(selfX, selfY - radius); draw.lineTo(selfX + radius, selfY); draw.lineTo(selfX, selfY + radius); draw.lineTo(selfX - radius, selfY); draw.closePath(); draw.fill(); };
    draw.fillStyle = "#101010"; diamond(6);
    draw.fillStyle = "#ffffff"; diamond(4);
    draw.strokeStyle = "rgba(255,255,255,.52)"; draw.lineWidth = 1; draw.strokeRect(innerX + (camera.x - ox) * sx, innerY + (camera.y - oy) * sy, (view.width / camera.zoom) * sx, (view.height / camera.zoom) * sy); draw.restore();
    minimapCacheKey = cacheKey;
  }

  /** Whether anything renderMinimapFrame draws from changed since the last check. */
  function minimapMoved(remotePlayers: MapPlayerMarker[], view: Viewport) {
    const inputs = minimapInputs.begin();
    const frame = townMinimapFrame();
    if (frame) inputs.add(frame.x).add(frame.y).add(frame.span).add(Number(frame.rooms)).add(Number(frame.hills)).add(Number(frame.grove)).add(Number(frame.crossing));
    if (frame?.crossing) inputs.add(guildCrossingScene.snapshot?.revealed ?? -1).add(Number(Boolean(guildCrossingScene.snapshot?.completed)));
    inputs.add(townVillageThumbnail ? 1 : options.minimapVillageGround?.()?.complete ? 2 : 0).add(options.paths.length);
    if (frame?.hills) for (const node of MINING_NODES) inputs.add(Number(miningScene.bare.has(node.id)));
    if (frame?.grove) for (const tree of WOOD_TREE_NODES) inputs.add(Number(woodcuttingScene.felled.has(tree.id)));
    inputs.add(options.enemies.length);
    for (const enemy of options.enemies) {
      const definition = enemy.definition ?? ENEMY_TYPES[enemy.type];
      inputs.add(enemy.x).add(enemy.y).add(Number(Boolean(enemy.generatedBoss || definition.elite))).text(soulMarkerColor(enemy) ?? definition.reward.type);
    }
    for (const portal of [options.activePortal(), options.secondaryPortal()]) {
      if (portal) inputs.add(portal.x).add(portal.y).text(portal.destination).add(Number(options.portalIsUnlocked(portal)));
      else inputs.add(-Infinity);
    }
    const mapBoss = bossForMap(options.getMapId());
    if (mapBoss) {
      const state = options.bosses[mapBoss.kind];
      inputs.add(state.x).add(state.y).add(Number(state.dead));
    }
    inputs.add(remotePlayers.length);
    for (const player of remotePlayers) inputs.add(player.x).add(player.y);
    inputs.add(options.player.x).add(options.player.y).add(camera.x).add(camera.y).add(camera.zoom).add(view.width).add(view.height);
    return inputs.finish();
  }

  function drawMinimap(remotePlayers: MapPlayerMarker[]) {
    if (options.getMapId() === "first_steps") return;
    const view = viewport();
    const layout = minimapDrawLayout(view.width, options.getMinimapBounds?.());
    const { size } = layout;
    const cacheKey = `${options.getMapId()}:${size}:${options.getDevicePixelRatio()}`;
    const now = performance.now();
    if (cacheKey !== minimapCacheKey || now >= nextMinimapFrameAt) {
      // Redrawn, and so uploaded again, only when something on it moved.
      const moved = minimapMoved(remotePlayers, view);
      if (moved || cacheKey !== minimapCacheKey) renderMinimapFrame(remotePlayers, size, view);
      nextMinimapFrameAt = now + MINIMAP_FRAME_INTERVAL_MS;
    }
    if (minimapCanvas.width > 0 && minimapCanvas.height > 0) ctx.drawImage(minimapCanvas, layout.x, layout.y, size, size);
  }

  return { drawGround, drawStaticWorld, warmStaticWorld, invalidateStaticWorld, drawTree, drawCactus, drawSnowPine, drawStation, drawCharredTree, drawPortal, drawCutscenePortal, drawSecondaryPortal, drawDecor, drawMinimap };
}
