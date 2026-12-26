import { COLS, NOISE_SIZE, ROWS, windTexture, WORDS } from "./cloudspire-field";
import { fogShader } from "./cloudspire-wgsl";
import type { WebGPUGroundOverlayContext } from "./world-gpu-types";

function setup({ device, format, stencilFormat }: WebGPUGroundOverlayContext) {
  const module = device.createShaderModule({ label: "Cloudspire fog", code: fogShader });
  const blend = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" } as const;
  function pipeline(entryPoint: string, world = false) {
    return device.createRenderPipeline({
      label: "Cloudspire " + entryPoint, layout: "auto",
      vertex: { module, entryPoint: "vs" },
      fragment: { module, entryPoint, targets: [world ? { format, blend: { color: blend, alpha: blend } } : { format: "rgba8unorm" }] },
      ...(world && stencilFormat ? { depthStencil: { format: stencilFormat, depthWriteEnabled: false, depthCompare: "always" } } : {}),
    });
  }
  const motion = pipeline("motion"), x = pipeline("sweepX"), y = pipeline("sweepY"), display = pipeline("display", true);
  const size = { width: NOISE_SIZE, height: NOISE_SIZE };
  const noise = device.createTexture({ size, format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: noise }, windTexture(), { bytesPerRow: NOISE_SIZE * 4 }, size);
  const params = device.createBuffer({ size: WORDS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const repeat = device.createSampler({ addressModeU: "repeat", addressModeV: "repeat", minFilter: "linear", magFilter: "linear" });
  const linear = device.createSampler({ minFilter: "linear", magFilter: "linear" });
  const surface = () => device.createTexture({ size: { width: COLS, height: ROWS }, format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT }).createView();
  const flows = [surface(), surface()], mass = surface(), scratch = surface();
  const wind = noise.createView();
  function group(p: GPURenderPipeline, flow?: GPUTextureView, field?: GPUTextureView) {
    const entries: GPUBindGroupEntry[] = [
      { binding: 0, resource: { buffer: params } }, { binding: 4, resource: linear },
    ];
    if (flow) entries.push({ binding: 1, resource: wind }, { binding: 2, resource: repeat }, { binding: 3, resource: flow });
    if (field) entries.push({ binding: 5, resource: field });
    return device.createBindGroup({ layout: p.getBindGroupLayout(0), entries });
  }
  function stage(p: GPURenderPipeline, bindings: GPUBindGroup, target: GPUTextureView) {
    const descriptor: GPURenderPassDescriptor = {
      colorAttachments: [{ view: target, clearValue: [0,0,0,0], loadOp: "clear", storeOp: "store" }],
    };
    return (encoder: GPUCommandEncoder) => {
      const layer = encoder.beginRenderPass(descriptor);
      layer.setPipeline(p);
      layer.setBindGroup(0, bindings);
      layer.draw(3);
      layer.end();
    };
  }
  const steps = flows.map((flow, i) => ({
    advance: stage(motion, group(motion, flows[1 - i]), flow),
    horizontal: stage(x, group(x, flow, mass), scratch),
    vertical: stage(y, group(y, flow, scratch), mass),
  }));
  const paint = group(display, undefined, mass);
  let index = 0, fresh = true;
  return { device, format, stencilFormat, draw(pass: GPURenderPassEncoder, data: Float32Array) {
    if (fresh) { data[13] = 0; fresh = false; }
    device.queue.writeBuffer(params, 0, data);
    if (data[13] >= 0) {
      // The world pass is already open. Enqueue updates before that pass is
      // submitted so its sprites and terrain can keep sharing the same pass.
      const encoder = device.createCommandEncoder({ label: "Cloudspire flow" });
      const step = steps[index];
      step.advance(encoder);
      if (data[13] > 0) step.horizontal(encoder);
      step.vertical(encoder);
      device.queue.submit([encoder.finish()]);
      index = 1 - index;
    }
    pass.setPipeline(display);
    pass.setBindGroup(0, paint);
    pass.draw(3);
  } };
}

export function createFogGPU() {
  let paint: ReturnType<typeof setup> | undefined;
  return (context: WebGPUGroundOverlayContext, data: Float32Array) => {
    if (!paint || paint.device !== context.device || paint.format !== context.format || paint.stencilFormat !== context.stencilFormat) {
      paint = setup(context);
    }
    paint.draw(context.pass, data);
    return true;
  };
}
