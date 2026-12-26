import { afterEach, expect, it, vi } from "vitest";
import { createGameDocument } from "../../tests/helpers/game-document";
import { TOWN_ARRIVAL } from "../../shared/town";
import { DRAGON_MAP } from "../../shared/dragon-field";
import { WORLD_BOSS, RAID_ACTION } from "../../shared/world-boss";
import type { WorldBossView } from "../coop/services/world-boss-service";
import { installWorldBoss } from "./world-boss-window";

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const document = createGameDocument();
  const window = document.defaultView!;
  const button = document.querySelector<HTMLButtonElement>("#worldBossBtn")!;
  let map = "town";
  const player = { x: Number(TOWN_ARRIVAL.x), y: Number(TOWN_ARRIVAL.y), hp: 100 };
  const enter = vi.fn(async () => { map = DRAGON_MAP; return true; });
  const square = vi.fn(async () => { Object.assign(player, TOWN_ARRIVAL); return true; });
  const returnToTown = vi.fn(async () => { map = "town"; return true; });
  const camera = { x: 261, y: 516, zoom: 1 };
  const round = 5000;
  let now = round * WORLD_BOSS.periodMs - 301000;
  let data: WorldBossView | null = null;
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", window);
  vi.stubGlobal(
    "Image",
    class {
      complete = true;
      naturalWidth = 1344;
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
    map: () => map, traveling: () => false, player: player as never,
    enter, square, returnToTown, camera, damage: vi.fn(), burst: vi.fn(),
    canvas: { clientWidth: 390, clientHeight: 780 } as HTMLCanvasElement,
    serverTime: () => now,
    sound: vi.fn(),
    prepare: vi.fn(),
  });
  const dialog = document.querySelector<HTMLDialogElement>("dialog.world-boss")!;
  dialog.showModal = () => {
    dialog.open = true;
  };
  dialog.close = () => {
    dialog.open = false;
  };
  const click = () => button.click();
  const step = (ms: number) => {
    now += ms;
    ui.tick();
  };
  const action = dialog.querySelector<HTMLButtonElement>("[data-action]")!;
  return {
    document,
    button,
    player, enter, square, returnToTown, camera,
    leaveTown: () => { map = "tutorial_forest"; },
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

it("plays the flyover, lands and enters normal combat only on request", async () => {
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
  expect(f.dialog.textContent).toContain("Guaranteed Eternal drop · 1 winner");
  f.action.click();
  expect(f.ui.isOpen()).toBe(false);
  expect(f.ui.blocksInput()).toBe(true);
  f.step(1400);
  const camera = { ...f.camera };
  f.ui.render(() => expect(f.camera.zoom).toBeLessThan(1));
  expect(f.camera).toEqual(camera);
  f.step(2500);
  expect(f.ui.scene()?.field).toBe(false);
  expect(f.enter).not.toHaveBeenCalled();
  f.step(1100);
  await Promise.resolve();
  expect(f.enter).toHaveBeenCalledOnce();
  f.step(1);
  expect(f.ui.blocksInput()).toBe(false);
  expect(f.ui.target()?.hp).toBe(WORLD_BOSS.hp);
  expect(f.coop.playWorldBoss).toHaveBeenLastCalledWith(f.round, RAID_ACTION.present);
  await vi.waitFor(() => { f.ui.hit(true); expect(f.coop.playWorldBoss).toHaveBeenLastCalledWith(f.round, RAID_ACTION.strike); });
  f.leaveTown();
  f.step(3000);
  expect(f.coop.worldBoss).toHaveBeenLastCalledWith(false);
  expect(f.ui.target()).toBeNull();
  expect(f.coop.playWorldBoss).toHaveBeenCalledTimes(2);
});

it("leaves bystanders in Town and brings distant players to the square before flying in", async () => {
  const f = fixture();
  f.step(301000);
  f.step(5600);
  expect(f.ui.scene()?.flight).toBeCloseTo(5.6);
  expect(f.ui.blocksInput()).toBe(false);
  expect(f.enter).not.toHaveBeenCalled();
  const distant = fixture();
  distant.player.x += 1500;
  distant.step(301000);
  expect(distant.ui.scene()).toBeNull();
  distant.click();
  await vi.waitFor(() => { distant.step(1); expect(distant.ui.scene()?.flight).toBe(0); });
  expect(distant.square).toHaveBeenCalledOnce();
  expect(distant.enter).not.toHaveBeenCalled();
  distant.step(5000);
  expect(distant.enter).toHaveBeenCalledOnce();
});

it("lets the death animation finish before displaying the server's final standings", async () => {
  const f = fixture();
  f.step(301000);
  f.click();
  f.step(5000);
  await Promise.resolve();
  f.step(1);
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
  expect(f.returnToTown).toHaveBeenCalledOnce();
});
