import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseHTML } from "linkedom";
import { describe, expect, it } from "vitest";
import { installGameShell } from "./game-shell";

describe("game shell window layering", () => {
  it("reparents settings, inventory, and slot upgrades outside #hud and #toolbar so #pickupLog never paints over them", () => {
    const html = readFileSync(resolve(process.cwd(), "public/index.html"), "utf8");
    const { document } = parseHTML(html);

    installGameShell(document as unknown as Document);

    for (const id of ["settingsPanel", "inventoryPanel", "slotUpgradesPanel"]) {
      const panel = document.getElementById(id);
      expect(panel, `#${id} should exist`).toBeTruthy();
      expect(panel?.parentElement, `#${id} must be mounted directly on body`).toBe(document.body);
      expect(panel?.closest("#hud")).toBeNull();
      expect(panel?.closest("#toolbar")).toBeNull();
    }
  });

  it("hides #pickupLog when any fullscreen window is open", () => {
    const css = readFileSync(resolve(process.cwd(), "public/assets/wildstat/game.css"), "utf8");
    expect(css).toContain(".has-fullscreen-window #pickupLog");
  });

  it("layers #offlineProgress above game windows and styles Town station sheets as non-modal fixed sheets", () => {
    const gameCss = readFileSync(resolve(process.cwd(), "public/assets/wildstat/game.css"), "utf8");
    const autoFarmCss = readFileSync(resolve(process.cwd(), "public/assets/wildstat/auto-farm.css"), "utf8");
    expect(gameCss).toMatch(/#offlineProgress\s*\{[^}]*z-index:\s*24/);
    expect(autoFarmCss).toMatch(/\.non-modal-sheet\s*\{[^}]*position:\s*fixed[^}]*z-index:\s*6[^}]*pointer-events:\s*auto/s);
    expect(autoFarmCss).toContain(".exchange-sheet.non-modal-sheet");
    expect(autoFarmCss).toContain(".has-fullscreen-window .non-modal-sheet");
  });
});
