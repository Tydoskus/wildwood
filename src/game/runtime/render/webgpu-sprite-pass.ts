import { SPRITE_VERTEX_FLOATS, STENCIL, type SpriteBatch, type SpriteBlend, type SpriteRecording, type SpriteSource } from "./sprite-recorder";
import { canvasVersion } from "./frozen-canvas";
import { WEBGPU_SPRITE_TEXTURE_SLOTS, WORLD_SPRITE_WGSL } from "./webgpu-shaders";
import { createExternalSourceBridge } from "./webgpu-image-source";

/** A texture not drawn for this many frames is released. */
const TEXTURE_IDLE_FRAMES = 180;
/** Texture memory kept past one frame: phones and tablets close a page that holds too much. */
const touchDevice = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const TEXTURE_BUDGET_BYTES = (touchDevice ? 48 : 256) * 1024 * 1024;
/** Hard cap on live sprite GPUTextures so continuous zooming/vector rastering never accumulates thousands of dead textures. */
const MAX_TEXTURE_COUNT = touchDevice ? 192 : 384;
/** QuadMeta struct size in bytes: flags(u32), inner(f32), feather(f32), pad(f32). */
const QUAD_META_WORDS = 4;
const QUAD_META_BYTES = QUAD_META_WORDS * 4;
const MAX_CACHED_BIND_GROUPS = 256;

type SpriteTextureEntry = {
  id: number;
  texture: GPUTexture;
  view: GPUTextureView;
  usedAt: number;
  version: number;
  bytes: number;
};

export type MergedSpriteRun = {
  blend: SpriteBlend;
  stencil: number;
  scissor: readonly number[] | null;
  firstQuad: number;
  quadCount: number;
  /** Distinct sources bound to slots 0..slots.length-1 (`null` = 1x1 white). */
  sources: (SpriteSource | null)[];
  /** Original batches merged into this run, paired with their assigned texture slot. */
  entries: { batch: SpriteBatch; slot: number }[];
};

/**
 * Clamps a scissor rectangle [left, top, right, bottom] strictly into WebGPU's
 * attachment bounds [0..width] x [0..height]. Returns null when completely clipped out.
 */
export function clampWebGPUScissor(
  scissor: readonly number[],
  backingWidth: number,
  backingHeight: number,
): [number, number, number, number] | null {
  const x0 = Math.max(0, Math.min(backingWidth, Math.floor(scissor[0])));
  const y0 = Math.max(0, Math.min(backingHeight, Math.floor(scissor[1])));
  const x1 = Math.max(0, Math.min(backingWidth, Math.ceil(scissor[2])));
  const y1 = Math.max(0, Math.min(backingHeight, Math.ceil(scissor[3])));
  if (x1 <= x0 || y1 <= y0) return null;
  return [x0, y0, x1 - x0, y1 - y0];
}

function sameScissor(a: readonly number[] | null, b: readonly number[] | null) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

/**
 * Merges consecutive SpriteBatch entries that share blend, stencil, and scissor
 * into multi-texture draw runs (up to `maxSlots` distinct textures per draw call).
 * Filter (nearest/linear) and shader mode (image/radial/ring/linear) travel per-quad
 * in QuadMeta, so alternating textures and shapes no longer split draw calls.
 */
export function planSpriteRuns(
  batches: readonly SpriteBatch[],
  maxSlots = WEBGPU_SPRITE_TEXTURE_SLOTS,
): MergedSpriteRun[] {
  const runs: MergedSpriteRun[] = [];
  let current: MergedSpriteRun | null = null;
  let slotMap = new Map<SpriteSource | null, number>();

  for (const batch of batches) {
    if (batch.count <= 0) continue;
    const source = batch.source;
    const canJoin = current !== null
      && current.blend === batch.blend
      && current.stencil === batch.stencil
      && sameScissor(current.scissor, batch.scissor)
      && current.firstQuad + current.quadCount === batch.first
      && (slotMap.has(source) || current.sources.length < maxSlots);

    if (!canJoin || !current) {
      slotMap = new Map<SpriteSource | null, number>();
      slotMap.set(source, 0);
      current = {
        blend: batch.blend,
        stencil: batch.stencil,
        scissor: batch.scissor,
        firstQuad: batch.first,
        quadCount: batch.count,
        sources: [source],
        entries: [{ batch, slot: 0 }],
      };
      runs.push(current);
      continue;
    }

    let slot = slotMap.get(source);
    if (slot === undefined) {
      slot = current.sources.length;
      slotMap.set(source, slot);
      current.sources.push(source);
    }
    current.entries.push({ batch, slot });
    current.quadCount += batch.count;
  }

  return runs;
}

function stencilStateFor(step: number, format: GPUTextureFormat): GPUDepthStencilState {
  if (step === STENCIL.nonzero) {
    return {
      format,
      depthWriteEnabled: false,
      depthCompare: "always",
      stencilReadMask: 0xff,
      stencilWriteMask: 0x7f,
      stencilFront: { compare: "always", failOp: "keep", depthFailOp: "keep", passOp: "increment-wrap" },
      stencilBack: { compare: "always", failOp: "keep", depthFailOp: "keep", passOp: "decrement-wrap" },
    };
  }
  if (step === STENCIL.evenodd) {
    const face: GPUStencilFaceState = { compare: "always", failOp: "keep", depthFailOp: "keep", passOp: "invert" };
    return { format, depthWriteEnabled: false, depthCompare: "always", stencilReadMask: 0xff, stencilWriteMask: 0x7f, stencilFront: face, stencilBack: face };
  }
  if (step === STENCIL.union) {
    const face: GPUStencilFaceState = { compare: "always", failOp: "keep", depthFailOp: "keep", passOp: "replace" };
    return { format, depthWriteEnabled: false, depthCompare: "always", stencilReadMask: 0xff, stencilWriteMask: 0x7f, stencilFront: face, stencilBack: face };
  }
  if (step === STENCIL.edge) {
    const face: GPUStencilFaceState = { compare: "equal", failOp: "keep", depthFailOp: "keep", passOp: "invert" };
    return { format, depthWriteEnabled: false, depthCompare: "always", stencilReadMask: 0xff, stencilWriteMask: 0x80, stencilFront: face, stencilBack: face };
  }
  if (step === STENCIL.cover) {
    const face: GPUStencilFaceState = { compare: "not-equal", failOp: "zero", depthFailOp: "zero", passOp: "zero" };
    return { format, depthWriteEnabled: false, depthCompare: "always", stencilReadMask: 0x7f, stencilWriteMask: 0xff, stencilFront: face, stencilBack: face };
  }
  const passThrough: GPUStencilFaceState = { compare: "always", failOp: "keep", depthFailOp: "keep", passOp: "keep" };
  return { format, depthWriteEnabled: false, depthCompare: "always", stencilReadMask: 0xff, stencilWriteMask: 0x00, stencilFront: passThrough, stencilBack: passThrough };
}

function colorTargetFor(format: GPUTextureFormat, blend: SpriteBlend, stencilStep: number): GPUColorTargetState {
  const writeMask = stencilStep === STENCIL.nonzero || stencilStep === STENCIL.evenodd || stencilStep === STENCIL.union
    ? 0
    : GPUColorWrite.ALL;
  const blendState = blend === "add"
    ? {
      color: { srcFactor: "one" as const, dstFactor: "one" as const, operation: "add" as const },
      alpha: { srcFactor: "one" as const, dstFactor: "one" as const, operation: "add" as const },
    }
    : {
      color: { srcFactor: "one" as const, dstFactor: "one-minus-src-alpha" as const, operation: "add" as const },
      alpha: { srcFactor: "one" as const, dstFactor: "one-minus-src-alpha" as const, operation: "add" as const },
    };
  return { format, blend: blendState, writeMask };
}

/**
 * Draws a SpriteRecording inside a WebGPU render pass with multi-texture batching
 * (up to 8 textures + both samplers per draw call) and pre-compiled stencil pipelines.
 */
export async function createWebGPUSpritePass(
  device: GPUDevice,
  format: GPUTextureFormat,
  stencilFormat: GPUTextureFormat | null,
) {
  const module = device.createShaderModule({ label: "world-sprite-wgsl", code: WORLD_SPRITE_WGSL });
  const passGroupLayout = device.createBindGroupLayout({
    label: "world-sprite-pass-bgl",
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
    ],
  });
  const textureGroupLayout = device.createBindGroupLayout({
    label: "world-sprite-textures-bgl",
    entries: Array.from({ length: WEBGPU_SPRITE_TEXTURE_SLOTS }, (_, binding) => ({
      binding,
      visibility: GPUShaderStage.FRAGMENT,
      texture: { sampleType: "float" as const },
    })),
  });
  const pipelineLayout = device.createPipelineLayout({
    label: "world-sprite-layout",
    bindGroupLayouts: [passGroupLayout, textureGroupLayout],
  });

  // Pre-compile every needed blend x stencil pipeline asynchronously to avoid first-frame shader stalls.
  const pipelines = new Map<string, GPURenderPipeline>();
  const blends: readonly SpriteBlend[] = ["normal", "add"];
  const steps = stencilFormat
    ? [0, STENCIL.nonzero, STENCIL.evenodd, STENCIL.union, STENCIL.edge, STENCIL.cover]
    : [0];
  await Promise.all(blends.flatMap(blend => steps.map(async step => {
    const pipeline = await device.createRenderPipelineAsync({
      label: `world-sprite-${blend}-s${step}`,
      layout: pipelineLayout,
      vertex: { module, entryPoint: "vs_main" },
      fragment: { module, entryPoint: "fs_main", targets: [colorTargetFor(format, blend, step)] },
      primitive: { topology: "triangle-list", frontFace: "ccw", cullMode: "none" },
      ...(stencilFormat ? { depthStencil: stencilStateFor(step, stencilFormat) } : {}),
    });
    pipelines.set(`${blend}:${step}`, pipeline);
  })));

  const nearestSampler = device.createSampler({ magFilter: "nearest", minFilter: "nearest", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
  const linearSampler = device.createSampler({ magFilter: "linear", minFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });

  // 1x1 white texture for solid quads and padding unused texture slots.
  const whiteTexture = device.createTexture({
    label: "world-sprite-white",
    size: { width: 1, height: 1 },
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture: whiteTexture }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, { width: 1, height: 1 });
  const whiteView = whiteTexture.createView();

  const passUniformBuffer = device.createBuffer({
    label: "world-sprite-uniform",
    size: 48,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const passUniformData = new Float32Array(12);

  let vertexBuffer = device.createBuffer({
    label: "world-sprite-vertices",
    size: 65_536,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  let metaBuffer = device.createBuffer({
    label: "world-sprite-meta",
    size: 16_384,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  let metaWords = new Uint32Array(4096);
  let metaFloats = new Float32Array(metaWords.buffer);
  let passBindGroup = buildPassBindGroup();

  function buildPassBindGroup() {
    return device.createBindGroup({
      label: "world-sprite-pass-bg",
      layout: passGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: passUniformBuffer } },
        { binding: 1, resource: { buffer: vertexBuffer } },
        { binding: 2, resource: { buffer: metaBuffer } },
        { binding: 3, resource: nearestSampler },
        { binding: 4, resource: linearSampler },
      ],
    });
  }

  function ensureBuffers(quadCount: number) {
    const neededVertexBytes = Math.max(16, quadCount * 4 * SPRITE_VERTEX_FLOATS * 4);
    const neededMetaBytes = Math.max(16, quadCount * QUAD_META_BYTES);
    let rebuilt = false;
    if (neededVertexBytes > vertexBuffer.size) {
      let next = vertexBuffer.size;
      while (next < neededVertexBytes) next *= 2;
      vertexBuffer.destroy();
      vertexBuffer = device.createBuffer({ label: "world-sprite-vertices", size: next, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      rebuilt = true;
    }
    if (neededMetaBytes > metaBuffer.size) {
      let next = metaBuffer.size;
      while (next < neededMetaBytes) next *= 2;
      metaBuffer.destroy();
      metaBuffer = device.createBuffer({ label: "world-sprite-meta", size: next, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      rebuilt = true;
    }
    if (quadCount * QUAD_META_WORDS > metaWords.length) {
      let next = metaWords.length;
      while (next < quadCount * QUAD_META_WORDS) next *= 2;
      metaWords = new Uint32Array(next);
      metaFloats = new Float32Array(metaWords.buffer);
    }
    if (rebuilt) passBindGroup = buildPassBindGroup();
  }

  const textures = new Map<SpriteSource, SpriteTextureEntry>();
  const bindGroupCache = new Map<string, GPUBindGroup>();
  const bridge = createExternalSourceBridge();
  let nextTextureId = 1;
  let textureBytes = 0;
  let frame = 0;
  const stats = {
    allocations: 0,
    bindGroups: 0,
    draws: 0,
    quads: 0,
    uploads: 0,
    uploadedBytes: 0,
    evictions: 0,
    bytes: () => textureBytes,
    count: () => textures.size,
    budget: TEXTURE_BUDGET_BYTES,
  };

  function forget(source: SpriteSource, entry: SpriteTextureEntry, clearGroups = true) {
    entry.texture.destroy();
    textures.delete(source);
    textureBytes -= entry.bytes;
    if (clearGroups) bindGroupCache.clear();
  }

  function textureFor(source: SpriteSource): SpriteTextureEntry {
    let entry = textures.get(source);
    const version = canvasVersion(source);
    if (!entry || entry.version !== version) {
      const resolved = bridge.resolve(source);
      if (!resolved) throw new Error("Sprite texture source is not ready for WebGPU upload");
      const { external, width, height } = resolved;
      // The minimap and atlas pages repaint in place. Keep their views and bind groups
      // valid across uploads. Only a resize needs a different texture.
      if (entry && (entry.texture.width !== width || entry.texture.height !== height)) {
        forget(source, entry);
        entry = undefined;
      }
      if (!entry) {
        const texture = device.createTexture({
          label: "world-sprite-tex",
          size: { width, height },
          format: "rgba8unorm",
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
        });
        // Leave the version invalid until the copy succeeds, so a failed upload can retry.
        entry = { id: nextTextureId++, texture, view: texture.createView(), usedAt: frame, version: -1, bytes: width * height * 4 };
        textures.set(source, entry);
        textureBytes += entry.bytes;
        stats.allocations += 1;
      }
      device.queue.copyExternalImageToTexture(
        { source: external },
        { texture: entry.texture, premultipliedAlpha: true },
        { width, height },
      );
      entry.version = version;
      stats.uploads += 1;
      stats.uploadedBytes += entry.bytes;
    }
    entry.usedAt = frame;
    return entry;
  }

  function isDeadCanvas(source: SpriteSource) {
    return typeof HTMLCanvasElement !== "undefined" && source instanceof HTMLCanvasElement && (source.width === 0 || source.height === 0);
  }

  function releaseIdle(idleFrames: number) {
    let evicted = false;
    for (const [source, entry] of textures) {
      if (entry.usedAt < frame && (frame - entry.usedAt >= idleFrames || isDeadCanvas(source))) {
        forget(source, entry, false);
        evicted = true;
      }
    }
    if (textureBytes > TEXTURE_BUDGET_BYTES || textures.size > MAX_TEXTURE_COUNT) {
      const idle = [...textures].filter(([, entry]) => entry.usedAt < frame).sort((a, b) => a[1].usedAt - b[1].usedAt);
      for (const [source, entry] of idle) {
        if (textureBytes <= TEXTURE_BUDGET_BYTES && textures.size <= MAX_TEXTURE_COUNT) break;
        forget(source, entry, false);
        stats.evictions += 1;
        evicted = true;
      }
    }
    if (evicted) bindGroupCache.clear();
  }

  const views = new Array<GPUTextureView>(WEBGPU_SPRITE_TEXTURE_SLOTS);
  function bindGroupFor(sources: readonly (SpriteSource | null)[]) {
    let key = "";
    for (let slot = 0; slot < WEBGPU_SPRITE_TEXTURE_SLOTS; slot += 1) {
      const source = slot < sources.length ? sources[slot] : null;
      if (source) {
        const entry = textureFor(source);
        views[slot] = entry.view;
        key += `${entry.id},`;
      } else {
        views[slot] = whiteView;
        key += "0,";
      }
    }
    let group = bindGroupCache.get(key);
    if (!group) {
      if (bindGroupCache.size >= MAX_CACHED_BIND_GROUPS) bindGroupCache.clear();
      group = device.createBindGroup({
        label: "world-sprite-tex-bg",
        layout: textureGroupLayout,
        entries: views.map((resource, binding) => ({ binding, resource })),
      });
      bindGroupCache.set(key, group);
      stats.bindGroups += 1;
    }
    return group;
  }

  function draw(
    pass: GPURenderPassEncoder,
    recording: SpriteRecording,
    backingWidth: number,
    backingHeight: number,
    meta: { time?: number; zoom?: number; cameraX?: number; cameraY?: number; dpr?: number; biomeTint?: readonly [number, number, number, number]; lowPerformance?: boolean } = {},
  ) {
    frame += 1;
    if (!recording.quads) return;
    ensureBuffers(recording.quads);
    const runs = planSpriteRuns(recording.batches, WEBGPU_SPRITE_TEXTURE_SLOTS);
    if (!runs.length) return;

    // Populate per-quad metadata (slot, filter, shader mode, wind sway, biome grade, and ring/radial params).
    for (const run of runs) {
      for (const { batch, slot } of run.entries) {
        const fx = batch.fx;
        const fxMode = fx?.mode ?? 0;
        const mode = fxMode !== 0 ? fxMode : batch.shape ? 7 : batch.linear ? 3 : batch.ring ? 2 : batch.radial === null ? 0 : 1;
        const smooth = batch.source !== null && batch.smooth ? 8 : 0;
        const windFlag = fx && fx.windAmp > 0 ? 128 : 0;
        const skipGrade = (fx?.skipGrade || batch.blend === "add" || batch.source === null) ? 256 : 0;
        const flags = (slot & 7) | smooth | ((mode & 7) << 4) | windFlag | skipGrade;
        const param0 = fxMode === 4 ? (fx?.extra ?? 0) : windFlag ? (fx?.windAmp ?? 0) : batch.shape?.rx ?? batch.ring?.[0] ?? batch.radial ?? 0;
        const param1 = fxMode === 4 || windFlag ? (fx?.phase ?? 0) : batch.shape?.ry ?? batch.ring?.[1] ?? 0;
        const param2 = batch.shape ? Number(batch.shape.kind === "ellipse") : fx?.gradeBoost ?? 0;
        const end = batch.first + batch.count;
        for (let quad = batch.first; quad < end; quad += 1) {
          const offset = quad * QUAD_META_WORDS;
          metaWords[offset] = flags;
          metaFloats[offset + 1] = param0;
          metaFloats[offset + 2] = param1;
          metaFloats[offset + 3] = param2;
        }
      }
    }

    const tint = meta.biomeTint;
    passUniformData[0] = backingWidth;
    passUniformData[1] = backingHeight;
    passUniformData[2] = meta.time ?? 0;
    passUniformData[3] = meta.zoom ?? 1;
    passUniformData[4] = meta.cameraX ?? 0;
    passUniformData[5] = meta.cameraY ?? 0;
    passUniformData[6] = meta.dpr ?? 1;
    passUniformData[7] = meta.lowPerformance ? 0 : 1;
    passUniformData[8] = tint?.[0] ?? 1;
    passUniformData[9] = tint?.[1] ?? 1;
    passUniformData[10] = tint?.[2] ?? 1;
    passUniformData[11] = tint?.[3] ?? 0;
    device.queue.writeBuffer(passUniformBuffer, 0, passUniformData);
    device.queue.writeBuffer(
      vertexBuffer,
      0,
      recording.vertices.buffer,
      recording.vertices.byteOffset,
      recording.quads * 4 * SPRITE_VERTEX_FLOATS * 4,
    );
    device.queue.writeBuffer(
      metaBuffer,
      0,
      metaWords.buffer,
      0,
      recording.quads * QUAD_META_BYTES,
    );

    pass.setBindGroup(0, passBindGroup);
    let activePipelineKey = "";
    let activeStencilRef = -1;
    let scissorClipped = false;

    for (const run of runs) {
      if (run.scissor) {
        const clamped = clampWebGPUScissor(run.scissor, backingWidth, backingHeight);
        if (!clamped) continue;
        pass.setScissorRect(clamped[0], clamped[1], clamped[2], clamped[3]);
        scissorClipped = true;
      } else if (scissorClipped) {
        pass.setScissorRect(0, 0, backingWidth, backingHeight);
        scissorClipped = false;
      }

      const pipelineKey = `${run.blend}:${stencilFormat ? run.stencil : 0}`;
      if (pipelineKey !== activePipelineKey) {
        const pipeline = pipelines.get(pipelineKey);
        if (!pipeline) continue;
        pass.setPipeline(pipeline);
        activePipelineKey = pipelineKey;
      }
      if (stencilFormat) {
        const ref = run.stencil === STENCIL.union ? 1 : 0;
        if (ref !== activeStencilRef) {
          pass.setStencilReference(ref);
          activeStencilRef = ref;
        }
      }

      pass.setBindGroup(1, bindGroupFor(run.sources));
      pass.draw(run.quadCount * 6, 1, run.firstQuad * 6, 0);
      stats.draws += 1;
      stats.quads += run.quadCount;
    }

    if (scissorClipped) pass.setScissorRect(0, 0, backingWidth, backingHeight);
    if (frame % 30 === 0 || textureBytes > TEXTURE_BUDGET_BYTES || textures.size > MAX_TEXTURE_COUNT) releaseIdle(TEXTURE_IDLE_FRAMES);
  }

  function clear() {
    for (const entry of textures.values()) entry.texture.destroy();
    textures.clear();
    bindGroupCache.clear();
    textureBytes = 0;
  }

  function destroy() {
    clear();
    whiteTexture.destroy();
    passUniformBuffer.destroy();
    vertexBuffer.destroy();
    metaBuffer.destroy();
    bridge.dispose();
  }

  return {
    draw,
    clear,
    destroy,
    stats,
    textureCount: () => textures.size,
  };
}

export type WebGPUSpritePass = Awaited<ReturnType<typeof createWebGPUSpritePass>>;
