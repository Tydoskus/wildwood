import { expect, it } from "vitest";
import { MAP_IDS } from "../../shared/rules";
import { formatPlayerPower, showsMapPower } from "./power-display";

it("shows unrestricted power in PvE only, even when a duel overlays a map", () => {
  for (const id of [...MAP_IDS, "endless_108", "first_steps", "soul_dimension"]) {
    expect(showsMapPower(id, false)).toBe(true);
    expect(showsMapPower(id, true)).toBe(false);
  }
  for (const id of ["town", "home_exterior", "guild_hall_2", "guild_crossing_2"]) {
    expect(showsMapPower(id, false)).toBe(false);
  }
  expect(formatPlayerPower(1e6, true)).toBe("1.00m");
  expect(formatPlayerPower(1e6)).toBe("600");
  expect(formatPlayerPower(1e43)).toBe("4300");
});
