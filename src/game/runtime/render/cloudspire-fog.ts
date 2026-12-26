import { cloudField, createFogMotion, DEEP, FIELD_SIZE, HEADER, ROLL, type FogScene, type MistActor } from "./cloudspire-field";
import { createCloudspireVeil } from "./cloudspire-veil";
import { createFogGL } from "./cloudspire-gl";
import { createFogGPU } from "./cloudspire-gpu";
import type { WebGPUGroundOverlayContext } from "./world-gpu-types";

// The software renderer composites two drifting tiles and cuts the wake out of a small private surface.
function createCanvasFog(doc: Document) {
  const tile = doc.createElement("canvas");
  tile.width = tile.height = FIELD_SIZE;
  const mist = doc.createElement("canvas");
  const brush = doc.createElement("canvas");
  brush.width = brush.height = 64;
  const source = tile.getContext("2d"), ctx = mist.getContext("2d"), mask = brush.getContext("2d");
  if (!source || !ctx || !mask) return null;
  const noise = cloudField(), pixels = source.createImageData(FIELD_SIZE, FIELD_SIZE);
  for (let i = 0; i < noise.length; i += 4) {
    const light = noise[i + 3] * .33;
    pixels.data[i] = 153 + light;
    pixels.data[i + 1] = 184 + light * .8;
    pixels.data[i + 2] = 226 + light * .36;
    pixels.data[i + 3] = Math.min(145, (noise[i] - 71) * .93 + noise[i + 3] * .36);
  }
  source.putImageData(pixels, 0, 0);
  const gradient = mask.createRadialGradient(32, 32, 3, 32, 32, 32);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  mask.fillStyle = gradient;
  mask.fillRect(0, 0, 64, 64);
  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) return null;
  return (world: CanvasRenderingContext2D, data: Float32Array) => {
    const w = data[0], h = data[1], scale = 320 / Math.max(w, h);
    const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
    if (mist.width !== width || mist.height !== height) { mist.width = width; mist.height = height; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = pattern;
    ctx.globalCompositeOperation = "source-over";
    for (let layer = 0; layer < 2; layer++) {
      const x = data[2 + layer * 2] * FIELD_SIZE, y = data[3 + layer * 2] * FIELD_SIZE;
      const sx = width / w * (layer ? ROLL : DEEP)[0] / FIELD_SIZE, sy = height / h * (layer ? ROLL : DEEP)[1] / FIELD_SIZE;
      ctx.globalAlpha = layer ? .53 : .85;
      ctx.setTransform(sx, 0, 0, sy, -x * sx, -y * sy);
      ctx.fillRect(x, y, width / sx, height / sy);
    }
    ctx.setTransform(width / w, 0, 0, height / h, 0, 0);
    ctx.globalCompositeOperation = "destination-out";
    for (let i = HEADER; i < data.length && data[i + 2]; i += 4) {
      const r = 1 / data[i + 2];
      ctx.globalAlpha = .52 * Math.abs(data[i + 3]);
      ctx.drawImage(brush, data[i] - r, data[i + 1] - r, 2 * r, 2 * r);
    }
    world.save();
    world.imageSmoothingEnabled = true;
    world.drawImage(mist, 0, 0, w, h);
    world.restore();
  };
}

export function createCloudspireFog(scene: FogScene & {
  active: () => boolean; viewport: () => { width: number; height: number };
  time: () => number; ctx: CanvasRenderingContext2D;
}) {
  const veil = createCloudspireVeil(scene.ctx);
  const motion = createFogMotion(), glPaint = createFogGL(), gpuPaint = createFogGPU();
  let canvasPaint: ReturnType<typeof createCanvasFog> | undefined;
  let data: Float32Array | undefined;
  let drawn = false;
  return {
    begin(remotes: readonly MistActor[]) {
      drawn = false;
      if (!scene.active()) {
        if (data) motion.reset();
        data = undefined;
        return;
      }
      const { width, height } = scene.viewport();
      data = motion.update(scene, remotes, width, height, scene.time());
    },
    feet(actor: MistActor) {
      if (data) veil(data, actor.x - scene.camera.x, actor.y - scene.camera.y + 24);
    },
    webgl(gl: WebGLRenderingContext) {
      if (data) drawn = glPaint(gl, data);
    },
    webgpu(context: WebGPUGroundOverlayContext) {
      if (data) drawn = gpuPaint(context, data);
    },
    finish(rendered: boolean) {
      if (!data || (drawn && rendered) || typeof document === "undefined") return;
      if (canvasPaint === undefined) canvasPaint = createCanvasFog(document);
      canvasPaint?.(scene.ctx, data);
    },
  };
}
