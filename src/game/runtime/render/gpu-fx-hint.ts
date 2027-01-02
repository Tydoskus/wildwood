import type { WorldRendererKind } from "./world-gpu-types";

/** Both GPU passes support portals. Sway, lighting and equipment finishes are WebGPU-only. */
export const GPU_FX_MODE = {
  normal: 0,
  portalVortex: 4,
  galaxy: 5,
  diamondGalaxy: 6,
} as const;

export type GpuFxMode = typeof GPU_FX_MODE[keyof typeof GPU_FX_MODE];

export type GpuFxState = {
  /** Shader material override (0 = normal, 4 = procedural portal vortex, 5 = Galaxy, 6 = Diamond Galaxy). */
  mode: GpuFxMode;
  /** Non-zero sways the top two quad corners in the vertex shader (world px amplitude). */
  windAmp: number;
  /** World-space phase seed for foliage sway or portal swirl. */
  phase: number;
  /** 1 = skip biome color grading (HUD/text/glows); 0 = normal; >0 boost in gradeBoost. */
  skipGrade: boolean;
  /** Extra biome-tint weight (0 = default, e.g. 0.55 for neutral stone portal arches). */
  gradeBoost: number;
  /** Optional extra parameter (e.g. 1 for Night Forest void portal, 0 for colored portal). */
  extra: number;
};

let backend: WorldRendererKind | null = null;
let frame = 0;
export function spriteRecordingFrame() { return frame; }
let currentFx: GpuFxState | null = null;

export function setSpriteRecordingBackend(renderer: WorldRendererKind | null) {
  if (renderer !== null) frame++;
  backend = renderer;
  currentFx = null;
}

export function isWebGPUSpriteRecording() {
  return backend === "webgpu";
}

export function isGpuSpriteRecording() {
  return backend === "webgpu" || backend === "webgl";
}

export function activeGpuFx(): GpuFxState | null {
  return currentFx;
}

function runWithFx<T>(next: GpuFxState, fn: () => T): T {
  const previous = currentFx;
  currentFx = next;
  try {
    return fn();
  } finally {
    currentFx = previous;
  }
}

/** Sways the top edge of foliage sprites gently in the WGSL vertex shader, anchored at the trunk base. */
export function withWindSway<T>(worldX: number, worldY: number, amplitudePx: number, fn: () => T): T {
  if (!isWebGPUSpriteRecording() || !(amplitudePx > 0)) return fn();
  return runWithFx({
    mode: GPU_FX_MODE.normal,
    windAmp: amplitudePx,
    phase: worldX * 0.0085 + worldY * 0.0055,
    skipGrade: false,
    gradeBoost: currentFx?.gradeBoost ?? 0,
    extra: 0,
  }, fn);
}

/** Renders Galaxy or Diamond Galaxy equipment with live 60 FPS WGSL cosmic parallax instead of CPU repaints. */
export function withGpuGalaxyFinish<T>(finish: "GALAXY" | "DIAMOND_GALAXY", fn: () => T): T {
  if (!isWebGPUSpriteRecording()) return fn();
  return runWithFx({
    mode: finish === "DIAMOND_GALAXY" ? GPU_FX_MODE.diamondGalaxy : GPU_FX_MODE.galaxy,
    windAmp: 0,
    phase: 0,
    skipGrade: true,
    gradeBoost: 0,
    extra: 0,
  }, fn);
}

/** Draws a procedural portal vortex with feathered base inside a fillRect quad. */
export function withGpuPortalVortex<T>(isVoid: boolean, phase: number, fn: () => T): T {
  if (!isGpuSpriteRecording()) return fn();
  return runWithFx({
    mode: GPU_FX_MODE.portalVortex,
    windAmp: 0,
    phase,
    skipGrade: true,
    gradeBoost: 0,
    extra: isVoid ? 1 : 0,
  }, fn);
}

/** Boosts subtle biome lighting integration on neutral stone structures (like portal arches). */
export function withBiomeGradeBoost<T>(boost: number, fn: () => T): T {
  if (!isWebGPUSpriteRecording() || !(boost > 0)) return fn();
  return runWithFx({
    mode: GPU_FX_MODE.normal,
    windAmp: 0,
    phase: 0,
    skipGrade: false,
    gradeBoost: boost,
    extra: 0,
  }, fn);
}

/** Skips biome color grading for screen-space HUD overlays (minimap, damage numbers, labels). */
export function withoutBiomeGrade<T>(fn: () => T): T {
  if (!isWebGPUSpriteRecording()) return fn();
  return runWithFx({
    mode: GPU_FX_MODE.normal,
    windAmp: 0,
    phase: 0,
    skipGrade: true,
    gradeBoost: 0,
    extra: 0,
  }, fn);
}
