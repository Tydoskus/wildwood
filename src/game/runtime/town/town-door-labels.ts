import { TOWN_OX_POSITION, TOWN_QUEST_BOARD_POSITION, TOWN_RESEARCH_POSITION } from "../../../../shared/town";
import { SCHOOL_DETAILS, WEAPON_SCHOOLS } from "../../../../shared/weapon-mastery";
import { TOWN_VILLAGE_DECOR } from "../../town-village";
import type { Camera } from "../render/camera";
import { drawScreenSpaceAt } from "../render/render-space";
import { soulPropExtent } from "../soul/soul-prop-renderer";

const names = new Map<number, string>([
  [TOWN_RESEARCH_POSITION.door, "Research"],
  [TOWN_QUEST_BOARD_POSITION.door, "Quests"],
  [TOWN_OX_POSITION.door, "Ox · Cosmetics"],
  ...WEAPON_SCHOOLS.map(school => [SCHOOL_DETAILS[school].door, SCHOOL_DETAILS[school].building] as const),
]);

// Use the top of the actual doorway, independent of its building's depth and the open/closed frame.
export const TOWN_DOOR_LABELS = TOWN_VILLAGE_DECOR.flatMap(item => {
  if (item.type !== "soulProp" || item.door == null) return [];
  const name = names.get(item.door);
  return name ? [{ name, door: item.door, x: item.x, y: item.y - soulPropExtent(item).up - 14 }] : [];
});

export function drawTownDoorLabels({ camera, ctx, viewport, outlinedText }: {
  camera: Camera;
  ctx: CanvasRenderingContext2D;
  viewport: () => { width: number; height: number };
  outlinedText: (text: string, x: number, y: number, color: string, stroke: number) => void;
}) {
  const { width, height } = viewport();
  for (const label of TOWN_DOOR_LABELS) {
    const x = label.x - camera.x, y = label.y - camera.y;
    if (x < -140 || x > width / camera.zoom + 140 || y < -10 || y > height / camera.zoom + 50) continue;
    drawScreenSpaceAt(ctx, camera.zoom, x, y, () => {
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.font = '900 15px "Wildstat Chat", "Arial Rounded MT Bold", Arial, sans-serif';
      outlinedText(label.name, 0, 0, "#fff", 4);
    });
  }
}
