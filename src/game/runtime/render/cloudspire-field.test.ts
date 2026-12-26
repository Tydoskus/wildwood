import { veilOpacity } from "./cloudspire-veil";
import { expect, it } from "vitest";
import { cloudField, createFogMotion, FIELD_SIZE, fogMesh, HEADER, IMPULSES } from "./cloudspire-field";

it("keeps the fog field and interaction budget independent of the screen and crowd size", () => {
  const field = cloudField();
  expect(field).toBe(cloudField());
  expect(field.byteLength).toBe(FIELD_SIZE * FIELD_SIZE * 4);
  const mesh = fogMesh();
  expect(Math.max(...mesh.indices)).toBe(mesh.vertices.length / 2 - 1);
  const scene = { player: { x: 100, y: 120 }, camera: { x: 50, y: 30, zoom: .5 },
    enemies: [], projectiles: [] as { x: number; y: number }[], enemyShots: [],
    kirin: { dead: true, x: 0, y: 0, r: 165, charge: null } };
  const fog = createFogMotion();
  const at = (time: number) => fog.update(scene, [], 390, 844, time);
  const data = at(10);
  expect([...data.slice(0, 2)]).toEqual([780, 1688]);
  expect(data[HEADER + 2]).toBe(0);
  scene.player.x += 48;
  expect(at(10.12)).toBe(data);
  at(10.23);
  const initial = Math.abs(data[HEADER + 3]);
  expect(initial).toBeGreaterThan(0);
  expect(initial).toBeLessThan(.2);
  at(10.5);
  expect(Math.abs(data[HEADER + 3])).toBeLessThan(initial);
  scene.player.x += 300;
  expect(at(10.7)[HEADER + 3]).toBe(0);
  scene.projectiles = Array(500).fill(scene.player);
  expect(at(11)).toHaveLength(HEADER + 4 * IMPULSES);
  expect(data.at(-1)).toBeLessThan(0);
  fog.reset();
  scene.projectiles = [];
  expect(at(3)[HEADER + 3]).toBe(0);
});

it("lets fog cross idle players, parts it in the attack direction, and closes it after release", () => {
  const player = { x: 150, y: 220, throwClock: 0, combatFacing: 0 };
  const scene = { player, camera: { x: 50, y: 20, zoom: 1 },
    enemies: [], projectiles: [], enemyShots: [], kirin: { dead: true, x: 0, y: 0, r: 165, charge: null } };
  const fog = createFogMotion();
  const at = () => fog.update(scene, [{ x: 40, y: 225, moving: false }], 390, 844, 10);
  const idle = at();
  expect(idle.slice(HEADER).every(n => n === 0)).toBe(true);
  expect(veilOpacity(idle, 100, 224)).toBeGreaterThan(0);
  const downwind = veilOpacity(idle, 168, 214);
  player.throwClock = .4;
  expect(at()[HEADER + 2]).toBe(0);
  player.throwClock = .15;
  const strike = at();
  expect(strike[HEADER]).toBeCloseTo(168);
  expect(veilOpacity(strike, 168, 214)).toBeLessThan(downwind);
  expect(veilOpacity(strike, 168, 214)).toBeGreaterThan(.6 * downwind);
  player.throwClock = 0;
  expect(veilOpacity(at(), 168, 214)).toBe(downwind);
});

it("keeps the strands continuous along the wind across the repeating field", () => {
  let along = 0, across = 0;
  const data = cloudField(), n = FIELD_SIZE;
  const strand = (x: number, y: number) => data[4 * ((y % n) * n + x % n) + 3];
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      along += Math.abs(strand(x + 1, y) - strand(x, y));
      across += Math.abs(strand(x, y + 1) - strand(x, y));
    }
  }
  expect(along).toBeGreaterThan(0);
  expect(across).toBeGreaterThan(along * 1.5);
});
