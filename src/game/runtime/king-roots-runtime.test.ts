import { expect, it, vi } from "vitest";
import { createKingRootsRuntime } from "./king-roots-runtime";
import type { EnemyState, PlayerState } from "./types";
import { KING_ROOTS } from "../../../shared/king-ranks";

it("keeps rank 10 roots firing after a long session and respawn resets the clock", () => {
  let now = 7200, rank = 9;
  const hit = vi.fn(), spawnKingRoots = vi.fn();
  const enemy = { x: 40, y: 0, r: 14, dead: false } as EnemyState;
  const roots = createKingRootsRuntime({
    player: { x: 0, y: 0, hp: 10 } as PlayerState, enemies: [enemy],
    rank: () => rank, armed: () => true, dps: () => 100, range: () => 150,
    activeBoss: () => null, edgeDistance: () => 26, currentMapId: () => "cloudspire",
    nowSeconds: () => now, isDueling: () => false, effects: { spawnKingRoots }, hit,
  });
  roots.update();
  roots.clear();
  rank = 10;
  now = 0;
  roots.update();
  expect(spawnKingRoots).toHaveBeenCalledTimes(2);
  expect(hit).not.toHaveBeenCalled();
  now = KING_ROOTS.warning;
  roots.update();
  expect(hit).toHaveBeenLastCalledWith(enemy, 200, 0);
  now = KING_ROOTS.every - .01;
  roots.update();
  expect(spawnKingRoots).toHaveBeenCalledTimes(2);
  now = KING_ROOTS.every;
  roots.update();
  expect(spawnKingRoots).toHaveBeenCalledTimes(3);
});
