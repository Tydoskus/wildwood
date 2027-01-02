import type { LoadedSpriteLayer } from "../../enemies";
import { freezeCanvas, freezeEntry, frozenImageUsable, type FrozenImage } from "./frozen-canvas";
import { createTintedImageCanvas } from "./image-tint";

export const ENEMY_SPRITE_Y_OFFSET = -3;
type EnemyLayerPlanPart =
  | { kind: "STATIC"; image: FrozenImage; x: number; y: number; width: number; height: number }
  | { kind: "AIMED"; layer: LoadedSpriteLayer };

// One composite for distant enemies and one using the original art for close-ups.
// A boss shares the same layer list. Continuous zoom never creates more variants.
const distant = new WeakMap<LoadedSpriteLayer[], EnemyLayerPlanPart[]>();
const close = new WeakMap<LoadedSpriteLayer[], EnemyLayerPlanPart[]>();
const enemyTintedLayerCache = new WeakMap<LoadedSpriteLayer, FrozenImage>();
const MAX_SIDE = 256;

function enemyLayerReady(layer: LoadedSpriteLayer) {
  return layer.image.complete && layer.image.naturalWidth > 0 && layer.image.naturalHeight > 0;
}

export function tintedEnemyLayerImage(layer: LoadedSpriteLayer): CanvasImageSource {
  if (!layer.tint || typeof document === "undefined") return layer.image;
  const cached = enemyTintedLayerCache.get(layer);
  if (cached && frozenImageUsable(cached)) return cached;
  const scale = Math.min(1, MAX_SIDE / Math.max(layer.image.naturalWidth, layer.image.naturalHeight));
  const canvas = createTintedImageCanvas(layer.image, layer.image.naturalWidth * scale, layer.image.naturalHeight * scale, layer.tint, true);
  if (!canvas || !frozenImageUsable(canvas)) return layer.image;
  enemyTintedLayerCache.set(layer, canvas);
  freezeEntry(enemyTintedLayerCache, layer, canvas);
  return canvas;
}

export function cachedEnemyLayerPlan(layers: LoadedSpriteLayer[], pixelsPerUnit: number) {
  if (!layers.length) return null;
  const detailed = pixelsPerUnit > 1;
  const cache = detailed ? close : distant;
  const cached = cache.get(layers);
  if (cached) {
    if (cached.every(part => part.kind === "AIMED" || frozenImageUsable(part.image))) return cached;
    cache.delete(layers);
  }
  if (typeof document === "undefined" || !layers.every(enemyLayerReady)) return null;

  const plan: EnemyLayerPlanPart[] = [];
  let staticLayers: LoadedSpriteLayer[] = [];
  const flushStaticLayers = () => {
    if (!staticLayers.length) return true;
    const left = Math.floor(Math.min(...staticLayers.map((layer) => layer.x)));
    const top = Math.floor(Math.min(...staticLayers.map((layer) => layer.y + ENEMY_SPRITE_Y_OFFSET)));
    const right = Math.ceil(Math.max(...staticLayers.map((layer) => layer.x + layer.w)));
    const bottom = Math.ceil(Math.max(...staticLayers.map((layer) => layer.y + ENEMY_SPRITE_Y_OFFSET + layer.h)));
    const width = Math.max(1, right - left), height = Math.max(1, bottom - top);
    // Choose the raster size independently from world size and weapon pivots.
    let density = 1;
    if (detailed) {
      for (const { image, w, h } of staticLayers) {
        density = Math.max(density, image.naturalWidth / w, image.naturalHeight / h);
      }
      density = Math.min(density, MAX_SIDE / Math.max(width, height));
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width * density);
    canvas.height = Math.ceil(height * density);
    const scaleX = canvas.width / width, scaleY = canvas.height / height;
    const context = canvas.getContext("2d");
    if (!context || context.isContextLost?.()) return false;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    for (const layer of staticLayers) {
      context.drawImage(
        tintedEnemyLayerImage(layer),
        (layer.x - left) * scaleX,
        (layer.y + ENEMY_SPRITE_Y_OFFSET - top) * scaleY,
        layer.w * scaleX,
        layer.h * scaleY,
      );
    }
    const part = { kind: "STATIC" as const, image: canvas as FrozenImage, x: left, y: top, width, height };
    plan.push(part);
    freezeCanvas(canvas, bitmap => { part.image = bitmap; return true; });
    staticLayers = [];
    return true;
  };

  for (const layer of layers) {
    if (!layer.aimPivot) {
      staticLayers.push(layer);
      continue;
    }
    if (!flushStaticLayers()) return null;
    plan.push({ kind: "AIMED", layer });
  }
  if (!flushStaticLayers()) return null;
  cache.set(layers, plan);
  return plan;
}
