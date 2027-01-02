import type { SpriteRecording } from "./sprite-recorder";
import { parseHexColor } from "./webgl-static-world-layer";
import { createWebGPUSpritePass, type WebGPUSpritePass } from "./webgpu-sprite-pass";
import { createWebGPUTilePool } from "./webgpu-tile-pool";
import { createExternalSourceBridge } from "./webgpu-image-source";
import {
  COLOR_QUAD_WGSL,
  GROUND_TILE_WGSL,
  INSTANCED_SPRITE_WGSL,
  WEBGPU_SPRITE_TEXTURE_SLOTS,
} from "./webgpu-shaders";
import {
  STATIC_WORLD_LAYER_RESET_EVENT,
  type StaticWorldLayer,
  type StaticWorldLayerFrame,
  type StaticWorldSpriteSource,
  type WebGPUGroundOverlay,
} from "./world-gpu-types";
import { webGPUPowerPreference } from "./gpu-power-preference";
import { worldSpritesWanted } from "./world-sprites-wanted";

const STENCIL_FORMAT: GPUTextureFormat = "depth24plus-stencil8";
const TILE_INSTANCE_WORDS = 8;
const SPRITE_INSTANCE_WORDS = 8;
const COLOR_QUAD_FLOATS = 8;

type PendingFrame = {
  encoder: GPUCommandEncoder;
  pass: GPURenderPassEncoder;
  backingWidth: number;
  backingHeight: number;
  frame: StaticWorldLayerFrame;
};

type CachedSpriteTex = {
  id: number;
  texture: GPUTexture;
  view: GPUTextureView;
};

export type WebGPUWorldLayerInstance = StaticWorldLayer & {
  lost: () => boolean;
  destroy: () => void;
  adapterDescription: () => string;
  overlay: { draw: WebGPUGroundOverlay | null };
};

export function isWebGPUFallbackAdapter(adapter: GPUAdapter): boolean {
  return Boolean(adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter);
}

/**
 * Initializes the modern single-pass WebGPU world renderer on a dedicated #gameGpu canvas.
 * Returns null if WebGPU is unavailable, returns a software/fallback adapter, or fails setup.
 */
export async function initializeWebGPUWorldLayer(
  overlayCanvas: HTMLCanvasElement,
  overlay: { draw: WebGPUGroundOverlay | null } = { draw: null },
  options: { isCancelled?: () => boolean; isolated?: boolean } = {},
): Promise<WebGPUWorldLayerInstance | null> {
  if (typeof navigator === "undefined" || !navigator.gpu) return null;

  const powerPreference = webGPUPowerPreference();
  let adapter: GPUAdapter | null = null;
  try {
    adapter = await navigator.gpu.requestAdapter({
      ...(powerPreference ? { powerPreference } : {}),
      forceFallbackAdapter: false,
    });
  } catch {
    return null;
  }
  if (!adapter || isWebGPUFallbackAdapter(adapter) || options.isCancelled?.()) return null;

  let device: GPUDevice;
  try {
    device = await adapter.requestDevice({ label: "wildstat-world-device" });
  } catch {
    return null;
  }
  if (options.isCancelled?.()) {
    device.destroy();
    return null;
  }

  const isolated = Boolean(options.isolated);
  const canvas = document.createElement("canvas");
  if (isolated) canvas.className = "guild-replay-gpu";
  else canvas.id = "gameGpu";
  canvas.setAttribute("aria-hidden", "true");
  const rawContext = canvas.getContext("webgpu");
  if (!rawContext) {
    device.destroy();
    return null;
  }
  const context: GPUCanvasContext = rawContext;

  const format = navigator.gpu.getPreferredCanvasFormat();
  const useSprites = typeof window !== "undefined" && worldSpritesWanted(window.location.search, navigator, "webgpu");
  const stencilFormat: GPUTextureFormat | null = useSprites ? STENCIL_FORMAT : null;
  const depthStencilState: GPUDepthStencilState | undefined = stencilFormat
    ? { format: stencilFormat, depthWriteEnabled: false, depthCompare: "always" }
    : undefined;

  const groundModule = device.createShaderModule({ label: "ground-tile-wgsl", code: GROUND_TILE_WGSL });
  const spriteModule = device.createShaderModule({ label: "instanced-sprite-wgsl", code: INSTANCED_SPRITE_WGSL });
  const colorModule = device.createShaderModule({ label: "color-quad-wgsl", code: COLOR_QUAD_WGSL });

  const groundBindGroupLayout = device.createBindGroupLayout({
    label: "ground-bgl",
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "2d-array" } },
    ],
  });

  const instancedSpritePassLayout = device.createBindGroupLayout({
    label: "instanced-sprite-pass-bgl",
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
    ],
  });
  const instancedSpriteTexLayout = device.createBindGroupLayout({
    label: "instanced-sprite-tex-bgl",
    entries: Array.from({ length: WEBGPU_SPRITE_TEXTURE_SLOTS }, (_, binding) => ({
      binding,
      visibility: GPUShaderStage.FRAGMENT,
      texture: { sampleType: "float" as const },
    })),
  });

  const colorBindGroupLayout = device.createBindGroupLayout({
    label: "color-quad-bgl",
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
    ],
  });

  let groundPipeline: GPURenderPipeline;
  let instancedSpritePipeline: GPURenderPipeline;
  let colorPipeline: GPURenderPipeline;
  let spritePass: WebGPUSpritePass | null = null;

  try {
    [groundPipeline, instancedSpritePipeline, colorPipeline, spritePass] = await Promise.all([
      device.createRenderPipelineAsync({
        label: "ground-tile-pipeline",
        layout: device.createPipelineLayout({ bindGroupLayouts: [groundBindGroupLayout] }),
        vertex: { module: groundModule, entryPoint: "vs_main" },
        fragment: { module: groundModule, entryPoint: "fs_main", targets: [{ format }] },
        primitive: { topology: "triangle-list" },
        ...(depthStencilState ? { depthStencil: depthStencilState } : {}),
      }),
      device.createRenderPipelineAsync({
        label: "instanced-sprite-pipeline",
        layout: device.createPipelineLayout({ bindGroupLayouts: [instancedSpritePassLayout, instancedSpriteTexLayout] }),
        vertex: { module: spriteModule, entryPoint: "vs_main" },
        fragment: {
          module: spriteModule,
          entryPoint: "fs_main",
          targets: [{
            format,
            blend: {
              color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          }],
        },
        primitive: { topology: "triangle-list" },
        ...(depthStencilState ? { depthStencil: depthStencilState } : {}),
      }),
      device.createRenderPipelineAsync({
        label: "color-quad-pipeline",
        layout: device.createPipelineLayout({ bindGroupLayouts: [colorBindGroupLayout] }),
        vertex: { module: colorModule, entryPoint: "vs_main" },
        fragment: {
          module: colorModule,
          entryPoint: "fs_main",
          targets: [{
            format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          }],
        },
        primitive: { topology: "triangle-list" },
        ...(depthStencilState ? { depthStencil: depthStencilState } : {}),
      }),
      useSprites ? createWebGPUSpritePass(device, format, stencilFormat) : Promise.resolve(null),
    ]);
  } catch (error) {
    console.warn("WildStat WebGPU pipeline setup failed; falling back.", error);
    device.destroy();
    return null;
  }

  if (options.isCancelled?.()) {
    spritePass?.destroy();
    device.destroy();
    return null;
  }

  overlayCanvas.before(canvas);
  context.configure({ device, format, alphaMode: "premultiplied" });

  const nearestSampler = device.createSampler({
    magFilter: "nearest",
    minFilter: "nearest",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  });
  // Isolated 640x640 texture_2d_array ground tiles have no atlas neighbors to bleed;
  // linear filtering eliminates nearest-neighbor texel crawl at non-integer zoom levels.
  const groundLinearSampler = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  });

  const emptyTexture = device.createTexture({
    label: "webgpu-empty-1x1",
    size: { width: 1, height: 1 },
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture: emptyTexture }, new Uint8Array([0, 0, 0, 0]), { bytesPerRow: 4 }, { width: 1, height: 1 });
  const emptyView = emptyTexture.createView();

  const frameUniformBuffer = device.createBuffer({
    label: "world-frame-uniform",
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const frameUniformData = new Float32Array(4);

  let tileStorageBuffer = device.createBuffer({
    label: "ground-tile-instances",
    size: 64 * TILE_INSTANCE_WORDS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  let tileInstanceFloats = new Float32Array(64 * TILE_INSTANCE_WORDS);
  let tileInstanceUints = new Uint32Array(tileInstanceFloats.buffer);

  let instancedSpriteBuffer = device.createBuffer({
    label: "world-instanced-sprites",
    size: 256 * SPRITE_INSTANCE_WORDS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  let instancedSpriteFloats = new Float32Array(256 * SPRITE_INSTANCE_WORDS);
  let instancedSpriteUints = new Uint32Array(instancedSpriteFloats.buffer);

  let colorQuadBuffer = device.createBuffer({
    label: "world-color-quads",
    size: 256 * COLOR_QUAD_FLOATS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  let colorQuadFloats = new Float32Array(256 * COLOR_QUAD_FLOATS);

  const touchDevice = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const tilePool = createWebGPUTilePool(device, touchDevice ? 32 : 64, touchDevice ? 16 : 48);
  const bridge = createExternalSourceBridge();
  const spriteTextures = new Map<StaticWorldSpriteSource, CachedSpriteTex>();
  const spriteBindGroups = new Map<string, GPUBindGroup>();
  let nextInstancedTexId = 1;

  let groundBindGroup: GPUBindGroup | null = null;
  let instancedSpritePassBG = buildInstancedSpritePassBG();
  let colorBindGroup = buildColorBindGroup();

  let stencilTexture: GPUTexture | null = null;
  let stencilView: GPUTextureView | null = null;
  let lastWidth = 0;
  let lastHeight = 0;
  let lastDpr = 0;
  let enabled = true;
  let lost = false;
  let pending: PendingFrame | null = null;

  if (!isolated && spritePass) {
    (window as unknown as { __worldSpriteTextures?: unknown }).__worldSpriteTextures = spritePass.stats;
  }

  function buildInstancedSpritePassBG() {
    return device.createBindGroup({
      label: "instanced-sprite-pass-bg",
      layout: instancedSpritePassLayout,
      entries: [
        { binding: 0, resource: { buffer: frameUniformBuffer } },
        { binding: 1, resource: { buffer: instancedSpriteBuffer } },
        { binding: 2, resource: nearestSampler },
      ],
    });
  }

  function buildColorBindGroup() {
    return device.createBindGroup({
      label: "color-quad-bg",
      layout: colorBindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: frameUniformBuffer } },
        { binding: 1, resource: { buffer: colorQuadBuffer } },
      ],
    });
  }

  function rebuildGroundBindGroup(tileView: GPUTextureView) {
    groundBindGroup = device.createBindGroup({
      label: "ground-bg",
      layout: groundBindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: frameUniformBuffer } },
        { binding: 1, resource: { buffer: tileStorageBuffer } },
        { binding: 2, resource: groundLinearSampler },
        { binding: 3, resource: tileView },
      ],
    });
  }

  function ensureTileStorage(tileCount: number) {
    const neededWords = Math.max(TILE_INSTANCE_WORDS, tileCount * TILE_INSTANCE_WORDS);
    const neededBytes = neededWords * 4;
    if (neededWords > tileInstanceFloats.length) {
      let next = tileInstanceFloats.length;
      while (next < neededWords) next *= 2;
      tileInstanceFloats = new Float32Array(next);
      tileInstanceUints = new Uint32Array(tileInstanceFloats.buffer);
    }
    if (neededBytes > tileStorageBuffer.size) {
      let next = tileStorageBuffer.size;
      while (next < neededBytes) next *= 2;
      tileStorageBuffer.destroy();
      tileStorageBuffer = device.createBuffer({
        label: "ground-tile-instances",
        size: next,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      groundBindGroup = null;
    }
  }

  function ensureInstancedSpriteStorage(count: number) {
    const neededWords = Math.max(SPRITE_INSTANCE_WORDS, count * SPRITE_INSTANCE_WORDS);
    const neededBytes = neededWords * 4;
    if (neededWords > instancedSpriteFloats.length) {
      let next = instancedSpriteFloats.length;
      while (next < neededWords) next *= 2;
      instancedSpriteFloats = new Float32Array(next);
      instancedSpriteUints = new Uint32Array(instancedSpriteFloats.buffer);
    }
    if (neededBytes > instancedSpriteBuffer.size) {
      let next = instancedSpriteBuffer.size;
      while (next < neededBytes) next *= 2;
      instancedSpriteBuffer.destroy();
      instancedSpriteBuffer = device.createBuffer({
        label: "world-instanced-sprites",
        size: next,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      instancedSpritePassBG = buildInstancedSpritePassBG();
    }
  }

  function ensureColorQuadStorage(count: number) {
    const neededFloats = Math.max(COLOR_QUAD_FLOATS, count * COLOR_QUAD_FLOATS);
    const neededBytes = neededFloats * 4;
    if (neededFloats > colorQuadFloats.length) {
      let next = colorQuadFloats.length;
      while (next < neededFloats) next *= 2;
      colorQuadFloats = new Float32Array(next);
    }
    if (neededBytes > colorQuadBuffer.size) {
      let next = colorQuadBuffer.size;
      while (next < neededBytes) next *= 2;
      colorQuadBuffer.destroy();
      colorQuadBuffer = device.createBuffer({
        label: "world-color-quads",
        size: next,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      colorBindGroup = buildColorBindGroup();
    }
  }

  function spriteTextureFor(source: StaticWorldSpriteSource): CachedSpriteTex | null {
    const cached = spriteTextures.get(source);
    if (cached) return cached;
    const resolved = bridge.resolve(source);
    if (!resolved) return null;
    const { external, width, height } = resolved;
    const texture = device.createTexture({
      label: "world-instanced-sprite-tex",
      size: { width, height },
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture(
      { source: external },
      { texture, premultipliedAlpha: true },
      { width, height },
    );
    const entry = { id: nextInstancedTexId++, texture, view: texture.createView() };
    spriteTextures.set(source, entry);
    return entry;
  }

  function ensureStencilTexture(backingWidth: number, backingHeight: number) {
    if (!stencilFormat) return;
    if (stencilTexture && stencilTexture.width === backingWidth && stencilTexture.height === backingHeight) return;
    stencilTexture?.destroy();
    stencilTexture = device.createTexture({
      label: "world-stencil",
      size: { width: backingWidth, height: backingHeight },
      format: stencilFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    stencilView = stencilTexture.createView();
  }

  function discardPending() {
    if (!pending) return;
    try { pending.pass.end(); } catch { /* pass already ended */ }
    pending = null;
  }

  function submitPending() {
    if (!pending) return;
    const active = pending;
    pending = null;
    active.pass.end();
    device.queue.submit([active.encoder.finish()]);
  }

  function drawInstancedSprites(pass: GPURenderPassEncoder, frame: StaticWorldLayerFrame) {
    const sprites = frame.sprites;
    if (!sprites?.length) return;
    ensureInstancedSpriteStorage(sprites.length);

    // Pack instanced sprites into multi-texture runs of up to 8 textures per draw call.
    const runs: { first: number; count: number; views: GPUTextureView[]; key: string }[] = [];
    let currentViews: GPUTextureView[] = [];
    let currentIds: number[] = [];
    let currentSlots = new Map<StaticWorldSpriteSource, number>();
    let currentFirst = 0;
    let currentCount = 0;
    let instanceIndex = 0;

    const flushRun = () => {
      if (currentCount <= 0) return;
      const padded = new Array<GPUTextureView>(WEBGPU_SPRITE_TEXTURE_SLOTS);
      for (let i = 0; i < WEBGPU_SPRITE_TEXTURE_SLOTS; i += 1) {
        padded[i] = i < currentViews.length ? currentViews[i] : emptyView;
      }
      runs.push({ first: currentFirst, count: currentCount, views: padded, key: currentIds.join(",") });
      currentViews = [];
      currentIds = [];
      currentSlots = new Map();
      currentFirst = instanceIndex;
      currentCount = 0;
    };

    for (const sprite of sprites) {
      let slot = currentSlots.get(sprite.source);
      if (slot === undefined) {
        if (currentViews.length >= WEBGPU_SPRITE_TEXTURE_SLOTS) flushRun();
        const entry = spriteTextureFor(sprite.source);
        if (!entry) throw new Error("Could not upload instanced world sprite texture");
        slot = currentViews.length;
        currentViews.push(entry.view);
        currentIds.push(entry.id);
        currentSlots.set(sprite.source, slot);
      }
      const base = instanceIndex * SPRITE_INSTANCE_WORDS;
      instancedSpriteFloats[base] = sprite.left * frame.zoom;
      instancedSpriteFloats[base + 1] = sprite.top * frame.zoom;
      instancedSpriteFloats[base + 2] = sprite.width * frame.zoom;
      instancedSpriteFloats[base + 3] = sprite.height * frame.zoom;
      instancedSpriteFloats[base + 4] = sprite.rotation ?? 0;
      instancedSpriteUints[base + 5] = slot;
      instancedSpriteUints[base + 6] = 0;
      instancedSpriteUints[base + 7] = 0;
      instanceIndex += 1;
      currentCount += 1;
    }
    flushRun();
    if (!instanceIndex) return;

    device.queue.writeBuffer(instancedSpriteBuffer, 0, instancedSpriteFloats.buffer, 0, instanceIndex * SPRITE_INSTANCE_WORDS * 4);
    pass.setPipeline(instancedSpritePipeline);
    pass.setBindGroup(0, instancedSpritePassBG);
    for (const run of runs) {
      let texGroup = spriteBindGroups.get(run.key);
      if (!texGroup) {
        if (spriteBindGroups.size >= 64) spriteBindGroups.clear();
        texGroup = device.createBindGroup({
          label: "instanced-sprite-tex-bg",
          layout: instancedSpriteTexLayout,
          entries: run.views.map((resource, binding) => ({ binding, resource })),
        });
        spriteBindGroups.set(run.key, texGroup);
      }
      pass.setBindGroup(1, texGroup);
      pass.draw(6, run.count, 0, run.first);
    }
  }

  function drawColorQuads(pass: GPURenderPassEncoder, frame: StaticWorldLayerFrame) {
    const quads = frame.colorQuads;
    if (!quads?.length) return;
    ensureColorQuadStorage(quads.length);
    for (let i = 0; i < quads.length; i += 1) {
      const q = quads[i];
      const base = i * COLOR_QUAD_FLOATS;
      colorQuadFloats[base] = q.left * frame.zoom;
      colorQuadFloats[base + 1] = q.top * frame.zoom;
      colorQuadFloats[base + 2] = q.width * frame.zoom;
      colorQuadFloats[base + 3] = q.height * frame.zoom;
      colorQuadFloats[base + 4] = q.color[0];
      colorQuadFloats[base + 5] = q.color[1];
      colorQuadFloats[base + 6] = q.color[2];
      colorQuadFloats[base + 7] = Math.max(0, Math.min(1, q.opacity));
    }
    device.queue.writeBuffer(colorQuadBuffer, 0, colorQuadFloats.buffer, 0, quads.length * COLOR_QUAD_FLOATS * 4);
    pass.setPipeline(colorPipeline);
    pass.setBindGroup(0, colorBindGroup);
    pass.draw(6, quads.length, 0, 0);
  }

  function clearTextures() {
    tilePool.clear();
    for (const entry of spriteTextures.values()) entry.texture.destroy();
    spriteTextures.clear();
    spriteBindGroups.clear();
    spritePass?.clear();
  }

  function disable(deferClear = false) {
    if (!enabled) return;
    enabled = false;
    discardPending();
    if (!deferClear) {
      try { clearTextures(); } catch { /* device already lost */ }
    }
    canvas.hidden = true;
    if (!isolated) {
      document.body.classList.remove("has-webgl-world");
      if (document.documentElement.dataset.worldRenderer === "webgpu") {
        document.documentElement.dataset.worldRenderer = "canvas2d";
      }
    }
  }

  const reset = (detail: "lost" | "restored") => {
    if (!isolated) window.dispatchEvent(new CustomEvent(STATIC_WORLD_LAYER_RESET_EVENT, { detail }));
  };
  const failWebGPU = (reason: string) => {
    if (lost) return;
    lost = true;
    console.warn("WildStat WebGPU fallback:", reason);
    if (!isolated && typeof document !== "undefined") {
      document.documentElement.dataset.webgpuFallback = reason.slice(0, 120);
    }
    disable();
    reset("lost");
  };
  (device as unknown as { addEventListener?: (type: string, cb: (event: { error?: { message?: string } }) => void) => void })
    .addEventListener?.("uncapturederror", (event) => {
      failWebGPU(event?.error?.message ?? "uncaptured GPU error");
    });
  void device.lost.then((info) => {
    if (info.reason === "destroyed") return;
    failWebGPU(info.message || "device lost");
  });

  function render(frame: StaticWorldLayerFrame) {
    if (!enabled || lost) return false;
    discardPending();
    try {
      const backingWidth = Math.max(1, Math.round(frame.width * frame.dpr));
      const backingHeight = Math.max(1, Math.round(frame.height * frame.dpr));
      if (frame.width !== lastWidth || frame.height !== lastHeight || frame.dpr !== lastDpr) {
        canvas.width = backingWidth;
        canvas.height = backingHeight;
        canvas.style.width = `${frame.width}px`;
        canvas.style.height = `${frame.height}px`;
        lastWidth = frame.width;
        lastHeight = frame.height;
        lastDpr = frame.dpr;
      }
      ensureStencilTexture(backingWidth, backingHeight);
      canvas.hidden = false;

      const swapView = context.getCurrentTexture().createView();
      const [red, green, blue] = parseHexColor(frame.backgroundColor);

      // Use backingWidth/dpr so ground tiles, instanced sprites, and color quads share the exact
      // same NDC projection as the sprite pass even when frame.width * frame.dpr is fractional.
      frameUniformData[0] = frame.dpr > 0 ? backingWidth / frame.dpr : frame.width;
      frameUniformData[1] = frame.dpr > 0 ? backingHeight / frame.dpr : frame.height;
      device.queue.writeBuffer(frameUniformBuffer, 0, frameUniformData);

      ensureTileStorage(Math.max(1, frame.tiles.length));
      const tiles = tilePool.sync(frame.tiles, frame.width, frame.height, frame.zoom, tileInstanceFloats, tileInstanceUints,
        frame.groundWindow?.nearby);
      if (tiles.count > 0 && tiles.view) {
        if (tiles.viewChanged || !groundBindGroup) rebuildGroundBindGroup(tiles.view);
        device.queue.writeBuffer(tileStorageBuffer, 0, tileInstanceFloats.buffer, 0, tiles.count * TILE_INSTANCE_WORDS * 4);
      }

      const encoder = device.createCommandEncoder({ label: "world-frame" });
      const pass = encoder.beginRenderPass({
        label: "world-pass",
        colorAttachments: [{
          view: swapView,
          clearValue: { r: red, g: green, b: blue, a: 1 },
          loadOp: "clear",
          storeOp: "store",
        }],
        ...(stencilView ? {
          depthStencilAttachment: {
            view: stencilView,
            depthClearValue: 1,
            depthLoadOp: "clear",
            depthStoreOp: "discard",
            stencilClearValue: 0,
            stencilLoadOp: "clear",
            stencilStoreOp: "discard",
          },
        } : {}),
      });

      if (tiles.count > 0 && groundBindGroup) {
        pass.setPipeline(groundPipeline);
        pass.setBindGroup(0, groundBindGroup);
        pass.draw(6, tiles.count, 0, 0);
      }
      overlay.draw?.({ device, pass, format, stencilFormat, frame });
      drawInstancedSprites(pass, frame);
      drawColorQuads(pass, frame);

      pending = { encoder, pass, backingWidth, backingHeight, frame };
      return true;
    } catch (error) {
      console.warn("WildStat WebGPU world frame failed; falling back.", error);
      disable();
      return false;
    }
  }

  function drawSprites(recording: SpriteRecording) {
    if (!enabled || lost || !spritePass || !pending) return false;
    try {
      const f = pending.frame;
      const drawn = spritePass.draw(pending.pass, recording, pending.backingWidth, pending.backingHeight, {
        time: f.time,
        zoom: f.zoom,
        cameraX: f.cameraX,
        cameraY: f.cameraY,
        dpr: f.dpr,
        biomeTint: f.biomeTint,
        lowPerformance: f.lowPerformance,
      });
      if (!drawn) {
        discardPending();
        spritePass.clear();
        return false;
      }
      submitPending();
      return true;
    } catch (error) {
      console.warn("WildStat WebGPU world sprites failed; falling back.", error);
      disable();
      return false;
    }
  }

  function endFrame() {
    if (!pending) return;
    try {
      submitPending();
    } catch (error) {
      console.warn("WildStat WebGPU submit failed; falling back.", error);
      disable();
    }
  }

  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    disable(true);
    canvas.remove();
    bridge.dispose();
    const finishDestroy = () => {
      try { clearTextures(); } catch { /* ignore */ }
      try { tilePool.destroy(); } catch { /* ignore */ }
      try { spritePass?.destroy(); } catch { /* ignore */ }
      try { stencilTexture?.destroy(); } catch { /* ignore */ }
      try { emptyTexture.destroy(); } catch { /* ignore */ }
      try { frameUniformBuffer.destroy(); } catch { /* ignore */ }
      try { tileStorageBuffer.destroy(); } catch { /* ignore */ }
      try { instancedSpriteBuffer.destroy(); } catch { /* ignore */ }
      try { colorQuadBuffer.destroy(); } catch { /* ignore */ }
      try { context.unconfigure(); } catch { /* ignore */ }
      try { device.destroy(); } catch { /* ignore */ }
    };
    // Detach the canvas first and let submitted GPU work + the current compositor frame
    // settle before unconfiguring/destroying the WebGPU device; synchronous teardown while
    // a swapchain is presenting can stall Chromium's compositor until the user switches tabs.
    let finished = false;
    const runOnce = () => { if (!finished) { finished = true; finishDestroy(); } };
    const fallback = typeof setTimeout === "function" ? setTimeout(runOnce, 120) : undefined;
    const clearFallback = () => { if (fallback !== undefined) clearTimeout(fallback); };
    const queue = device.queue as { onSubmittedWorkDone?: () => Promise<void> } | undefined;
    const workDone = typeof queue?.onSubmittedWorkDone === "function"
      ? queue.onSubmittedWorkDone().catch(() => undefined)
      : Promise.resolve();
    void workDone.then(() => {
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => { clearFallback(); runOnce(); });
      } else {
        clearFallback();
        runOnce();
      }
    });
  }

  const info = adapter.info;
  const description = [info?.description, info?.device, info?.architecture, info?.vendor]
    .map(value => (value ?? "").trim())
    .find(Boolean) ?? "";

  if (!isolated) {
    document.body.classList.add("has-webgl-world");
    document.documentElement.dataset.worldRenderer = "webgpu";
  }

  return {
    prepare: () => enabled && !lost,
    active: () => enabled && !lost,
    activeRenderer: () => (enabled && !lost ? "webgpu" : "canvas2d"),
    hide: () => { discardPending(); canvas.hidden = true; },
    invalidate: () => { if (!lost) clearTextures(); },
    render,
    drawSprites,
    endFrame,
    spritePaths: () => Boolean(spritePass && stencilFormat),
    renderer: "webgpu",
    lost: () => lost,
    destroy,
    adapterDescription: () => description,
    overlay,
  };
}
