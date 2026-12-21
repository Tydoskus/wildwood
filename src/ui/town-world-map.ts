import { TOWN_CENTER, TOWN_EXCHANGE, TOWN_EXCHANGE_CENTER, TOWN_GROVE, TOWN_HILLS, TOWN_MAP_ID, TOWN_VILLAGE_BOUNDS } from "../../shared/town";
import { mapVisualTheme } from "../game/map-design";
import { drawPortalMapMarker } from "../game/portal-presentation";
import { decodedImage } from "../game/runtime/render/decoded-image";
import { drawTownMapNodes, TOWN_MAP_AREA, townMapPoint } from "../game/runtime/town/town-map";
import type { MapId } from "../game/world";

// The World Map's Town page: the whole walled grid, the village, Timberwood, the Copper Hills and the market, from the
// same baked picture as the minimap.
/** The map frame's shape on the Town page, as CSS aspect-ratio. */
export const TOWN_MAP_ASPECT = `${TOWN_MAP_AREA.w} / ${TOWN_MAP_AREA.h}`;

/** A point's place on the Town page, 0 to 1 across and down. */
export const townMapFraction = (x: number, y: number) => ({ x: (x - TOWN_MAP_AREA.x) / TOWN_MAP_AREA.w, y: (y - TOWN_MAP_AREA.y) / TOWN_MAP_AREA.h });

/** The Town's named areas, labelled on the page. */
export const TOWN_MAP_PLACES = Object.freeze([
  { name: "Village", x: TOWN_CENTER.x + (TOWN_VILLAGE_BOUNDS.left + TOWN_VILLAGE_BOUNDS.right) / 2, y: TOWN_CENTER.y + TOWN_VILLAGE_BOUNDS.top - 600 },
  { name: "Timberwood", x: (TOWN_GROVE.left + TOWN_GROVE.right) / 2, y: TOWN_GROVE.top - 200 },
  { name: "Copper Hills", x: (TOWN_HILLS.left + TOWN_HILLS.right) / 2, y: TOWN_HILLS.top - 200 },
  { name: "Trade Chrysanthemum", x: TOWN_EXCHANGE_CENTER.x, y: TOWN_EXCHANGE.bottom - 70 },
]);

export type TownMapScene = {
  /** The Town's baked picture (town-map.ts). */
  image?: HTMLImageElement;
  portals: readonly { x: number; y: number; destination: MapId; unlocked: boolean }[];
  player: { x: number; y: number };
};

/** Draws the Town page onto a `width`×`height` canvas already scaled to CSS pixels. */
export function drawTownWorldMap(context: CanvasRenderingContext2D, width: number, height: number, scene: TownMapScene) {
  const at = (x: number, y: number) => {
    const place = townMapFraction(x, y);
    return [place.x * width, place.y * height] as const;
  };
  context.fillStyle = mapVisualTheme(TOWN_MAP_ID).ground;
  context.fillRect(0, 0, width, height);
  if (scene.image?.complete && scene.image.naturalWidth > 0) {
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(decodedImage(scene.image), 0, 0, width, height);
    context.imageSmoothingEnabled = false;
  }
  drawTownMapNodes(context, at, 6);

  for (const portal of scene.portals) {
    const [x, y] = at(portal.x, portal.y);
    drawPortalMapMarker(context, Math.round(x), Math.round(y), portal.destination, portal.unlocked, 2);
  }
  // Inside a building, the player shows at its door.
  const shown = townMapPoint(scene.player.x, scene.player.y), [x, y] = at(shown.x, shown.y);
  context.fillStyle = "#fff";
  context.strokeStyle = "#111111";
  context.lineWidth = 3;
  context.beginPath();
  context.arc(x, y, 6, 0, Math.PI * 2);
  context.fill();
  context.stroke();
}
