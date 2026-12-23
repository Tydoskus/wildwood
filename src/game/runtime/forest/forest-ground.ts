import { FOREST_SIZE, TRAIL_HALF_WIDTH, type Rect } from "../../../../shared/world-chunks";
import { forestDecorIn, forestPlan, traceTrail } from "../../endless-forest";
import { DARK_GRASS, EARTH, EARTH_RIM } from "../town/hills-ground";
import { createSoulGroundPropPainter, soulGroundPropsIn } from "../town/town-ground-tiles";

/** Grass worn dark under the trees, each tree's patch running into its neighbours'. */
const SHADE_REACH = 92;
/** How far any prop or its shadow reaches from its foot. */
const PROP_REACH = 420;
const RIM = 6;

/** The endless forest's ground, a static tile at a time: shade under the trees, clearings, trails, and all that lies flat. */
export function createForestGroundPainter(atlas: () => HTMLImageElement | undefined) {
  const paintProps = createSoulGroundPropPainter({ villageProps: () => undefined, atlas });
  const ready = () => Boolean(atlas()?.complete);
  return {
    world: { w: FOREST_SIZE, h: FOREST_SIZE },
    ready,
    paint(context: CanvasRenderingContext2D, tileX: number, tileY: number, size: number) {
      if (!ready()) return false;
      const rect: Rect = { left: tileX * size, top: tileY * size, right: (tileX + 1) * size, bottom: (tileY + 1) * size };
      const { trees, trails } = forestPlan(rect, SHADE_REACH);
      const x = (value: number) => value - rect.left, y = (value: number) => value - rect.top;
      context.fillStyle = DARK_GRASS;
      context.beginPath();
      for (const tree of trees) {
        const reach = SHADE_REACH * (tree.kind === "smallTree" || tree.kind === "stump" ? .6 : tree.s);
        context.moveTo(x(tree.x) + reach, y(tree.y));
        context.ellipse(x(tree.x), y(tree.y), reach, reach * .72, 0, 0, Math.PI * 2);
      }
      context.fill();
      context.lineCap = context.lineJoin = "round";
      // Every rim before any earth, so trails that meet read as one.
      for (const [color, half] of [[EARTH_RIM, TRAIL_HALF_WIDTH + RIM], [EARTH, TRAIL_HALF_WIDTH]] as const) {
        context.strokeStyle = color;
        context.lineWidth = half * 2;
        context.beginPath();
        for (const trail of trails) traceTrail(context, trail, rect.left, rect.top, 1);
        context.stroke();
      }
      const { flat, shadows } = soulGroundPropsIn(forestDecorIn(rect, PROP_REACH), rect);
      context.imageSmoothingEnabled = false;
      paintProps(context, flat, shadows, rect.left, rect.top, size);
      return true;
    },
  };
}
