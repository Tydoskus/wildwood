import { describe, expect, it, vi } from "vitest";
import { clampMovementVector, createPlayerController } from "./player-controller";
import { setSoulCombat } from "./player-health";
import { rootedStat } from "../../../shared/true-power";

describe("player movement vector", () => {
  it("preserves analog magnitude below full speed", () => {
    expect(clampMovementVector(.3, .4)).toEqual({ x: .3, y: .4 });
  });

  it("caps diagonal and combined input at full speed", () => {
    const movement = clampMovementVector(1, 1);
    expect(Math.hypot(movement.x, movement.y)).toBeCloseTo(1);
  });

  it("rejects malformed input", () => {
    expect(clampMovementVector(Number.NaN, 1)).toEqual({ x: 0, y: 0 });
  });
});


it("respawns with current equipment and its health bonus intact", async () => {
  const { createGameBootstrap } = await import("./game-bootstrap");
  const { player, inventory } = createGameBootstrap();
  Object.assign(inventory, { equippedHead: "cloudspire_helmet", equippedChest: "moonfen_armor",
    equippedRightHand: "cloudspire_bow", equippedFeet: "black_boots" });
  const equipped = { ...inventory };
  Object.assign(player, { baseMaxHp: 100, hp: 0, maxHp: 125, damage: 30, regen: 4 });
  const controller = createPlayerController({ player, boss: {}, enemies: [], spawnSites: [], decor: [], paths: [],
    getCurrentMapId: () => "home", mapSpawn: () => ({ x: 100, y: 100 }),
    initialStats: { maxHp: 10, damage: 3 }, healthMultiplierBonus: () => inventory.equippedChest === "moonfen_armor" ? .25 : 0,
    clearTransientCombat: vi.fn(), clearPlayerCombat: vi.fn(), resetBosses: vi.fn(),
    invalidateStaticWorld: vi.fn(), onResetUI: vi.fn(), spawnFromSite: vi.fn(),
  } as any);
  controller.reset(true, true);
  expect(inventory).toEqual(equipped);
  expect(player).toMatchObject({ hp: 125, maxHp: 125, damage: 30, regen: 4 });
});

it.each([false, true])("returns from a duel with the correct health pool (Souls %s)", async soulCombat => {
  const { player } = (await import("./game-bootstrap")).createGameBootstrap();
  const hp = soulCombat ? 0 : 750;
  Object.assign(player, { baseMaxHp: 1e24, hp: 5e23, maxHp: 1e24 });
  setSoulCombat(player, soulCombat, () => 0);
  expect(player.hp / player.maxHp).toBe(.5);
  let inDuel = true;
  const controller = createPlayerController({
    player, activeDuel: () => inDuel ? { id: 1n, status: "finishing", challenger: "me", challengerMaxHp: 1e6, challengerHp: hp } : null,
    isDueling: () => inDuel, localIdentity: () => "me", localState: () => ({ x: 500, y: 600 }),
    syncLiveDuelDamage: vi.fn(), liveDuelScene: () => null, pulseDuel: vi.fn(), resetLiveDuelPresentation: vi.fn(),
    loadDuelReplay: async () => null, showDuelResultUnavailable: vi.fn(), setHeldDuelScene: vi.fn(),
    healthMultiplierBonus: () => 2, getCurrentMapId: () => soulCombat ? "soul_dimension" : "tutorial_forest",
  } as any);
  controller.update(.016);
  expect(player).toMatchObject({ maxHp: 1e6, hp, baseMaxHp: 1e24 });
  inDuel = false;
  controller.update(.016);
  expect(controller.isDuelResultHeld()).toBe(true);
  controller.finishDuelResult();
  expect(controller.isDuelResultHeld()).toBe(false);
  const restored = soulCombat ? rootedStat(3e24) : 3e24;
  expect(player).toMatchObject({ hp: restored, maxHp: restored, baseMaxHp: 1e24 });
  player.hp -= restored / 10;
  expect(player.hp).toBeGreaterThan(0);
  controller.finishDuelResult();
  expect(player.hp).toBeLessThan(player.maxHp);
  setSoulCombat(player, false, () => 2);
  expect(player.maxHp).toBe(3e24);
  expect(player.hp / player.maxHp).toBeCloseTo(.9, 10);
});
