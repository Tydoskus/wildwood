import { describe, expect, it } from "vitest";
import { createGuildReplayCamera, projectWorldPoint } from "./guild-replay-camera";
import type { GuildReplayTimeline } from "./guild-replay-timeline";

function makeTimeline(samples: (t: number) => { x: number; y: number; hp: number }[], deaths: number[]): GuildReplayTimeline {
  return {
    version: 6,
    fighters: [],
    frames: [{ time: 0, actors: [] }, { time: 10, actors: [] }],
    shots: [],
    attacks: [],
    damage: [],
    effects: [],
    deaths,
    ledger: { entries: [], mvpIndex: -1, attackerTotals: { damageDealt: 0, mitigated: 0, reflected: 0, healing: 0, knockouts: 0 }, defenderTotals: { damageDealt: 0, mitigated: 0, reflected: 0, healing: 0, knockouts: 0 } },
    sample: (time: number) => samples(time).map(p => ({ ...p, target: -1, cooldown: 1, attacks: 0, hitAt: -10, moving: true })),
  };
}

describe("guild battle replay camera", () => {
  const bounds = { minX: 200, maxX: 800, minY: 160, maxY: 480 };
  const identity = (p: { x: number; y: number }) => p;

  it("uses uniform 1:1 aspect projection on both portrait phones and desktop viewports", () => {
    const timeline = makeTimeline(() => [
      { x: 250, y: 320, hp: 100 },
      { x: 750, y: 320, hp: 100 },
    ], [Infinity, Infinity]);
    const cam = createGuildReplayCamera(timeline, bounds, identity);
    for (const view of [{ width: 390, height: 844, safeTop: 0 }, { width: 1280, height: 720, safeTop: 0 }]) {
      const pose = cam.computePose(2, view);
      const o = projectWorldPoint(pose, { x: 500, y: 320 });
      const dx = projectWorldPoint(pose, { x: 600, y: 320 }).x - o.x;
      const dy = projectWorldPoint(pose, { x: 500, y: 420 }).y - o.y;
      expect(dx).toBeCloseTo(dy, 6);
      expect(dx).toBeGreaterThan(0);
    }
  });

  it("zooms smoothly into a close clash and stays scrub-deterministic", () => {
    const timeline = makeTimeline(t => {
      const spreadX = t < 3 ? 300 : 40;
      const spreadY = t < 3 ? 160 : 20;
      const cx = t < 5 ? 500 : 700;
      return [
        { x: cx - spreadX, y: 320 - spreadY, hp: 100 },
        { x: cx + spreadX, y: 320 + spreadY, hp: 100 },
      ];
    }, [Infinity, Infinity]);
    const cam = createGuildReplayCamera(timeline, bounds, identity);
    const view = { width: 900, height: 600, safeTop: 0 };

    const wide = cam.computePose(0.5, view);
    const clash = cam.computePose(4.0, view);
    const chase = cam.computePose(8.0, view);

    expect(clash.zoom).toBeGreaterThan(wide.zoom);
    expect(chase.x).toBeGreaterThan(clash.x + 120);
    // Determinism when scrubbing backward.
    expect(cam.computePose(0.5, view)).toEqual(wide);
  });

  it("supports manual pan, cursor-anchored zoom, and Auto/Full mode toggling", () => {
    const timeline = makeTimeline(() => [
      { x: 300, y: 320, hp: 100 },
      { x: 700, y: 320, hp: 100 },
    ], [Infinity, Infinity]);
    const cam = createGuildReplayCamera(timeline, bounds, identity);
    const view = { width: 900, height: 600, safeTop: 0 };

    const autoPose = cam.computePose(2, view);
    expect(cam.mode).toBe("auto");

    cam.panByScreen(90, -45);
    expect(cam.mode).toBe("manual");
    const panned = cam.computePose(2, view);
    expect(panned.x).toBeLessThan(autoPose.x);
    expect(panned.y).toBeGreaterThan(autoPose.y);

    cam.zoomAroundScreen(1.3, 450, 300, view);
    const zoomed = cam.computePose(2, view);
    expect(zoomed.zoom).toBeGreaterThan(panned.zoom);

    expect(cam.toggleMode()).toBe("auto");
    expect(cam.toggleMode()).toBe("full");
    expect(cam.toggleMode()).toBe("auto");
  });
});
