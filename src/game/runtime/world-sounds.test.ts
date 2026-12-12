import { expect, it, vi } from "vitest";
import { createWorldSounds } from "./world-sounds";

it("follows distance and road edges, and stays quiet against a wall", () => {
  const play = vi.fn();
  const update = createWorldSounds(play, [{ x: 110, y: 0, w: 120, h: 50 }]);
  for (let i = 0; i < 12; i++) update("pyramid_valley", .05, 12 * (i + 1), 20, 12);
  for (let i = 0; i < 12; i++) update("pyramid_valley", .05, 144, 20, 0);
  expect(play.mock.calls).toEqual([["step-sand"], ["step-stone"]]);
});

it("bounds footfalls at high speed and ignores time jumps", () => {
  const play = vi.fn();
  const update = createWorldSounds(play, []);
  update("mirror_glacier", 10, 0, 0, 800);
  expect(play).not.toHaveBeenCalled();
  for (let i = 0; i < 100; i++) update("mirror_glacier", .01, i * 10, 0, 10);
  expect(play).toHaveBeenCalledTimes(4);
  expect(play).toHaveBeenCalledWith("step-snow");
});

it("plays occasional ambience while idle and changes scenes on travel", () => {
  const play = vi.fn();
  const update = createWorldSounds(play, []);
  for (const map of ["lantern_grove", "water_reach", "ember_foundry"] as const) {
    for (let i = 0; i < 110; i++) update(map, .1, 0, 0, 0);
  }
  expect(play.mock.calls).toEqual([["air-night"], ["air-surf"], ["air-fire"]]);
});
