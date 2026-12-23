import type { createChangeSignature } from "../render/change-signature";
import { drawSelfMarker } from "../render/minimap-markers";
import { createForestMapTiles } from "./forest-map-tiles";

/** How much of the forest the minimap shows, in world units: as much as the Town's does of the Town. */
const SPAN = 3_200;
const PAINT_MS = 3;

/** The endless forest's minimap: the same picture as its full map, sliding under the player. */
export function createForestMinimap(player: { x: number; y: number }) {
  const tiles = createForestMapTiles();
  let unfinished = 0;
  /** Its corner, on whole device pixels so it slides cleanly. */
  const corner = (middle: number, size: number, scale: number) => Math.round((middle - SPAN / 2) * size / SPAN * scale) / scale / size * SPAN;
  return {
    draw(target: CanvasRenderingContext2D, size: number, scale: number) {
      const whole = tiles.draw(target, corner(player.x, size, scale), corner(player.y, size, scale), size, size, size / SPAN, scale, PAINT_MS);
      unfinished = whole ? 0 : unfinished + 1;
      drawSelfMarker(target, size / 2, size / 2);
    },
    /** Adds all that `draw` draws from. */
    sign(inputs: ReturnType<typeof createChangeSignature>, size: number, scale: number) {
      inputs.add(corner(player.x, size, scale)).add(corner(player.y, size, scale)).add(unfinished);
    },
  };
}
