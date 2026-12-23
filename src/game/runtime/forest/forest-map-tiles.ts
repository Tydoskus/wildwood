import { FOREST_SIZE, TRAIL_HALF_WIDTH, type Rect } from "../../../../shared/world-chunks";
import { FOREST_CHUNK, forestPlan, traceTrail } from "../../endless-forest";
import { mapVisualTheme } from "../../map-design";
import { FOREST_MAP_ID } from "../../client-maps";
import { DARK_GRASS, EARTH } from "../town/hills-ground";

const TILE_PIXELS = 256;
/** Each level's tiles cover twice as far as the last's; the first covers one chunk. */
const LEVELS = 4;
/** Pictures kept at least; a big window's own tiles are never pushed out by each other. */
const KEPT_TILES = 96;

const CANOPY: Readonly<Record<string, string>> = { pine: "#2f5a35", oldTree: "#38592b", birch: "#7fa052", smallTree: "#5f8c40", tree: "#467a38" };
const CANOPY_REACH: Readonly<Record<string, number>> = { oldTree: 96, smallTree: 44, pine: 54, birch: 60, tree: 70 };

function paintTile(rect: Rect, scale: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = TILE_PIXELS;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const x = (value: number) => (value - rect.left) * scale, y = (value: number) => (value - rect.top) * scale;
  context.fillStyle = mapVisualTheme(FOREST_MAP_ID).ground;
  context.fillRect(0, 0, TILE_PIXELS, TILE_PIXELS);
  const { trees, trails } = forestPlan(rect, 100);
  const blobs = (color: string, kinds: (kind: string) => boolean, grow: number, down: number) => {
    context.fillStyle = color;
    context.beginPath();
    for (const tree of trees) {
      if (!kinds(tree.kind) || !(tree.kind in CANOPY)) continue;
      const reach = CANOPY_REACH[tree.kind] * tree.s * grow * scale, cx = x(tree.x), cy = y(tree.y - 60) + down * scale;
      if (reach < 2) { context.rect(cx - reach, cy - reach, reach * 2, reach * 2); continue; }
      context.moveTo(cx + reach, cy);
      context.arc(cx, cy, reach, 0, Math.PI * 2);
    }
    context.fill();
  };
  blobs(DARK_GRASS, () => true, 1.25, 40);
  context.strokeStyle = EARTH;
  context.lineCap = context.lineJoin = "round";
  context.lineWidth = Math.max(1.6, TRAIL_HALF_WIDTH * 2 * scale);
  context.beginPath();
  for (const trail of trails) traceTrail(context, trail, rect.left, rect.top, scale);
  context.stroke();
  for (const [kind, color] of Object.entries(CANOPY)) blobs(color, own => own === kind, 1, 0);
  return canvas;
}

type Tile = { canvas: HTMLCanvasElement; used: number };

/** The endless forest's map, painted a tile at a time from its chunks as it is looked at, and kept while there is room. */
export function createForestMapTiles() {
  const tiles = new Map<string, Tile>();
  let frame = 0;
  const span = (level: number) => FOREST_CHUNK * 2 ** level;
  const keyOf = (level: number, column: number, row: number) => `${level}:${column}:${row}`;

  /**
   * Draws the map from (left, top) over `width` by `height` CSS pixels, at `scale` of them to a world unit and
   * `ratio` device pixels to each, painting new tiles for at most `budgetMs`, the middle's first. Whether all of it is painted.
   */
  function draw(context: CanvasRenderingContext2D, left: number, top: number, width: number, height: number, scale: number, ratio: number, budgetMs: number) {
    frame++;
    const sharp = Math.log2(TILE_PIXELS / FOREST_CHUNK / (scale * ratio)), level = Math.max(0, Math.min(LEVELS - 1, Math.round(sharp)));
    const size = span(level), last = Math.ceil(FOREST_SIZE / size) - 1, wanted: { column: number; row: number; away: number }[] = [];
    const endColumn = Math.min(last, Math.floor((left + width / scale) / size)), endRow = Math.min(last, Math.floor((top + height / scale) / size));
    const middleX = (left + width / scale / 2) / size - .5, middleY = (top + height / scale / 2) / size - .5;
    for (let row = Math.max(0, Math.floor(top / size)); row <= endRow; row++) for (let column = Math.max(0, Math.floor(left / size)); column <= endColumn; column++) {
      wanted.push({ column, row, away: (column - middleX) ** 2 + (row - middleY) ** 2 });
    }
    wanted.sort((a, b) => a.away - b.away);
    // Whole device pixels, so neighbouring tiles meet without a line between them.
    const snap = (value: number) => Math.round(value * ratio) / ratio;
    const started = performance.now();
    let whole = true;
    context.imageSmoothingEnabled = true;
    for (const { column, row } of wanted) {
      const x = snap((column * size - left) * scale), y = snap((row * size - top) * scale);
      const w = snap(((column + 1) * size - left) * scale) - x, h = snap(((row + 1) * size - top) * scale) - y;
      const key = keyOf(level, column, row);
      let tile = tiles.get(key);
      if (!tile && performance.now() - started < budgetMs) {
        const rect = { left: column * size, top: row * size, right: (column + 1) * size, bottom: (row + 1) * size };
        tiles.set(key, tile = { canvas: paintTile(rect, TILE_PIXELS / size), used: frame });
      }
      if (tile) {
        tile.used = frame;
        context.drawImage(tile.canvas, x, y, w, h);
        continue;
      }
      whole = false;
      drawStandIn(context, level, column, row, x, y, w, h);
    }
    trim(wanted.length);
    return whole;
  }

  /** What is already painted at another zoom, until the tile itself is: a wider tile's part, then any of its four quarters. */
  function drawStandIn(context: CanvasRenderingContext2D, level: number, column: number, row: number, x: number, y: number, w: number, h: number) {
    for (let up = 1; level + up < LEVELS; up++) {
      const parts = 2 ** up, wide = tiles.get(keyOf(level + up, Math.floor(column / parts), Math.floor(row / parts)));
      if (!wide) continue;
      wide.used = frame;
      const part = TILE_PIXELS / parts;
      context.drawImage(wide.canvas, column % parts * part, row % parts * part, part, part, x, y, w, h);
      return;
    }
    context.fillStyle = mapVisualTheme(FOREST_MAP_ID).ground;
    context.fillRect(x, y, w, h);
    for (let quarter = 0; quarter < 4; quarter++) {
      const right = quarter % 2, below = quarter >> 1, near = tiles.get(keyOf(level - 1, column * 2 + right, row * 2 + below));
      if (!near) continue;
      near.used = frame;
      context.drawImage(near.canvas, x + right * w / 2, y + below * h / 2, w / 2, h / 2);
    }
  }

  function trim(shown: number) {
    const most = Math.max(KEPT_TILES, shown * 2);
    if (tiles.size <= most) return;
    const oldest = [...tiles].filter(([, tile]) => tile.used !== frame).sort(([, a], [, b]) => a.used - b.used);
    for (const [key, tile] of oldest.slice(0, tiles.size - most)) {
      tile.canvas.width = tile.canvas.height = 0;
      tiles.delete(key);
    }
  }
  return { draw };
}
