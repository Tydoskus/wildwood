import { TOWN_VILLAGE_GROUND } from "../../town-village";
import { WORLD_WIDTH } from "../../../../shared/rules";
import { SOUL_STAT_DETAILS } from "../../../../shared/soul-dimension";
import { inTownInteriors, isTownMap, TOWN_DOORS, TOWN_INTERIOR_MARGIN, TOWN_VILLAGE_WALK_AREA, TOWN_WALK_AREA } from "../../../../shared/town";
import { TOWN_EXCHANGE_GROUND, TOWN_EXCHANGE_MAP_RECTS } from "../town/exchange-ground";
import { MINING_NODES } from "../../../../shared/mining";
import { ORE_COLORS } from "../town/ore-rock-renderer";
import { miningScene } from "../town/mining-scene";
import { WOOD_TREE_NODES } from "../../../../shared/woodcutting";
import { LOG_COLORS } from "../town/wood-tree-renderer";
import { woodcuttingScene } from "../town/woodcutting-scene";
import { soulStatOfCampName } from "../../soul-world";
import { decodedImage } from "./decoded-image";
import { WORLD } from "../../constants";
import { ENEMY_TYPES, REWARD_DATA } from "../../enemies";
import { drawPortalMapMarker } from "../../portal-presentation";
import type { MapPlayerMarker } from "../../../wildstat-coop";
import type { EnemyState } from "../types";
import { bossForMap } from "../boss/boss-registry";
import { mapVisualTheme } from "../../map-design";
import { isGuildHallMap } from "../../../../shared/guild-hall";
import { CROSSING_STEPS, GUILD_CROSSING_FINISH_PORTAL, GUILD_CROSSING_FINISH_RECT, GUILD_CROSSING_START_RECT, crossingTileRect, isGuildCrossingMap } from "../../../../shared/guild-crossing";
import { guildCrossingScene } from "../guild-crossing/guild-crossing-scene";
import { guildHallCameraRegion } from "../../guild-hall";
import { markCanvasChanged } from "./frozen-canvas";
import { createChangeSignature } from "./change-signature";
import type { Portal, Viewport, WorldRendererOptions } from "./world-renderer";

export type MinimapBounds = { left: number; top: number; width: number; height: number };
/** The minimap inside the Town's rooms: a campaign map's 4,800 square, following the player. */
const TOWN_ROOMS_MINIMAP_SPAN = WORLD_WIDTH;
function soulMarkerColor(enemy: EnemyState) {
  const stat = soulStatOfCampName(enemy.campName);
  return stat ? SOUL_STAT_DETAILS[stat].color : null;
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

/** The frame owns placement, even if only its safe-area offset changes after rotation.
 * The observer controls resolution only. It never needs screen coordinates. */
export function mountMinimap(button: HTMLElement, surface: HTMLCanvasElement) {
  surface.className = "minimap-surface";
  surface.setAttribute("aria-hidden", "true");
  button.append(surface);
  let size = button.clientWidth || 118;
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(([entry]) => {
      const edge = Math.min(entry.contentRect.width, entry.contentRect.height);
      if (edge > 0) size = edge;
    }).observe(button);
  }
  return () => size;
}

export function createWorldMinimap(options: WorldRendererOptions) {
  const { ctx, camera } = options;
  const MINIMAP_FRAME_INTERVAL_MS = 125;
  let minimapCanvas = document.createElement("canvas");
  const displaySize = options.minimapButton ? mountMinimap(options.minimapButton, minimapCanvas) : null;
  let minimapCtx = minimapCanvas.getContext("2d");
  let minimapCacheKey = "";
  let nextMinimapFrameAt = 0;
  const minimapInputs = createChangeSignature();

  function invalidateMinimap() {
    minimapCacheKey = "";
    nextMinimapFrameAt = 0;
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
    if (!displaySize) markCanvasChanged(minimapCanvas);
    const dpr = options.getDevicePixelRatio();
    const cacheKey = `${options.getMapId()}:${size}:${dpr}`;
    const pixelSize = Math.round(size * dpr);
    if (minimapCanvas.width !== pixelSize || minimapCanvas.height !== pixelSize) {
      // Offscreen renders still copy into the world canvas. Replace their source on resize.
      if (!displaySize) minimapCanvas = document.createElement("canvas");
      minimapCanvas.width = pixelSize;
      minimapCanvas.height = pixelSize;
      minimapCtx = minimapCanvas.getContext("2d");
      if (!minimapCtx) return;
    } else {
      minimapCtx.setTransform(1, 0, 0, 1, 0, 0);
      minimapCtx.clearRect(0, 0, pixelSize, pixelSize);
    }
    const scale = pixelSize / size;
    minimapCtx.setTransform(scale, 0, 0, scale, 0, 0);
    minimapCtx.imageSmoothingEnabled = false;
    const draw = minimapCtx;
    draw.save(); minimapRoundedRect(draw, 0, 0, size, size, 4); draw.clip();
    const innerX = 0; const innerY = 0; const innerSize = size;
    // The Town's map is its walled village, not its whole world (most of which is the dark round its rooms);
    // inside a room, it is the stretch of rooms around the player.
    const frame = townMinimapFrame();
    const ox = frame?.x ?? 0, oy = frame?.y ?? 0;
    const sx = innerSize / (frame?.span ?? WORLD.w); const sy = innerSize / (frame?.span ?? WORLD.h);
    const colors = mapVisualTheme(options.getMapId());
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

  function drawMinimap(remotePlayers: MapPlayerMarker[] | null) {
    const hidden = !remotePlayers || options.getMapId() === "first_steps";
    if (displaySize && minimapCanvas.hidden !== hidden) minimapCanvas.hidden = hidden;
    if (!remotePlayers || hidden) return;
    const view = options.getViewport();
    const layout = displaySize ? null : minimapDrawLayout(view.width, options.getMinimapBounds?.());
    const size = layout?.size ?? displaySize!();
    const cacheKey = `${options.getMapId()}:${size}:${options.getDevicePixelRatio()}`;
    const now = performance.now();
    if (cacheKey !== minimapCacheKey || now >= nextMinimapFrameAt) {
      // Redraw only when something on it moved or its backing resolution changed.
      const moved = minimapMoved(remotePlayers, view);
      if (moved || cacheKey !== minimapCacheKey) renderMinimapFrame(remotePlayers, size, view);
      nextMinimapFrameAt = now + MINIMAP_FRAME_INTERVAL_MS;
    }
    if (layout && minimapCanvas.width > 0 && minimapCanvas.height > 0) ctx.drawImage(minimapCanvas, layout.x, layout.y, size, size);
  }

  return { drawMinimap, invalidateMinimap };
}
