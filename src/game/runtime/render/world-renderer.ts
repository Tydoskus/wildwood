import { isGuildCrossingMap } from "../../../../shared/guild-crossing";
import { createWorldTileCache, staticWorldTileRange, staticTilesToPreload, STATIC_TILE_SIZE } from "./world-tile-cache";
export { staticWorldTileRange, staticTilesToPreload, nextStaticTileLimit } from "./world-tile-cache";
import { createWorldMinimap, type MinimapBounds } from "./world-minimap";
export { minimapDrawLayout, type MinimapBounds } from "./world-minimap";
import { createWorldPortals } from "./world-portals";
import { createWorldTileSources } from "./world-tile-sources";
import { TOWN_EXCHANGE_LABEL } from "../../town-exchange";
import { SCHOOL_DETAILS } from "../../../../shared/weapon-mastery";
import { residentDrawable } from "./resident-image";
import { biomeGradeForMap } from "./biome-lighting";
import { withWindSway } from "./gpu-fx-hint";
import { drawHomeCourtyard, drawHomeQuestBoard, drawHomeResearchDesk, drawHomeStationSign, drawSchoolWallSign } from "../town/home-courtyard";
import { drawIonRoads } from "./ion-ground";
import { drawVerdantRoads } from "./verdant-ground";
import { drawNeonRoads } from "./neon-ground";
import { createSamuraiGrass } from "./samurai-grass";
import type { Camera } from "./camera";
import type { EnemyState, PlayerState } from "../types";
import type { BossStates } from "../boss/boss-registry";
import {
  NEON_BASTION_MAP_ID, VERDANT_CATACOMBS_MAP_ID, ION_CITADEL_MAP_ID, SAMURAI_GARDEN_MAP_ID,
  type MapId, type WorldDecor, type WorldPath,
} from "../../world";
import type { StaticWorldColorQuadFrame, StaticWorldLayer, StaticWorldSpriteFrame, StaticWorldTileFrame } from "./webgl-static-world-layer";
import type { StaticTileTreeBounds } from "./static-tile-painter";
import { drawScreenSpaceAt, snapWorldRenderCoordinate } from "./render-space";
import { decorPaletteColor, mapVisualTheme } from "../../map-design";
import { createPresizedTiles } from "./presized-tiles";
import { createGlowCache } from "./glow-cache";

export { snapWorldRenderCoordinate } from "./render-space";

export type Viewport = { width: number; height: number };
export type Portal = { x: number; y: number; width: number; height: number; depth: number; destination: MapId; label?: string };
type TreeSpriteBounds = StaticTileTreeBounds;
type OutlinedText = (text: string, x: number, y: number, color: string, strokeWidth?: number) => void;
type DrawShadow = (x: number, y: number, width: number, alpha?: number) => void;
export type TreeDecor = Extract<WorldDecor, { type: "tree" }>;
type CactusDecor = Extract<WorldDecor, { type: "cactus" }>;
export type SnowPineDecor = Extract<WorldDecor, { type: "snowPine" }>;
type StationDecor = Extract<WorldDecor, { type: "station" }>;
type LavaRockDecor = Extract<WorldDecor, { type: "lavaRock" }>;
type CharredTreeDecor = Extract<WorldDecor, { type: "charredTree" }>;

/** The Weapon Mastery schools' buildings, drawn as a sign on the wall. */
const SCHOOL_BUILDINGS: ReadonlySet<string> = new Set(Object.values(SCHOOL_DETAILS).map(school => school.building));
/** The market's sellers: the line under each one's name. */
const STALL_SIGNS: Readonly<Record<string, string>> = { "Card Seller": "Cards for Ore", "Weapon Seller": "Buy · Sell", "Armor Seller": "Buy · Sell" };
export type WorldRendererOptions = {
  ctx: CanvasRenderingContext2D;
  staticWorldLayer?: StaticWorldLayer | null;
  camera: Camera;
  getViewport: () => Viewport;
  getMinimapBounds?: () => MinimapBounds | null;
  minimapButton?: HTMLElement;
  /** The whole Town's baked picture (town-map.ts), for its minimap. */
  townMapImage?: () => HTMLImageElement | undefined;
  getDevicePixelRatio: () => number;
  getMapId: () => MapId;
  getGameTime: () => number;
  isArenaScene: () => boolean;
  mapName: (mapId: MapId) => string;
  activePortal: () => Portal | null;
  cutscenePortal: () => Portal;
  secondaryPortal: () => Portal | null;
  cavePortal?: () => Portal | null;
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
  /** The cave's way in (dungeon/). */
  caveMouth?: HTMLImageElement;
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
    world: { left?: number; top?: number; w: number; h: number };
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
/** Maps whose roads are drawn by their own painter instead of the plain path tiles. */
const MAP_ROADS: Partial<Record<MapId, typeof drawNeonRoads>> = {
  [NEON_BASTION_MAP_ID]: drawNeonRoads,
  [VERDANT_CATACOMBS_MAP_ID]: drawVerdantRoads,
  [ION_CITADEL_MAP_ID]: drawIonRoads,
};

export function createWorldRenderer(options: WorldRendererOptions) {
  const { ctx, camera } = options;
  const LAVA_ROCK_BUCKET_SIZE = 640;
  const LAVA_ROCK_CULL_PADDING = 200;
  let lavaRockBucketGeneration = -1;
  const lavaRockBuckets = new Map<string, LavaRockDecor[]>();
  const visibleLavaRocks: LavaRockDecor[] = [];
  const gpuWorldSprites: StaticWorldSpriteFrame[] = [];
  let lavaRocksRenderedByGpu = false;
  let gardenGrass: ReturnType<typeof createSamuraiGrass> | undefined;
  const viewport = () => options.getViewport();
  const visibleSize = () => ({ width: viewport().width / camera.zoom, height: viewport().height / camera.zoom });
  const drawPresizedTile = createPresizedTiles(camera, STATIC_TILE_SIZE);
  const snapToWorldPixel = (value: number) => snapWorldRenderCoordinate(value, camera.zoom, options.getDevicePixelRatio());
  const sources = createWorldTileSources(options);
  const { treeSheetFor } = sources;
  const { drawMinimap, invalidateMinimap } = createWorldMinimap(options);
  const { drawPortal, drawCutscenePortal, drawSecondaryPortal, drawCavePortal, drawArrivalCover } = createWorldPortals(options, sources, snapToWorldPixel);
  const tiles = createWorldTileCache(options, sources, invalidateStaticWorld, drawStaticWorld);
  const { staticTile, tileKey, syncStaticTreeBounds, touchStaticTile, trimStaticTiles, warmStaticWorld } = tiles;
  // Scanned once per rebuild of the world (or change in its decor count), not twice a frame.
  let lavaRocksKnown = { generation: -1, count: -1, found: false };
  const hasLavaRocks = () => {
    if (lavaRocksKnown.generation !== tiles.generation || lavaRocksKnown.count !== options.decor.length) {
      lavaRocksKnown = { generation: tiles.generation, count: options.decor.length, found: options.decor.some((decor) => decor.type === "lavaRock") };
    }
    return lavaRocksKnown.found;
  };

  function mapColors() {
    return mapVisualTheme(options.getMapId());
  }

  function renderGpuWorld(gpuTiles: StaticWorldTileFrame[], sprites: readonly StaticWorldSpriteFrame[],
    colorQuads: readonly StaticWorldColorQuadFrame[]) {
    const view = viewport();
    return Boolean(options.staticWorldLayer?.render({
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
      sprites,
      colorQuads,
    }));
  }

  function drawStaticWorld(
    extraSprites: readonly StaticWorldSpriteFrame[] = [],
    colorQuads: readonly StaticWorldColorQuadFrame[] = [],
  ) {
    lavaRocksRenderedByGpu = false;
    // The crossing paints an opaque space backdrop. Keep the GPU sprite pass,
    // but never generate or upload terrain that it will completely cover.
    if (isGuildCrossingMap(options.getMapId())) {
      return Boolean(options.staticWorldLayer?.active()) && renderGpuWorld([], extraSprites, colorQuads);
    }
    syncStaticTreeBounds();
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
    tiles.resize(preloadTileCount);
    const tileScale = camera.zoom * options.getDevicePixelRatio();
    const gpuTiles: (StaticWorldTileFrame & { tileX: number; tileY: number })[] = [];
    const visibleTileKeys: string[] = [];
    let unpainted = false;
    const useGpu = Boolean(options.staticWorldLayer?.active());
    // Cap synchronous main-thread tile paints (custom maps / worker fallback) once the map
    // is warm so zooming out reveals outer tiles smoothly without blocking a frame.
    const syncBudget = { remaining: tiles.size > 0 ? CUSTOM_STATIC_TILE_PRELOADS_PER_FRAME : Infinity };
    // Build the visible working set first so startup and camera movement never
    // wait behind offscreen preload work.
    for (let tileY = visibleRange.startY; tileY <= visibleRange.endY; tileY += 1) {
      for (let tileX = visibleRange.startX; tileX <= visibleRange.endX; tileX += 1) {
        const key = tileKey(tileX, tileY);
        visibleTileKeys.push(key);
        const source = staticTile(tileX, tileY, syncBudget);
        if (source === tiles.placeholder) unpainted = true;
        if (useGpu) {
          // Both GPU paths project the endpoints in the same continuous space as the props.
          gpuTiles.push({
            tileX, tileY,
            key,
            source,
            left: tileX * STATIC_TILE_SIZE - camera.x,
            top: tileY * STATIC_TILE_SIZE - camera.y,
            width: STATIC_TILE_SIZE,
            height: STATIC_TILE_SIZE,
          });
        } else {
          drawPresizedTile(ctx, source, tileX, tileY, tileScale);
        }
      }
    }
    // The edge ring is useful for movement, but it never needs a placeholder
    // or GPU upload. Queue it only while the worker can fill it off-thread,
    // or, for a map painted here, a tile or so a frame when visible work left budget.
    if (custom && syncBudget.remaining > 0) {
      const ahead = staticTilesToPreload(preloadRange, (tileX, tileY) => tiles.has(tileKey(tileX, tileY)),
        tiles.size, tiles.limit, Math.min(CUSTOM_STATIC_TILE_PRELOADS_PER_FRAME, syncBudget.remaining));
      for (const { tileX, tileY } of ahead) staticTile(tileX, tileY, syncBudget);
    } else if (!custom && tiles.workerEnabled) {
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
    if (useGpu) {
      collectVisibleLavaRocks();
      gpuWorldSprites.length = 0;
      for (const rock of visibleLavaRocks) {
        const sprite = lavaRockSpriteFrame(rock);
        if (sprite) gpuWorldSprites.push(sprite);
      }
      for (const sprite of extraSprites) gpuWorldSprites.push(sprite);
      const rendered = renderGpuWorld(gpuTiles, gpuWorldSprites, colorQuads);
      lavaRocksRenderedByGpu = Boolean(rendered);
      if (!rendered) {
        for (const tile of gpuTiles) drawPresizedTile(ctx, tile.source, tile.tileX, tile.tileY, tileScale);
      }
      trimStaticTiles();
      return Boolean(rendered);
    }
    trimStaticTiles();
    return false;
  }

  function invalidateStaticWorld() {
    gardenGrass = undefined;
    options.staticWorldLayer?.invalidate();
    tiles.invalidate();
    lavaRockBuckets.clear();
    lavaRockBucketGeneration = -1;
    invalidateMinimap();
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

  const workbenchItemGlow = createGlowCache();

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
    if (lavaRockBucketGeneration !== tiles.generation) {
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
      lavaRockBucketGeneration = tiles.generation;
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
    if (options.getMapId() === SAMURAI_GARDEN_MAP_ID && !options.isArenaScene() && !options.lowPerformance?.()) {
      gardenGrass ??= createSamuraiGrass(options.paths);
      gardenGrass(ctx, camera, visibleSize(), options.getGameTime());
    }
    if (!hasLavaRocks() || lavaRocksRenderedByGpu) return;
    for (const rock of collectVisibleLavaRocks()) drawLavaRock(rock);
  }

  return { drawGround, drawStaticWorld, warmStaticWorld, invalidateStaticWorld, drawTree, drawCactus, drawSnowPine, drawStation, drawCharredTree, drawPortal, drawCutscenePortal, drawSecondaryPortal, drawCavePortal, drawDecor, drawMinimap };
}
