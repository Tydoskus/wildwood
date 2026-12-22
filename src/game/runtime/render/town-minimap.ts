import { MINING_NODES } from "../../../../shared/mining";
import { TOWN_MAP_ID } from "../../../../shared/town";
import { WOOD_TREE_NODES } from "../../../../shared/woodcutting";
import type { MapPlayerMarker } from "../../../wildstat-coop";
import { mapVisualTheme } from "../../map-design";
import { drawPortalMapMarker } from "../../portal-presentation";
import { fishingScene } from "../town/fishing-scene";
import { miningScene } from "../town/mining-scene";
import { drawTownMapNodes, TOWN_MAP_AREA, townMapPoint } from "../town/town-map";
import { woodcuttingScene } from "../town/woodcutting-scene";
import type { createChangeSignature } from "./change-signature";
import { decodedImage } from "./decoded-image";
import { drawOtherPlayerMarker, drawSelfMarker } from "./minimap-markers";
import { createShrunkImages } from "./shrunk-image";
import type { Portal, WorldRendererOptions } from "./world-renderer";

/** How much of the Town the minimap shows, in world units: the village and its river, roofs still readable. */
const TOWN_MINIMAP_SPAN = 3_200;
/** Past the Town's walls. */
const OUTSIDE = "#171717";
/** How far in from the frame the travel portal's mark stays when the portal is off the map. */
const EDGE_INSET = 8;

/**
 * The Town's minimap: its baked picture (town-map.ts) sliding under the player, who is always in the middle, with
 * what changes drawn over it. Whoever is in a building shows at its door.
 */
export function createTownMinimap(options: Pick<WorldRendererOptions, "player" | "townMapImage" | "activePortal" | "secondaryPortal" | "cavePortal" | "portalIsUnlocked">) {
  const shrunk = createShrunkImages();

  /** The picture's corner of the view, on whole device pixels so it slides cleanly. `scale` is device pixels to a CSS pixel. */
  function view(size: number, scale: number) {
    const perUnit = size / TOWN_MINIMAP_SPAN, snap = perUnit * scale, me = townMapPoint(options.player.x, options.player.y);
    const corner = (middle: number) => Math.round((middle - TOWN_MINIMAP_SPAN / 2) * snap) / snap;
    return { x: corner(me.x), y: corner(me.y), perUnit };
  }

  const loaded = () => {
    const image = options.townMapImage?.();
    return image?.complete && image.naturalWidth > 0 ? image : null;
  };

  /** Draws onto a `size` square, in CSS pixels. */
  function draw(target: CanvasRenderingContext2D, size: number, scale: number, others: readonly MapPlayerMarker[]) {
    const { x: left, y: top, perUnit } = view(size, scale);
    const at = (x: number, y: number) => [(x - left) * perUnit, (y - top) * perUnit] as const;
    target.fillStyle = OUTSIDE; target.fillRect(0, 0, size, size);
    const onDevice = (value: number) => Math.round(value * scale) / scale;
    const [x, y] = at(TOWN_MAP_AREA.x, TOWN_MAP_AREA.y);
    const width = onDevice(TOWN_MAP_AREA.w * perUnit), height = onDevice(TOWN_MAP_AREA.h * perUnit);
    target.fillStyle = mapVisualTheme(TOWN_MAP_ID).ground; target.fillRect(onDevice(x), onDevice(y), width, height);
    const image = loaded();
    if (image) {
      const picture = decodedImage(image);
      target.imageSmoothingEnabled = true;
      target.drawImage(shrunk(picture, width * scale, height * scale, true) ?? picture, onDevice(x), onDevice(y), width, height);
      target.imageSmoothingEnabled = false;
    }
    drawTownMapNodes(target, at, 3);

    const portalMark = (portal: Portal, stays: boolean) => {
      let [px, py] = at(portal.x, portal.y);
      const middle = size / 2, reach = middle - EDGE_INSET, past = Math.max(Math.abs(px - middle), Math.abs(py - middle)) / reach;
      if (stays && past > 1) { px = middle + (px - middle) / past; py = middle + (py - middle) / past; }
      drawPortalMapMarker(target, Math.round(px), Math.round(py), portal.destination, options.portalIsUnlocked(portal));
    };
    const cave = options.cavePortal?.(), secondary = options.secondaryPortal(), travel = options.activePortal();
    if (secondary) portalMark(secondary, false);
    if (cave) portalMark(cave, false);
    // The way out to the maps: off the map, it stays at the edge on its side.
    if (travel) portalMark(travel, true);

    for (const other of others) {
      const shown = townMapPoint(other.x, other.y);
      drawOtherPlayerMarker(target, ...at(shown.x, shown.y));
    }
    drawSelfMarker(target, size / 2, size / 2);
  }

  /** Adds all that `draw` draws from. */
  function sign(inputs: ReturnType<typeof createChangeSignature>, size: number, scale: number, others: readonly MapPlayerMarker[]) {
    const { x, y } = view(size, scale);
    inputs.add(x).add(y).add(Number(Boolean(loaded())));
    for (const node of MINING_NODES) inputs.add(Number(miningScene.bare.has(node.id)));
    for (const tree of WOOD_TREE_NODES) inputs.add(Number(woodcuttingScene.felled.has(tree.id)));
    inputs.add(fishingScene.spots.length);
    for (const spot of fishingScene.spots) inputs.add(spot.x).add(spot.y);
    for (const portal of [options.activePortal(), options.secondaryPortal(), options.cavePortal?.()]) {
      if (portal) inputs.add(portal.x).add(portal.y).text(portal.destination).add(Number(options.portalIsUnlocked(portal)));
      else inputs.add(-Infinity);
    }
    inputs.add(others.length);
    for (const other of others) inputs.add(other.x).add(other.y);
  }

  return { draw, sign };
}
