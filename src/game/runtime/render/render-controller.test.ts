import { describe, expect, it, vi } from "vitest";
import { parseHTML } from "linkedom";

// Recovering from a draw error is covered by tests/scenarios/rendering.test.ts.
import { createRenderController, snapToDevicePixel } from "./render-controller";

function arena(ready: boolean, replay: boolean) {
  const scene = { countdown: 3, hitMultiplier: 1 };
  const ctx = new Proxy({} as any, { get: (target, key) => target[key] ??= vi.fn() });
  const options = new Proxy({
    ctx, camera: { x: 0, y: 0, zoom: 1 }, player: { x: 5000, y: 5000, attackRange: 200 },
    viewport: () => ({ width: 900, height: 700, dpr: 1 }), remotePlayers: vi.fn(() => []),
    duelAssetsReady: () => ready, isReplayActive: () => replay,
    replayScene: () => replay ? scene : null, heldScene: () => null,
    duelResultHeld: () => false, liveScene: () => scene, isDueling: () => !replay,
  } as any, { get: (target, key) => target[key] ??= vi.fn() });
  return { ctx, options, render: createRenderController(options).render, scene };
}
it("holds live arena rendering until its art has settled", () => {
  const f = arena(false, false); f.render();
  expect(f.options.drawDuelArena).not.toHaveBeenCalled();
  expect(f.options.drawDuelScene).not.toHaveBeenCalled();
  expect(f.ctx.fillText).toHaveBeenCalledWith("LOADING ARENA…", 450, 350);
  expect(f.options.setRenderedDuelScene).toHaveBeenCalledWith(null);
});
it.each([true, false])("keeps arena lighting independent of exploration coordinates (replay=%s)", replay => {
  const f = arena(true, replay); f.render();
  expect(f.options.drawDuelScene).toHaveBeenCalledWith(f.scene);
  expect(f.ctx.createRadialGradient).not.toHaveBeenCalled();
});
it("does not redraw a covered world while keeping menu previews alive", () => {
  const f = arena(true, false);
  f.options.worldOccluded = () => true;
  f.render();
  expect(f.options.drawProfileCharacterPreview).toHaveBeenCalledOnce();
  expect(f.options.remotePlayers).not.toHaveBeenCalled();
  expect(f.options.drawDuelScene).not.toHaveBeenCalled();
  expect(f.options.drawStaticWorld).not.toHaveBeenCalled();
  f.options.worldOccluded = () => false;
  f.render();
  expect(f.options.drawDuelScene).toHaveBeenCalledOnce();
});

it.each([true, false])("redraws actors and keeps combat effects on a rejected sprite frame (GPU ground=%s)", gpuGround => {
  const f = arena(true, false);
  const playerShot = {}, enemyShot = {};
  Object.assign(f.options, {
    isDueling: () => false, projectiles: [playerShot], enemyShots: [enemyShot],
    drawStaticWorld: vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(gpuGround),
    webGLProjectileBatch: () => ({ frames: [], complete: true }),
    webGLParticleBatch: () => ({ frames: [], complete: true }),
    worldSprites: { begin: () => true, commit: () => false },
  });
  f.ctx.createRadialGradient.mockReturnValue({ addColorStop: vi.fn() });
  createRenderController(f.options).render();
  expect(f.options.drawStaticWorld).toHaveBeenCalledTimes(2);
  expect(f.options.drawDepthSortedWorld).toHaveBeenCalledTimes(2);
  expect(f.options.drawProjectile.mock.calls).toEqual(gpuGround ? [] : [[playerShot, false], [enemyShot, true]]);
  expect(f.options.drawParticles).toHaveBeenCalledTimes(gpuGround ? 0 : 1);
});

it("keeps the vignette over the full viewport through a long portal pan and return", () => {
  const f = arena(true, false);
  const { document } = parseHTML("<html><body><canvas></canvas></body></html>");
  let revealing = true;
  f.ctx.canvas = document.querySelector("canvas");
  Object.assign(f.options, {
    isDueling: () => false, portalCutsceneActive: () => revealing, portalBlackoutOpacity: () => .5,
    projectiles: [], enemyShots: [], webGLProjectileBatch: () => ({ frames: [], complete: false }),
    webGLParticleBatch: () => ({ frames: [], complete: false }),
  });
  const { render } = createRenderController(f.options);
  vi.stubGlobal("document", document);
  try {
    for (const x of [-3000, 8500]) {
      f.options.camera.x = x;
      render();
      const frame = document.querySelector("canvas + div") as HTMLElement;
      expect(frame.style.display).toBe("block");
      expect((frame.firstElementChild as HTMLElement).style.transform).toBe("translate3d(-450px,-350px,0)");
    }
    expect(f.options.drawCutscenePortal).toHaveBeenCalledTimes(2);
    revealing = false;
    Object.assign(f.options.camera, { x: 4900, y: 4800 });
    render();
    expect((document.querySelector("canvas + div > div") as HTMLElement).style.transform).toBe("translate3d(-800px,-500px,0)");
  } finally { vi.unstubAllGlobals(); }
});

describe("snapToDevicePixel", () => {
  it("keeps transforms on physical pixel boundaries", () => {
    expect(snapToDevicePixel(1.26, 2)).toBe(1.5);
    expect(snapToDevicePixel(-1.26, 2)).toBe(-1.5);
    expect(snapToDevicePixel(.2, 3)).toBeCloseTo(1 / 3);
  });

  it("falls back safely for invalid pixel ratios", () => {
    expect(snapToDevicePixel(1.6, Number.NaN)).toBe(2);
    expect(snapToDevicePixel(1.6, 0)).toBe(2);
  });
});

it("updates the range ring from the equipped weapon without changing camera range", () => {
  const f = arena(true, false);
  let reach = 75;
  Object.assign(f.options, { isDueling: () => false, isReplayActive: () => false, duelResultHeld: () => false,
    attackRangeVisible: () => true, weaponAttackRange: () => reach, projectiles: [], enemyShots: [],
    webGLProjectileBatch: () => ({ frames: [], complete: false }), webGLParticleBatch: () => ({ frames: [], complete: false }) });
  f.ctx.createRadialGradient.mockReturnValue({ addColorStop: vi.fn() });
  const render = createRenderController(f.options).render;
  render(); expect(f.ctx.arc).toHaveBeenCalledWith(5000, 5000, 75, 0, Math.PI * 2);
  reach = 200; f.ctx.arc.mockClear(); render();
  expect(f.ctx.arc).toHaveBeenCalledWith(5000, 5000, 200, 0, Math.PI * 2);
  expect(f.options.player.attackRange).toBe(200);
});
