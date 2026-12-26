import { expect, it } from "vitest";
import { createGameBootstrap } from "./game-bootstrap";
import { drawDownCombat } from "./defeat-motion";
import type { EnemyState } from "./types";

it("lets shots already in flight coast harmlessly and releases them back to their pools", () => {
  const world = createGameBootstrap();
  const arrow = Object.assign(world.projectileStore.acquirePlayerProjectile(), { x: 10, vx: 100, life: .25 });
  world.projectileStore.spawnEnemyShot(0, 40, 0, -100, 4, 99, .2);
  world.projectileStore.spawnEnemyShot(3, 5, 0, 0, 4, 99, 3);
  drawDownCombat(world, "cloudspire", .1, 0);
  expect(arrow.x).toBe(20);
  expect(world.enemyShots).toHaveLength(1);
  expect(world.enemyShots[0].y).toBe(30);
  drawDownCombat(world, "cloudspire", .2, .1);
  expect(arrow.x).toBe(35);
  expect(world.projectiles).toHaveLength(0);
  expect(world.enemyShots).toHaveLength(0);
});

it("walks living enemies home during the countdown, leaving corpses and remote ghosts alone", () => {
  const world = createGameBootstrap();
  const foe = { x: 920, y: 36, homeX: 20, homeY: 36, speed: 60, hp: 8, hurt: 0, engaged: true, aggroTargetId: "local" } as EnemyState;
  const dead = { ...foe, dead: true }, remote = { ...foe, remoteCombatGhost: true };
  world.enemies.push(foe, dead, remote);
  drawDownCombat(world, "cloudspire", .1, 0);
  expect(foe.x).toBeLessThan(920);
  expect(foe.x).toBeGreaterThan(20);
  expect(foe.aggroTargetId).toBeNull();
  for (let i = 1; i < 30; i++) drawDownCombat(world, "cloudspire", .1, i / 10);
  expect(foe).toMatchObject({ x: 20, y: 36, hp: 8, vx: 0, vy: 0, engaged: false, leashing: false });
  expect([dead.x, remote.x]).toEqual([920, 920]);
});
