import { describe, expect, it, vi } from "vitest";
import { createFishingRuntime } from "./fishing-runtime";
import { fishingScene } from "./fishing-scene";
import type { PlayerState } from "../types";

describe("fishing click/tap walk-to-fish arrival", () => {
  it("stops movement and starts fishing as soon as the player walks into reach of a tapped spot", () => {
    const player = { x: 0, y: 0, hp: 100, facing: 0, moving: true } as unknown as PlayerState;
    const clearInput = vi.fn(() => { player.moving = false; });
    const catchFish = vi.fn(async () => ({ ok: true }));
    const syncMovementState = vi.fn();
    const source = {
      localIdentity: () => "tester",
      sessionGeneration: () => 1,
      fishingExperience: () => 0,
      toolLevel: () => 0,
      serverNowMs: () => 1_700_000_000_000,
      catchFish,
      syncMovementState,
    };

    const fishing = createFishingRuntime({
      source: () => source,
      player,
      clearInput,
    });

    // Populate spots while standing far away.
    fishing.update(1 / 60, true);
    const spot = fishingScene.spots[0];
    expect(spot).toBeTruthy();

    // Tapping a spot out of reach sets heading and returns false so click-to-walk moves toward it.
    expect(fishing.tap(spot.x, spot.y)).toBe(false);
    expect(fishingScene.fishing).toBeNull();

    // Player walks up to the bank within reach while click-to-walk still has player.moving = true.
    player.x = spot.x - 80;
    player.y = spot.y - 20;
    player.moving = true;
    fishing.update(1 / 60, true);

    expect(clearInput).toHaveBeenCalledOnce();
    expect(player.moving).toBe(false);
    expect(fishingScene.fishing).toBe(spot.spot);
    expect(fishingScene.rodOut).toBe(true);

    // Next frame keeps fishing cleanly (does not immediately cancel).
    fishing.update(1 / 60, true);
    expect(fishingScene.fishing).toBe(spot.spot);

    // Tapping elsewhere clears pending heading if not yet arrived.
    player.x = 0;
    player.y = 0;
    fishing.update(1 / 60, true);
    expect(fishingScene.fishing).toBeNull();
    expect(fishing.tap(spot.x, spot.y)).toBe(false);
    expect(fishing.tap(spot.x + 500, spot.y + 500)).toBe(false);
    player.x = spot.x - 80;
    player.y = spot.y - 20;
    fishing.update(1 / 60, true);
    expect(fishingScene.fishing).toBeNull();

    fishing.reset();
  });
});
