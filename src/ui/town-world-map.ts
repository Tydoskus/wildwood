import { FOREST_EDGE, TOWN_CENTER, TOWN_EXCHANGE, TOWN_EXCHANGE_CENTER, TOWN_GROVE, TOWN_HILLS, TOWN_MAP_ID, TOWN_VILLAGE_BOUNDS } from "../../shared/town";
import { DUNGEON_DOOR, DUNGEON_NAME } from "../../shared/dungeon";
import { mapVisualTheme } from "../game/map-design";
import { drawPortalMapMarker } from "../game/portal-presentation";
import { createForestMapTiles } from "../game/runtime/forest/forest-map-tiles";
import { createChangeSignature } from "../game/runtime/render/change-signature";
import { decodedImage, decodeOffThread, releaseDecoded } from "../game/runtime/render/decoded-image";
import { drawOtherPlayerMarker, drawSelfMarker } from "../game/runtime/render/minimap-markers";
import { canvasRenderPixelRatio } from "../game/runtime/render/render-budget";
import { drawTownMapNodes, signTownMapNodes, TOWN_MAP_AREA, TOWN_MAP_LARGE_SOURCE, TOWN_MAP_UNITS, townMapPoint } from "../game/runtime/town/town-map";
import type { MapId } from "../game/world";
import { installMapDrag } from "./map-drag";

/** CSS pixels to a world unit: when the page opens (about the village on a phone), and as far as it zooms either way. */
const OPEN_SCALE = .085, CLOSEST_SCALE = .22, FURTHEST_SCALE = .016;
/** Further out than this the Town is too small for its places' names and its rocks, trees and fish. */
const DETAIL_SCALE = .035;
/** Time a frame may spend painting new forest, so dragging stays smooth while it fills in. */
const PAINT_MS = 3;
/** Past the forest's end. */
const OUTSIDE = "#171717";

/** The Town's named areas, labelled on the page. */
const PLACES = Object.freeze([
  { name: "Village", x: TOWN_CENTER.x + (TOWN_VILLAGE_BOUNDS.left + TOWN_VILLAGE_BOUNDS.right) / 2, y: TOWN_CENTER.y + TOWN_VILLAGE_BOUNDS.top - 250 },
  { name: "Timberwood", x: (TOWN_GROVE.left + TOWN_GROVE.right) / 2, y: TOWN_GROVE.top - 200 },
  { name: "Copper Hills", x: (TOWN_HILLS.left + TOWN_HILLS.right) / 2, y: TOWN_HILLS.top - 200 },
  { name: "Trade Chrysanthemum", x: TOWN_EXCHANGE_CENTER.x, y: TOWN_EXCHANGE.bottom - 70 },
  { name: DUNGEON_NAME, x: DUNGEON_DOOR.x, y: DUNGEON_DOOR.y - 220 },
]);

type Point = { x: number; y: number };

export type TownWorldMapOptions = {
  canvas: HTMLCanvasElement;
  labels: HTMLElement;
  /** The minimap's picture, shown until the sharper one loads. */
  image: () => HTMLImageElement | undefined;
  portals: () => readonly (Point & { destination: MapId; unlocked: boolean })[];
  player: Point;
  others: () => readonly Point[];
};

/**
 * The World Map's Town page: a bigger, live minimap. It opens on the player and follows them until it is dragged,
 * as far out into the forest as anyone cares to look; a button brings it back. A pinch or the mouse wheel zooms.
 */
export function createTownWorldMap({ canvas, labels, image, portals, player, others }: TownWorldMapOptions) {
  const inputs = createChangeSignature(), forest = createForestMapTiles();
  /** Whether all the forest in view was painted last time. */
  let whole = false;
  /** The sharper picture, asked for once, and used while its decoded copy is held: only while the page is open. */
  let large: HTMLImageElement | null = null;
  let frame = 0, width = 1, height = 1;
  let scale = 0;
  /** The spot in the middle, once dragged there; null follows the player. */
  let held: Point | null = null;

  const names = PLACES.map(place => {
    const label = document.createElement("div");
    label.className = "map-guide-zone-label is-place";
    label.setAttribute("role", "listitem");
    const name = document.createElement("strong");
    name.textContent = place.name;
    label.append(name);
    return { place, label };
  });

  const back = document.createElement("button");
  back.type = "button";
  back.className = "map-guide-back-to-me";
  back.textContent = "Back to Me";
  back.hidden = true;
  back.addEventListener("click", () => { drag.stop(); held = null; });
  canvas.after(back);

  /** The world point at the window's top left. */
  function corner(): Point {
    const middle = held ?? townMapPoint(player.x, player.y);
    return { x: middle.x - width / 2 / scale, y: middle.y - height / 2 / scale };
  }

  /** Zooms by `factor`, keeping the world point that was at `from` under `to` (both in the canvas). */
  function move(from: Point, to: Point, factor = 1) {
    const at = corner(), x = at.x + from.x / scale, y = at.y + from.y / scale;
    scale = Math.max(FURTHEST_SCALE, Math.min(CLOSEST_SCALE, scale * factor));
    const inside = (value: number) => Math.max(-FOREST_EDGE, Math.min(FOREST_EDGE, value));
    held = { x: inside(x + (width / 2 - to.x) / scale), y: inside(y + (height / 2 - to.y) / scale) };
  }

  function loadLarge() {
    const wanted = large ??= Object.assign(new Image(), { src: TOWN_MAP_LARGE_SOURCE });
    wanted.decode().then(() => decodeOffThread(wanted)).then(() => { if (!frame) releaseDecoded(wanted); }, () => { large = null; });
  }

  /**
   * The smallest picture that is still sharp at `pixels` to a world unit. Shrinking the large one far each frame made
   * the browser build its smaller copies again at every step of a zoom.
   */
  function picture(pixels: number) {
    const small = image(), smallReady = small?.complete && small.naturalWidth > 0;
    const sharp = large && decodedImage(large) !== large ? decodedImage(large) : null;
    if (sharp && (!smallReady || pixels * TOWN_MAP_UNITS > 1)) return sharp;
    return smallReady ? decodedImage(small) : null;
  }

  function draw() {
    const pixelRatio = canvasRenderPixelRatio(globalThis.devicePixelRatio || 1);
    const { x: left, y: top } = corner(), source = picture(scale * pixelRatio), shownPortals = portals(), shownOthers = others();
    const me = townMapPoint(player.x, player.y);
    inputs.begin().add(left).add(top).add(scale).add(width).add(height).add(pixelRatio).add(source?.width ?? 0).add(me.x).add(me.y);
    signTownMapNodes(inputs);
    for (const portal of shownPortals) inputs.add(portal.x).add(portal.y).text(portal.destination).add(Number(portal.unlocked));
    for (const other of shownOthers) inputs.add(other.x).add(other.y);
    back.hidden = !held;
    if (!inputs.finish() && whole) return;

    const context = canvas.getContext("2d");
    if (!context) return;
    const pixelWidth = Math.round(width * pixelRatio), pixelHeight = Math.round(height * pixelRatio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.fillStyle = OUTSIDE;
    context.fillRect(0, 0, width, height);
    whole = forest.draw(context, left, top, width, height, scale, pixelRatio, PAINT_MS);
    const at = (x: number, y: number) => [(x - left) * scale, (y - top) * scale] as const;
    const [x, y] = at(TOWN_MAP_AREA.x, TOWN_MAP_AREA.y);
    context.fillStyle = mapVisualTheme(TOWN_MAP_ID).ground;
    context.fillRect(x, y, TOWN_MAP_AREA.w * scale, TOWN_MAP_AREA.h * scale);
    if (source) {
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "low";
      context.drawImage(source, x, y, TOWN_MAP_AREA.w * scale, TOWN_MAP_AREA.h * scale);
      context.imageSmoothingEnabled = false;
    }
    const nodeSize = Math.max(2, Math.min(6, scale * 55)), detailed = scale >= DETAIL_SCALE;
    if (detailed) drawTownMapNodes(context, at, nodeSize + 3, nodeSize);
    for (const portal of shownPortals) {
      const [px, py] = at(portal.x, portal.y);
      drawPortalMapMarker(context, Math.round(px), Math.round(py), portal.destination, portal.unlocked, 2);
    }
    for (const other of shownOthers) {
      const shown = townMapPoint(other.x, other.y);
      drawOtherPlayerMarker(context, ...at(shown.x, shown.y), 1.5);
    }
    drawSelfMarker(context, ...at(me.x, me.y), 1.6);
    for (const { place, label } of names) {
      const [px, py] = at(place.x, place.y);
      label.hidden = !detailed || px < -200 || py < -40 || px > width + 200 || py > height + 40;
      label.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  const tick = () => {
    draw();
    frame = requestAnimationFrame(tick);
  };

  const drag = installMapDrag(canvas, () => frame !== 0, move);

  return {
    /** Shows the page at the canvas's size, or fits it to a new one. */
    show() {
      const bounds = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(bounds.width));
      height = Math.max(1, Math.round(bounds.height));
      if (!frame) {
        scale = OPEN_SCALE;
        held = null;
        labels.replaceChildren(...names.map(({ label }) => label));
        frame = requestAnimationFrame(tick);
        loadLarge();
      }
      inputs.reset();
      draw();
    },
    hide() {
      if (!frame) return;
      cancelAnimationFrame(frame);
      frame = 0;
      back.hidden = true;
      drag.release();
      if (large) releaseDecoded(large);
    },
  };
}
