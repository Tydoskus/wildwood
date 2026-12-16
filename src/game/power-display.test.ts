import { expect, it } from "vitest";
import { MAP_IDS } from "../../shared/rules";
import { formatPlayerPower, healthPool, showsMapPower } from "./power-display";

it("shows unrestricted power in PvE only, even when a duel overlays a map", () => {
  for (const id of [...MAP_IDS, "endless_108", "first_steps", "soul_dimension"]) {
    expect(showsMapPower(id, false)).toBe(true);
    expect(showsMapPower(id, true)).toBe(false);
  }
  for (const id of ["town", "home_exterior", "guild_hall_2", "guild_crossing_2"]) {
    expect(showsMapPower(id, false)).toBe(false);
  }
  expect(formatPlayerPower(1e6, true)).toBe("1.00m");
  expect(formatPlayerPower(1e6)).toBe("31.6");
  expect(formatPlayerPower(1e43)).toBe("56.2b");
  expect(formatPlayerPower(3.125e53)).toBe("23.6t");
});

it("uses the same fraction for the health bar, text and shield in both views", () => {
  expect(healthPool(5000, 10000, 2500, false)).toEqual({ ratio: .5, text: "5 / 10", shield: " +2.5" });
  expect(healthPool(5000, 10000, 2500, true)).toEqual({ ratio: .5, text: "5.00k / 10.0k", shield: " +2.50k" });
});
