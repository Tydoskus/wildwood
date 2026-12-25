import { afterEach, expect, it, vi } from "vitest";
import { createGameDocument } from "../../tests/helpers/game-document";
import { WORLD_BOSS } from "../../shared/world-boss";
import type { WorldBossView } from "../coop/services/world-boss-service";
import { installWorldBoss } from "./world-boss-window";

vi.mock("../game/runtime/boss/world-boss-arena", () => ({
  createWorldBossArena: () => vi.fn(),
  selectedSpot: (x: number) => Math.min(4, Math.floor(x * 5)),
}));
afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const document = createGameDocument();
  const window = document.defaultView!;
  const button = document.querySelector<HTMLButtonElement>("#worldBossBtn")!;
  let inTown = true;
  const round = 5000;
  let now = round * WORLD_BOSS.periodMs - 301000;
  let data: WorldBossView | null = null;
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", window);
  vi.stubGlobal(
    "Image",
    class {
      onload?: () => void;
      set src(_url: string) {
        this.onload?.();
      }
    },
  );
  const announce = vi.fn();
  const coop = {
    worldBoss: vi.fn((open: boolean) => (open ? data : undefined)),
    playWorldBoss: vi.fn(async (_round: number, _lane: number) => {}),
  };
  const ui = installWorldBoss({
    coop,
    button,
    announce,
    playing: () => true,
    inTown: () => inTown,
    serverTime: () => now,
    sound: vi.fn(),
    prepare: vi.fn(),
    lowPower: () => false,
    assets: () => ({}) as never,
    outfit: () => ({}),
  });
  const dialog = document.querySelector<HTMLDialogElement>("dialog.world-boss")!;
  dialog.showModal = () => {
    dialog.open = true;
  };
  dialog.close = () => {
    dialog.open = false;
  };
  const canvas = dialog.querySelector("canvas")!;
  canvas.getContext = vi.fn(() => ({ setTransform: vi.fn() })) as never;
  const click = () => button.click();
  const step = (ms: number) => {
    now += ms;
    ui.tick();
  };
  const action = dialog.querySelector<HTMLButtonElement>("[data-action]")!;
  return {
    document,
    button,
    leaveTown: () => { inTown = false; },
    coop,
    announce,
    round,
    ui,
    dialog,
    step,
    click,
    action,
    update: (v: WorldBossView) => {
      data = v;
    },
  };
}

it("keeps the Town boss button in Menu on Compact and restores it to the Classic toolbar", () => {
  const f = fixture();
  const tap = (id: string) => f.document.getElementById(id)!.click();
  expect(f.button.hidden).toBe(true);
  f.step(0);
  expect(f.button.hidden).toBe(false);
  expect(f.button.parentElement?.id).toBe("compactLinks");
  expect(f.button.querySelector(".toolbar-label")?.textContent).toBe("Boss");
  expect(f.document.querySelector("#toolbar #worldBossBtn")).toBeNull();
  tap("compactHudToggle");
  expect(f.button.parentElement?.id).toBe("toolbar");
  expect(f.button.nextElementSibling?.id).toBe("townBtn");
  tap("compactHudToggle");
  tap("compactMenuButton");
  expect(f.button.parentElement?.id).toBe("compactLinks");
  expect(f.document.getElementById("compactMenu")!.hidden).toBe(false);
  f.click();
  expect(f.ui.isOpen()).toBe(true);
  expect(f.document.getElementById("compactMenu")!.hidden).toBe(true);
  f.leaveTown();
  f.step(1000);
  expect(f.button.hidden).toBe(true);
  expect(f.ui.isOpen()).toBe(false);
});

it("opens from Town, sends a five minute warning, accepts a dodge, and stops sending when closed", () => {
  const f = fixture();
  f.step(0);
  f.step(1000);
  f.step(1000);
  f.click();
  expect(f.announce).toHaveBeenCalledTimes(1);
  expect(f.action.textContent).toBe("Close");
  expect(f.coop.playWorldBoss).not.toHaveBeenCalled();
  f.step(299000);
  expect(f.announce).toHaveBeenCalledTimes(2);
  expect(f.action.textContent).toBe("Join");
  expect(f.dialog.textContent).toContain("24 Gold · 2 Starshards · 2 Gems");
  expect(f.dialog.textContent).toContain("20% Eternal drop");
  f.action.click();
  expect(f.coop.playWorldBoss).toHaveBeenCalledWith(f.round, 2);
  f.dialog.onkeydown!({ key: "5", stopPropagation: vi.fn(), preventDefault: vi.fn() } as unknown as KeyboardEvent);
  f.step(170);
  expect(f.coop.playWorldBoss).toHaveBeenLastCalledWith(f.round, 4);
  f.step(2700);
  expect(f.coop.playWorldBoss).toHaveBeenCalledTimes(3);
  f.action.click();
  expect(f.coop.playWorldBoss).toHaveBeenLastCalledWith(f.round, WORLD_BOSS.spots);
  expect(f.coop.worldBoss).toHaveBeenLastCalledWith(false);
  expect(f.ui.isOpen()).toBe(false);
  f.step(5000);
  expect(f.coop.playWorldBoss).toHaveBeenCalledTimes(4);
});

it("lets the death animation finish before displaying the server's final standings", () => {
  const f = fixture();
  f.step(301000);
  f.click();
  f.action.click();
  f.update({
    round: f.round,
    hp: 0,
    gold: 24,
    starshards: 2,
    gearName: "Eternal Stormwing Bow ★10",
    gearWinner: "Rae",
    inCollection: true,
    wonGear: true,
    gems: 2,
    seconds: 25,
    count: 1,
    damage: 36000,
    dodges: 4,
    second: 30,
    joined: true,
    lane: 2,
    health: 100,
    recoverAt: 0,
    leaders: [
      {
        name: "Rae",
        mine: true,
        hp: 100,
        lane: 2,
        damage: 36000,
        networkId: 1,
        skinTone: 0,
        headItem: "",
        chestItem: "",
        feetItem: "",
        rightHandItem: "",
        leftHandItem: "",
      },
    ],
  });
  f.step(1000);
  const results = f.dialog.querySelector<HTMLElement>(".world-boss-results")!;
  expect(results.hidden).toBe(true);
  f.step(4400);
  expect(results.hidden).toBe(false);
  expect(results.textContent).toContain("Rae (You)");
  expect(results.textContent).toContain("You won Eternal Stormwing Bow ★10");
  expect(results.textContent).toContain("Collect at the Trade Chrysanthemum");
  expect(f.dialog.querySelector("[role=status]")!.textContent).toBe("+24 Gold · 2 Starshards · 2 Gems");
  f.action.click();
  expect(f.coop.playWorldBoss).toHaveBeenCalledTimes(1);
});
