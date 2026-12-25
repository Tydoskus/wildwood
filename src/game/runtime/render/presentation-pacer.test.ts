import { describe, expect, it } from "vitest";
import { advanceFixedSimulationClock } from "../game-session-controller";
import { createPresentationPacer } from "./presentation-pacer";
import { createPresentationInterpolator } from "./presentation-interpolator";

describe("iOS frame pacing", () => {
  it("keeps the short refresh after a delayed one, including across a missed frame", () => {
    const pacer = createPresentationPacer();
    const times = [0, 17, 42, 50, 67, 95, 100, 117, 150, 175, 183, 200];
    expect(times.filter(pacer.frameDue)).toEqual(times);
  });

  it.each([7, 8, 9])("recovers the 60 Hz cadence after starting %i ms late", delay => {
    const pacer = createPresentationPacer();
    const times = Array.from({ length: 600 }, (_, i) => Math.round(i * 1000 / 60 + (!i ? delay : i % 2 ? 1000 / 120 : 0)));
    const draws = times.filter(pacer.frameDue);
    expect(draws.length).toBeGreaterThanOrEqual(times.length - 1);
    expect(draws.slice(-590)).toEqual(times.slice(-590));
  });

  it.each([60, 90, 120])("limits a %i Hz screen to 60 draws per second", hz => {
    const pacer = createPresentationPacer();
    const times = Array.from({ length: hz * 10 }, (_, i) => Math.round(i * 1_000 / hz));
    const draws = times.filter(pacer.frameDue);
    expect(draws).toHaveLength(600);
    if (hz === 120) expect(draws).toEqual(times.filter((_, i) => i % 2 === 0));
  });

  it("skips a missed refresh on a 120 Hz screen without a burst of 8 ms draws", () => {
    const pacer = createPresentationPacer();
    const times = [0, 33, 42, 50, 58, 67, 75, 83, 92, 100];
    expect(times.filter(pacer.frameDue)).toEqual([0, 33, 50, 67, 83, 100]);
  });

  it.each([2, 3, 5])("keeps alternate refreshes on 120 Hz when a callback runs %i ms late", delay => {
    const pacer = createPresentationPacer();
    const times = Array.from({ length: 2400 }, (_, i) => Math.round(i * 1000 / 120 + (i % 37 === 7 ? delay : 0)));
    expect(times.filter(pacer.frameDue)).toEqual(times.filter((_, i) => i % 2 === 0));
  });

  it("returns to full intervals after a burst of callbacks following a stall", () => {
    const pacer = createPresentationPacer();
    const times = [0, 16, 33, 49, 66, 87, 105, 118, 155, 158, 166, 183, 199, 216, 233, 249, 266, 283];
    expect(times.filter(pacer.frameDue)).toEqual(times.filter(t => t !== 158));
  });

  it("steadies a constant-speed walk across zero- and two-step draws without leaving the snapshots", () => {
    const pacer = createPresentationPacer();
    let clock = advanceFixedSimulationClock(0, .008);
    let previous = pacer.interpolate(clock.interpolationAlpha, 0, 8);
    let worstError = 0;
    const updates = new Set<number>();
    for (let frame = 0; frame < 300; frame++) {
      const ms = [17, 25, 8, 17, 28, 5][frame % 6];
      clock = advanceFixedSimulationClock(clock.accumulatorSeconds, ms / 1_000);
      updates.add(clock.steps);
      const alpha = pacer.interpolate(clock.interpolationAlpha, clock.steps, ms);
      const distance = clock.steps + alpha - previous;
      expect(alpha).toBeGreaterThanOrEqual(-1);
      expect(alpha).toBeLessThanOrEqual(1);
      expect(alpha - clock.interpolationAlpha).toBeLessThanOrEqual(.5);
      expect(clock.interpolationAlpha - alpha).toBeLessThanOrEqual(1);
      worstError = Math.max(worstError, Math.abs(distance - 1));
      previous = alpha;
    }
    expect(updates).toEqual(new Set([0, 1, 2]));
    expect(worstError).toBeLessThan(1e-6);
  });

  it("keeps the ground and actors together across late/early pairs at any initial clock phase", () => {
    let largestError = 0;
    for (let phase = 0; phase < 50; phase++) {
      const pacer = createPresentationPacer();
      const camera = { x: 0, y: 0, zoom: .67575 };
      const player = { x: 200, y: 0 }, enemy = { x: 300, y: 0 };
      const poses = createPresentationInterpolator({ singletons: [camera, player], collections: [[enemy]] });
      let clock = advanceFixedSimulationClock(0, phase / 50 / 60);
      let last = 0, lastX = 0;
      for (let i = 0; i < 80; i++) {
        // Includes 24/10 and 31/3 ms pairs seen in moving iPhone fights.
        const now = Math.round(i * 1000 / 60) + [0, 0, 0, 7, 0, 0, 14, 0, 0, 5, 0, 0][i % 12];
        const dt = now - last;
        last = now;
        if (!pacer.frameDue(now)) throw new Error("Skipped refresh at " + now);
        clock = advanceFixedSimulationClock(clock.accumulatorSeconds, dt / 1000);
        for (let step = 0; step < clock.steps; step++) {
          poses.capture();
          camera.x += 3;
          player.x += 3;
          enemy.x -= 1;
        }
        poses.render(pacer.interpolate(clock.interpolationAlpha, clock.steps, dt), () => {
          if (i > 2) largestError = Math.max(largestError, Math.abs((camera.x - lastX) / 3 - 1));
          expect(player.x - camera.x).toBeCloseTo(200);
          expect(enemy.x + camera.x / 3).toBeCloseTo(300);
          lastX = camera.x;
        });
      }
    }
    expect(largestError).toBeLessThan(.05);
  });

  it("avoids a second short step after the browser misses two refreshes", () => {
    const pacer = createPresentationPacer();
    const before = pacer.interpolate(.94, 1, 17);
    const late = pacer.interpolate(.30, 4, 56);
    const next = pacer.interpolate(.96, 0, 11);
    expect(4 + late - before).toBeCloseTo(3);
    expect(next - late).toBeCloseTo(1);
  });

  it.each([30, 31, 40, 52, 59.94])("tracks sustained %s Hz without falling further behind or running ahead", hz => {
    const pacer = createPresentationPacer();
    let clock = advanceFixedSimulationClock(0, 0), previous = pacer.interpolate(0, 0, 0);
    for (let i = 1; i <= 360; i++) {
      const dt = Math.round(i * 1000 / hz) - Math.round((i - 1) * 1000 / hz);
      clock = advanceFixedSimulationClock(clock.accumulatorSeconds, dt / 1000);
      const next = pacer.interpolate(clock.interpolationAlpha, clock.steps, dt);
      if (i > 30) expect(Math.abs(clock.steps + next - previous - 60 / hz)).toBeLessThan(.05);
      expect(next).toBeLessThanOrEqual(1);
      expect(clock.interpolationAlpha - next).toBeLessThanOrEqual(1);
      previous = next;
    }
  });

  it("holds position when the clock stops and reanchors after a pause or a real stall", () => {
    const pacer = createPresentationPacer();
    expect(pacer.frameDue(250)).toBe(true);
    expect(pacer.interpolate(.7, 1, 17)).toBe(.7);
    const last = pacer.interpolate(.9, 1, 20);
    expect(pacer.interpolate(.9, 0, 0)).toBe(last);
    expect(pacer.interpolate(.15, 5, 75)).toBe(.15);
    expect(pacer.frameDue(255)).toBe(false);
    pacer.reset();
    expect(pacer.frameDue(256)).toBe(true);
    expect(pacer.interpolate(.88, 1, 16)).toBe(.88);
    expect(pacer.frameDue(2_000)).toBe(true);
    expect(pacer.frameDue(2_008)).toBe(false);
  });
});
