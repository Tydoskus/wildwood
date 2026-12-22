// Draws the whole Town small for scripts/art/bake-town-map.mjs to save: everything inside its walls, ground and
// standing props, by the game's own painters, left on the page as two PNGs: the minimap's and the World Map's.
import { townChunkOf } from "../../shared/town";
import { mapVisualTheme } from "../../src/game/map-design";
import { TOWN_EXCHANGE_DECOR } from "../../src/game/town-exchange";
import { TOWN_VILLAGE_DECOR } from "../../src/game/town-village";
import { townChunkDecor } from "../../src/game/town-world";
import type { WorldDecor } from "../../src/game/world";
import { soulFrame } from "../../src/game/runtime/soul/soul-prop-renderer";
import { createTownGroundTilePainter } from "../../src/game/runtime/town/town-ground-tiles";
import { TOWN_MAP_AREA, TOWN_MAP_LARGE_UNITS, TOWN_MAP_UNITS } from "../../src/game/runtime/town/town-map";
import { mapArtReady, sharedAssets } from "./game-world";

declare global {
  interface Window { __townMapBake?: string[] }
}

/** The world units painted at once, at full size, and how far a prop can reach into a tile from outside it. */
const TILE = 1_024, REACH = 800;

type Standing = Extract<WorldDecor, { type: "soulProp" | "oreRock" | "woodTree" }>;
const isStanding = (item: WorldDecor): item is Standing => item.type === "oreRock" || item.type === "woodTree"
  || (item.type === "soulProp" && Boolean(item.frame) && !item.signpost && !item.ground && !item.shadow);

export async function townMapBake() {
  await mapArtReady("town");
  const { assets } = sharedAssets();
  const paintGround = createTownGroundTilePainter({ ground: () => assets.townVillageGround, interiors: () => assets.soulInteriors,
    villageProps: () => assets.townVillageProps, atlas: () => assets.soulAtlas, road: () => assets.forestRoad });
  const pictures = [TOWN_MAP_UNITS, TOWN_MAP_LARGE_UNITS].map(units => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(TOWN_MAP_AREA.w / units);
    canvas.height = Math.round(TOWN_MAP_AREA.h / units);
    const out = canvas.getContext("2d")!;
    out.imageSmoothingQuality = "high";
    return { canvas, out, units };
  });
  const tile = document.createElement("canvas");
  tile.width = tile.height = TILE;
  const context = tile.getContext("2d")!;
  const { x: left, y: top, w, h } = TOWN_MAP_AREA;
  for (let ty = Math.floor(top / TILE); ty * TILE < top + h; ty++) for (let tx = Math.floor(left / TILE); tx * TILE < left + w; tx++) {
    const ox = tx * TILE, oy = ty * TILE;
    context.fillStyle = mapVisualTheme("town").ground;
    context.fillRect(0, 0, TILE, TILE);
    if (!paintGround.paint(context, tx, ty, TILE)) throw new Error("The Town's art is not ready");
    const decor: WorldDecor[] = [...TOWN_VILLAGE_DECOR, ...TOWN_EXCHANGE_DECOR];
    for (let cy = townChunkOf(oy - REACH); cy <= townChunkOf(oy + TILE + REACH); cy++) {
      for (let cx = townChunkOf(ox - REACH); cx <= townChunkOf(ox + TILE + REACH); cx++) decor.push(...townChunkDecor(cx, cy));
    }
    const standing = decor.filter(isStanding)
      .filter(item => item.x > ox - REACH && item.x < ox + TILE + REACH && item.y > oy - REACH && item.y < oy + TILE + REACH)
      .sort((a, b) => a.y - b.y);
    for (const item of standing) {
      const sheet = item.type === "soulProp" ? item.sheet : undefined, frame = soulFrame(item.frame, sheet);
      if (!frame) continue;
      const image = sheet === "village" ? assets.townVillageProps : sheet === "market" ? assets.townMarketSprites : assets.soulAtlas;
      context.save();
      context.translate(item.x - ox, item.y + (item.type === "soulProp" ? item.dy ?? 0 : 0) - oy);
      if (item.flip) context.scale(-1, 1);
      context.drawImage(image, frame.x, frame.y, frame.w, frame.h, -frame.ax * item.s, -frame.ay * item.s, frame.w * item.s, frame.h * item.s);
      context.restore();
    }
    for (const { out, units } of pictures) out.drawImage(tile, (ox - left) / units, (oy - top) / units, TILE / units, TILE / units);
  }
  window.__townMapBake = pictures.map(({ canvas }) => canvas.toDataURL("image/png"));
  document.body.append(pictures[0].canvas);
}
