import { cloudField, DEEP, FIELD_SIZE, FINE, fogMesh, IMPULSES, ROLL } from "./cloudspire-field";
import type { WebGPUGroundOverlayContext } from "./world-gpu-types";

const code = `
@group(0) @binding(0) var<uniform> fog: array<vec4f, ${IMPULSES + 2}>;
@group(0) @binding(1) var clouds: texture_2d<f32>;
@group(0) @binding(2) var wind: sampler;
struct Vertex {
  @builtin(position) position: vec4f,
  @location(0) banks: vec4f,
  @location(1) wisps: vec4f,
}
@vertex fn vs(@location(0) grid: vec2f) -> Vertex {
  let p = grid * fog[0].xy;
  var bend = vec2f(0.);
  var clearAir = 0.;
  var rim = 0.;
  for (var i = 2; i < ${IMPULSES + 2}; i++) {
    let wake = fog[i];
    let d = (p - wake.xy) * wake.z;
    let f = max(0., 1. - dot(d,d));
    let force = abs(wake.w) * f;
    clearAir = max(clearAir, force * f);
    rim = max(rim, force * (1. - f));
    bend += f * f * (vec2f(-d.y, d.x) * wake.w * 86. - d * abs(wake.w) * 48.);
  }
  var out: Vertex;
  out.position = vec4f(grid * vec2f(2., -2.) + vec2f(-1., 1.), 0., 1.);
  out.banks = vec4f((p + bend * .38) / vec2f(${DEEP[0]}.,${DEEP[1]}.), (p + bend) / vec2f(${ROLL[0]}.,${ROLL[1]}.)) + vec4f(fog[0].zw, fog[1].xy);
  out.wisps = vec4f((p + bend * 1.32) / vec2f(${FINE[0]}.,${FINE[1]}.) + fog[1].zw, clearAir, rim);
  return out;
}
@fragment fn fs(v: Vertex) -> @location(0) vec4f {
  let deep = textureSample(clouds, wind, v.banks.xy);
  let roll = textureSample(clouds, wind, v.banks.zw + (deep.gb - .5) * .16);
  let fine = textureSample(clouds, wind, v.wisps.xy + (roll.bg - .5) * .14 + (deep.gb - .5) * .19);
  let density = dot(vec3f(deep.r, roll.r, fine.r), vec3f(.56,.33,.11)) + v.wisps.w * .12;
  let bank = smoothstep(.31,.74,density);
  let filaments = roll.a * .46 + fine.a * .54;
  let light = clamp(.19 + density * .54 + filaments * .42 + (deep.a - .25) * .16, 0., 1.);
  let color = mix(vec3f(.49,.64,.85), vec3f(1.,.992,.985), light);
  let opacity = (.54 * bank + .05 * fine.r + filaments * (.15 + .13 * bank)) * (1. - .65 * v.wisps.z);
  return vec4f(color * opacity, opacity);
}`;

function setup({ device, format, stencilFormat }: WebGPUGroundOverlayContext) {
  const module = device.createShaderModule({ label: "Cloudspire fog", code });
  const blend = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" } as const;
  const pipeline = device.createRenderPipeline({
    label: "Cloudspire fog", layout: "auto",
    vertex: { module, entryPoint: "vs", buffers: [{ arrayStride: 8, attributes: [{ format: "float32x2", shaderLocation: 0, offset: 0 }] }] },
    fragment: { module, entryPoint: "fs", targets: [{ format, blend: { color: blend, alpha: blend } }] },
    ...(stencilFormat ? { depthStencil: { format: stencilFormat, depthWriteEnabled: false, depthCompare: "always" } } : {}),
  });
  const mesh = fogMesh();
  const count = mesh.indices.length;
  function upload(data: Float32Array | Uint16Array, usage: number) {
    const buffer = device.createBuffer({ size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  }
  const vertices = upload(mesh.vertices, GPUBufferUsage.VERTEX);
  const indices = upload(mesh.indices, GPUBufferUsage.INDEX);
  const size = { width: FIELD_SIZE, height: FIELD_SIZE };
  const texture = device.createTexture({ size, format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture }, cloudField(), { bytesPerRow: FIELD_SIZE * 4 }, size);
  const sampler = device.createSampler({ addressModeU: "repeat", addressModeV: "repeat", minFilter: "linear", magFilter: "linear" });
  const uniforms = device.createBuffer({ size: (IMPULSES + 2) * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: uniforms } }, { binding: 1, resource: texture.createView() }, { binding: 2, resource: sampler },
  ] });
  return { device, format, stencilFormat, draw(pass: GPURenderPassEncoder, data: Float32Array) {
    device.queue.writeBuffer(uniforms, 0, data);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.setVertexBuffer(0, vertices);
    pass.setIndexBuffer(indices, "uint16");
    pass.drawIndexed(count);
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
