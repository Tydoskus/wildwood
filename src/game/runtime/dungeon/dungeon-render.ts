import { DUNGEON_DEEPER, DUNGEON_FEET, DUNGEON_ROOT_GATE } from "../../../../shared/dungeon";
import { attackLanes } from "../../../../shared/dungeon-simulation";
import { drawRootSpike } from "../king-roots-effect";
import { MARK_FADE, type DungeonMark, type DungeonRuntime } from "./dungeon-runtime";

const GATE_WIDTH = 300;
const FILL = "rgba(224,88,87,.16)", FILL_GROWING = "rgba(224,88,87,.30)", EDGE = "#e05857", LANDED = "#ffbe75";

/** The cave floor's moving parts, under everyone's feet: the roots across its tunnels, then each attack's mark. */
export function drawDungeonFloor(ctx: CanvasRenderingContext2D, camera: { x: number; y: number }, scene: ReturnType<DungeonRuntime["scene"]>, rootGate?: HTMLImageElement) {
  if (!scene) return;
  ctx.save();
  ctx.translate(-camera.x, DUNGEON_FEET - camera.y);
  if (rootGate?.complete && rootGate.naturalWidth > 0) {
    const height = GATE_WIDTH * rootGate.naturalHeight / rootGate.naturalWidth;
    ctx.drawImage(rootGate, DUNGEON_DEEPER.x - GATE_WIDTH / 2, DUNGEON_DEEPER.y - height + 12, GATE_WIDTH, height);
    if (scene.gateFallen < 1) {
      const shrunk = 1 - scene.gateFallen * .55;
      ctx.globalAlpha = 1 - scene.gateFallen;
      ctx.drawImage(rootGate, DUNGEON_ROOT_GATE.x - GATE_WIDTH / 2, DUNGEON_ROOT_GATE.y + 34 - height * shrunk, GATE_WIDTH, height * shrunk);
      ctx.globalAlpha = 1;
    }
  }
  for (const mark of scene.marks) drawMark(ctx, mark);
  ctx.restore();
}

function drawMark(ctx: CanvasRenderingContext2D, mark: DungeonMark) {
  const { attack } = mark, along = Math.min(1, mark.time / attack.windup);
  const fade = mark.landed ? Math.max(0, 1 - (mark.time - attack.windup) / MARK_FADE) : 1;
  ctx.globalAlpha = fade;
  ctx.lineWidth = 3;
  ctx.strokeStyle = mark.landed ? LANDED : EDGE;
  if (attack.shape === "circle") {
    const at = attack.own ? mark.foe : mark.aim;
    const circle = (r: number, fill: string) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(at.x, at.y, r, 0, Math.PI * 2); ctx.fill(); };
    circle(attack.size, mark.landed ? "rgba(255,190,117,.5)" : FILL);
    ctx.stroke();
    if (!mark.landed) circle(attack.size * along, FILL_GROWING);
    else if (mark.kind === "chase") drawClump(ctx, at, attack.size, fade);
  } else for (const lane of attackLanes(mark.kind, mark.foe, mark.aim, mark.enraged, mark.rank)) {
    const length = Math.hypot(lane.x2 - lane.x1, lane.y2 - lane.y1);
    ctx.save();
    ctx.translate(lane.x1, lane.y1);
    ctx.rotate(Math.atan2(lane.y2 - lane.y1, lane.x2 - lane.x1));
    ctx.fillStyle = mark.landed ? "rgba(255,190,117,.42)" : FILL;
    ctx.beginPath(); ctx.roundRect(0, -attack.size, length, attack.size * 2, attack.size); ctx.fill(); ctx.stroke();
    if (!mark.landed) { ctx.fillStyle = FILL_GROWING; ctx.beginPath(); ctx.roundRect(0, -attack.size, Math.max(attack.size, length * along), attack.size * 2, attack.size); ctx.fill(); }
    ctx.restore();
    if (mark.kind !== "lunge" && mark.landed) drawSpikes(ctx, lane, length, fade);
  }
  ctx.globalAlpha = 1;
}

/** Roots coming up under someone the boss is chasing. */
function drawClump(ctx: CanvasRenderingContext2D, at: { x: number; y: number }, size: number, up: number) {
  ctx.fillStyle = "#a9713f"; ctx.strokeStyle = "#161616"; ctx.lineWidth = 4;
  for (const [across, down] of [[-.45, -.2], [.45, -.2], [0, 0], [-.5, .3], [.5, .3]]) drawRootSpike(ctx, at.x + across * size, at.y + down * size + 8, across * 14, 52 * Math.sqrt(up));
}

/** The boss's roots bursting out along a lane. */
function drawSpikes(ctx: CanvasRenderingContext2D, lane: { x1: number; y1: number; x2: number; y2: number }, length: number, up: number) {
  ctx.fillStyle = "#a9713f";
  ctx.strokeStyle = "#161616";
  ctx.lineWidth = 4;
  for (let at = 90; at < length; at += 56) {
    const x = lane.x1 + (lane.x2 - lane.x1) * at / length, y = lane.y1 + (lane.y2 - lane.y1) * at / length, side = at % 112 ? 9 : -9, tall = 46 * Math.sqrt(up);
    ctx.beginPath(); ctx.moveTo(x + side - 12, y + 8); ctx.lineTo(x + side * 1.8, y + 8 - tall); ctx.lineTo(x + side + 12, y + 8); ctx.closePath(); ctx.stroke(); ctx.fill();
  }
}
