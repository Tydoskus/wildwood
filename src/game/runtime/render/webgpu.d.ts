/**
 * Minimal standards-aligned WebGPU ambient declarations so the client compiles
 * strictly under TypeScript without adding a runtime dependency.
 */

declare global {
  interface GPUAdapterInfo {
    readonly vendor: string;
    readonly architecture: string;
    readonly device: string;
    readonly description: string;
    readonly isFallbackAdapter?: boolean;
  }

  interface GPURequestAdapterOptions {
    powerPreference?: "low-power" | "high-performance";
    forceFallbackAdapter?: boolean;
  }

  interface GPUDeviceLostInfo {
    readonly reason?: "unknown" | "destroyed";
    readonly message: string;
  }

  interface GPUSupportedLimits {
    readonly maxTextureDimension2D: number;
    readonly maxTextureArrayLayers: number;
    readonly maxSampledTexturesPerShaderStage: number;
    readonly minUniformBufferOffsetAlignment: number;
    readonly maxBufferSize: number;
    readonly maxStorageBufferBindingSize: number;
  }

  interface GPUDeviceDescriptor {
    label?: string;
    requiredLimits?: Record<string, number>;
  }

  interface GPUAdapter {
    readonly info?: GPUAdapterInfo;
    readonly isFallbackAdapter?: boolean;
    readonly limits: GPUSupportedLimits;
    requestDevice(descriptor?: GPUDeviceDescriptor): Promise<GPUDevice>;
  }

  interface GPU {
    requestAdapter(options?: GPURequestAdapterOptions): Promise<GPUAdapter | null>;
    getPreferredCanvasFormat(): GPUTextureFormat;
  }

  type GPUTextureFormat =
    | "r8unorm"
    | "rgba8unorm"
    | "bgra8unorm"
    | "stencil8"
    | "depth24plus-stencil8"
    | (string & {});

  interface GPUCanvasConfiguration {
    device: GPUDevice;
    format: GPUTextureFormat;
    usage?: number;
    alphaMode?: "opaque" | "premultiplied";
  }

  interface GPUCanvasContext {
    readonly canvas: HTMLCanvasElement | OffscreenCanvas;
    configure(configuration: GPUCanvasConfiguration): void;
    unconfigure(): void;
    getCurrentTexture(): GPUTexture;
  }

  interface GPUBuffer {
    readonly size: number;
    readonly usage: number;
    destroy(): void;
  }

  interface GPUTexture {
    readonly width: number;
    readonly height: number;
    readonly depthOrArrayLayers: number;
    readonly format: GPUTextureFormat;
    createView(descriptor?: GPUTextureViewDescriptor): GPUTextureView;
    destroy(): void;
  }

  interface GPUTextureViewDescriptor {
    format?: GPUTextureFormat;
    dimension?: "1d" | "2d" | "2d-array" | "cube" | "cube-array" | "3d";
    aspect?: "all" | "stencil-only" | "depth-only";
    baseMipLevel?: number;
    mipLevelCount?: number;
    baseArrayLayer?: number;
    arrayLayerCount?: number;
  }

  interface GPUTextureView {
    readonly label?: string;
  }

  interface GPUSampler {
    readonly label?: string;
  }

  interface GPUBindGroupLayout {
    readonly label?: string;
  }

  interface GPUBindGroup {
    readonly label?: string;
  }

  interface GPUPipelineLayout {
    readonly label?: string;
  }

  interface GPUShaderModule {
    readonly label?: string;
  }

  interface GPURenderPipeline {
    getBindGroupLayout(index: number): GPUBindGroupLayout;
  }

  interface GPUOrigin3D {
    x?: number;
    y?: number;
    z?: number;
  }

  interface GPUExtent3D {
    width: number;
    height?: number;
    depthOrArrayLayers?: number;
  }

  interface GPUImageCopyExternalImage {
    source: ImageBitmap | HTMLCanvasElement | OffscreenCanvas | VideoFrame;
    origin?: [number, number] | { x?: number; y?: number };
    flipY?: boolean;
  }

  interface GPUImageCopyTextureTagged {
    texture: GPUTexture;
    mipLevel?: number;
    origin?: GPUOrigin3D | [number, number, number];
    aspect?: "all" | "stencil-only" | "depth-only";
    colorSpace?: PredefinedColorSpace;
    premultipliedAlpha?: boolean;
  }

  interface GPUImageCopyTexture {
    texture: GPUTexture;
    mipLevel?: number;
    origin?: GPUOrigin3D | [number, number, number];
  }

  interface GPUImageDataLayout {
    offset?: number;
    bytesPerRow?: number;
    rowsPerImage?: number;
  }

  interface GPUQueue {
    submit(commandBuffers: readonly GPUCommandBuffer[]): void;
    writeBuffer(buffer: GPUBuffer, bufferOffset: number, data: BufferSource, dataOffset?: number, size?: number): void;
    writeTexture(destination: GPUImageCopyTexture, data: BufferSource, dataLayout: GPUImageDataLayout, size: GPUExtent3D | [number, number, number?]): void;
    copyExternalImageToTexture(source: GPUImageCopyExternalImage, destination: GPUImageCopyTextureTagged, copySize: GPUExtent3D | [number, number, number?]): void;
  }

  interface GPUCommandBuffer {
    readonly label?: string;
  }

  interface GPUColorDict {
    r: number;
    g: number;
    b: number;
    a: number;
  }

  interface GPURenderPassColorAttachment {
    view: GPUTextureView;
    clearValue?: GPUColorDict | [number, number, number, number];
    loadOp: "load" | "clear";
    storeOp: "store" | "discard";
  }

  interface GPURenderPassDepthStencilAttachment {
    view: GPUTextureView;
    depthClearValue?: number;
    depthLoadOp?: "load" | "clear";
    depthStoreOp?: "store" | "discard";
    stencilClearValue?: number;
    stencilLoadOp?: "load" | "clear";
    stencilStoreOp?: "store" | "discard";
  }

  interface GPURenderPassDescriptor {
    label?: string;
    colorAttachments: readonly GPURenderPassColorAttachment[];
    depthStencilAttachment?: GPURenderPassDepthStencilAttachment;
  }

  interface GPURenderPassEncoder {
    setPipeline(pipeline: GPURenderPipeline): void;
    setBindGroup(index: number, bindGroup: GPUBindGroup | null, dynamicOffsets?: readonly number[]): void;
    setVertexBuffer(slot: number, buffer: GPUBuffer | null, offset?: number, size?: number): void;
    setIndexBuffer(buffer: GPUBuffer, indexFormat: "uint16" | "uint32", offset?: number, size?: number): void;
    setViewport(x: number, y: number, width: number, height: number, minDepth: number, maxDepth: number): void;
    setScissorRect(x: number, y: number, width: number, height: number): void;
    setStencilReference(reference: number): void;
    draw(vertexCount: number, instanceCount?: number, firstVertex?: number, firstInstance?: number): void;
    drawIndexed(indexCount: number, instanceCount?: number, firstIndex?: number, baseVertex?: number, firstInstance?: number): void;
    end(): void;
  }

  interface GPUCommandEncoder {
    beginRenderPass(descriptor: GPURenderPassDescriptor): GPURenderPassEncoder;
    finish(): GPUCommandBuffer;
  }

  interface GPUBindGroupLayoutEntry {
    binding: number;
    visibility: number;
    buffer?: { type?: "uniform" | "storage" | "read-only-storage"; hasDynamicOffset?: boolean; minBindingSize?: number };
    sampler?: { type?: "filtering" | "non-filtering" | "comparison" };
    texture?: { sampleType?: "float" | "unfilterable-float" | "depth" | "sint" | "uint"; viewDimension?: "1d" | "2d" | "2d-array" | "cube" | "cube-array" | "3d" };
  }

  interface GPUBindGroupEntry {
    binding: number;
    resource: GPUSampler | GPUTextureView | { buffer: GPUBuffer; offset?: number; size?: number };
  }

  interface GPUBlendComponent {
    operation?: "add" | "subtract" | "reverse-subtract" | "min" | "max";
    srcFactor?: "zero" | "one" | "src" | "one-minus-src" | "src-alpha" | "one-minus-src-alpha" | "dst" | "one-minus-dst" | "dst-alpha" | "one-minus-dst-alpha";
    dstFactor?: "zero" | "one" | "src" | "one-minus-src" | "src-alpha" | "one-minus-src-alpha" | "dst" | "one-minus-dst" | "dst-alpha" | "one-minus-dst-alpha";
  }

  interface GPUColorTargetState {
    format: GPUTextureFormat;
    blend?: { color: GPUBlendComponent; alpha: GPUBlendComponent };
    writeMask?: number;
  }

  interface GPUStencilFaceState {
    compare?: "never" | "less" | "equal" | "less-equal" | "greater" | "not-equal" | "greater-equal" | "always";
    failOp?: "keep" | "zero" | "replace" | "invert" | "increment-clamp" | "decrement-clamp" | "increment-wrap" | "decrement-wrap";
    depthFailOp?: "keep" | "zero" | "replace" | "invert" | "increment-clamp" | "decrement-clamp" | "increment-wrap" | "decrement-wrap";
    passOp?: "keep" | "zero" | "replace" | "invert" | "increment-clamp" | "decrement-clamp" | "increment-wrap" | "decrement-wrap";
  }

  interface GPUDepthStencilState {
    format: GPUTextureFormat;
    depthWriteEnabled?: boolean;
    depthCompare?: "never" | "less" | "equal" | "less-equal" | "greater" | "not-equal" | "greater-equal" | "always";
    stencilFront?: GPUStencilFaceState;
    stencilBack?: GPUStencilFaceState;
    stencilReadMask?: number;
    stencilWriteMask?: number;
  }

  interface GPUVertexAttribute {
    format: "float32" | "float32x2" | "float32x3" | "float32x4" | "uint32" | "uint32x2" | "uint32x4";
    offset: number;
    shaderLocation: number;
  }

  interface GPUVertexBufferLayout {
    arrayStride: number;
    stepMode?: "vertex" | "instance";
    attributes: readonly GPUVertexAttribute[];
  }

  interface GPURenderPipelineDescriptor {
    label?: string;
    layout: GPUPipelineLayout | "auto";
    vertex: {
      module: GPUShaderModule;
      entryPoint: string;
      buffers?: readonly GPUVertexBufferLayout[];
    };
    fragment?: {
      module: GPUShaderModule;
      entryPoint: string;
      targets: readonly (GPUColorTargetState | null)[];
    };
    primitive?: {
      topology?: "point-list" | "line-list" | "line-strip" | "triangle-list" | "triangle-strip";
      cullMode?: "none" | "front" | "back";
      frontFace?: "ccw" | "cw";
    };
    depthStencil?: GPUDepthStencilState;
  }

  interface GPUError {
    readonly message: string;
  }

  interface GPUDevice {
    readonly queue: GPUQueue;
    readonly limits: GPUSupportedLimits;
    readonly lost: Promise<GPUDeviceLostInfo>;
    createBuffer(descriptor: { label?: string; size: number; usage: number; mappedAtCreation?: boolean }): GPUBuffer;
    createTexture(descriptor: { label?: string; size: GPUExtent3D | [number, number, number?]; format: GPUTextureFormat; usage: number }): GPUTexture;
    createSampler(descriptor?: {
      addressModeU?: "clamp-to-edge" | "repeat" | "mirror-repeat";
      addressModeV?: "clamp-to-edge" | "repeat" | "mirror-repeat";
      magFilter?: "nearest" | "linear";
      minFilter?: "nearest" | "linear";
    }): GPUSampler;
    createBindGroupLayout(descriptor: { label?: string; entries: readonly GPUBindGroupLayoutEntry[] }): GPUBindGroupLayout;
    createPipelineLayout(descriptor: { label?: string; bindGroupLayouts: readonly GPUBindGroupLayout[] }): GPUPipelineLayout;
    createBindGroup(descriptor: { label?: string; layout: GPUBindGroupLayout; entries: readonly GPUBindGroupEntry[] }): GPUBindGroup;
    createShaderModule(descriptor: { label?: string; code: string }): GPUShaderModule;
    createRenderPipeline(descriptor: GPURenderPipelineDescriptor): GPURenderPipeline;
    createRenderPipelineAsync(descriptor: GPURenderPipelineDescriptor): Promise<GPURenderPipeline>;
    createCommandEncoder(descriptor?: { label?: string }): GPUCommandEncoder;
    pushErrorScope?(filter: "validation" | "out-of-memory" | "internal"): void;
    popErrorScope?(): Promise<GPUError | null>;
    destroy(): void;
  }

  interface Navigator {
    readonly gpu?: GPU;
  }

  interface HTMLCanvasElement {
    getContext(contextId: "webgpu"): GPUCanvasContext | null;
  }

  var GPUBufferUsage: {
    readonly MAP_READ: number;
    readonly MAP_WRITE: number;
    readonly COPY_SRC: number;
    readonly COPY_DST: number;
    readonly INDEX: number;
    readonly VERTEX: number;
    readonly UNIFORM: number;
    readonly STORAGE: number;
    readonly INDIRECT: number;
    readonly QUERY_RESOLVE: number;
  };

  var GPUTextureUsage: {
    readonly COPY_SRC: number;
    readonly COPY_DST: number;
    readonly TEXTURE_BINDING: number;
    readonly STORAGE_BINDING: number;
    readonly RENDER_ATTACHMENT: number;
  };

  var GPUShaderStage: {
    readonly VERTEX: number;
    readonly FRAGMENT: number;
    readonly COMPUTE: number;
  };

  var GPUColorWrite: {
    readonly RED: number;
    readonly GREEN: number;
    readonly BLUE: number;
    readonly ALPHA: number;
    readonly ALL: number;
  };
}

export {};
