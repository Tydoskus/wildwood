import { expect, it } from "vitest";
import { MAP_IDS } from "../../shared/rules";
import { formatPlayerPower, healthPool, showsMapPower } from "./power-display";

it("shows Unrooted power on campaign and Endless maps and True Power in Souls and duels", () => {
  for (const id of [...MAP_IDS, "endless_108", "first_steps"]) {
    expect(showsMapPower(id, false)).toBe(true);
    expect(showsMapPower(id, true)).toBe(false);
  }
  for (const id of ["town", "home_exterior", "guild_hall_2", "guild_crossing_2", "soul_dimension"]) {
    expect(showsMapPower(id, false)).toBe(false);
  }
  expect(formatPlayerPower(1e6, true)).toBe("1.00m");
  expect(formatPlayerPower(1e6)).toBe("31.6");
  expect(formatPlayerPower(1e43)).toBe("56.2b");
  expect(formatPlayerPower(3.125e53)).toBe("23.6t");
});

it("shows the same True HP in Town and a duel without rounding small builds up", () => {
  expect(healthPool(5000, 10000, 2500, "town")).toEqual({ ratio: .5, text: "5 / 10", shield: " +2.5" });
  expect(healthPool(5000, 10000, 2500, "map")).toEqual({ ratio: .5, text: "5.00k / 10.0k", shield: " +2.50k" });
  expect(healthPool(1.58, 3.16, 0, "duel")).toEqual(healthPool(50, 100, 0, "town"));
  expect(healthPool(8e6, 8e6, 0, "duel")).toEqual(healthPool(8e6 ** 4, 8e6 ** 4, 0, "town"));
  expect(healthPool(4e6, 8e6, 0, "soul")).toEqual(healthPool(4e6, 8e6, 0, "duel"));
});
