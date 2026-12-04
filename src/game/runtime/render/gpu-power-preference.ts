/**
 * Which graphics card and rendering backend the world asks for:
 * - Dedicated GPU is off by default (a dedicated card costs heat/battery on laptops).
 * - Graphics Renderer defaults to "auto" (WebGPU -> WebGL -> Canvas 2D; WebGL on iOS/iPadOS),
 *   with explicit "webgpu", "webgl", and "canvas" overrides in Settings.
 */
export const DEDICATED_GPU_KEY = "wildstat-dedicated-gpu-v1";

export function dedicatedGpuWanted() {
  try { return localStorage.getItem(DEDICATED_GPU_KEY) === "true"; } catch { return false; }
}

/** Legacy boolean key from before the explicit Graphics Renderer setting. */
export const WEBGL_WORLD_KEY = "wildstat-webgl-world-v1";
/** Explicit Graphics Renderer setting: "auto", "webgpu", "webgl", or "canvas". */
export const WORLD_RENDERER_KEY = "wildstat-world-renderer-v1";

export type WorldRendererSetting = "auto" | "webgpu" | "webgl" | "canvas";
export type RequestedWorldRenderer = "webgpu" | "webgl" | "canvas" | null;

const RENDERER_ORDER: readonly WorldRendererSetting[] = ["auto", "webgpu", "webgl", "canvas"];

export function parseWorldRendererSetting(raw: string | null | undefined): WorldRendererSetting | null {
  if (raw === "auto" || raw === "webgpu" || raw === "webgl" || raw === "canvas") return raw;
  return null;
}

export function worldRendererSetting(): WorldRendererSetting {
  try {
    const explicit = parseWorldRendererSetting(localStorage.getItem(WORLD_RENDERER_KEY));
    if (explicit) return explicit;
    return localStorage.getItem(WEBGL_WORLD_KEY) === "false" ? "canvas" : "auto";
  } catch {
    return "auto";
  }
}

export function writeWorldRendererSetting(mode: WorldRendererSetting) {
  try {
    localStorage.setItem(WORLD_RENDERER_KEY, mode);
    localStorage.setItem(WEBGL_WORLD_KEY, String(mode !== "canvas"));
  } catch { /* storage blocked */ }
}

export function nextWorldRendererSetting(mode: WorldRendererSetting): WorldRendererSetting {
  const index = RENDERER_ORDER.indexOf(mode);
  return RENDERER_ORDER[(index + 1) % RENDERER_ORDER.length];
}

export function worldRendererSettingLabel(mode: WorldRendererSetting): string {
  if (mode === "webgpu") return "WebGPU";
  if (mode === "webgl") return "WebGL";
  if (mode === "canvas") return "Canvas 2D";
  return "Auto";
}

export function webGLWorldWanted() {
  return worldRendererSetting() !== "canvas";
}

/** Query override (?renderer=webgpu|webgl|canvas), or null when not specified. */
export function requestedWorldRenderer(search: string): RequestedWorldRenderer {
  const value = new URLSearchParams(search).get("renderer")?.toLowerCase();
  if (value === "webgpu" || value === "webgl" || value === "canvas") return value;
  return null;
}

export function worldPowerPreference(): WebGLPowerPreference {
  return dedicatedGpuWanted() ? "high-performance" : "default";
}

export function webGPUPowerPreference(): "high-performance" | undefined {
  return dedicatedGpuWanted() ? "high-performance" : undefined;
}
