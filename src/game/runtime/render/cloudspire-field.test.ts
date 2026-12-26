import { expect, it } from "vitest";
import { COLS, createFogMotion, HEADER, MAX_PATHS, NOISE_SIZE, ROWS, SHOT_POWER, WALK_POWER, windTexture, WORDS } from "./cloudspire-field";

function fixture() {
  const fog = createFogMotion();
  const player = { x: 145, y: 215, throwClock: 0, combatFacing: 0, swordSpinClock: 0 };
  const camera = { x: 50, y: 20, zoom: .75 };
  const scene = { player, camera, enemies: [], melee: () => false,
    projectiles: [] as { x: number; y: number; vx: number; vy: number; life: number }[], enemyShots: [],
    kirin: { dead: true, x: 0, y: 0, r: 165, charge: null } };
  const update = (t: number) => fog.update(scene, [], 390, 844, t);
  return { fog, scene, player, camera, update };
}

it("sweeps the full distance between the boots and gives arrows half the impulse per unit", () => {
  const { scene, update, player } = fixture();
  const data = update(0);
  expect(data[15]).toBe(0);
  player.x += 6;
  scene.projectiles.push({ x: 201, y: 120, vx: 360, vy: 0, life: 1 });
  expect(update(1 / 60)).toBe(data);
  expect([...data.slice(HEADER, HEADER + 8)]).toEqual([145, 244, 151, 244, 195, 120, 201, 120]);
  expect(data[15]).toBe(WALK_POWER);
  expect(WALK_POWER).toBe(1);
  expect(SHOT_POWER).toBe(.5);
  scene.projectiles[0].x = 208;
  update(2 / 60);
  expect(data[15]).toBe(0);
  expect([...data.slice(HEADER + 4, HEADER + 8)]).toEqual([201, 120, 208, 120]);
  scene.projectiles[0].life = 0;
  update(3 / 60);
  expect(data[14]).toBe(1);
});

it("moves the camera between ticks without reapplying an impulse or dropping the next stride", () => {
  const { player, camera, update } = fixture();
  const data = update(1);
  const rect = data.slice(4, 8);
  player.x += 2;
  camera.x += 1.25;
  update(1 + 1 / 120);
  expect(data[13]).toBe(-1);
  expect(data[0]).toBe(camera.x);
  player.x += 2;
  camera.x += 40;
  update(1 + 1 / 60);
  expect(data[13]).toBeCloseTo(1 / 60);
  expect(data.slice(8, 12)).toEqual(rect);
  expect(data[HEADER + 2] - data[HEADER]).toBe(4);
  const cells = (data[4] - data[8]) * COLS / data[6];
  expect(cells).toBeCloseTo(Math.round(cells), 4);
  camera.zoom = .34;
  update(1.05);
  expect(data[6]).toBeGreaterThan(data[2]);
  expect(data[7]).toBeGreaterThan(data[3]);
});

it("never cuts a trail across teleports, map changes or a suspended frame", () => {
  const { fog, player, update } = fixture();
  update(2);
  player.x += 260;
  const data = update(2.02);
  expect(data[15]).toBe(0);
  expect(data[13]).toBe(0);
  player.y += 2;
  expect(update(4)[15]).toBe(0);
  fog.reset();
  expect(update(4.02)[13]).toBe(0);
  expect(update(0)[15]).toBe(0);
});

it("keeps the field and GPU input bounded and reserves the first path for the walker", () => {
  const { player, scene, update } = fixture();
  expect(windTexture()).toBe(windTexture());
  expect(windTexture()).toHaveLength(NOISE_SIZE * NOISE_SIZE * 4);
  expect(COLS * ROWS).toBeLessThan(44000);
  update(0);
  player.x += 4;
  scene.projectiles = Array.from({ length: 500 }, (_, i) => ({ x: 200 + i, y: 320, vx: 420, vy: -30, life: 1 }));
  scene.projectiles[0].x = 5000;
  const data = update(1 / 60);
  expect(data).toHaveLength(WORDS);
  expect(data[14]).toBe(MAX_PATHS);
  expect(data[15]).toBe(WALK_POWER);
  expect(data[HEADER + 6]).toBe(201);
  expect([...data].every(Number.isFinite)).toBe(true);
});

it("keeps melee wakes after windup without a second wake from a bow", () => {
  const { scene, player, update } = fixture();
  update(0);
  player.throwClock = .2;
  expect(update(.02)[14]).toBe(1);
  scene.melee = () => true;
  player.throwClock = .4;
  expect(update(.04)[14]).toBe(1);
  player.throwClock = .19;
  const strike = update(.06);
  expect(strike[14]).toBe(2);
  expect(strike[HEADER + 6]).toBeGreaterThan(strike[HEADER + 4]);
  player.swordSpinClock = .3;
  expect(update(.08)[14]).toBe(2);
});
