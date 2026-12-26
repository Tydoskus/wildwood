import { afterEach, describe, expect, it, vi } from "vitest";
import { createGameBootstrap } from "./game-bootstrap";
import { createGameSessionController, SIMULATION_HZ } from "./game-session-controller";
import { createPresentationInterpolator } from "./render/presentation-interpolator";

afterEach(() => vi.unstubAllGlobals());

function game(userAgent = "Desktop", platform = "MacIntel", maxTouchPoints = 0) {
  const doc = { hidden: false, addEventListener: vi.fn() };
  vi.stubGlobal("navigator", { userAgent, platform, maxTouchPoints });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("__wildstatEntered", false);
  const { player } = createGameBootstrap();
  const camera = { x: 0, y: 0, zoom: 1 };
  const poses = createPresentationInterpolator({ singletons: [player, camera], collections: [] });
  const startX = player.x;
  const draws: number[] = [];
  const mode = { input: true, idle: true, low: false, autoFarm: false };
  const noop = () => {};
  const off = () => false;
  const start = performance.now() + 100;
  let previous = start;
  const session = createGameSessionController({
    player, camera, viewport: () => ({ width: 1280, height: 720 }),
    gameClock: {
      reanchor: () => { previous = start; },
      sample(now = previous) { const dt = now - previous; previous = now; return dt; },
    },
    validMapIds: [], getMapId: () => "cloudspire", setMapId: noop, serverMapId: () => undefined,
    serverPlayerState: () => undefined, connected: off, accountInConflict: off, isReplayActive: off,
    lowPerformanceMode: () => mode.low, idleThrottle: () => mode.idle, presentationInputActive: () => mode.input,
    autoFarmActive: () => mode.autoFarm,
    hideStart: noop, hideGameOver: noop, showGameOver: noop, ensureMusicPlaying: noop, beginAdventure: noop,
    syncStoppedPosition: noop, resetPlayer: noop, resolvePortalCollision: noop, mapMusicSync: noop,
    isDueling: off, activeDuel: () => null, syncBoss: noop, cutsceneActive: off, updateCutscene: noop,
    updatePlayer: dt => { if (mode.input) player.x += 120 * dt; }, updateStations: noop, updatePortal: noop,
    updateEnemies: noop, updateBoss: noop, updateProjectiles: noop, updateRespawns: noop,
    clearDuelCombat: noop, updateDefeat: noop, updateEffects: noop, updateHud: noop,
    updateVisuals: noop, updateMessage: noop, capturePresentationState: poses.capture, resetPresentationState: poses.reset,
    render: alpha => poses.render(alpha, () => draws.push(player.x - startX)),
    recordPerformance: noop, renderPerformancePanel: noop, performancePanelVisible: off, renderFpsDisplay: noop,
    fpsDisplayVisible: off, fadeElement: {} as HTMLElement, onLeaveDuelResult: noop,
  });
  session.start(false, false);
  return { session, player, mode, doc, draws, frame: (ms: number) => session.loop(start + ms), distance: () => player.x - startX };
}

describe("gameplay frame scheduling", () => {
  it.each([60, 90, 120, 144, 165, 240, 360, 480])("draws every desktop refresh at %i Hz at the same game speed", hz => {
    const g = game();
    for (let i = 1; i <= hz; i++) g.frame(i * 1000 / hz);
    expect(g.draws).toHaveLength(hz);
    expect(g.distance()).toBe(120);
    expect(g.session.simulatedSeconds()).toBeCloseTo(1);
    // Once the first tick is available, the renderer should show distinct
    // positions even between two simulation updates.
    for (let i = Math.ceil(hz / SIMULATION_HZ); i < hz; i++) {
      expect(g.draws[i] - g.draws[i - 1]).toBeCloseTo(120 / hz, 6);
    }
  });

  it.each([["iPhone", "iPhone", 5], ["Desktop Safari", "MacIntel", 5], ["Android", "Linux", 0]] as const)(
    "keeps mobile pacing for %s on a 120 Hz display", (agent, platform, touch) => {
      const g = game(agent, platform, touch);
      for (let i = 1; i <= 120; i++) g.frame(i * 1000 / 120);
      expect(g.draws).toHaveLength(60);
    },
  );

  it("keeps stationary combat at full rate and respects Idle 30 FPS during Auto Farm", () => {
    const g = game();
    g.mode.input = false;
    g.player.combatFacing = 0;
    for (const time of [2500, 2504, 2511, 2516, 2519]) g.frame(time);
    expect(g.draws).toHaveLength(5);
    g.mode.autoFarm = true;
    g.frame(4600);
    g.frame(4604);
    expect(g.draws).toHaveLength(6);
    g.mode.idle = false;
    g.frame(4608);
    g.frame(4612);
    expect(g.draws).toHaveLength(8);
  });

  it("resumes immediately after idle or Low Performance and skips hidden frames", () => {
    const g = game();
    g.mode.input = false;
    g.frame(2500);
    g.frame(2505);
    expect(g.draws).toHaveLength(1);
    g.mode.input = true;
    g.frame(2510);
    expect(g.draws).toHaveLength(2);
    g.mode.low = true;
    g.frame(2600);
    g.frame(2605);
    expect(g.draws).toHaveLength(3);
    g.mode.low = g.mode.input = g.mode.idle = false;
    g.frame(2610);
    g.frame(2615);
    expect(g.draws).toHaveLength(5);
    g.doc.hidden = true;
    g.frame(2700);
    expect(g.draws).toHaveLength(5);
  });
});
