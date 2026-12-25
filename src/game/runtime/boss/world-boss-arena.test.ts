import { expect, it } from "vitest";
import { WORLD_BOSS, dragonAttack } from "../../../../shared/world-boss";
import { DRAGON_FIELD, resolveDragonCollision } from "../../../../shared/dragon-field";
import { raidWarning } from "./dragon-field-effects";
import { approach, TOUCHDOWN } from "./town-dragon-flight";

it("keeps the same attack from the first warning through the flash and impact debris", () => {
  const round = 499492;
  for (let beat = 1; beat < WORLD_BOSS.duration / WORLD_BOSS.beat; beat++) {
    const attack = dragonAttack(round, beat);
    for (const offset of [-2.8, -0.6, -0.38, -0.08, 0, 0.23, 0.65, 0.85]) {
      const frame = raidWarning(attack.impact + offset, round);
      expect(frame.marks).toEqual(attack.marks);
      expect(frame.rain).toBe(attack.rain);
      expect(frame.age).toBeCloseTo(offset);
    }
    expect(raidWarning(attack.impact + 0.9, round).impact).toBe(attack.impact + WORLD_BOSS.beat);
  }
});

it("keeps the shadow airborne until the landing and settles the Dragon at ground level", () => {
  const first = approach(0), above = approach(1.21), end = approach(2.42);
  expect(first.x).toBeLessThan(-600);
  expect(above.shadow).toBe(1);
  expect(Math.hypot(above.x, above.y)).toBeLessThan(90);
  expect(end.x).toBeGreaterThan(600);
  expect(end.shadow).toBe(0);
  expect(end.altitude).toBeGreaterThan(450);
  expect(approach(TOUCHDOWN).altitude).toBeCloseTo(0);
  expect(approach(TOUCHDOWN + 1).brace).toBeCloseTo(0);
});

it("leaves open ice alone and slides players off the body and inside the field", () => {
  const { boss, radius, arrival } = DRAGON_FIELD;
  const p = { x: Number(arrival.x), y: Number(arrival.y), r: 16 };
  resolveDragonCollision(p);
  expect(p).toMatchObject(arrival);
  p.y = boss.y;
  resolveDragonCollision(p);
  expect(p.y).toBe(boss.y + boss.ry + p.r);
  p.x = boss.x + 1;
  p.y = boss.y;
  resolveDragonCollision(p);
  expect(p.x).toBe(boss.x + boss.r + p.r);
  p.x = boss.x + 600;
  p.y = boss.y + 800;
  resolveDragonCollision(p);
  expect(Math.hypot(p.x - boss.x, p.y - boss.y)).toBeCloseTo(radius - p.r);
});
