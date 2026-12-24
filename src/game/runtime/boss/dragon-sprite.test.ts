import { describe, expect, it, vi } from "vitest";
import { BOSS_CONE_RANGE, DRAGON_CONE_WINDUP } from "../../constants";
import { createGameBootstrap } from "../game-bootstrap";
import type { BossCone } from "../types";
import { createBossController } from "./boss-controller";
import { createDragonImpacts, dragonWaveRadius } from "./dragon-fire";
import { createDragonRig } from "./dragon-rig";
import { createDragonRenderer, dragonFrame } from "./dragon-sprite";

const cone = (angle: number, windup = 0): BossCone => ({ angle, windup, duration: 1.2, timer: 1.2, hitPlayer: false });

describe("Dragon animation", () => {
  it.each([
    [90, 6, 7], [45, 12, 16], [0, 13, 17], [-45, 14, 18], [-90, 15, 19],
    [-135, 14, 18], [180, 13, 17], [135, 12, 16],
  ])("aims the last inhale and first breath at %i degrees through release", (degrees, inhale, breath) => {
    const angle = degrees * Math.PI / 180;
    expect(dragonFrame(cone(angle, .01), [])).toBe(inhale);
    expect(dragonFrame(cone(angle), [])).toBe(breath);
  });

  it("shows the wave passing the target on the same step combat hits it", () => {
    const { player, bosses, bossHazards } = createGameBootstrap();
    const boss = bosses.dragon, distance = 400;
    player.x = boss.x - distance;
    player.y = boss.y;
    boss.attackClock = 0;
    const hit = vi.fn(() => true);
    const controller = createBossController({
      player, bosses, hazards: bossHazards, sharedBoss: () => null, bossResult: () => null,
      localIdentity: () => "local", currentMapId: () => "tutorial_forest", running: () => true,
      portalCutscenes: {}, portalCutsceneActive: () => false, spawnBurst: vi.fn(), damagePlayer: hit,
    }).byKind.dragon;
    controller.update(0);
    const sweep = boss.cone!;
    expect(sweep.windup).toBe(DRAGON_CONE_WINDUP);
    expect(dragonFrame(sweep, [])).toBe(4);
    controller.update(sweep.windup);
    expect(dragonWaveRadius(sweep, boss.r)).toBe(boss.r);
    expect(hit).not.toHaveBeenCalled();
    const reach = 34;
    controller.update((distance - reach - boss.r - 1) * sweep.duration / (BOSS_CONE_RANGE - boss.r));
    expect(hit).not.toHaveBeenCalled();
    expect(dragonWaveRadius(sweep, boss.r)).toBeCloseTo(distance - reach - 1);
    controller.update(1 / 60);
    expect(dragonWaveRadius(sweep, boss.r)).toBeGreaterThan(distance - reach);
    expect(hit).toHaveBeenCalledOnce();
    controller.update(sweep.timer);
    expect(dragonWaveRadius(sweep, boss.r)).toBe(BOSS_CONE_RANGE);
    expect(boss.cone).toBeNull();
  });

  it("keeps the rain cast on the same clock as earlier strikes land", () => {
    const strike = (maxTimer: number, age: number) => ({ x: 0, y: 0, r: 52, maxTimer, timer: maxTimer - age });
    expect(dragonFrame(null, [strike(.8, .2)])).toBe(8);
    expect(dragonFrame(null, [strike(.8, .79), strike(.94, .79)])).toBe(9);
    expect(dragonFrame(null, [strike(.94, .805)])).toBe(9);
    expect(dragonFrame(null, [strike(1.78, 1.2)])).toBeLessThan(4);
  });

  it("loops the rig seamlessly, moving the wings and head between poses with a fixed body", () => {
    const angles: number[] = [];
    const poses: number[] = [];
    const rig = createDragonRig({
      save() {}, restore() {}, scale() {}, translate() {}, rotate(a: number) { angles.push(a); },
    } as unknown as CanvasRenderingContext2D, frame => poses.push(frame));
    rig(0, Infinity, null);
    expect(poses).toEqual([3, 3, 1, 2]);
    rig(.02, Infinity, null);
    rig(3.2, Infinity, null);
    expect(angles.slice(0, 3)).toEqual(angles.slice(6));
    expect(angles[1]).not.toEqual(angles[4]);
    expect(angles[2]).not.toEqual(angles[5]);
  });

  it("shows cinders after a landing, never after cancellation or on the next encounter", () => {
    const impacts = createDragonImpacts();
    const { bosses: { dragon } } = createGameBootstrap();
    const fillRect = vi.fn();
    const ctx = { fillRect, globalAlpha: 1, save() {}, translate() {}, beginPath() {}, arc() {}, fill() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    const strike = { x: 10, y: 30, r: 52, maxTimer: .8, timer: .01 };
    const draw = (time: number, active = false) => impacts(ctx, dragon, active ? [strike] : [], time, 0, 0);
    draw(0, true);
    draw(.3);
    expect(fillRect).not.toHaveBeenCalled();
    draw(.31, true);
    strike.timer = -.28;
    draw(.6);
    expect(fillRect).toHaveBeenCalled();
    fillRect.mockClear();
    dragon.encounter = 5n;
    draw(.62);
    expect(fillRect).not.toHaveBeenCalled();
  });

  it("holds the collapse, fades the body and shadow together, and clears them on a later visit", () => {
    const { bosses: { dragon } } = createGameBootstrap();
    const poses: number[] = [];
    const alphaStack: number[] = [];
    const shadow = vi.fn();
    let opacity = 0;
    const ctx = {
      save() { alphaStack.push(ctx.globalAlpha); },
      restore() { ctx.globalAlpha = alphaStack.pop()!; },
      translate() {}, scale() {}, rotate() {}, globalAlpha: 1,
      beginPath() {}, arc() {}, stroke() {}, fillRect() {},
      drawImage(_source: unknown, x: number, y: number) { poses.push(x + 4 * y); opacity = ctx.globalAlpha; },
    } as unknown as CanvasRenderingContext2D;
    const renderer = createDragonRenderer(ctx, {
      canvas: { width: 4, height: 5 } as HTMLCanvasElement, ready: () => true,
    }, shadow);
    const body = (time: number) => renderer.drawBody(dragon, [], time, 0, 0);
    const ground = (time: number) => renderer.drawGround(dragon, [], time, 0, 0);
    dragon.encounter = 1n;
    dragon.dead = true;
    ground(0);
    expect(poses).toHaveLength(0);
    dragon.dead = false;
    body(0);
    dragon.hp--;
    body(.05);
    dragon.hp--;
    body(.2);
    expect(poses).toEqual(Array(3).fill([3, 3, 1, 2]).flat());
    poses.length = 0;
    dragon.dead = true;
    ground(.24);
    ground(.55);
    expect(opacity).toBe(1);
    const fullShadow = shadow.mock.calls.at(-1)![3];
    ground(1.4); // Halfway through the fade, 1.2 seconds after the last live frame.
    expect(opacity).toBeCloseTo(.5);
    expect(shadow.mock.calls.at(-1)![3]).toBeCloseTo(fullShadow / 2);
    ground(2);
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(.1);
    shadow.mockClear();
    ground(2.16);
    dragon.encounter = 2n;
    ground(.6);
    expect(poses).toEqual([10, 11, 11, 11]);
    expect(shadow).not.toHaveBeenCalled();
  });
});
