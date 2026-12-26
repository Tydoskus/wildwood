import { createFogMotion, type FogScene, type MistActor } from "./cloudspire-field";
import { createCanvasFog } from "./cloudspire-canvas";
import { createFogGL } from "./cloudspire-gl";
import { createFogGPU } from "./cloudspire-gpu";
import type { WebGPUGroundOverlayContext } from "./world-gpu-types";

export function createCloudspireFog(scene: FogScene & {
  active: () => boolean; viewport: () => { width: number; height: number };
  time: () => number; ctx: CanvasRenderingContext2D;
}) {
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
        return false;
      }
      const { width, height } = scene.viewport();
      data = motion.update(scene, remotes, width, height, scene.time());
      return true;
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
