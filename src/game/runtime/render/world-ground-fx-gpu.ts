import { ADVANCED_LAVA_WASTES_MAP_ID, WATER_REACH_MAP_ID, type MapId, type WorldDecor, type WorldPath } from "../../world";
import { isGuildHallMap, GUILD_HALL_POND } from "../../../../shared/guild-hall";
import { guildHallShown } from "../../guild-hall";
import type { Camera } from "./camera";
import type { WebGPUGroundOverlay, WebGPUGroundOverlayContext } from "./world-gpu-types";

const MAX_FX_RECTS = 64;

const GROUND_FX_WGSL = /* wgsl */ `
struct GroundFxUniform {
  resolution: vec2<f32>,
  camera: vec2<f32>,
  zoom: f32,
  time: f32,
  mode: u32,
  rect_count: u32,
};

struct FxRectBlock {
  rects: array<vec4<f32>, ${MAX_FX_RECTS}>,
};

@group(0) @binding(0) var<uniform> u: GroundFxUniform;
@group(0) @binding(1) var<uniform> fx_rects: FxRectBlock;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) world: vec2<f32>,
};

const CORNERS = array<vec2<f32>, 6>(
  vec2<f32>(0.0, 0.0),
  vec2<f32>(1.0, 0.0),
  vec2<f32>(0.0, 1.0),
  vec2<f32>(0.0, 1.0),
  vec2<f32>(1.0, 0.0),
  vec2<f32>(1.0, 1.0),
);

@vertex
fn vs_main(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VsOut {
  let c = CORNERS[vi];
  var screen: vec2<f32>;
  if (u.mode == 1u) {
    screen = c * u.resolution;
  } else {
    let r = fx_rects.rects[ii];
    screen = r.xy + c * r.zw;
  }
  let clip = screen / u.resolution * 2.0 - 1.0;
  var out: VsOut;
  out.pos = vec4<f32>(clip.x, -clip.y, 0.0, 1.0);
  out.uv = c;
  out.world = u.camera + screen / max(u.zoom, 0.001);
  return out;
}

fn hash21(p: vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(127.1, 311.7));
  q = q + vec2<f32>(dot(q, q + vec2<f32>(34.5, 34.5)));
  return fract(q.x * q.y);
}

fn noise2(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2<f32>(1.0, 0.0)), s.x),
    mix(hash21(i + vec2<f32>(0.0, 1.0)), hash21(i + vec2<f32>(1.0, 1.0)), s.x),
    s.y,
  );
}

fn caustic_pattern(world: vec2<f32>, t: f32) -> f32 {
  let p = world * 0.022;
  let w1 = sin(p.x * 2.1 + t * 1.15 + sin(p.y * 1.7 - t * 0.85) * 1.4);
  let w2 = sin(p.y * 2.3 - t * 0.95 + sin(p.x * 1.9 + t * 0.75) * 1.3);
  let ridge = 1.0 - abs(w1 + w2) * 0.5;
  let sparkle = noise2(world * 0.045 + vec2<f32>(t * 0.45, -t * 0.3));
  return pow(clamp(ridge, 0.0, 1.0), 4.0) * (0.65 + sparkle * 0.55);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let t = u.time;
  if (u.mode == 0u) {
    // Animated magma flow & glowing heat veins inside Lava Wastes pools.
    let d = length((in.uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(2.15, 2.25));
    if (d > 1.0) { discard; }
    let edge_fade = smoothstep(1.0, 0.55, d);
    let flow_p = in.world * 0.024;
    let warp = vec2<f32>(
      noise2(flow_p + vec2<f32>(t * 0.22, -t * 0.14)),
      noise2(flow_p + vec2<f32>(-t * 0.16, t * 0.20) + vec2<f32>(5.3, 9.1)),
    );
    let n1 = noise2(flow_p * 1.9 + warp * 1.8 + vec2<f32>(t * 0.15, 0.0));
    let n2 = noise2(flow_p * 3.6 - warp * 1.4 + vec2<f32>(0.0, t * 0.24));
    let vein = smoothstep(0.56, 0.88, n1 * 0.62 + n2 * 0.38);
    let pulse = 0.82 + 0.18 * sin(t * 2.2 + in.world.x * 0.015 + in.world.y * 0.012);
    let glow_rgb = mix(vec3<f32>(1.0, 0.34, 0.08), vec3<f32>(1.0, 0.92, 0.52), vein * vein);
    let alpha = edge_fade * (0.14 + vein * 0.52) * pulse;
    return vec4<f32>(glow_rgb * alpha, alpha);
  }

  if (u.mode == 1u) {
    // Water Reach ocean sunlit caustics + gentle shoreline foam along sand paths.
    var min_dist_sq = 999999.0;
    for (var i = 0u; i < u.rect_count; i = i + 1u) {
      let r = fx_rects.rects[i];
      if (in.world.x >= r.x && in.world.x <= r.x + r.z && in.world.y >= r.y && in.world.y <= r.y + r.w) {
        discard;
      }
      let dx = max(max(r.x - in.world.x, 0.0), in.world.x - (r.x + r.z));
      let dy = max(max(r.y - in.world.y, 0.0), in.world.y - (r.y + r.w));
      min_dist_sq = min(min_dist_sq, dx * dx + dy * dy);
    }
    let caustics = caustic_pattern(in.world, t);
    var foam = 0.0;
    if (min_dist_sq < 256.0) {
      let min_dist = sqrt(min_dist_sq);
      let wave = 0.5 + 0.5 * sin(min_dist * 0.38 - t * 2.4 + noise2(in.world * 0.03) * 3.0);
      foam = smoothstep(14.0, 1.0, min_dist) * (0.35 + wave * 0.45);
    }
    let shimmer = caustics * 0.24 + foam * 0.30;
    if (shimmer < 0.01) { discard; }
    let color = mix(vec3<f32>(0.62, 0.96, 1.0), vec3<f32>(0.96, 1.0, 1.0), clamp(foam * 1.4, 0.0, 1.0));
    return vec4<f32>(color * shimmer, shimmer);
  }

  // Mode 2: Guild Hall Pond sunlit water caustics.
  let d = length((in.uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(2.06, 2.06));
  if (d > 1.0) { discard; }
  let mask = smoothstep(1.0, 0.65, d);
  let caustics = caustic_pattern(in.world * 1.25, t * 1.15);
  let alpha = mask * caustics * 0.26;
  return vec4<f32>(vec3<f32>(0.76, 0.98, 1.0) * alpha, alpha);
}
`;

type GroundFxResources = {
  device: GPUDevice;
  format: GPUTextureFormat;
  stencilFormat: GPUTextureFormat | null;
  pipeline: GPURenderPipeline;
  uniformBuffer: GPUBuffer;
  rectBuffer: GPUBuffer;
  bindGroup: GPUBindGroup;
};

function createResources(device: GPUDevice, format: GPUTextureFormat, stencilFormat: GPUTextureFormat | null): GroundFxResources {
  const module = device.createShaderModule({ label: "world-ground-fx-wgsl", code: GROUND_FX_WGSL });
  const layout = device.createBindGroupLayout({
    label: "world-ground-fx-bgl",
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      // Use a uniform buffer (1024 bytes) instead of read-only-storage so fragment-stage lookups
      // work on every Android/mobile WebGPU adapter regardless of maxStorageBuffersInFragmentStage.
      { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
    ],
  });
  const pipeline = device.createRenderPipeline({
    label: "world-ground-fx-pipeline",
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: "vs_main" },
    fragment: {
      module,
      entryPoint: "fs_main",
      targets: [{
        format,
        blend: {
          color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
        },
      }],
    },
    ...(stencilFormat ? { depthStencil: { format: stencilFormat, depthWriteEnabled: false, depthCompare: "always" } } : {}),
  });
  const uniformBuffer = device.createBuffer({
    label: "world-ground-fx-uniform",
    size: 32,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const rectBuffer = device.createBuffer({
    label: "world-ground-fx-rects",
    size: MAX_FX_RECTS * 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const bindGroup = device.createBindGroup({
    label: "world-ground-fx-bg",
    layout,
    entries: [
      { binding: 0, resource: { buffer: uniformBuffer } },
      { binding: 1, resource: { buffer: rectBuffer } },
    ],
  });
  return { device, format, stencilFormat, pipeline, uniformBuffer, rectBuffer, bindGroup };
}

/**
 * Procedural WebGPU ground shaders for Lava Wastes (animated lava flow),
 * Water Reach (ocean caustics + shoreline foam), and Guild Hall Pond caustics.
 * Runs right after the ground tiles inside the same single WebGPU render pass.
 */
export function createWorldGroundFxWebGPU(options: {
  camera: Camera;
  currentMapId: () => MapId;
  decor: readonly WorldDecor[];
  paths: readonly WorldPath[];
  time: () => number;
  lowPerformance: () => boolean;
}): WebGPUGroundOverlay {
  let resources: GroundFxResources | null = null;
  const uniformFloats = new Float32Array(8);
  const uniformUints = new Uint32Array(uniformFloats.buffer);
  const rectData = new Float32Array(MAX_FX_RECTS * 4);

  function ensureResources(device: GPUDevice, format: GPUTextureFormat, stencilFormat: GPUTextureFormat | null) {
    if (resources && resources.device === device && resources.format === format && resources.stencilFormat === stencilFormat) {
      return resources;
    }
    if (resources) {
      resources.uniformBuffer.destroy();
      resources.rectBuffer.destroy();
    }
    resources = createResources(device, format, stencilFormat);
    return resources;
  }

  return function drawWorldGroundFx({ device, pass, format, stencilFormat, frame }: WebGPUGroundOverlayContext) {
    if (options.lowPerformance()) return false;
    const mapId = options.currentMapId();
    const isLava = mapId === ADVANCED_LAVA_WASTES_MAP_ID;
    const isWater = mapId === WATER_REACH_MAP_ID;
    const isPond = isGuildHallMap(mapId) && !guildHallShown.indoors && guildHallShown.pond >= 1;
    if (!isLava && !isWater && !isPond) return false;

    const res = ensureResources(device, format, stencilFormat);
    const { camera } = options;
    const zoom = frame.zoom;
    let mode = 0;
    let count = 0;
    let instances = 0;

    if (isLava) {
      mode = 0;
      for (const item of options.decor) {
        if (item.type !== "lavaPool") continue;
        const w = 276 * item.s * zoom;
        const h = 196 * item.s * zoom;
        const left = (item.x - camera.x) * zoom - w * 0.5;
        const top = (item.y - camera.y) * zoom - h * 0.5;
        if (left + w < 0 || top + h < 0 || left > frame.width || top > frame.height) continue;
        if (count >= MAX_FX_RECTS) break;
        const base = count * 4;
        rectData[base] = left;
        rectData[base + 1] = top;
        rectData[base + 2] = w;
        rectData[base + 3] = h;
        count += 1;
      }
      if (!count) return false;
      instances = count;
    } else if (isWater) {
      mode = 1;
      const viewLeft = camera.x - 24;
      const viewTop = camera.y - 24;
      const viewRight = camera.x + frame.width / zoom + 24;
      const viewBottom = camera.y + frame.height / zoom + 24;
      for (const path of options.paths) {
        if (path.x + path.w < viewLeft || path.y + path.h < viewTop || path.x > viewRight || path.y > viewBottom) continue;
        if (count >= MAX_FX_RECTS) break;
        const base = count * 4;
        rectData[base] = path.x;
        rectData[base + 1] = path.y;
        rectData[base + 2] = path.w;
        rectData[base + 3] = path.h;
        count += 1;
      }
      instances = 1;
    } else {
      mode = 2;
      const w = (GUILD_HALL_POND.rx - 4) * 2 * zoom;
      const h = (GUILD_HALL_POND.ry - 4) * 2 * zoom;
      const left = (GUILD_HALL_POND.x - camera.x) * zoom - w * 0.5;
      const top = (GUILD_HALL_POND.y - camera.y) * zoom - h * 0.5;
      if (left + w < 0 || top + h < 0 || left > frame.width || top > frame.height) return false;
      rectData[0] = left;
      rectData[1] = top;
      rectData[2] = w;
      rectData[3] = h;
      count = 1;
      instances = 1;
    }

    const backingW = Math.max(1, Math.round(frame.width * frame.dpr));
    const backingH = Math.max(1, Math.round(frame.height * frame.dpr));
    uniformFloats[0] = frame.dpr > 0 ? backingW / frame.dpr : frame.width;
    uniformFloats[1] = frame.dpr > 0 ? backingH / frame.dpr : frame.height;
    uniformFloats[2] = camera.x;
    uniformFloats[3] = camera.y;
    uniformFloats[4] = zoom;
    uniformFloats[5] = options.time();
    uniformUints[6] = mode;
    uniformUints[7] = count;

    device.queue.writeBuffer(res.uniformBuffer, 0, uniformFloats);
    if (count > 0) {
      device.queue.writeBuffer(res.rectBuffer, 0, rectData.buffer, 0, count * 16);
    }
    pass.setPipeline(res.pipeline);
    pass.setBindGroup(0, res.bindGroup);
    pass.draw(6, instances, 0, 0);
    return true;
  };
}
