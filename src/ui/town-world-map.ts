import { TOWN_CENTER, TOWN_EXCHANGE, TOWN_EXCHANGE_CENTER, TOWN_GROVE, TOWN_HILLS, TOWN_MAP_ID, TOWN_VILLAGE_BOUNDS } from "../../shared/town";
import { DUNGEON_DOOR, DUNGEON_NAME } from "../../shared/dungeon";
import { mapVisualTheme } from "../game/map-design";
import { drawPortalMapMarker } from "../game/portal-presentation";
import { createChangeSignature } from "../game/runtime/render/change-signature";
import { decodedImage, decodeOffThread, releaseDecoded } from "../game/runtime/render/decoded-image";
import { drawOtherPlayerMarker, drawSelfMarker } from "../game/runtime/render/minimap-markers";
import { canvasRenderPixelRatio } from "../game/runtime/render/render-budget";
import { drawTownMapNodes, signTownMapNodes, TOWN_MAP_AREA, TOWN_MAP_LARGE_SOURCE, TOWN_MAP_UNITS, townMapPoint } from "../game/runtime/town/town-map";
import type { MapId } from "../game/world";

/** CSS pixels to a world unit when the page opens, unless filling the window takes more: about the village on a phone. */
const OPEN_SCALE = .085;
const CLOSEST_SCALE = .22;
/** Past the Town's walls. */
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
 * The World Map's Town page: a bigger, live minimap. It opens on the player and follows them until it is dragged;
 * a pinch or the mouse wheel zooms, from the whole Town to rooftops.
 */
export function createTownWorldMap({ canvas, labels, image, portals, player, others }: TownWorldMapOptions) {
  const inputs = createChangeSignature();
  const pointers = new Map<number, Point>();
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

  const wholeScale = () => Math.min(width / TOWN_MAP_AREA.w, height / TOWN_MAP_AREA.h);
  const openScale = () => Math.max(width / TOWN_MAP_AREA.w, height / TOWN_MAP_AREA.h, OPEN_SCALE);

  /** The world point at the window's top left: never past the walls, or the Town in the middle when all of it fits. */
  function corner(): Point {
    const middle = held ?? townMapPoint(player.x, player.y);
    const along = (centre: number, start: number, length: number, size: number) => {
      const seen = size / scale;
      return seen >= length ? start + (length - seen) / 2 : Math.max(start, Math.min(start + length - seen, centre - seen / 2));
    };
    return { x: along(middle.x, TOWN_MAP_AREA.x, TOWN_MAP_AREA.w, width), y: along(middle.y, TOWN_MAP_AREA.y, TOWN_MAP_AREA.h, height) };
  }

  /** Zooms by `factor`, keeping the world point that was at `from` under `to` (both in the canvas). */
  function move(from: Point, to: Point, factor = 1) {
    const at = corner(), x = at.x + from.x / scale, y = at.y + from.y / scale;
    scale = Math.max(wholeScale(), Math.min(Math.max(CLOSEST_SCALE, openScale()), scale * factor));
    held = { x: x + (width / 2 - to.x) / scale, y: y + (height / 2 - to.y) / scale };
    // Held inside the walls, so a drag back answers at once.
    const inside = corner();
    held = { x: inside.x + width / 2 / scale, y: inside.y + height / 2 / scale };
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
    if (!inputs.finish()) return;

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
    const nodeSize = Math.max(2, Math.min(6, scale * 55));
    drawTownMapNodes(context, at, nodeSize + 3, nodeSize);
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
      label.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  const tick = () => {
    draw();
    frame = requestAnimationFrame(tick);
  };

  const local = (event: MouseEvent): Point => {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  canvas.addEventListener("pointerdown", event => {
    if (!frame) return;
    pointers.set(event.pointerId, local(event));
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    const from = pointers.get(event.pointerId);
    if (!frame || !from) return;
    const to = local(event);
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const between = (point: Point) => ({ x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 });
      const apart = (point: Point) => Math.max(20, Math.hypot(point.x - other.x, point.y - other.y));
      move(between(from), between(to), apart(to) / apart(from));
    } else move(from, to);
    pointers.set(event.pointerId, to);
  });
  for (const type of ["pointerup", "pointercancel"] as const) canvas.addEventListener(type, event => pointers.delete(event.pointerId));
  canvas.addEventListener("wheel", event => {
    if (!frame) return;
    event.preventDefault();
    const at = local(event);
    move(at, at, Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * .002));
  }, { passive: false });

  return {
    /** Shows the page at the canvas's size, or fits it to a new one. */
    show() {
      const bounds = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(bounds.width));
      height = Math.max(1, Math.round(bounds.height));
      if (frame) scale = Math.max(wholeScale(), scale);
      else {
        scale = openScale();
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
      pointers.clear();
      if (large) releaseDecoded(large);
    },
  };
}
