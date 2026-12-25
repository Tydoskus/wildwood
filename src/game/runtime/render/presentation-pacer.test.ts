import { describe, expect, it } from "vitest";
import { advanceFixedSimulationClock } from "../game-session-controller";
import { createPresentationPacer } from "./presentation-pacer";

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

  it("steadies a constant-speed walk across zero- and two-step draws without leaving the snapshots", () => {
    const pacer = createPresentationPacer();
    let clock = advanceFixedSimulationClock(0, .008);
    let previous = pacer.interpolate(clock.interpolationAlpha, 0, 8);
    let rawError = 0, pacedError = 0;
    const updates = new Set<number>();
    for (let frame = 0; frame < 300; frame++) {
      const ms = [17, 25, 8, 17, 28, 5][frame % 6];
      clock = advanceFixedSimulationClock(clock.accumulatorSeconds, ms / 1_000);
      updates.add(clock.steps);
      const alpha = pacer.interpolate(clock.interpolationAlpha, clock.steps, ms);
      const distance = clock.steps + alpha - previous;
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThanOrEqual(1);
      expect(Math.abs(alpha - clock.interpolationAlpha)).toBeLessThanOrEqual(.5);
      expect(distance).toBeGreaterThan(0);
      rawError += Math.abs(ms * .06 - 1);
      pacedError += Math.abs(distance - 1);
      previous = alpha;
    }
    expect(updates).toEqual(new Set([0, 1, 2]));
    expect(pacedError).toBeLessThan(rawError / 2);
  });

  it("holds position when the clock stops and reanchors after a pause or a real stall", () => {
    const pacer = createPresentationPacer();
    expect(pacer.frameDue(250)).toBe(true);
    expect(pacer.interpolate(.7, 1, 17)).toBe(.7);
    const last = pacer.interpolate(.9, 1, 20);
    expect(pacer.interpolate(.9, 0, 0)).toBe(last);
    expect(pacer.interpolate(.15, 3, 37.5)).toBe(.15);
    expect(pacer.frameDue(255)).toBe(false);
    pacer.reset();
    expect(pacer.frameDue(256)).toBe(true);
    expect(pacer.interpolate(.88, 1, 16)).toBe(.88);
    expect(pacer.frameDue(2_000)).toBe(true);
    expect(pacer.frameDue(2_008)).toBe(false);
  });
});
