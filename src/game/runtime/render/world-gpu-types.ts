/// <reference path="./webgpu.d.ts" />
import type { SpriteRecording } from "./sprite-recorder";
import type { WorldRendererSetting } from "./gpu-power-preference";

export type WorldRendererKind = "webgpu" | "webgl" | "canvas2d";

export type StaticWorldTileFrame = {
  key: string;
  source: HTMLCanvasElement | ImageBitmap;
  left: number;
  top: number;
  width: number;
  height: number;
};

/** Already painted neighbors within the peak visible tile budget at this zoom. */
export type GroundTileWindow = {
  size: number;
  capacity: number;
  nearby: readonly Pick<StaticWorldTileFrame, "key" | "source">[];
};

export type StaticWorldSpriteSource = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

export type StaticWorldSpriteFrame = {
  source: StaticWorldSpriteSource;
  left: number;
  top: number;
  width: number;
  height: number;
  rotation?: number;
};

export type StaticWorldColorQuadFrame = {
  left: number;
  top: number;
  width: number;
  height: number;
  color: readonly [number, number, number];
  opacity: number;
};

export type StaticWorldLayerFrame = {
  backgroundColor: string;
  width: number;
  height: number;
  dpr: number;
  zoom: number;
  time?: number;
  cameraX?: number;
  cameraY?: number;
  biomeTint?: readonly [number, number, number, number];
  lowPerformance?: boolean;
  tiles: StaticWorldTileFrame[];
  groundWindow?: GroundTileWindow;
  sprites?: readonly StaticWorldSpriteFrame[];
  colorQuads?: readonly StaticWorldColorQuadFrame[];
};

/** Drawn right after the ground's tiles on a WebGL layer; false when it could not draw, so the canvas does. */
export type StaticWorldGroundOverlay = (gl: WebGLRenderingContext, frame: StaticWorldLayerFrame) => boolean;

/** Context handed to a ground overlay running inside the unified WebGPU world render pass. */
export type WebGPUGroundOverlayContext = {
  device: GPUDevice;
  pass: GPURenderPassEncoder;
  format: GPUTextureFormat;
  stencilFormat: GPUTextureFormat | null;
  frame: StaticWorldLayerFrame;
};

/** Drawn right after the ground's tiles inside the WebGPU pass; false when it could not draw, so the canvas does. */
export type WebGPUGroundOverlay = (context: WebGPUGroundOverlayContext) => boolean;

/** Backend-neutral ground overlay: each GPU backend calls its matching drawer. */
export type WorldGroundOverlay = {
  webgl?: StaticWorldGroundOverlay | null;
  webgpu?: WebGPUGroundOverlay | null;
};

export type StaticWorldLayer = {
  /** Sets a WebGL ground overlay (kept for existing callers and tests). */
  setGroundOverlay?: (overlay: StaticWorldGroundOverlay | null) => void;
  /** Sets backend-specific ground overlays (WebGPU + WebGL); kept across rebuilds and fallback switches. */
  setWorldGroundOverlay?: (overlay: WorldGroundOverlay | null) => void;
  prepare: () => boolean;
  /** Resolves once async GPU initialization (WebGPU) has settled onto an active backend. */
  ready?: () => Promise<WorldRendererKind>;
  active: () => boolean;
  /** The backend currently drawing frames ("webgpu", "webgl", or "canvas2d"). */
  activeRenderer?: () => WorldRendererKind;
  hide: () => void;
  invalidate: () => void;
  render: (frame: StaticWorldLayerFrame) => boolean;
  /** Draws recorded world sprites over this frame's render(); false when it could not, so the canvas does. */
  drawSprites?: (recording: SpriteRecording) => boolean;
  /** Submits a staged single-pass frame when drawSprites() was not called (e.g. sprites off or fallback). */
  endFrame?: () => void;
  /** Whether drawSprites can draw paths, which needs a stencil buffer. */
  spritePaths?: () => boolean;
  hudInstances?: () => boolean;
  renderer: "webgpu" | "webgl";
  /** Rebuilds a layer whose GPU context/device was lost, on a fresh canvas; true when GPU is drawing again. */
  recover?: () => boolean;
  /** Makes the layer again on a fresh context/device (e.g. Dedicated GPU setting changed). */
  rebuild?: () => boolean;
  /** Legacy boolean toggle: off hands the whole world to Canvas 2D, on restores Auto. */
  setWanted?: (on: boolean) => void;
  /** Explicit Graphics Renderer setting ("auto" | "webgl" | "canvas"). */
  setRendererMode?: (mode: WorldRendererSetting) => void;
  /** Permanently releases GPU resources and removes the backing canvas (used by isolated replay views). */
  destroy?: () => void;
};

/**
 * Sent on window when the world layer's GPU context/device is lost ("lost"),
 * comes back ("restored"), or upgrades/switches backend, so the renderer redraws
 * every ground tile.
 */
export const STATIC_WORLD_LAYER_RESET_EVENT = "wildstat:static-world-layer-reset";
