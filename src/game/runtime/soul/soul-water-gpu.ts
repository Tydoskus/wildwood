import { decodedImage } from "../render/decoded-image";
import { TOWN_VILLAGE_GROUND } from "../../town-village";
import { SOUL_WATER_CELLS } from "./soul-water-cells";
import {
  EAST_BRIDGE_DECK,
  foamStrength,
  GLINT_DRIFT,
  GLINT_STRENGTH,
  GLINT_TILE,
  glintStrength,
  glintTile,
  waterCellsFromBits,
  waterRectInView,
  type WaterCells,
} from "./soul-water";
import type { Camera } from "../render/camera";
import type { WebGPUGroundOverlayContext } from "../render/world-gpu-types";

/** The glint tiles' size on the GPU: a power of two, so they repeat cleanly. */
const GLINT_TEXTURE = 256;

const RIVER_WGSL = /* wgsl */ `
struct RiverUniform {
  rect: vec4<f32>,
  shift_res: vec4<f32>,
  masks: vec4<f32>,
  drift: vec4<f32>,
  strength_zoom: vec4<f32>,
  deck: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: RiverUniform;
@group(0) @binding(1) var s_clamp: sampler;
@group(0) @binding(2) var s_repeat: sampler;
@group(0) @binding(3) var t_water: texture_2d<f32>;
@group(0) @binding(4) var t_shore: texture_2d<f32>;
@group(0) @binding(5) var t_glint0: texture_2d<f32>;
@group(0) @binding(6) var t_glint1: texture_2d<f32>;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) world: vec2<f32>,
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
fn vs_main(@builtin(vertex_index) vi: u32) -> VsOut {
  let c = CORNERS[vi];
  let world = vec2<f32>(mix(u.rect.x, u.rect.z, c.x), mix(u.rect.y, u.rect.w, c.y));
  let clip = (world + u.shift_res.xy) * u.strength_zoom.w / u.shift_res.zw * 2.0 - 1.0;
  var out: VsOut;
  out.pos = vec4<f32>(clip.x, -clip.y, 0.0, 1.0);
  out.world = world;
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  if (in.world.x >= u.deck.x && in.world.x < u.deck.z && in.world.y >= u.deck.y && in.world.y < u.deck.w) {
    discard;
  }
  let mask = (in.world + u.masks.xy) * u.masks.zw;
  let g0 = textureSampleLevel(t_glint0, s_repeat, (in.world + u.drift.xy) / ${GLINT_TILE.toFixed(1)}, 0.0).r * u.strength_zoom.x;
  let g1 = textureSampleLevel(t_glint1, s_repeat, (in.world + u.drift.zw) / ${GLINT_TILE.toFixed(1)}, 0.0).r * u.strength_zoom.y;
  let light = (1.0 - (1.0 - g0) * (1.0 - g1)) * textureSampleLevel(t_water, s_clamp, mask, 0.0).r * ${GLINT_STRENGTH.toFixed(2)};
  let foam = textureSampleLevel(t_shore, s_clamp, mask, 0.0).r * u.strength_zoom.z;
  let alpha = 1.0 - (1.0 - light) * (1.0 - foam);
  return vec4<f32>(alpha, alpha, alpha, alpha);
}
`;

type RiverResources = {
  device: GPUDevice;
  format: GPUTextureFormat;
  stencilFormat: GPUTextureFormat | null;
  pipeline: GPURenderPipeline;
  uniformBuffer: GPUBuffer;
  bindGroup: GPUBindGroup;
  textures: GPUTexture[];
};

/** Packs the alpha channel of a mask image or canvas into an r8unorm GPU texture (75% less VRAM than RGBA). */
function uploadAlphaMask(device: GPUDevice, source: HTMLCanvasElement | HTMLImageElement | ImageBitmap): GPUTexture | null {
  const width = typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const height = typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  if (width <= 0 || height <= 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, width, height);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const bytesPerRow = Math.ceil(width / 256) * 256;
  const packed = new Uint8Array(bytesPerRow * height);
  for (let row = 0; row < height; row += 1) {
    const srcRow = row * width * 4;
    const dstRow = row * bytesPerRow;
    for (let col = 0; col < width; col += 1) {
      packed[dstRow + col] = rgba[srcRow + col * 4 + 3];
    }
  }
  canvas.width = 0;
  canvas.height = 0;
  const texture = device.createTexture({
    label: "soul-water-mask",
    size: { width, height },
    format: "r8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture(
    { texture },
    packed,
    { bytesPerRow, rowsPerImage: height },
    { width, height },
  );
  return texture;
}

function setUp(
  device: GPUDevice,
  format: GPUTextureFormat,
  stencilFormat: GPUTextureFormat | null,
  water: HTMLImageElement,
  shore: HTMLImageElement,
): RiverResources | null {
  const largest = device.limits.maxTextureDimension2D || 8192;
  if (Math.max(water.naturalWidth, water.naturalHeight, shore.naturalWidth, shore.naturalHeight) > largest) return null;
  const textures = [
    uploadAlphaMask(device, decodedImage(water)),
    uploadAlphaMask(device, decodedImage(shore)),
    uploadAlphaMask(device, glintTile(7, GLINT_TEXTURE)),
    uploadAlphaMask(device, glintTile(29, GLINT_TEXTURE)),
  ];
  if (textures.some(t => !t)) {
    for (const t of textures) t?.destroy();
    return null;
  }
  const gpuTextures = textures as GPUTexture[];
  const module = device.createShaderModule({ label: "soul-water-wgsl", code: RIVER_WGSL });
  const layout = device.createBindGroupLayout({
    label: "soul-water-bgl",
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
    ],
  });
  const pipeline = device.createRenderPipeline({
    label: "soul-water-pipeline",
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
    label: "soul-water-uniform",
    size: 96,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const clampSampler = device.createSampler({ magFilter: "linear", minFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
  const repeatSampler = device.createSampler({ magFilter: "linear", minFilter: "linear", addressModeU: "repeat", addressModeV: "repeat" });
  const bindGroup = device.createBindGroup({
    label: "soul-water-bg",
    layout,
    entries: [
      { binding: 0, resource: { buffer: uniformBuffer } },
      { binding: 1, resource: clampSampler },
      { binding: 2, resource: repeatSampler },
      { binding: 3, resource: gpuTextures[0].createView() },
      { binding: 4, resource: gpuTextures[1].createView() },
      { binding: 5, resource: gpuTextures[2].createView() },
      { binding: 6, resource: gpuTextures[3].createView() },
    ],
  });
  return { device, format, stencilFormat, pipeline, uniformBuffer, bindGroup, textures: gpuTextures };
}

/**
 * Town village river light and foam rendered natively inside the unified WebGPU
 * render pass right after the ground tiles.
 */
export function createSoulWaterWebGPU(options: {
  camera: Camera;
  water: () => HTMLImageElement | undefined;
  shore: () => HTMLImageElement | undefined;
  time: () => number;
  active: () => boolean;
}) {
  let resources: RiverResources | null = null;
  let triedDevice: GPUDevice | null = null;
  let triedKey = "";
  let cells: WaterCells | null = null;
  const uniforms = new Float32Array(24);

  function release() {
    if (!resources) return;
    resources.uniformBuffer.destroy();
    for (const texture of resources.textures) texture.destroy();
    resources = null;
  }

  return function drawSoulWaterWebGPU({ device, pass, format, stencilFormat, frame }: WebGPUGroundOverlayContext) {
    if (!options.active()) return false;
    const water = options.water();
    const shore = options.shore();
    if (!water?.complete || water.naturalWidth <= 0 || !shore?.complete || shore.naturalWidth <= 0) return false;
    const key = `${format}:${stencilFormat ?? "none"}`;
    if (!resources || resources.device !== device || resources.format !== format || resources.stencilFormat !== stencilFormat) {
      if (triedDevice === device && triedKey === key) return false;
      release();
      triedDevice = device;
      triedKey = key;
      resources = setUp(device, format, stencilFormat, water, shore);
      if (!resources) return false;
    }
    const { camera } = options;
    const area = TOWN_VILLAGE_GROUND;
    const view = {
      left: Math.max(area.x, camera.x),
      top: Math.max(area.y, camera.y),
      right: Math.min(area.x + area.w, camera.x + frame.width / frame.zoom),
      bottom: Math.min(area.y + area.h, camera.y + frame.height / frame.zoom),
    };
    if (view.left >= view.right || view.top >= view.bottom) return true;
    cells ??= waterCellsFromBits(SOUL_WATER_CELLS, TOWN_VILLAGE_GROUND);
    const wet = waterRectInView(cells, view);
    if (!wet) return true;
    const originX = Math.floor(camera.x / GLINT_TILE) * GLINT_TILE;
    const originY = Math.floor(camera.y / GLINT_TILE) * GLINT_TILE;
    const t = options.time();
    const deck = EAST_BRIDGE_DECK;
    const wrap = (value: number) => ((value % GLINT_TILE) + GLINT_TILE) % GLINT_TILE;

    // rect
    uniforms[0] = wet.left - originX;
    uniforms[1] = wet.top - originY;
    uniforms[2] = wet.right - originX;
    uniforms[3] = wet.bottom - originY;
    // shift_res
    uniforms[4] = originX - camera.x;
    uniforms[5] = originY - camera.y;
    uniforms[6] = frame.width;
    uniforms[7] = frame.height;
    // masks
    uniforms[8] = originX - area.x;
    uniforms[9] = originY - area.y;
    uniforms[10] = 1 / area.w;
    uniforms[11] = 1 / area.h;
    // drift
    uniforms[12] = wrap(originX - t * GLINT_DRIFT[0][0]);
    uniforms[13] = wrap(originY - t * GLINT_DRIFT[0][1]);
    uniforms[14] = wrap(originX - t * GLINT_DRIFT[1][0]);
    uniforms[15] = wrap(originY - t * GLINT_DRIFT[1][1]);
    // strength_zoom
    uniforms[16] = glintStrength(t, 0);
    uniforms[17] = glintStrength(t, 1);
    uniforms[18] = foamStrength(t);
    uniforms[19] = frame.zoom;
    // deck
    uniforms[20] = deck.left - originX;
    uniforms[21] = deck.top - originY;
    uniforms[22] = deck.right - originX;
    uniforms[23] = deck.bottom - originY;

    device.queue.writeBuffer(resources.uniformBuffer, 0, uniforms);
    pass.setPipeline(resources.pipeline);
    pass.setBindGroup(0, resources.bindGroup);
    pass.draw(6, 1, 0, 0);
    return true;
  };
}
