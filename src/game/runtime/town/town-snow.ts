import { TOWN_CENTER, TOWN_FEET_OFFSET } from "../../../../shared/town";
import winter from "../../town-winter-scene.json";
import scene from "../../town-village-scene.json";
import type { Camera } from "../render/camera";

type Point = { x: number; y: number };
const unit = (n: number) => Math.min(1, Math.max(0, n));

/** Reveal the local character under a canopy and ease back to solid as they step clear. */
export function winterTreeOpacity(player: Point, tree: Point, width: number, height: number) {
  const behind = tree.y - (player.y + TOWN_FEET_OFFSET);
  if (behind < -23 || behind > height) return 1;
  const reach = width * (0.51 - (0.32 * behind) / height) + 18;
  return 1 - 0.68 * unit((reach - Math.abs(player.x - tree.x)) / 24) * unit((height - behind) / 32) * unit(1 + behind / 23);
}

// The same centre and rounded banks used for the snow on the village ground, in scene coordinates.
const cx = TOWN_CENTER.x - scene.fountain[0] - 110;
const cy = TOWN_CENTER.y - scene.fountain[1] - 40;
const radiusX = 1180,
  radiusY = 816;
const [sx, sy, sw, sh] = winter.frames.Flake;
const flakeLimit = 144;

/** The existing Town particle pass skips reduced effects. Flakes share its sheet and never allocate a separate surface. */
export function drawTownSnow(
  ctx: CanvasRenderingContext2D,
  sheet: CanvasImageSource,
  camera: Camera,
  view: { width: number; height: number },
  time: number,
) {
  const width = view.width / camera.zoom,
    height = view.height / camera.zoom;
  const left = cx - radiusX - camera.x,
    top = cy - radiusY - camera.y;
  if (left > width || top > height || left + radiusX * 2 < 0 || top + radiusY * 2 < 0) return;
  const alpha = ctx.globalAlpha;
  // Low-discrepancy starting points keep a zoomed-out view evenly covered even at the draw limit.
  let visible = 0;
  for (let i = 0; i < 700 && visible < flakeLimit; i++) {
    const layer = i % 3;
    const y = ((i * 579.23 + time * (32 + layer * 13)) % (2 * radiusY)) + top;
    if (y < -6 || y > height + 6) continue;
    const base = ((i * 901.47 + time * (6 + layer * 2)) % (2 * radiusX)) + left;
    if (base < -23 || base > width + 23) continue;
    const x = base + 16 * Math.sin(time * 0.7 + i * 1.91);
    const edge = ((x - left) / radiusX - 1) ** 4 + ((y - top) / radiusY - 1) ** 4;
    if (edge >= 1) continue;
    const size = 3 + layer * 1.7;
    ctx.globalAlpha = alpha * (0.42 + 0.12 * layer) * unit((1 - edge) * 2.5);
    ctx.drawImage(sheet, sx, sy, sw, sh, x - size / 2, y - size / 2, size, size);
    visible++;
  }
  ctx.globalAlpha = alpha;
}
