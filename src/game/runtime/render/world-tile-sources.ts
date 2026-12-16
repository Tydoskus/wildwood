import { isProceduralMap, proceduralMapCore } from "../../../../shared/procedural-map-core";
import { isSoulMap } from "../../../../shared/soul-dimension";
import { SAMURAI_GARDEN_MAP_ID, mapSpawnCamps, type MapId } from "../../world";
import { isExpansionTerrainStyle, type ExpansionTerrainConfig } from "./expansion-terrain";
import type { StaticTileImage, StaticTileScene } from "./static-tile-painter";
import { nightGroundShadowsVisible } from "./night-visibility";
import { mapVisualTheme } from "../../map-design";
import type { WorldRendererOptions } from "./world-renderer";

function expansionTerrainFor(mapId: MapId): ExpansionTerrainConfig | undefined {
  if (!isExpansionTerrainStyle(mapId)) return undefined;
  return {
    style: mapId,
    boss: { x: 4050, y: 4050 },
    courtyard: { x: 2400, y: 2400 },
    camps: mapSpawnCamps(mapId).map(c => ({ x: c.x, y: c.y, radius: c.radius })),
  };
}

export function closeStaticTile(tile: HTMLCanvasElement | ImageBitmap) {
  if ("close" in tile) {
    tile.close();
    return;
  }
  // Canvas backing stores are graphics resources too. Resizing to zero
  // releases their pixel allocation immediately instead of waiting for GC.
  tile.width = 0;
  tile.height = 0;
}

export function staticImages(images: readonly HTMLImageElement[]): StaticTileImage[] {
  return images.flatMap((image) => image.complete && image.naturalWidth > 0
    ? [{ source: image, width: image.naturalWidth, height: image.naturalHeight }]
    : []);
}

/** Shared scene for worker tiles, main-thread fallback and the view through a portal. */
export function createWorldTileSources(options: WorldRendererOptions) {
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

  const actorShadow = () => options.actorShadowSprite.complete && options.actorShadowSprite.naturalWidth > 0 ? options.actorShadowSprite : undefined;

  function sceneFor(mapId: MapId, layout: Pick<WorldRendererOptions, "paths" | "decor">, tileSize: number): StaticTileScene {
    const { decor, paths } = layout;
    return {
      tileSize,
      homeCourtyard: mapId === "home_exterior",
      expansionTerrain: expansionTerrainFor(mapId),
      endlessBoss: isProceduralMap(mapId) ? proceduralMapCore(mapId).boss : undefined,
      colors: mapVisualTheme(mapId),
      paths,
      decor: decor.some(item => item.type === "lavaRock") ? decor.filter(item => item.type !== "lavaRock") : decor,
      treeBounds: treeSheetFor(mapId).bounds,
      treeShadowsVisible: nightGroundShadowsVisible(mapId, options.infernalMapId),
      snowPineAspect: options.snowPine.naturalWidth > 0 ? options.snowPine.naturalWidth / options.snowPine.naturalHeight : 0,
      lavaPoolUrls: decor.some(item => item.type === "lavaPool")
        ? options.lavaPools.map(image => image.currentSrc || image.src).filter(Boolean) : [],
    };
  }

  return { treeSheetFor, actorShadow, sceneFor };
}

export type WorldTileSources = ReturnType<typeof createWorldTileSources>;
