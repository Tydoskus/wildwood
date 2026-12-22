import { afterEach, describe, expect, it, vi } from "vitest";
import { parseHTML } from "linkedom";
import { MAP_IDS } from "../../shared/rules";
import type { MapId } from "../game/world";
import { createMapGuideController, mapGuideTravelButton } from "./map-guide-controller";

const NAMES: Record<string, string> = { tutorial_forest: "Tutorial Forest", beginner_desert: "Beginner Desert", intermediate_snowlands: "Intermediate Snowlands", advanced_lava_wastes: "Advanced Lava Wastes" };
/** The first `campaign` maps open, then `endless` Endless stages. */
const opened = (campaign: number, endless = 0) => (mapId: MapId) => {
  const stage = /^endless_(\d+)$/.exec(mapId);
  return stage ? Number(stage[1]) <= endless : MAP_IDS.indexOf(mapId as never) < campaign;
};

describe("the Map Guide's Travel button", () => {
  it("is not shown on the player's own map and is Locked past the open ones", () => {
    expect(mapGuideTravelButton("beginner_desert", "beginner_desert", true)).toBeNull();
    expect(mapGuideTravelButton("advanced_lava_wastes", "town", false)).toEqual({ label: "Locked", disabled: true });
    expect(mapGuideTravelButton("tutorial_forest", "beginner_desert", true)?.disabled).toBe(false);
  });
});

describe("the Map Guide window", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  function setup(current: MapId, arrives = true) {
    const { document, window } = parseHTML(`<html><body><button id="trigger"></button><div id="mapGuide" hidden>
      <button id="mapGuidePrev"></button><p id="mapGuideKicker"></p><h2 id="title"></h2><button id="mapGuideNext"></button>
      <div class="map-guide-content"><div><canvas id="canvas"></canvas><div id="zones"></div></div>
      <section><table><tbody id="mapGuideEnemyRows"></tbody></table></section><section><header><h3>Item Drops</h3></header><div id="drops"></div></section></div>
      <button id="back"></button></div></body></html>`);
    vi.stubGlobal("window", window); vi.stubGlobal("document", document); vi.stubGlobal("HTMLElement", window.HTMLElement);
    vi.stubGlobal("ResizeObserver", class { observe() {} });
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const canvas = document.getElementById("canvas") as unknown as HTMLCanvasElement;
    Object.assign(canvas, { getContext: () => null, getBoundingClientRect: () => ({ width: 100, height: 100 }) });
    const state = { current };
    const prefer = vi.fn(), travel = vi.fn(async () => arrives);
    const get = <T>(id: string) => document.getElementById(id) as unknown as T;
    const guide = createMapGuideController({
      trigger: get("trigger"), overlay: get("mapGuide"), title: get("title"), canvas, zoneLabels: get("zones"), dropItems: get("drops"), back: get("back"),
    }, {
      currentMapId: () => state.current, mapName: id => NAMES[id] ?? id, paths: [], spawnSites: [], player: { x: 0, y: 0 },
      boss: () => null, portals: () => [], beforeOpen: () => {}, clearPlayerInput: () => {},
      mapUnlocked: opened(3), power: () => 4_200_000,
      travel: { prefer, travel },
    });
    const q = <T extends Element = HTMLElement>(selector: string) => document.querySelector(selector) as unknown as T;
    const click = (selector: string) => q(selector).dispatchEvent(new window.Event("click", { bubbles: true }));
    return { guide, state, prefer, travel, q, click };
  }

  it("offers no travel to the map the player is on", () => {
    const s = setup("beginner_desert");
    s.guide.open();
    expect(s.q<HTMLButtonElement>(".map-guide-travel-button").hidden).toBe(true);
  });

  it("travels straight to the shown map, closing the window; says so and reopens when it could not", async () => {
    const s = setup("beginner_desert");
    s.guide.open();
    s.click("#mapGuidePrev");
    s.click(".map-guide-travel-button");
    expect(s.travel).toHaveBeenCalledWith("tutorial_forest");
    expect(s.prefer).toHaveBeenCalledWith("tutorial_forest");
    expect(s.guide.isOpen()).toBe(false);
    const failing = setup("beginner_desert", false);
    failing.guide.open();
    failing.click("#mapGuidePrev");
    failing.click(".map-guide-travel-button");
    await Promise.resolve(); await Promise.resolve();
    expect(failing.guide.isOpen()).toBe(true);
  });

  it("locks the button on the map past the furthest open", () => {
    const s = setup("intermediate_snowlands");
    s.guide.open();
    s.click("#mapGuideNext");
    const button = s.q<HTMLButtonElement>(".map-guide-travel-button");
    expect([button.textContent, button.disabled]).toEqual(["Locked", true]);
    s.click(".map-guide-travel-button");
    expect(s.travel).not.toHaveBeenCalled();
  });
});
