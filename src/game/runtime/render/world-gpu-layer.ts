import {
  requestedWorldRenderer,
  worldRendererSetting,
  type RequestedWorldRenderer,
  type WorldRendererSetting,
} from "./gpu-power-preference";
import { createWebGLStaticWorldLayer } from "./webgl-static-world-layer";
import { initializeWebGPUWorldLayer, type WebGPUWorldLayerInstance } from "./webgpu-world-layer";
import {
  STATIC_WORLD_LAYER_RESET_EVENT,
  type StaticWorldGroundOverlay,
  type StaticWorldLayer,
  type StaticWorldLayerFrame,
  type WorldGroundOverlay,
  type WorldRendererKind,
} from "./world-gpu-types";
import type { SpriteRecording } from "./sprite-recorder";

export type WorldGpuLayerDeps = {
  initWebGPU?: typeof initializeWebGPUWorldLayer;
  createWebGL?: typeof createWebGLStaticWorldLayer;
  search?: () => string;
  readSetting?: () => WorldRendererSetting;
  isAppleMobile?: () => boolean;
  /** Runs on a private backing canvas without mutating main-world body/document flags. */
  isolated?: boolean;
};

/**
 * Detects iOS / iPadOS browsers (all WebKit under the hood), where WebGPU
 * currently triggers WebKit GPUProcess crashes and black composited layers.
 */
export function isAppleMobileBrowser(
  browser: Pick<Navigator, "userAgent" | "maxTouchPoints"> & { platform?: string } | undefined = typeof navigator !== "undefined" ? navigator : undefined,
): boolean {
  if (!browser) return false;
  const agent = browser.userAgent ?? "";
  return /iPad|iPhone|iPod/.test(agent) || (browser.platform === "MacIntel" && (browser.maxTouchPoints ?? 0) > 1);
}

/**
 * Resolves the effective tier plan from the URL override (?renderer=...) and
 * the explicit in-game Graphics Renderer setting ("auto" | "webgpu" | "webgl" | "canvas").
 * Auto mode skips WebGPU on iOS/iPadOS WebKit to avoid GPUProcess crashes;
 * selecting "webgpu" (or ?renderer=webgpu) explicitly tries WebGPU everywhere.
 */
export function resolveWorldRendererPlan(
  queryOverride: RequestedWorldRenderer,
  setting: WorldRendererSetting,
  appleMobile = false,
): { tryWebGPU: boolean; tryWebGL: boolean } {
  if (queryOverride === "canvas") return { tryWebGPU: false, tryWebGL: false };
  if (queryOverride === "webgl") return { tryWebGPU: false, tryWebGL: true };
  if (queryOverride === "webgpu") return { tryWebGPU: true, tryWebGL: true };
  if (setting === "canvas") return { tryWebGPU: false, tryWebGL: false };
  if (setting === "webgl") return { tryWebGPU: false, tryWebGL: true };
  if (setting === "webgpu") return { tryWebGPU: true, tryWebGL: true };
  return { tryWebGPU: !appleMobile, tryWebGL: true };
}

/**
 * Unified world GPU layer with automatic WebGPU -> WebGL -> Canvas 2D fallback.
 *
 * Keeps the synchronous factory contract used by main.ts while initializing
 * WebGPU asynchronously in parallel with map loading. If WebGPU is unavailable,
 * rejected as a software adapter, or fails at runtime, seamlessly activates the
 * existing WebGL 1 layer (and falls back to Canvas 2D if WebGL fails).
 */
export function createWorldGpuLayer(
  overlayCanvas: HTMLCanvasElement,
  deps: WorldGpuLayerDeps = {},
): StaticWorldLayer | null {
  const getSearch = deps.search ?? (() => (typeof window !== "undefined" ? window.location.search : ""));
  const readSetting = deps.readSetting ?? worldRendererSetting;
  const initWebGPU = deps.initWebGPU ?? initializeWebGPUWorldLayer;
  const createWebGL = deps.createWebGL ?? createWebGLStaticWorldLayer;
  const appleMobile = (deps.isAppleMobile ?? (() => isAppleMobileBrowser()))();
  const isolated = Boolean(deps.isolated);

  const queryOverride = requestedWorldRenderer(getSearch());
  if (queryOverride === "canvas") {
    if (!isolated && typeof document !== "undefined") document.documentElement.dataset.worldRenderer = "canvas2d";
    return null;
  }

  let setting: WorldRendererSetting = readSetting();
  let prepared = false;
  let generation = 0;
  let webgpuLayer: WebGPUWorldLayerInstance | null = null;
  let webglLayer: StaticWorldLayer | null = null;
  let readyPromise: Promise<WorldRendererKind> | null = null;
  let resolveReady: ((kind: WorldRendererKind) => void) | null = null;
  let webgpuFailed = false;

  const groundOverlay: { webgl: StaticWorldGroundOverlay | null; webgpu: WebGPUWorldLayerInstance["overlay"] } = {
    webgl: null,
    webgpu: { draw: null },
  };

  const redraw = (detail: "lost" | "restored" = "restored") => {
    if (!isolated && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(STATIC_WORLD_LAYER_RESET_EVENT, { detail }));
    }
  };

  function beginReadyCycle() {
    readyPromise = new Promise<WorldRendererKind>((resolve) => {
      resolveReady = resolve;
    });
  }

  function finishReady(kind: WorldRendererKind) {
    resolveReady?.(kind);
    resolveReady = null;
  }

  function activeBackend(): StaticWorldLayer | null {
    if (webgpuLayer?.active()) return webgpuLayer;
    if (webglLayer?.active()) return webglLayer;
    return null;
  }

  function activeRenderer(): WorldRendererKind {
    if (webgpuLayer?.active()) return "webgpu";
    if (webglLayer?.active()) return "webgl";
    return "canvas2d";
  }

  function tearDownAll() {
    generation += 1;
    if (webgpuLayer) {
      webgpuLayer.destroy();
      webgpuLayer = null;
    }
    if (webglLayer) {
      webglLayer.destroy?.();
      webglLayer.setWanted?.(false);
      webglLayer.hide();
      webglLayer = null;
    }
    if (!isolated && typeof document !== "undefined") {
      document.body.classList.remove("has-webgl-world");
      document.documentElement.dataset.worldRenderer = "canvas2d";
    }
  }

  function activateWebGLFallback(): boolean {
    const plan = resolveWorldRendererPlan(queryOverride, setting, appleMobile);
    if (!plan.tryWebGL) {
      finishReady("canvas2d");
      return false;
    }
    if (!webglLayer) {
      webglLayer = createWebGL(overlayCanvas, isolated ? { isolated: true } : undefined);
      if (webglLayer && groundOverlay.webgl) webglLayer.setGroundOverlay?.(groundOverlay.webgl);
    }
    webglLayer?.setWanted?.(true);
    const ok = Boolean(webglLayer?.prepare());
    finishReady(ok ? "webgl" : "canvas2d");
    return ok;
  }

  function startCurrentPlan(allowWebGPU = true): boolean {
    webgpuFailed = !allowWebGPU;
    const plan = resolveWorldRendererPlan(queryOverride, setting, appleMobile);
    beginReadyCycle();
    if (!plan.tryWebGPU && !plan.tryWebGL) {
      if (!isolated && typeof document !== "undefined") document.documentElement.dataset.worldRenderer = "canvas2d";
      finishReady("canvas2d");
      return false;
    }
    if (allowWebGPU && plan.tryWebGPU) {
      const currentGen = ++generation;
      void initWebGPU(overlayCanvas, groundOverlay.webgpu, { isCancelled: () => currentGen !== generation, isolated })
        .then((created) => {
          if (currentGen !== generation) {
            created?.destroy();
            return;
          }
          if (created?.active()) {
            // Tear down any temporary fallback before mounting WebGPU.
            if (webglLayer) {
              webglLayer.setWanted?.(false);
              webglLayer.hide();
              webglLayer = null;
            }
            webgpuLayer = created;
            finishReady("webgpu");
            redraw("restored");
            return;
          }
          webgpuFailed = true;
          const ok = activateWebGLFallback();
          if (ok) redraw("restored");
        })
        .catch(() => {
          if (currentGen !== generation) return;
          webgpuFailed = true;
          const ok = activateWebGLFallback();
          if (ok) redraw("restored");
        });
      return false;
    }
    return activateWebGLFallback();
  }

  const layer: StaticWorldLayer = {
    get renderer(): "webgpu" | "webgl" {
      return webgpuLayer?.active() ? "webgpu" : "webgl";
    },
    setGroundOverlay(draw) {
      groundOverlay.webgl = draw;
      webglLayer?.setGroundOverlay?.(draw);
    },
    setWorldGroundOverlay(overlay: WorldGroundOverlay | null) {
      groundOverlay.webgl = overlay?.webgl ?? null;
      groundOverlay.webgpu.draw = overlay?.webgpu ?? null;
      webglLayer?.setGroundOverlay?.(groundOverlay.webgl);
    },
    prepare() {
      if (prepared) {
        if (webgpuLayer?.active() || webglLayer?.active()) return true;
        if (readyPromise && !webgpuFailed) return false;
      }
      prepared = true;
      return startCurrentPlan();
    },
    ready() {
      if (!prepared) this.prepare();
      return readyPromise ?? Promise.resolve(activeRenderer());
    },
    active: () => Boolean(activeBackend()),
    activeRenderer,
    hide: () => {
      webgpuLayer?.hide();
      webglLayer?.hide();
    },
    invalidate: () => {
      webgpuLayer?.invalidate();
      webglLayer?.invalidate();
    },
    render(frame: StaticWorldLayerFrame) {
      if (webgpuLayer?.active()) {
        if (webgpuLayer.render(frame)) return true;
        // Runtime WebGPU failure: gracefully drop to WebGL if allowed.
        webgpuLayer.destroy();
        webgpuLayer = null;
        webgpuFailed = true;
        if (activateWebGLFallback()) return webglLayer?.render(frame) ?? false;
        return false;
      }
      if (webgpuLayer?.lost()) {
        webgpuLayer.destroy();
        webgpuLayer = null;
        webgpuFailed = true;
        if (activateWebGLFallback()) return webglLayer?.render(frame) ?? false;
        return false;
      }
      return webglLayer?.render(frame) ?? false;
    },
    drawSprites(recording: SpriteRecording) {
      if (webgpuLayer?.active()) {
        if (webgpuLayer.drawSprites?.(recording)) return true;
        webgpuLayer.destroy();
        webgpuLayer = null;
        webgpuFailed = true;
        activateWebGLFallback();
        return false;
      }
      return webglLayer?.drawSprites?.(recording) ?? false;
    },
    endFrame() {
      webgpuLayer?.endFrame?.();
    },
    spritePaths: () => activeBackend()?.spritePaths?.() ?? false,
    recover() {
      if (!prepared) return false;
      if (webgpuLayer?.lost()) {
        // Never crash-loop WebGPU after a runtime device loss: drop cleanly to WebGL for this session.
        tearDownAll();
        webgpuFailed = true;
        return activateWebGLFallback();
      }
      return webglLayer?.recover?.() ?? false;
    },
    rebuild() {
      if (!prepared) return false;
      tearDownAll();
      const ok = startCurrentPlan(!webgpuFailed);
      redraw("lost");
      return ok;
    },
    setRendererMode(mode: WorldRendererSetting) {
      if (mode === setting) return;
      setting = mode;
      if (!prepared) return;
      webgpuFailed = false;
      tearDownAll();
      startCurrentPlan();
      redraw("lost");
    },
    setWanted(on: boolean) {
      this.setRendererMode?.(on ? "auto" : "canvas");
    },
    destroy() {
      tearDownAll();
      prepared = false;
    },
  };

  return layer;
}
