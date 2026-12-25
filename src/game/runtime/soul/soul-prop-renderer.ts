import { marketFrame } from "../town/market-sheet";
import { decodedImage } from "../render/decoded-image";
import { markCanvasChanged } from "../render/frozen-canvas";
import { townInteriorArea as soulInteriorArea, TOWN_INTERIOR_MARGIN as SOUL_INTERIOR_MARGIN } from "../../../../shared/town";
import { SOUL_ATLAS, SOUL_DOORS_OPEN, SOUL_INTERIOR_ROOMS, TOWN_VILLAGE_GROUND, TOWN_VILLAGE_SCENE } from "../../town-village";
import { guildHallDoorState, guildHallFrame } from "../../guild-hall";
import type { WorldDecor } from "../../world";
import type { Camera } from "../render/camera";
import { snapWorldRenderCoordinate } from "../render/render-space";
import { isGpuSpriteRecording, withWindSway } from "../render/gpu-fx-hint";
import { createShrunkImages, deviceScale } from "../render/shrunk-image";
import { createTownSignpostSprites, drawTownSignpost, TOWN_SIGNPOST_EXTENT, TOWN_SIGNPOST_EXTENT_MIRRORED } from "../town/town-signpost";
import { winterTreeOpacity } from "../town/town-snow";

export type SoulPropDecor = Extract<WorldDecor, { type: "soulProp" }>;
export const SOUL_ATLAS_SOURCE = "assets/wildstat/soul-dimension/soul-atlas.webp";
export { SOUL_INTERIORS_SOURCE, TOWN_VILLAGE_GROUND_SOURCE, TOWN_VILLAGE_PROPS_SOURCE } from "../../town-village";

type Frame = { x: number; y: number; w: number; h: number; ax: number; ay: number };
const villageFrames = new Map<string, Frame>(Object.entries(TOWN_VILLAGE_SCENE.frames)
  .map(([id, [x, y, w, h, ax, ay]]) => [id, { x, y, w, h, ax, ay }]));

/** A prop's frame (the village's sheet, a guild hall's, or the wilds' atlas), or null for one none has. */
export function soulFrame(name: string, sheet?: "village" | "hall" | "market"): Frame | null {
  if (sheet === "village") return villageFrames.get(name) ?? null;
  if (sheet === "market") return marketFrame(name);
  if (sheet === "hall") return guildHallFrame(name);
  return (SOUL_ATLAS.frames as Record<string, Frame | undefined>)[name] ?? null;
}

/** The sprite a looping clip shows at this time. */
export function animationFrame(anim: NonNullable<SoulPropDecor["anim"]>, seconds: number) {
  const t = anim.length > 0 ? ((seconds % anim.length) + anim.length) % anim.length : 0;
  let index = 0;
  for (let i = 0; i < anim.times.length; i++) if (anim.times[i] <= t) index = i;
  return anim.frames[index] ?? anim.frames[0];
}

/** How far above and to each side of its depth point a prop reaches, for culling. */
export function soulPropExtent(item: SoulPropDecor) {
  if (item.signpost) return item.flip ? TOWN_SIGNPOST_EXTENT_MIRRORED : TOWN_SIGNPOST_EXTENT;
  if (item.crest) { const half = item.crest / 2, dy = item.dy ?? 0; return { left: half, right: half, up: Math.max(0, half - dy), down: Math.max(0, half + dy) }; }
  const frame = soulFrame(item.frame, item.sheet);
  if (!frame) return { left: 0, right: 0, up: 0, down: 0 };
  const s = item.spin ? 1.5 * item.s : item.s, dy = item.dy ?? 0;
  return { left: frame.ax * s, right: (frame.w - frame.ax) * s, up: Math.max(0, frame.ay * s - dy), down: Math.max(0, (frame.h - frame.ay) * s + dy) };
}

/** Draws the village's and the wilds' props, each at its own point. */
export function createSoulPropRenderer(options: {
  ctx: CanvasRenderingContext2D;
  camera: Camera;
  atlas: () => HTMLImageElement | undefined;
  villageProps: () => HTMLImageElement | undefined;
  player?: { x: number; y: number };
  /** A guild hall's props. */
  hallProps?: () => HTMLImageElement | undefined;
  /** The Trade Chrysanthemum's sheet (market-sheet.ts). */
  marketProps?: () => HTMLImageElement | undefined;
  /** Draws the guild's badge, `size` square, centred at a point (screen units). */
  drawCrest?: (ctx: CanvasRenderingContext2D, x: number, y: number, size: number) => void;
  devicePixelRatio: () => number;
  /** Seconds, for the pack's animations. */
  time: () => number;
  /** True when the 2D canvas draws this frame's world itself (no WebGL sprites): frames drawn larger are cut at size too. */
  drawsOnCanvas?: () => boolean;
}) {
  // Live draws copy each frame cut at its size on screen (shrunk-image.ts); baking into tiles (a target) draws from the sheet.
  const shrunkImages = createShrunkImages();
  function sheetFrame(ctx: CanvasRenderingContext2D, image: HTMLImageElement | ImageBitmap, frame: Frame, item: SoulPropDecor) {
    // One new tree used to upload the entire 2048 x 908 nature sheet in
    // the middle of a fight. Cache only the frames seen, at native size.
    if (!item.sheet && isGpuSpriteRecording()) return shrunkImages(image, frame.w, frame.h, false, frame, "crop");
    const scale = deviceScale(ctx) * item.s;
    return shrunkImages(image, frame.w * scale, frame.h * scale, ctx.imageSmoothingEnabled, frame,
      options.drawsOnCanvas?.() ? "grow" : "shrink");
  }
  const drawSignpostSprite = createTownSignpostSprites();
  return function drawSoulProp(item: SoulPropDecor, target?: CanvasRenderingContext2D) {
    if (item.crest) {
      const { camera } = options;
      options.drawCrest?.(target ?? options.ctx, snapWorldRenderCoordinate(item.x - camera.x, camera.zoom, options.devicePixelRatio()),
        snapWorldRenderCoordinate(item.y + (item.dy ?? 0) - camera.y, camera.zoom, options.devicePixelRatio()), item.crest);
      return;
    }
    if (item.signpost) {
      const { camera } = options;
      // Live draws copy a sprite of the sign; baking into tiles draws it.
      (target ? drawTownSignpost : drawSignpostSprite)(target ?? options.ctx, snapWorldRenderCoordinate(item.x - camera.x, camera.zoom, options.devicePixelRatio()),
        snapWorldRenderCoordinate(item.y - camera.y, camera.zoom, options.devicePixelRatio()), item.signpost, item.flip);
      return;
    }
    const image = item.sheet === "village" ? options.villageProps() : item.sheet === "hall" ? options.hallProps?.()
      : item.sheet === "market" ? options.marketProps?.() : options.atlas();
    const open = item.sheet === "hall" ? guildHallDoorState.open : SOUL_DOORS_OPEN.has(item.door ?? -1);
    const name = item.anim ? String(animationFrame(item.anim, options.time())) : item.openFrame && open ? item.openFrame : item.frame;
    const frame = soulFrame(name, item.sheet);
    if (!image?.complete || image.naturalWidth <= 0 || !frame) return;
    const { camera } = options;
    const ctx = target ?? options.ctx;
    const x = snapWorldRenderCoordinate(item.x - camera.x, camera.zoom, options.devicePixelRatio());
    const y = snapWorldRenderCoordinate(item.y + (item.dy ?? 0) - camera.y, camera.zoom, options.devicePixelRatio());
    const w = frame.w * item.s, h = frame.h * item.s;
    const sheet = decodedImage(image);
    const cut = target ? null : sheetFrame(ctx, sheet, frame, item);
    if (item.spin) {
      // Unity turns counter-clockwise for a positive angle; the canvas, with y down, the other way.
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-item.spin * options.time() * Math.PI / 180);
      if (cut) ctx.drawImage(cut, -frame.ax * item.s, -frame.ay * item.s, w, h);
      else ctx.drawImage(sheet, frame.x, frame.y, frame.w, frame.h, -frame.ax * item.s, -frame.ay * item.s, w, h);
      ctx.restore();
      return;
    }
    const foliageSway = !target && !item.spin && /^(?:Tree_|Pine_|Bush_)/i.test(name) && !/Stump/i.test(name)
      ? (/^Bush_/i.test(name) ? 1.1 : 2.3) * item.s
      : 0;
    const drawImage = () => {
      if (item.flip) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(-1, 1);
        if (cut) ctx.drawImage(cut, -frame.ax * item.s, -frame.ay * item.s, w, h);
        else ctx.drawImage(sheet, frame.x, frame.y, frame.w, frame.h, -frame.ax * item.s, -frame.ay * item.s, w, h);
        ctx.restore();
        return;
      }
      if (cut) ctx.drawImage(cut, x - frame.ax * item.s, y - frame.ay * item.s, w, h);
      else ctx.drawImage(sheet, frame.x, frame.y, frame.w, frame.h, x - frame.ax * item.s, y - frame.ay * item.s, w, h);
    };
    if (!target && options.player && (name === "YuleTree" || name.startsWith("Fir-"))) {
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * winterTreeOpacity(options.player, item, w, h);
      drawImage();
      ctx.globalAlpha = alpha;
    } else if (foliageSway > 0) withWindSway(item.x, item.y, foliageSway, drawImage);
    else drawImage();
  };
}

/**
 * The village's ground (its field, roads, cobbles, river and bridges), one
 * baked image drawn over the ground colour and under everything standing on
 * it. Only the part in view is drawn.
 */
/** How dark the pack's shadows are: its shadow material draws them at about a fifth. */
export const SOUL_SHADOW_STRENGTH = .22;

export function createSoulGroundRenderer(options: {
  ctx: CanvasRenderingContext2D;
  camera: Camera;
  ground: () => HTMLImageElement | undefined;
  /** Where the ground image lies in the world: the Town village's unless given (a guild hall's courtyard). */
  area?: { x: number; y: number; w: number; h: number };
  /** The rooms behind the village's doors: dark all round, each room's floor and walls under its furniture. */
  interiors: () => HTMLImageElement | undefined;
  /** Draws the rooms instead of the village's (a guild hall's great hall), given the view's right and bottom edges. */
  drawRooms?: (viewRight: number, viewBottom: number) => void;
  /** Draws under the ground image (a guild hall's wood beyond its courtyard, or the dark round its rooms). */
  drawUnder?: (viewRight: number, viewBottom: number) => void;
  /** The world's decor: its flat props are drawn here, over the ground, in depth order among themselves. */
  decor: readonly WorldDecor[];
  drawProp: (prop: SoulPropDecor, target?: CanvasRenderingContext2D) => void;
  /** The river's moving light, over the ground and under everything on it. */
  drawWater?: () => void;
  viewport: () => { width: number; height: number };
  devicePixelRatio: () => number;
  active: () => boolean;
  /**
   * The ground, rooms, flat props and shadows are baked into the static world's tiles (town-ground-tiles.ts):
   * only the moving water is drawn here, over them.
   */
  baked?: boolean;
}) {
  let flat: SoulPropDecor[] = [], shadows: SoulPropDecor[] = [], dirty = true;
  const visible: SoulPropDecor[] = [];
  let layer: HTMLCanvasElement | null = null;
  /** The decor's flat props and shadows, gathered once each time the decor changes, not every frame. */
  function gather() {
    flat = []; shadows = [];
    for (const item of options.decor) {
      if (item.type !== "soulProp") continue;
      if (item.shadow) shadows.push(item); else if (item.ground) flat.push(item);
    }
    // Stable: ties keep the village's own order.
    flat.sort((a, b) => a.y - b.y);
    dirty = false;
  }
  function inView(item: SoulPropDecor, viewRight: number, viewBottom: number) {
    const extent = soulPropExtent(item);
    const { camera } = options;
    return !(item.x + extent.right < camera.x || item.x - extent.left > viewRight || item.y + extent.down < camera.y || item.y - extent.up > viewBottom);
  }
  /**
   * Every shadow in view drawn solid into one layer, then laid over the ground
   * at the pack's shadow strength once: two shadows that overlap read as one.
   */
  function drawShadows(viewRight: number, viewBottom: number) {
    visible.length = 0;
    for (const item of shadows) if (inView(item, viewRight, viewBottom)) visible.push(item);
    if (!visible.length) return;
    const { ctx } = options;
    const canvas = ctx.canvas as HTMLCanvasElement;
    layer ??= document.createElement("canvas");
    if (layer.width !== canvas.width || layer.height !== canvas.height) { layer.width = canvas.width; layer.height = canvas.height; }
    const shadowContext = layer.getContext("2d");
    if (!shadowContext) return;
    shadowContext.setTransform(1, 0, 0, 1, 0, 0);
    shadowContext.clearRect(0, 0, layer.width, layer.height);
    shadowContext.setTransform(ctx.getTransform());
    shadowContext.imageSmoothingEnabled = ctx.imageSmoothingEnabled;
    for (const item of visible) options.drawProp(item, shadowContext);
    markCanvasChanged(layer);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = SOUL_SHADOW_STRENGTH;
    ctx.drawImage(layer, 0, 0);
    ctx.restore();
  }
  const dark = soulInteriorArea(SOUL_INTERIOR_MARGIN);
  function drawInteriors(viewRight: number, viewBottom: number) {
    const { ctx, camera } = options;
    const left = Math.max(dark.left, camera.x), top = Math.max(dark.top, camera.y);
    const right = Math.min(dark.right, viewRight), bottom = Math.min(dark.bottom, viewBottom);
    if (left >= right || top >= bottom) return;
    ctx.fillStyle = "#000";
    ctx.fillRect(left - camera.x, top - camera.y, right - left, bottom - top);
    const image = options.interiors();
    if (!image?.complete || image.naturalWidth <= 0) return;
    const snap = (value: number) => snapWorldRenderCoordinate(value, camera.zoom, options.devicePixelRatio());
    for (const room of SOUL_INTERIOR_ROOMS) {
      if (room.x > viewRight || room.y > viewBottom || room.x + room.w < camera.x || room.y + room.h < camera.y) continue;
      ctx.drawImage(decodedImage(image), room.sx, room.sy, room.w, room.h, snap(room.x - camera.x), snap(room.y - camera.y), room.w, room.h);
    }
  }
  return {
    invalidate() { dirty = true; },
    draw() {
      if (!options.active()) return;
      if (options.baked) { options.drawWater?.(); return; }
      if (dirty) gather();
      const { ctx, camera } = options;
      const view = options.viewport();
      const viewRight = camera.x + view.width / camera.zoom, viewBottom = camera.y + view.height / camera.zoom;
      options.drawUnder?.(viewRight, viewBottom);
      const image = options.ground();
      const area = options.area ?? TOWN_VILLAGE_GROUND;
      const left = Math.max(area.x, camera.x), top = Math.max(area.y, camera.y);
      const right = Math.min(area.x + area.w, viewRight), bottom = Math.min(area.y + area.h, viewBottom);
      if (image?.complete && image.naturalWidth > 0 && left < right && top < bottom) {
        const scaleX = image.naturalWidth / area.w, scaleY = image.naturalHeight / area.h;
        const snap = (value: number) => snapWorldRenderCoordinate(value, camera.zoom, options.devicePixelRatio());
        ctx.drawImage(decodedImage(image), (left - area.x) * scaleX, (top - area.y) * scaleY, (right - left) * scaleX, (bottom - top) * scaleY,
          snap(left - camera.x), snap(top - camera.y), right - left, bottom - top);
      }
      options.drawWater?.();
      (options.drawRooms ?? drawInteriors)(viewRight, viewBottom);
      for (const item of flat) if (inView(item, viewRight, viewBottom)) options.drawProp(item);
      drawShadows(viewRight, viewBottom);
    },
  };
}
