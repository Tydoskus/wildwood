import { expect, it, vi } from "vitest";
import { SOUL_TOWN_PORTAL } from "../../../../shared/soul-dimension";
import { createDepthWorldRenderer } from "./depth-world-renderer";
import { activeGpuFx, GPU_FX_MODE, setSpriteRecordingBackend } from "./gpu-fx-hint";
import { createWorldPortals } from "./world-portals";
import type { WorldRendererOptions } from "./world-renderer";
import type { WorldTileSources } from "./world-tile-sources";

it.each(["webgpu", "webgl"] as const)("uses the same %s vortex on the Souls exit, second gate and reveal", backend => {
  const gate = SOUL_TOWN_PORTAL;
  const draws: unknown[] = [];
  const ctx = {
    globalAlpha: 1, fillStyle: "", save() {}, restore() { this.globalAlpha = 1; },
    createRadialGradient: () => ({ addColorStop() {} }), beginPath() {}, arc() {}, fill() {},
    fillRect(...bounds: number[]) { draws.push({ fx: activeGpuFx(), tint: this.fillStyle, alpha: this.globalAlpha, bounds }); },
    translate() {}, scale() {}, drawImage: vi.fn(),
  };
  let unlocked = true, intensity = .22;
  const portals = createWorldPortals({
    ctx, camera: { x: gate.x - 200, y: gate.y - 260, zoom: .82 },
    getViewport: () => ({ width: 400, height: 720 }), getGameTime: () => 3.5,
    portalArch: { complete: true, naturalWidth: 300 }, drawShadow() {}, outlinedText() {},
    portalIsUnlocked: () => unlocked, portalRevealIntensity: () => intensity,
    portalDestinationOpacity: () => 0, activePortal: () => gate, secondaryPortal: () => gate,
    cutscenePortal: () => gate, mapName: () => "Town",
  } as unknown as WorldRendererOptions, {} as WorldTileSources, value => value);
  setSpriteRecordingBackend(backend);
  try {
    portals.drawPortal();
    portals.drawSecondaryPortal();
    portals.drawCutscenePortal();
    expect(draws[0]).toMatchObject({ fx: { mode: GPU_FX_MODE.portalVortex }, tint: "#ffd27a", alpha: 1 });
    expect(draws[1]).toEqual(draws[0]);
    expect(draws[2]).toEqual({ ...(draws[0] as object), alpha: .22 });
    unlocked = false;
    intensity = 0;
    portals.drawPortal();
    portals.drawCutscenePortal();
    expect(draws).toHaveLength(3);
    expect(ctx.drawImage).toHaveBeenCalledTimes(5);
    expect(activeGpuFx()).toBeNull();
  } finally { setSpriteRecordingBackend(null); }
});

it("leaves the other gate visible and draws the revealing gate only in the cutscene pass", () => {
  const first = { depth: 150 }, second = { depth: 350 };
  const drawPortal = vi.fn(), drawSecondaryPortal = vi.fn();
  const depth = createDepthWorldRenderer({
    camera: { x: 0, y: 0, zoom: 1 }, viewport: () => ({ width: 400, height: 700 }),
    enemies: [], decor: [], player: { x: 40, y: 40 }, currentMapId: () => "town", drawPlayer() {},
    activePortal: () => first, secondaryPortal: () => second, drawPortal, drawSecondaryPortal,
  } as unknown as Parameters<typeof createDepthWorldRenderer>[0]);
  depth.drawDepthSortedWorld([], second);
  expect(drawPortal).toHaveBeenCalledOnce();
  expect(drawSecondaryPortal).not.toHaveBeenCalled();
  depth.drawDepthSortedWorld([], first);
  expect(drawPortal).toHaveBeenCalledOnce();
  expect(drawSecondaryPortal).toHaveBeenCalledOnce();
});
