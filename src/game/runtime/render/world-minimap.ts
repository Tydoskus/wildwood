import { SOUL_STAT_DETAILS } from "../../../../shared/soul-dimension";
import { DRAGON_FIELD, DRAGON_MAP } from "../../../../shared/dragon-field";
import { isTownMap } from "../../../../shared/town";
import { soulStatOfCampName } from "../../soul-world";
import { WORLD } from "../../constants";
import { ENEMY_TYPES, REWARD_DATA } from "../../enemies";
import { drawPortalMapMarker } from "../../portal-presentation";
import type { MapPlayerMarker } from "../../../wildstat-coop";
import type { EnemyState } from "../types";
import { bossForMap } from "../boss/boss-registry";
import { mapVisualTheme } from "../../map-design";
import { isGuildHallMap } from "../../../../shared/guild-hall";
import { CROSSING_STEPS, GUILD_CROSSING_FINISH_PORTAL, GUILD_CROSSING_FINISH_RECT, GUILD_CROSSING_START_RECT, crossingTileRect, isGuildCrossingMap } from "../../../../shared/guild-crossing";
import { CAVE_SPACES, DUNGEON_WORLD, isDungeonMap } from "../../../../shared/dungeon";
import { guildCrossingScene } from "../guild-crossing/guild-crossing-scene";
import { guildHallCameraRegion } from "../../guild-hall";
import { markCanvasChanged } from "./frozen-canvas";
import { createChangeSignature } from "./change-signature";
import { drawOtherPlayerMarker, drawSelfMarker } from "./minimap-markers";
import { createTownMinimap } from "./town-minimap";
import type { Portal, Viewport, WorldRendererOptions } from "./world-renderer";

export type MinimapBounds = { left: number; top: number; width: number; height: number };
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
  /** The Town's slides under the player, so it is looked at more often; it is redrawn only when it moves a whole pixel. */
  const TOWN_MINIMAP_FRAME_INTERVAL_MS = 40;
  const townMinimap = createTownMinimap(options);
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

  function drawCaveOnMinimap(draw: CanvasRenderingContext2D, ox: number, oy: number, scale: number, color: string) {
    draw.strokeStyle = color; draw.lineCap = "round";
    for (const space of CAVE_SPACES) {
      draw.lineWidth = space.r * 2 * scale;
      draw.beginPath(); draw.moveTo((space.x1 - ox) * scale, (space.y1 - oy) * scale); draw.lineTo((space.x2 - ox) * scale + .01, (space.y2 - oy) * scale); draw.stroke();
    }
  }

  /** Where the minimap looks on a guild's own maps and in the cave, or null on any other (it shows the whole world; the Town has its own). */
  function guildMinimapFrame() {
    // A guild hall's minimap shows only the player's side of its door, the hall in the middle.
    if (isGuildHallMap(options.getMapId())) {
      const area = guildHallCameraRegion(options.player.x), span = Math.max(area.right - area.left, area.bottom - area.top);
      return { x: (area.left + area.right - span) / 2, y: (area.top + area.bottom - span) / 2, span, crossing: false };
    }
    // Frame the whole south-to-north chasm bridge squarely with the bridge centered.
    if (isGuildCrossingMap(options.getMapId())) return { x: -700, y: 240, span: 3_200, crossing: true };
    if (isDungeonMap(options.getMapId())) return { x: (DUNGEON_WORLD.width - DUNGEON_WORLD.height) / 2, y: 0, span: DUNGEON_WORLD.height, crossing: false };
    return null;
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
    if (isTownMap(options.getMapId())) {
      townMinimap.draw(draw, size, scale, remotePlayers);
      draw.restore();
      minimapCacheKey = cacheKey;
      return;
    }
    const innerX = 0; const innerY = 0; const innerSize = size;
    const frame = guildMinimapFrame();
    const ox = frame?.x ?? 0, oy = frame?.y ?? 0;
    const sx = innerSize / (frame?.span ?? WORLD.w); const sy = innerSize / (frame?.span ?? WORLD.h);
    const colors = mapVisualTheme(options.getMapId());
    draw.fillStyle = colors.ground; draw.fillRect(innerX, innerY, innerSize, innerSize);
    if (frame?.crossing) drawCrossingOnMinimap(draw, ox, oy, sx, sy);
    if (isDungeonMap(options.getMapId())) drawCaveOnMinimap(draw, ox, oy, sx, colors.path);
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

    if (options.getMapId() === DRAGON_MAP) {
      const bx = DRAGON_FIELD.boss.x * sx, by = DRAGON_FIELD.boss.y * sy;
      draw.beginPath();
      draw.arc(bx, by, DRAGON_FIELD.radius * sx, 0, Math.PI * 2);
      draw.strokeStyle = "#99b5c9"; draw.lineWidth = 1; draw.stroke();
      draw.fillStyle = "#101820"; draw.fillRect(bx - 5, by - 5, 10, 10);
      draw.fillStyle = "#8bff54"; draw.fillRect(bx - 4, by - 4, 8, 8);
    }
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

    // Self is drawn from local simulation, even with the eye off.
    for (const player of remotePlayers) drawOtherPlayerMarker(draw, innerX + (player.x - ox) * sx, innerY + (player.y - oy) * sy);
    drawSelfMarker(draw, innerX + (options.player.x - ox) * sx, innerY + (options.player.y - oy) * sy);
    draw.strokeStyle = "rgba(255,255,255,.52)"; draw.lineWidth = 1; draw.strokeRect(innerX + (camera.x - ox) * sx, innerY + (camera.y - oy) * sy, (view.width / camera.zoom) * sx, (view.height / camera.zoom) * sy); draw.restore();
    minimapCacheKey = cacheKey;
  }

  /** Whether anything renderMinimapFrame draws from changed since the last check. */
  function minimapMoved(remotePlayers: MapPlayerMarker[], view: Viewport, size: number) {
    const inputs = minimapInputs.begin();
    if (isTownMap(options.getMapId())) {
      townMinimap.sign(inputs, size, Math.round(size * options.getDevicePixelRatio()) / size, remotePlayers);
      return inputs.finish();
    }
    const frame = guildMinimapFrame();
    if (frame) inputs.add(frame.x).add(frame.y).add(frame.span).add(Number(frame.crossing));
    if (frame?.crossing) inputs.add(guildCrossingScene.snapshot?.revealed ?? -1).add(Number(Boolean(guildCrossingScene.snapshot?.completed)));
    inputs.add(options.paths.length);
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
      const moved = minimapMoved(remotePlayers, view, size);
      if (moved || cacheKey !== minimapCacheKey) renderMinimapFrame(remotePlayers, size, view);
      nextMinimapFrameAt = now + (isTownMap(options.getMapId()) ? TOWN_MINIMAP_FRAME_INTERVAL_MS : MINIMAP_FRAME_INTERVAL_MS);
    }
    if (layout && minimapCanvas.width > 0 && minimapCanvas.height > 0) ctx.drawImage(minimapCanvas, layout.x, layout.y, size, size);
  }

  return { drawMinimap, invalidateMinimap };
}
