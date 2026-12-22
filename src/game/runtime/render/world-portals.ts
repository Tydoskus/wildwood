import { isTownMap } from "../../../../shared/town";
import { residentDrawable } from "./resident-image";
import { isGpuSpriteRecording, withBiomeGradeBoost, withoutBiomeGrade } from "./gpu-fx-hint";
import { drawPortalVortex } from "./portal-vortex";
import { portalDestinationColor, portalDestinationTextColor } from "../../portal-presentation";
import type { MapId } from "../../world";
import { paintStaticTile } from "./static-tile-painter";
import { drawScreenSpaceAt } from "./render-space";
import { mapWorldLayout } from "../../map-layout";
import { isGuildHallMap } from "../../../../shared/guild-hall";
import { isGuildCrossingMap } from "../../../../shared/guild-crossing";
import { isDungeonMap } from "../../../../shared/dungeon";
import { portalTravelScene } from "./portal-glimpse";
import { createShrunkImages, deviceScale } from "./shrunk-image";
import { closeStaticTile, staticImages, type WorldTileSources } from "./world-tile-sources";
import type { Portal, TreeDecor, SnowPineDecor, WorldRendererOptions } from "./world-renderer";

/** A portal's glimpse of its destination: the ground and trees around the arrival, painted once per map. */
const PORTAL_GLIMPSE_WIDTH = 768;
const PORTAL_GLIMPSE_HEIGHT = 512;
/** How close the player comes before a portal's glimpse is painted, so it is ready by the time they look through. */
const PORTAL_GLIMPSE_REACH = 900;
/** Glimpses kept: the maps either side and one spare. Each is a 768×512 canvas, about 1.5 MB. */
const PORTAL_GLIMPSE_LIMIT = 3;
/** How long after stepping through the glimpse may stand in for ground tiles still being painted. */
const PORTAL_ARRIVAL_COVER_MS = 4_000;

export function createWorldPortals(options: WorldRendererOptions, sources: WorldTileSources, snapToWorldPixel: (n: number) => number) {
  const { ctx, camera } = options;
  const { treeSheetFor, actorShadow, sceneFor } = sources;
  type PortalGlimpse = { mapId: MapId; canvas: HTMLCanvasElement; left: number; top: number; trees: boolean };
  /** Keyed by map and where the player steps out on it: each portal back leads out somewhere else. */
  const portalGlimpses = new Map<string, PortalGlimpse>();
  let portalGlimpseQueued: string | null = null;

  /** Paints a destination's ground and trees around its arrival, exactly as its tiles will paint them. */
  function paintPortalGlimpse(mapId: MapId, arrival: { x: number; y: number }): PortalGlimpse | null {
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
    const scene = sceneFor(mapId, layout, PORTAL_GLIMPSE_WIDTH);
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
  function queuePortalGlimpse(mapId: MapId, arrival: { x: number; y: number }) {
    const key = `${mapId}@${Math.round(arrival.x)},${Math.round(arrival.y)}`;
    const glimpse = portalGlimpses.get(key);
    if (glimpse?.trees || portalGlimpseQueued) return;
    const sheet = treeSheetFor(mapId);
    if (glimpse && !(sheet.spritesheet.complete && sheet.bounds.length > 0)) return;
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
  }

  /**
   * Paints the destination's glimpse once the player is near, for the arrival cover. The swirl stays solid:
   * the destination showing through it read as a see-through portal.
   */
  function preparePortalGlimpse(portal: Portal) {
    const mapId = portal.destination;
    if (isTownMap(mapId) || isGuildHallMap(mapId) || isGuildCrossingMap(mapId) || mapId === "home_exterior") return;
    if (Math.hypot(options.player.x - portal.x, options.player.y - portal.y) >= PORTAL_GLIMPSE_REACH) return;
    const arrival = portalTravelScene.arrival?.(portal.destination, options.getMapId());
    if (!arrival) return;
    queuePortalGlimpse(portal.destination, arrival);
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
  /** The way into the cave: its rock mouth, standing where any other portal's arch would. */
  function drawCaveMouth(x: number, y: number, width: number) {
    const image = options.caveMouth;
    if (!image?.complete || image.naturalWidth <= 0) return;
    const height = width * image.naturalHeight / image.naturalWidth;
    options.drawShadow(x, y - 2, width * .98, .3);
    ctx.drawImage(image, x - width / 2, y - height + 12, width, height);
  }

  function drawPortalAt(portal: Portal, cutscene = false) {
    if (!options.portalArch.complete || options.portalArch.naturalWidth <= 0) return;
    const x = snapToWorldPixel(portal.x - camera.x);
    const y = snapToWorldPixel(portal.y - camera.y);
    const portalIntensity = cutscene ? options.portalRevealIntensity() : options.portalIsUnlocked(portal) ? 1 : 0;
    if (!cutscene && portalIntensity > 0) preparePortalGlimpse(portal);
    const view = options.getViewport();
    // Include the label and light spill when culling distant gates.
    const margin = Math.max(portal.width * .65, 120 / camera.zoom);
    if (x < -margin || x > view.width / camera.zoom + margin ||
      y < -margin || y - portal.height > (view.height + 40) / camera.zoom) return;
    const caveMouth = isDungeonMap(portal.destination);
    if (caveMouth) drawCaveMouth(x, y, portal.width);
    // Anchor a single crisp shadow under each stone pillar base (pillars span 5.4%..31.8% and 68.1%..94.5%),
    // leaving the doorway threshold clean.
    const pillarOffset = Math.round(portal.width * .3135);
    const baseY = y - Math.round(portal.height * .024);
    const pillarShadowWidth = Math.round(portal.width * .34);
    if (!caveMouth) for (const side of [-1, 1] as const) {
      options.drawShadow(x + side * pillarOffset, baseY + 1, pillarShadowWidth, .28);
    }
    if (portalIntensity > 0 && !caveMouth) {
      drawPortalVortex(ctx, x, baseY, portal.width, portal.height, portalDestinationColor(portal.destination),
        options.getGameTime(), (portal.x + portal.y) * .01, portalIntensity);
    }
    // The cinematic zoom changes every frame. Scale the original directly
    // instead of filling the cache with arch sizes used only once.
    const onScreen = deviceScale(ctx);
    const arch = cutscene || isGpuSpriteRecording() ? options.portalArch :
      shrunkImages(options.portalArch, portal.width * onScreen, portal.height * onScreen, ctx.imageSmoothingEnabled) ?? options.portalArch;
    // Neutral stone takes slightly stronger biome lighting so the arch blends into warm beaches, snow, lava, and night.
    if (!caveMouth) withBiomeGradeBoost(.75, () => {
      ctx.drawImage(arch, x - portal.width / 2, y - portal.height, portal.width, portal.height);
    });
    const destinationOpacity = cutscene ? options.portalDestinationOpacity() : portalIntensity;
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

  function drawCavePortal() {
    const portal = options.cavePortal?.();
    if (portal) drawPortalAt(portal);
  }

  return { drawPortal, drawCutscenePortal, drawSecondaryPortal, drawCavePortal, drawArrivalCover };
}
