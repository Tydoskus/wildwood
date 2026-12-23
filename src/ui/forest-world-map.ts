import { FOREST_SIZE } from "../../shared/world-chunks";
import { createForestMapTiles } from "../game/runtime/forest/forest-map-tiles";
import { createChangeSignature } from "../game/runtime/render/change-signature";
import { drawSelfMarker } from "../game/runtime/render/minimap-markers";
import { canvasRenderPixelRatio } from "../game/runtime/render/render-budget";
import { installMapDrag } from "./map-drag";

type Point = { x: number; y: number };

/** CSS pixels to a world unit: when the page opens, and as far as it zooms either way. */
const OPEN_SCALE = .07, CLOSEST_SCALE = .25, FURTHEST_SCALE = .016;
/** Time a frame may spend painting new tiles, so dragging stays smooth while the forest fills in. */
const PAINT_MS = 3;
/** Past the forest's end. */
const OUTSIDE = "#171717";

/**
 * The World Map's Endless Forest page: it opens on the player and follows them until it is dragged, then goes
 * as far as anyone cares to look, painting the forest it comes to. A button brings it back to the player.
 */
export function createForestWorldMap({ canvas, labels, player }: { canvas: HTMLCanvasElement; labels: HTMLElement; player: Point }) {
  const tiles = createForestMapTiles(), inputs = createChangeSignature();
  let frame = 0, width = 1, height = 1, scale = OPEN_SCALE, whole = false;
  /** The spot in the middle, once dragged there; null follows the player. */
  let held: Point | null = null;

  const back = document.createElement("button");
  back.type = "button";
  back.className = "map-guide-back-to-me";
  back.textContent = "Back to Me";
  back.hidden = true;
  back.addEventListener("click", () => { held = null; });
  canvas.after(back);

  const middle = () => held ?? player;
  const inside = (value: number) => Math.max(0, Math.min(FOREST_SIZE, value));
  function move(from: Point, to: Point, factor = 1) {
    const at = middle(), x = at.x + (from.x - width / 2) / scale, y = at.y + (from.y - height / 2) / scale;
    scale = Math.max(FURTHEST_SCALE, Math.min(CLOSEST_SCALE, scale * factor));
    held = { x: inside(x + (width / 2 - to.x) / scale), y: inside(y + (height / 2 - to.y) / scale) };
  }
  const drag = installMapDrag(canvas, () => frame !== 0, move);

  function draw() {
    const ratio = canvasRenderPixelRatio(globalThis.devicePixelRatio || 1), { x, y } = middle();
    back.hidden = !held;
    const moved = inputs.begin().add(x).add(y).add(scale).add(width).add(height).add(ratio).add(player.x).add(player.y).finish();
    if (!moved && whole) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = OUTSIDE;
    context.fillRect(0, 0, width, height);
    const left = x - width / 2 / scale, top = y - height / 2 / scale;
    whole = tiles.draw(context, left, top, width, height, scale, ratio, PAINT_MS);
    drawSelfMarker(context, (player.x - left) * scale, (player.y - top) * scale, 1.6);
  }
  const tick = () => { draw(); frame = requestAnimationFrame(tick); };

  return {
    /** Shows the page at the canvas's size, or fits it to a new one. */
    show() {
      const bounds = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(bounds.width));
      height = Math.max(1, Math.round(bounds.height));
      if (!frame) {
        held = null;
        scale = OPEN_SCALE;
        labels.replaceChildren();
        frame = requestAnimationFrame(tick);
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
    },
  };
}
