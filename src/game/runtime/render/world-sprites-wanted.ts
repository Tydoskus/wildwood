import type { WorldRendererKind } from "./world-gpu-types";

/**
 * When running on WebGPU, every browser (including desktop Safari and Firefox) draws the
 * world as batched GPU sprites. On the WebGL fallback, Chromium browsers and iOS/iPadOS
 * use sprites while desktop Safari and Firefox keep the 2D canvas.
 * ?sprites=1 turns it on anywhere, ?sprites=0 off (?renderer=canvas turns the GPU layer off).
 */
export function worldSpritesWanted(
  search: string,
  browser: Pick<Navigator, "userAgent" | "maxTouchPoints"> & { platform?: string; gpu?: unknown },
  renderer?: WorldRendererKind,
) {
  const asked = new URLSearchParams(search).get("sprites");
  if (asked === "1") return true;
  if (asked === "0") return false;
  if (renderer === "webgpu") return true;
  // Before a backend has settled (e.g. canvas-runtime startup), wire SwitchableContext if WebGPU may activate.
  if (renderer === undefined && browser.gpu) return true;
  const agent = browser.userAgent;
  const apple = /iPad|iPhone|iPod/.test(agent) || (browser.platform === "MacIntel" && browser.maxTouchPoints > 1);
  return apple || /(Chrome|Chromium)\/\d/.test(agent);
}
