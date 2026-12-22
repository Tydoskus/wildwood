import { CAVE_SPACES, DUNGEON_FEET, DUNGEON_WORLD, caveDistance, type CaveSpace } from "../../../../shared/dungeon";
import { mapRandom } from "../../../../shared/procedural-map-core";

/** How far the painted floor runs past the ground a player can stand on, so feet never touch the wall's foot. */
const FLOOR_EDGE = 34;
/** The wall's height, seen above the floor's north edges. */
const WALL = 62;
const INK = "#120d0b", ROCK = "#1d1613", ROCK_LIT = "#2c221d", FACE = "#4d3c33", FACE_LIT = "#5f4b3f", FLOOR = "#7b6150";

type Detail = { kind: "patch" | "pebble" | "crack" | "moss" | "mushroom" | "root" | "face"; x: number; y: number; size: number; turn: number; tone: number };

/** Bulges along the edges, so the cave does not read as pipes. Only paint: the walls themselves are smooth. */
function bulges() {
  const random = mapRandom(0x7007), found: CaveSpace[] = [];
  for (const space of CAVE_SPACES) {
    const around = Math.round(space.r / 9);
    for (let i = 0; i < around; i++) {
      const at = random(), turn = random() * Math.PI * 2, r = 34 + random() * 46;
      const x = space.x1 + (space.x2 - space.x1) * at + Math.cos(turn) * (space.r + FLOOR_EDGE - r * .62);
      const y = space.y1 + (space.y2 - space.y1) * at + Math.sin(turn) * (space.r + FLOOR_EDGE - r * .62);
      found.push({ x1: x, y1: y, x2: x, y2: y, r });
    }
  }
  return found;
}

function details() {
  const random = mapRandom(0xca7e), found: Detail[] = [];
  const add = (count: number, kind: Detail["kind"], from: number, to: number, size: number, spread: number) => {
    for (let placed = 0, tries = 0; placed < count && tries < count * 40; tries++) {
      const x = random() * DUNGEON_WORLD.width, y = random() * DUNGEON_WORLD.height, edge = caveDistance(x, y);
      if (edge < from || edge > to) continue;
      found.push({ kind, x, y, size: size + random() * spread, turn: random() * Math.PI * 2, tone: random() });
      placed++;
    }
  };
  add(120, "patch", -900, -30, 40, 90);
  add(46, "moss", -90, -6, 22, 34);
  add(34, "root", -120, -8, 50, 70);
  add(60, "crack", -800, -20, 14, 22);
  add(210, "pebble", -900, 8, 3, 6);
  add(38, "mushroom", -34, 4, 7, 6);
  add(170, "face", 60, 260, 12, 40);
  return found;
}

/** Paints the cave's floor and walls, one ground tile at a time (world-tile-cache.ts). */
export function createDungeonGroundPainter() {
  let shapes: CaveSpace[] | null = null, marks: Detail[] | null = null;
  return (context: CanvasRenderingContext2D, left: number, top: number, size: number) => {
    shapes ??= [...CAVE_SPACES.map(space => ({ ...space, r: space.r + FLOOR_EDGE })), ...bulges()];
    marks ??= details();
    const near = shapes.filter(({ x1, y1, x2, y2, r }) => Math.max(x1, x2) + r + 160 > left && Math.min(x1, x2) - r - 160 < left + size
      && Math.max(y1, y2) + r + 160 > top && Math.min(y1, y2) - r - 160 < top + size);
    const here = marks.filter(mark => mark.x > left - 160 && mark.x < left + size + 160 && mark.y > top - 160 && mark.y < top + size + 160);
    context.save();
    // The rules place actors by their middles; the floor lies under their feet.
    context.translate(-left, DUNGEON_FEET - top);
    context.lineCap = "round";
    context.lineJoin = "round";
    /** Every space, grown by `grow` and moved by `lift`, in one colour. */
    const fill = (color: string, grow: number, lift = 0) => {
      context.strokeStyle = color;
      for (const { x1, y1, x2, y2, r } of near) {
        context.lineWidth = (r + grow) * 2;
        context.beginPath();
        context.moveTo(x1, y1 - lift);
        context.lineTo(x2 + .01, y2 - lift);
        context.stroke();
      }
    };
    context.fillStyle = ROCK;
    context.fillRect(left, top - DUNGEON_FEET, size, size);
    for (const mark of here) if (mark.kind === "face") {
      context.fillStyle = mark.tone < .5 ? ROCK_LIT : "#171110";
      blob(context, mark.x, mark.y, mark.size * 1.3, mark.size * .8, mark.turn);
    }
    // The rock's lip, the wall below it, then the floor.
    fill(ROCK_LIT, 26, WALL * .5);
    fill(INK, 8, WALL);
    fill(INK, 8);
    for (let lift = WALL; lift > 0; lift -= 12) fill(lift > WALL - 16 ? FACE_LIT : FACE, 0, lift);
    fill(INK, 0, 3);
    fill("#5f4a3d", 0);
    fill(FLOOR, -9, -3);
    for (const mark of here) paintDetail(context, mark);
    context.restore();
  };
}

function blob(context: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, turn: number) {
  context.beginPath();
  context.ellipse(x, y, rx, ry, Math.sin(turn) * .5, 0, Math.PI * 2);
  context.fill();
}

function paintDetail(context: CanvasRenderingContext2D, { kind, x, y, size, turn, tone }: Detail) {
  if (kind === "patch") {
    context.fillStyle = tone < .55 ? "rgba(58,40,31,.16)" : "rgba(190,156,130,.10)";
    blob(context, x, y, size, size * .55, turn);
  } else if (kind === "moss") {
    context.fillStyle = "#3d7a48";
    for (let i = 0; i < 4; i++) blob(context, x + Math.cos(turn + i * 1.7) * size * .55, y + Math.sin(turn + i * 1.7) * size * .3, size * .5, size * .3, turn);
    context.fillStyle = "#56a45f";
    blob(context, x - size * .15, y - size * .1, size * .42, size * .22, turn);
  } else if (kind === "pebble") {
    context.fillStyle = INK;
    blob(context, x, y, size + 2.5, size * .75 + 2.5, 0);
    context.fillStyle = tone < .5 ? "#8f7a6c" : "#6b564a";
    blob(context, x, y, size, size * .75, 0);
  } else if (kind === "crack") {
    context.strokeStyle = "rgba(38,25,19,.5)";
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + Math.cos(turn) * size * .6, y + Math.sin(turn) * size * .4);
    context.lineTo(x + Math.cos(turn + .7) * size * 1.3, y + Math.sin(turn + .7) * size * .8);
    context.stroke();
  } else if (kind === "root") {
    const endX = x + Math.cos(turn) * size, endY = y + Math.sin(turn) * size * .6, bendX = (x + endX) / 2 + Math.sin(turn) * size * .3, bendY = (y + endY) / 2 - size * .16;
    for (const [color, width] of [[INK, 15], [tone < .5 ? "#7d4e2a" : "#96633a", 7.5]] as const) {
      context.strokeStyle = color;
      context.lineWidth = width;
      context.beginPath();
      context.moveTo(x, y);
      context.quadraticCurveTo(bendX, bendY, endX, endY);
      context.stroke();
    }
  } else if (kind === "mushroom") {
    context.fillStyle = "rgba(120,226,205,.13)";
    blob(context, x, y, size * 4.6, size * 3, 0);
    context.fillStyle = INK;
    context.fillRect(x - size * .42 - 2, y - size * .3, size * .84 + 4, size * 1.35 + 2);
    context.fillStyle = "#e8dcc2";
    context.fillRect(x - size * .42, y - size * .3, size * .84, size * 1.35);
    context.fillStyle = INK;
    blob(context, x, y - size * .4, size + 2.6, size * .72 + 2.6, 0);
    context.fillStyle = "#63d8c4";
    blob(context, x, y - size * .4, size, size * .72, 0);
    context.fillStyle = "#c8fff4";
    blob(context, x - size * .3, y - size * .6, size * .28, size * .2, 0);
  }
}
