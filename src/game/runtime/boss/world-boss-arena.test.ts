import { expect, it } from "vitest";
import { WORLD_BOSS, dragonAttack } from "../../../../shared/world-boss";
import { TOWN_FEET_OFFSET } from "../../../../shared/town";
import { formation, fighterPlacement } from "./world-boss-party";
import { raidWarning, selectedSpot } from "./world-boss-arena";

it("keeps the same attack from the first warning through the flash and impact debris", () => {
  const round = 499492;
  for (let beat = 1; beat < WORLD_BOSS.duration / WORLD_BOSS.beat; beat++) {
    const attack = dragonAttack(round, beat);
    for (const offset of [-2.8, -0.6, -0.38, -0.08, 0, 0.23, 0.65, 0.85]) {
      const frame = raidWarning(attack.impact + offset, round);
      expect(frame.lanes).toEqual(attack.lanes);
      expect(frame.rain).toBe(attack.rain);
      expect(frame.age).toBeCloseTo(offset);
    }
    expect(raidWarning(attack.impact + 0.9, round).impact).toBe(attack.impact + WORLD_BOSS.beat);
  }
});

it("maps each spot and both edges to a legal server position", () => {
  expect([-0.1, 0, 0.12, 0.31, 0.5, 0.69, 0.88, 1, 1.15].map(selectedSpot)).toEqual([0, 0, 0, 1, 2, 3, 4, 4, 4]);
});

it("anchors each shadow to the feet, even through a dodge", () => {
  for (const scale of [0.318, 0.342, 0.366, 0.39, 0.67]) {
    const idle = fighterPlacement(125, 437, scale);
    const hop = fighterPlacement(125, 437, scale, 8);
    expect(idle.y + TOWN_FEET_OFFSET).toBe(437);
    expect(idle.shadowY + idle.height / 2).toBe(437);
    expect(idle.shadowX + idle.width / 2).toBe(125);
    expect(hop.shadowY).toBe(idle.shadowY);
    expect(hop.y).toBe(idle.y - 8);
    expect(idle.width).toBe(Math.round((34 * scale) / 0.6));
  }
});

it("holds all eight fighters in distinct stable positions through a rank change", () => {
  const fighters = Array.from({ length: 8 }, (_, i) => ({
    networkId: 1 + i,
    name: String(i),
    health: 100,
    hp: 100,
    lane: 2,
    mine: false,
    damage: i,
    skinTone: i % 4,
    headItem: "",
    chestItem: "",
    feetItem: "",
    rightHandItem: "",
    leftHandItem: "",
  }));
  const seats = formation(fighters);
  expect(seats).toHaveLength(8);
  expect(new Set(seats.map((s) => s.x + "," + s.y)).size).toBe(8);
  expect(formation([...fighters].reverse())).toEqual(seats);
  fighters[1].mine = true;
  fighters[3].hp = 0;
  expect(formation(fighters)).toHaveLength(6);
});
