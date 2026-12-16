import { parseHTML } from "linkedom";
import { expect, it } from "vitest";
import { statSteps } from "./profile-stat-steps";
import { renderStatRows } from "./profile-stat-table";

it("keeps a pair of summaries together and opens each calculation independently across views", () => {
  const { document } = parseHTML("<html><body></body></html>");
  const grid = document.createElement("div");
  document.body.append(grid);
  const render = (identity: string, unrooted: boolean) => {
    const damage = statSteps(10_000, String, unrooted);
    damage.equipment({ equipment: 50.186, slotUpgrade: 82.305, refine: 185.4875 });
    renderStatRows(grid, identity, [statSteps(100, String).row("health", "Max HP"),
      damage.row("damage", "Damage", { multiplier: 318.9785 })]);
  };
  render("Ann", false);
  const damage = () => grid.querySelector<HTMLButtonElement>(".profile-stat-damage")!;
  const steps = () => document.getElementById(damage().getAttribute("aria-controls")!)!;
  const gear = () => steps().querySelector<HTMLDetailsElement>("details")!;
  expect(grid.querySelectorAll(".profile-stat-pair")).toHaveLength(1);
  expect(grid.querySelectorAll(".profile-stat-pair > button")).toHaveLength(2);
  expect(steps().hidden).toBe(true);
  damage().click();
  expect(steps().hidden).toBe(false);
  expect(gear().querySelector(".profile-stat-original")?.textContent).toBe("×318.98");
  expect(gear().querySelector(".profile-stat-change")?.textContent).toBe("×4.23");
  gear().setAttribute("open", "");
  grid.querySelector<HTMLButtonElement>(".profile-stat-health")!.click();
  render("Ann", true);
  expect(grid.querySelectorAll("button[aria-expanded=true]")).toHaveLength(2);
  expect(steps().hidden).toBe(false);
  expect(gear().open).toBe(true);
  expect(gear().querySelector(".profile-stat-original")).toBeNull();
  expect(gear().querySelector(".profile-stat-change")?.textContent).toBe("×318.98");
  render("Moss", false);
  expect(steps().hidden).toBe(true);
  expect(gear().open).toBe(false);
});
