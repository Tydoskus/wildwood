import { expect, it } from "vitest";
import { createGameBootstrap } from "../game-bootstrap";
import { ANGLER_FADE, ANGLER_FALL, createAnglerRig, parts } from "./angler-rig";
import { TIDEWYRM_SURGE_WINDUP } from "../../constants";
import { fx } from "./angler-rig.json";

it("keeps every body part and burst inside the combat page", () => {
  for (const { rect, ox, oy } of parts) {
    expect(rect.x + rect.width).toBeLessThanOrEqual(1152);
    expect(rect.y + rect.height).toBeLessThanOrEqual(896);
    expect(-ox).toBeGreaterThanOrEqual(0);
    expect(-ox).toBeLessThanOrEqual(rect.w);
    expect(-oy).toBeGreaterThanOrEqual(0);
    expect(-oy).toBeLessThanOrEqual(rect.h);
  }
  for (const region of Object.values(fx)) {
    expect(region.x + region.w).toBeLessThanOrEqual(1536);
    expect(region.y + region.h).toBeLessThanOrEqual(896);
  }
});

it("charges at the surge, falls once, fades, and resets cleanly on the next encounter", () => {
  const { bosses, bossHazards } = createGameBootstrap();
  const boss = bosses.tidewyrm;
  const read = createAnglerRig(boss, bossHazards.tidewyrm);
  boss.dead = true;
  expect(read(0)).toBeNull();
  boss.dead = false;
  boss.surge = { angle: 1, windup: TIDEWYRM_SURGE_WINDUP, duration: 1.05, timer: 1.05, hitPlayer: false };
  expect(read(.1)!.charge).toBe(0);
  boss.surge.windup = 0;
  expect(read(.6)!.charge).toBe(1);
  boss.dead = true;
  expect(read(.7)!.fall).toBe(0);
  for (let t = .8; t < .7 + ANGLER_FALL; t += .1) expect(read(t)!.alpha).toBe(1);
  const settled = .7 + ANGLER_FALL;
  expect(read(settled + ANGLER_FADE / 2)!.alpha).toBeCloseTo(.5);
  expect(read(settled + ANGLER_FADE + .01)).toBeNull();
  boss.dead = false;
  boss.surge = null;
  expect(read(.01)).toMatchObject({ charge: 0, alpha: 1, fall: -1 });
});
