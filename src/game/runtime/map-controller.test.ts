import { TOWN_ARRIVAL } from "../../../shared/town";
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawTownTeleport, endTownTeleport } from "./town/town-teleport";
import { createMapController, prepareMapTransition } from "./map-controller";
import type { PlayerState } from "./types";
import { DRAGON_PORTAL_CUTSCENE_SEEN_KEY } from "./game-settings";
import { createGameBootstrap } from "./game-bootstrap";
import { createGameSessionController } from "./game-session-controller";
import { parseHTML } from "linkedom";
import { CRYSTAL_HOLLOWS_MAP_ID, MOONFEN_MAP_ID, type MapId } from "../world";
import { portalArrival, portalExitPoint, PORTAL_EXIT_SPREAD } from "../../../shared/map-gateways";

/** Out of the harness desert's portal back, at the point drawn from where the way in was taken. */
const desertArrival = (from: { x: number; y: number }) => portalArrival({ x: 300, y: 300 }, from);

type MapControllerOptions = Parameters<typeof createMapController>[0];

function portalArrivalHarness(destinationArrival: { x: number; y: number }, overrides: Partial<MapControllerOptions> = {}) {
  const tutorialMapId = "tutorial_forest" as const;
  const desertMapId = "beginner_desert" as const;
  const bootstrap = createGameBootstrap();
  let currentMapId: MapId = tutorialMapId;
  let unlocked = true;
  let serverMap: { mapId: MapId; x: number; y: number; facing: number } | null = null;
  const prepareMapAssets = vi.fn(async () => {});
  const player: PlayerState = {
    x: 100, y: 68, r: 17, speed: 180, hp: 100, baseMaxHp: 100, maxHp: 100,
    damage: 4, attackRate: 1, projectileSpeed: 1_000, projectileCount: 1,
    attackRange: 200, knockback: 0, armor: 0, regen: 0, attackClock: 0,
    throwClock: 0, hurtClock: 0, facing: 0, combatFacing: null, moving: false,
  };
  const changeMap = vi.fn(async () => true);
  const markPortalCutsceneSeen = vi.fn();
  const onTravelStarted = vi.fn();
  const openTravel = vi.fn();
  const closeTravel = vi.fn();
  const controller = createMapController({
    openTravel, closeTravel,
    onTravelStarted,
    mapConfig: {
      ...bootstrap.mapConfig,
      endless_40: bootstrap.mapConfig.endless_40,
      endless_41: bootstrap.mapConfig.endless_41,
      [tutorialMapId]: {
        portal: { x: 100, y: 100, width: 100, height: 100, depth: 100, destination: desertMapId },
        arrival: { x: 100, y: 168 },
      },
      [desertMapId]: {
        portal: { x: 300, y: 300, width: 100, height: 100, depth: 300, destination: tutorialMapId },
        arrival: destinationArrival,
      },
    },
    markPortalCutsceneSeen,
    getCurrentMapId: () => currentMapId,
    setCurrentMapId: (mapId: typeof currentMapId) => { currentMapId = mapId; },
    player,
    camera: { x: 0, y: 0, zoom: 1 },
    viewport: () => ({ width: 800, height: 600 }),
    keys: { clear: vi.fn() },
    stopTouchMove: vi.fn(),
    cutsceneOverlay: { hidden: true } as HTMLElement,
    resizeViewport: vi.fn(),
    isDueling: () => false,
    running: () => true,
    localMapState: () => serverMap,
    changeMap,
    prepareMapAssets,
    syncStoppedPosition: vi.fn(),
    resetPresentationState: vi.fn(),
    fadeToWorld: (action: () => void) => action(),
    mapUnlocked: () => unlocked,
    syncMapMusic: vi.fn(),
    rebuildWorld: vi.fn(),
    spawnFromSite: vi.fn(),
    enemies: [],
    spawnSites: [],
    clearTransientCombat: vi.fn(),
    bosses: bootstrap.bosses,
    bossHazards: bootstrap.bossHazards,
    onCutsceneFinished: vi.fn(),
    ...overrides,
  } as unknown as MapControllerOptions);
  return {
    onTravelStarted, openTravel, closeTravel, changeMap, controller, currentMapId: () => currentMapId, desertMapId, player, markPortalCutsceneSeen,
    bootstrap, prepareMapAssets,
    setMap: (value: MapId) => { currentMapId = value; },
    setUnlocked: (value: boolean) => { unlocked = value; },
    setServerMap: (value: typeof serverMap) => { serverMap = value; },
  };
}

afterEach(() => { vi.unstubAllGlobals(); endTownTeleport(); vi.useRealTimers(); });

describe("developer direct travel", () => {
  it("teleports within the same map using the confirmed position even while the local table is stale", async () => {
    vi.useFakeTimers();
    const f = portalArrivalHarness({ x: 300, y: 400 });
    f.setServerMap({ mapId: "tutorial_forest", x: 100, y: 100, facing: 0 });
    const request = vi.fn(async () => ({ mapId: "tutorial_forest", x: 1800, y: 1900, facing: 1 }));
    const pending = f.controller.teleportToMap("tutorial_forest", request);
    await vi.advanceTimersByTimeAsync(650);
    expect(await pending).toBe(true);
    expect(request).toHaveBeenCalledOnce();
    expect(f.player).toMatchObject({ x: 1800, y: 1900, facing: 1 });
  });

  it("waits for server arrival and lazy art before switching to Endless 40", async () => {
    vi.useFakeTimers();
    const f = portalArrivalHarness({ x: 300, y: 400 });
    let finishAssets!: () => void;
    f.prepareMapAssets.mockImplementationOnce(() => new Promise<void>(resolve => { finishAssets = resolve; }));
    const request = vi.fn(async () => true);
    const pending = f.controller.teleportToMap("endless_40", request);
    await vi.advanceTimersByTimeAsync(650);
    expect(request).toHaveBeenCalledOnce();
    expect(f.currentMapId()).toBe("tutorial_forest");
    f.setServerMap({ mapId: "endless_40", x: 580, y: 770, facing: 1 });
    await vi.advanceTimersByTimeAsync(25);
    expect(f.prepareMapAssets).toHaveBeenCalledWith("endless_40");
    expect(f.currentMapId()).toBe("tutorial_forest");
    finishAssets();
    expect(await pending).toBe(true);
    expect(f.currentMapId()).toBe("endless_40");
    expect(f.player).toMatchObject({ x: 580, y: 770, facing: 1 });
    expect(f.controller.isMapTransitioning()).toBe(false);
  });
  it("releases the transition when permission is denied", async () => {
    vi.useFakeTimers();
    const f = portalArrivalHarness({ x: 300, y: 400 });
    const pending = f.controller.teleportToMap("endless_40", async () => false);
    await vi.advanceTimersByTimeAsync(650);
    expect(await pending).toBe(false);
    expect(f.controller.isMapTransitioning()).toBe(false);
    expect(f.currentMapId()).toBe("tutorial_forest");
  });
});

describe("cutscene completion", () => {
  it("skips mid-pan, restores the camera and consumes the result exactly once", () => {
    const { document } = parseHTML("<html><body></body></html>");
    vi.stubGlobal("document", document);
    const camera = { x: 318, y: 227, zoom: 1.7 };
    const initial = { ...camera };
    const cutsceneOverlay = document.createElement("div");
    const onCutsceneFinished = vi.fn();
    const h = portalArrivalHarness({ x: 300, y: 400 }, { camera, cutsceneOverlay, onCutsceneFinished });
    expect(h.controller.startBossPortalCutscene("dragon")).toBe(true);
    h.controller.updatePortalCutscene(2);
    expect(camera).not.toEqual(initial);
    expect(h.controller.skipPortalCutscene()).toBe(true);
    expect(h.controller.skipPortalCutscene()).toBe(false);
    expect(h.controller.updatePortalCutscene(20)).toBe(false);
    expect(camera).toEqual(initial);
    expect(cutsceneOverlay.hidden).toBe(true);
    expect(document.body.classList.contains("is-cutscene")).toBe(false);
    expect(h.controller.portalRevealIntensity()).toBe(-1);
    expect(h.controller.portalBlackoutOpacity()).toBe(0);
    expect(h.controller.portalDestinationOpacity()).toBe(0);
    expect(h.markPortalCutsceneSeen).toHaveBeenCalledExactlyOnceWith(DRAGON_PORTAL_CUTSCENE_SEEN_KEY);
    expect(onCutsceneFinished).toHaveBeenCalledOnce();
  });

  it("releases the overlay if a full-screen window takes over mid-scene", () => {
    vi.stubGlobal("document", { body: { classList: { add: vi.fn(), remove: vi.fn() } } });
    let blocked = false;
    const h = portalArrivalHarness({ x: 300, y: 400 }, { portalCutsceneBlocked: () => blocked });
    expect(h.controller.startBossPortalCutscene("dragon")).toBe(true);
    blocked = true;
    expect(h.controller.updatePortalCutscene(.1)).toBe(false);
    expect(h.controller.isCutsceneActive()).toBe(false);
    expect(h.controller.startBossPortalCutscene("dragon")).toBe(false);
  });

  it.each(["queued", "playing"])("follows Warden II to Endless 41 with a %s reveal, even without another world tick", async phase => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { body: { classList: { add: vi.fn(), remove: vi.fn() } } });
    const onServerMove = vi.fn(() => true);
    const h = portalArrivalHarness({ x: 300, y: 400 }, { onServerMove });
    h.setMap("endless_40");
    h.setUnlocked(false);
    h.controller.queuePortalReveal("endless_40");
    h.setUnlocked(true);
    if (phase === "playing") {
      h.controller.updatePortal(.1);
      expect(h.controller.isCutsceneActive()).toBe(true);
    }
    h.setServerMap({ mapId: "endless_41", x: 920, y: 630, facing: 1 });
    h.controller.reconcileMapFromServer();
    h.controller.reconcileMapFromServer();
    await vi.advanceTimersByTimeAsync(0);
    expect(onServerMove).toHaveBeenCalledExactlyOnceWith("endless_40", "endless_41");
    expect(h.currentMapId()).toBe("endless_41");
    expect(h.player).toMatchObject({ x: 920, y: 630 });
    expect(h.controller.isMapTransitioning()).toBe(false);
    expect(h.controller.isCutsceneActive()).toBe(false);
    expect(h.controller.serverMovePending()).toBe(false);
    expect(h.markPortalCutsceneSeen).not.toHaveBeenCalled();
  });

  it("respects the setting for early, queued and Endless reveals without changing unlocks", () => {
    let enabled = false;
    const h = portalArrivalHarness({ x: 300, y: 400 }, { portalCutscenesEnabled: () => enabled });
    expect(h.controller.startBossPortalCutscene("dragon")).toBe(false);
    h.setMap("endless_40");
    h.setUnlocked(false);
    h.controller.queuePortalReveal("endless_40");
    h.setUnlocked(true);
    expect(h.controller.startProceduralPortalCutscene()).toBe(false);
    expect(h.controller.portalIsUnlocked(h.controller.secondaryPortal()!)).toBe(true);
    enabled = true;
    h.controller.updatePortal(.1);
    expect(h.controller.isCutsceneActive()).toBe(false);
    expect(h.markPortalCutsceneSeen).not.toHaveBeenCalled();
  });

  it("persists the cutscene as seen once it finishes", () => {
    vi.stubGlobal("document", { body: { classList: { add: vi.fn(), remove: vi.fn() } } });
    const { controller, markPortalCutsceneSeen } = portalArrivalHarness({ x: 300, y: 400 });
    controller.startBossPortalCutscene("dragon");
    expect(markPortalCutsceneSeen).not.toHaveBeenCalled();
    controller.updatePortalCutscene(20);
    expect(markPortalCutsceneSeen).toHaveBeenCalledExactlyOnceWith(DRAGON_PORTAL_CUTSCENE_SEEN_KEY);
  });
});

describe("portal arrival activation", () => {
  it("gates the Moonfen exit and supports the actual Crystal Hollows round trip", async () => {
    const harness = portalArrivalHarness({ x: 300, y: 400 });
    const { controller, player, bootstrap, changeMap, prepareMapAssets } = harness;
    // Moonfen's way on and Crystal Hollows' way back, in the middle of their maps.
    const useOf = (portal: { x: number; y: number; height: number } | null | undefined) => ({ x: portal!.x, y: portal!.y - portal!.height * .32 });
    const onward = useOf(bootstrap.mapConfig[MOONFEN_MAP_ID].secondaryPortal), back = useOf(bootstrap.mapConfig[CRYSTAL_HOLLOWS_MAP_ID].portal);
    // Out of Crystal Hollows' portal back to Moonfen, where they stood in Moonfen's, as the server lands them (map-travel.ts).
    const arrival = portalArrival(bootstrap.mapConfig[CRYSTAL_HOLLOWS_MAP_ID].portal!, onward);
    controller.loadMap(MOONFEN_MAP_ID, bootstrap.mapConfig[MOONFEN_MAP_ID].arrival.x, bootstrap.mapConfig[MOONFEN_MAP_ID].arrival.y);
    harness.setUnlocked(false);
    player.x = onward.x;
    player.y = onward.y;
    controller.updatePortal(1 / 60);
    expect(changeMap).not.toHaveBeenCalled();

    harness.setUnlocked(true);
    controller.updatePortal(1 / 60);
    await vi.waitFor(() => expect(harness.currentMapId()).toBe(CRYSTAL_HOLLOWS_MAP_ID));
    expect(changeMap).toHaveBeenLastCalledWith(CRYSTAL_HOLLOWS_MAP_ID, onward.x, onward.y);
    expect(prepareMapAssets).toHaveBeenCalledWith(CRYSTAL_HOLLOWS_MAP_ID);
    expect(player).toMatchObject(arrival);

    bootstrap.bossHazards.prismshell.push({ x: 100, y: 100, r: 86, timer: .5, maxTimer: 1 });
    // Out of the portal it arrived in first.
    player.y += 120;
    controller.updatePortal(1 / 60);
    player.x = back.x;
    player.y = back.y;
    controller.updatePortal(1 / 60);
    await vi.waitFor(() => expect(harness.currentMapId()).toBe(MOONFEN_MAP_ID));
    expect(changeMap).toHaveBeenLastCalledWith(MOONFEN_MAP_ID, back.x, back.y);
    expect(bootstrap.bossHazards.prismshell).toHaveLength(0);
    expect(bootstrap.bosses.prismshell.shatter).toBeNull();
  });

  it("accepts a restored Crystal Hollows location from the server", async () => {
    const harness = portalArrivalHarness({ x: 300, y: 400 });
    harness.setServerMap({ mapId: CRYSTAL_HOLLOWS_MAP_ID, x: 950, y: 1250, facing: 1 });
    harness.controller.reconcileMapFromServer();
    await vi.waitFor(() => expect(harness.currentMapId()).toBe(CRYSTAL_HOLLOWS_MAP_ID));
    expect(harness.player).toMatchObject({ x: 950, y: 1250, facing: 1 });
    expect(harness.prepareMapAssets).toHaveBeenCalledWith(CRYSTAL_HOLLOWS_MAP_ID);
  });

  it("arrives in front of the portal back, which takes the player home when walked into", async () => {
    const { changeMap, controller, currentMapId, desertMapId, player } = portalArrivalHarness({ x: 300, y: 400 });
    controller.updatePortal(1 / 60);
    await vi.waitFor(() => expect(currentMapId()).toBe(desertMapId));
    expect(player).toMatchObject(desertArrival({ x: 100, y: 68 }));
    controller.updatePortal(1 / 60);
    expect(changeMap).toHaveBeenCalledTimes(1);

    player.x = 300;
    player.y = 268;
    controller.updatePortal(1 / 60);
    await vi.waitFor(() => expect(changeMap).toHaveBeenCalledTimes(2));
  });

  it("requires exiting first only when an arrival is inside a portal trigger", async () => {
    const { changeMap, controller, currentMapId, desertMapId, player } = portalArrivalHarness({ x: 300, y: 268 });
    controller.updatePortal(1 / 60);
    await vi.waitFor(() => expect(currentMapId()).toBe(desertMapId));

    controller.updatePortal(1 / 60);
    expect(changeMap).toHaveBeenCalledTimes(1);
    player.y = 400;
    controller.updatePortal(1 / 60);
    player.y = 268;
    controller.updatePortal(1 / 60);
    await vi.waitFor(() => expect(changeMap).toHaveBeenCalledTimes(2));
  });
});

describe("loaded standing in a portal", () => {
  // The desert's portal back has its middle at (300, 268) and takes the player within 48 of it.
  it("takes a player loaded in it through when they walk deeper in, not when they walk about or out", async () => {
    const { changeMap, controller, player, currentMapId } = portalArrivalHarness({ x: 300, y: 400 });
    // A reload: the saved spot is inside the portal.
    controller.loadMap("beginner_desert", 300, 298);
    controller.updatePortal(1 / 60);
    player.y = 308;
    controller.updatePortal(1 / 60);
    expect(changeMap).not.toHaveBeenCalled();
    player.y = 290;
    controller.updatePortal(1 / 60);
    await vi.waitFor(() => expect(currentMapId()).toBe("tutorial_forest"));
    expect(changeMap).toHaveBeenCalledTimes(1);
  });

  it("comes out in the circle in front of the portal, at the point drawn from where the way in was taken", async () => {
    const { changeMap, controller, player, currentMapId, desertMapId } = portalArrivalHarness({ x: 300, y: 400 });
    // Into the forest's portal 40 below its middle: out in front of the desert's, a different point than from its middle.
    player.y = 108;
    controller.updatePortal(1 / 60);
    await vi.waitFor(() => expect(currentMapId()).toBe(desertMapId));
    expect(player).toMatchObject(desertArrival({ x: 100, y: 108 }));
    expect(desertArrival({ x: 100, y: 108 })).not.toEqual(desertArrival({ x: 100, y: 68 }));
    const middle = portalExitPoint({ x: 300, y: 300 });
    expect(Math.hypot(player.x - middle.x, player.y - middle.y)).toBeLessThanOrEqual(PORTAL_EXIT_SPREAD);
    controller.updatePortal(1 / 60);
    expect(changeMap).toHaveBeenCalledTimes(1);
  });

  it("waits for a step out, unless Auto Farm is taking the player through it", async () => {
    let wanted = false;
    const { changeMap, controller, desertMapId, currentMapId } = portalArrivalHarness({ x: 300, y: 400 }, {
      portalIntent: destination => wanted && destination === "beginner_desert" ? "advance" : "manual",
    });
    // A reload mid Move On: back in the portal it was walking into.
    controller.loadMap("tutorial_forest", 100, 68);
    controller.updatePortal(1 / 60);
    expect(changeMap).not.toHaveBeenCalled();
    wanted = true;
    controller.updatePortal(1 / 60);
    await vi.waitFor(() => expect(currentMapId()).toBe(desertMapId));
    expect(changeMap).toHaveBeenCalledTimes(1);
  });
});

describe("walking straight through a portal", () => {
  function confirmable() {
    let answer!: (changed: boolean) => void;
    const changeMap = vi.fn(() => new Promise<boolean>((resolve) => { answer = resolve; }));
    const syncStoppedPosition = vi.fn();
    const harness = portalArrivalHarness({ x: 300, y: 400 }, { changeMap, syncStoppedPosition, instantTravelReady: () => true });
    return { ...harness, changeMap, syncStoppedPosition, answer: (changed: boolean) => answer(changed) };
  }

  it("is on the next map the same frame and walks on at once, sending where it stands once the server agrees", async () => {
    const f = confirmable();
    f.controller.updatePortal(1 / 60);
    expect(f.currentMapId()).toBe(f.desertMapId);
    // In front of the desert's portal back to the forest, where the server lands the player too.
    expect(f.player).toMatchObject(desertArrival({ x: 100, y: 68 }));
    expect(f.changeMap).toHaveBeenCalledWith(f.desertMapId, 100, 68);
    expect(f.prepareMapAssets).toHaveBeenCalledWith(f.desertMapId);
    // Free to walk, but no other travel until the server answers.
    expect(f.controller.isMapTransitioning()).toBe(false);
    expect(f.controller.isArrivalPending()).toBe(true);
    expect(f.syncStoppedPosition).not.toHaveBeenCalled();
    f.player.x = 300;
    f.player.y = 268;
    f.controller.updatePortal(1 / 60);
    expect(f.changeMap).toHaveBeenCalledOnce();
    f.player.y = 360;
    f.answer(true);
    await vi.waitFor(() => expect(f.controller.isArrivalPending()).toBe(false));
    expect(f.syncStoppedPosition).toHaveBeenCalledOnce();
    expect(f.currentMapId()).toBe(f.desertMapId);
    expect(f.player.y).toBe(360);
  });

  it("puts the player back in the portal they walked into when the server refuses", async () => {
    const f = confirmable();
    f.controller.updatePortal(1 / 60);
    f.answer(false);
    await vi.waitFor(() => expect(f.currentMapId()).toBe("tutorial_forest"));
    expect(f.player).toMatchObject({ x: 100, y: 68 });
    expect(f.controller.isMapTransitioning()).toBe(false);
    expect(f.syncStoppedPosition).toHaveBeenCalledOnce();
    // Standing in the portal after the refusal never sends the player straight back in.
    f.controller.updatePortal(1 / 60);
    expect(f.changeMap).toHaveBeenCalledOnce();
  });

  it("opens the Town picker's choice straight away, without the teleport's wait", async () => {
    const f = confirmable();
    f.setMap("town");
    const travel = f.controller.travelFromHome(f.desertMapId);
    expect(f.currentMapId()).toBe(f.desertMapId);
    expect(f.changeMap).toHaveBeenCalledWith(f.desertMapId, 100, 68);
    f.answer(true);
    expect(await travel).toBe(true);
    expect(f.controller.isMapTransitioning()).toBe(false);
  });

  it("takes a refused Town picker trip back to the Town, so the picker can say so", async () => {
    const f = confirmable();
    f.setMap("town");
    const travel = f.controller.travelFromHome(f.desertMapId);
    f.answer(false);
    expect(await travel).toBe(false);
    expect(f.currentMapId()).toBe("town");
  });

  it("leaves the player's own input alone through a walk-through, and carries the camera with the player", () => {
    const camera = { x: 40, y: 10, zoom: 1 }, keys = { clear: vi.fn() }, stopTouchMove = vi.fn();
    const f = portalArrivalHarness({ x: 300, y: 400 }, { instantTravelReady: () => true, camera, keys, stopTouchMove, changeMap: vi.fn(() => new Promise<boolean>(() => {})) });
    f.controller.updatePortal(1 / 60);
    expect(f.currentMapId()).toBe(f.desertMapId);
    // Held keys and the stick carry on: the player walks on as long as they hold them, and stops when they let go.
    expect(keys.clear).not.toHaveBeenCalled();
    expect(stopTouchMove).not.toHaveBeenCalled();
    // The arch holds its place on screen: the camera moved exactly as far as the player.
    const arrival = desertArrival({ x: 100, y: 68 });
    expect(camera).toEqual({ x: 40 + arrival.x - 100, y: 10 + arrival.y - 68, zoom: 1 });
  });

  it("still stops the player for a crossing that waits on the server behind the fade", () => {
    const keys = { clear: vi.fn() }, stopTouchMove = vi.fn();
    const f = portalArrivalHarness({ x: 300, y: 400 }, { instantTravelReady: () => false, keys, stopTouchMove });
    f.controller.updatePortal(1 / 60);
    expect(keys.clear).toHaveBeenCalled();
    expect(stopTouchMove).toHaveBeenCalled();
  });

  it("waits for the server, as before, when the destination's art is still loading", async () => {
    const f = portalArrivalHarness({ x: 300, y: 400 }, { instantTravelReady: () => false });
    f.controller.updatePortal(1 / 60);
    expect(f.currentMapId()).toBe("tutorial_forest");
    await vi.waitFor(() => expect(f.currentMapId()).toBe(f.desertMapId));
  });
});

describe("map asset transition gate", () => {
  it("handles asset failure even when the server rejects the move", async () => {
    await expect(prepareMapTransition(() => false, () => Promise.reject(new Error("missing art")))).resolves.toBe(false);
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  it("starts destination art beside the server move and waits for it before arrival", async () => {
    let finishAssets!: () => void;
    const assetsReady = new Promise<void>((resolve) => { finishAssets = resolve; });
    const events: string[] = [];
    const transition = prepareMapTransition(
      async () => { events.push("server"); return true; },
      () => { events.push("assets"); return assetsReady; },
    );
    let arrived = false;
    void transition.then(() => { arrived = true; });

    await Promise.resolve();
    expect(events).toEqual(["assets", "server"]);
    expect(arrived).toBe(false);

    finishAssets();
    await expect(transition).resolves.toBe(true);
  });

  it("does not hold a rejected server move open for destination art", async () => {
    const neverReady = new Promise<void>(() => {});
    await expect(prepareMapTransition(
      () => false,
      vi.fn(() => neverReady),
    )).resolves.toBe(false);
  });
});


describe("reset map presentation", () => {
  it("does not let an old server-map asset load overwrite the reset tutorial", async () => {
    const h = portalArrivalHarness({ x: 300, y: 400 });
    let finishAssets!: () => void;
    h.prepareMapAssets.mockImplementationOnce(() => new Promise<void>(done => { finishAssets = done; }));
    h.setServerMap({ mapId: CRYSTAL_HOLLOWS_MAP_ID, x: 950, y: 1250, facing: 1 });
    h.controller.reconcileMapFromServer();
    expect(h.controller.isMapTransitioning()).toBe(true);
    h.controller.loadMap("tutorial_forest", 500, 500);
    finishAssets();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(h.currentMapId()).toBe("tutorial_forest");
    expect(h.player).toMatchObject({ x: 500, y: 500 });
    expect(h.controller.isMapTransitioning()).toBe(false);
  });
});

describe("Town teleport", () => {
  it("has the Town's travel portal without triggering it from the arrival", () => {
    const h = portalArrivalHarness({ x: 300, y: 400 });
    h.controller.loadMap("town", TOWN_ARRIVAL.x, TOWN_ARRIVAL.y);
    expect(h.controller.activePortal()).toMatchObject({ label: "Travel" });
    h.controller.resolvePortalCollision();
    h.controller.updatePortal(1);
    expect(h.player).toMatchObject({ x: TOWN_ARRIVAL.x, y: TOWN_ARRIVAL.y });
    expect(h.changeMap).not.toHaveBeenCalled();
    expect(h.openTravel).not.toHaveBeenCalled();
  });
  it("opens the picker on the Town's portal instead of travelling, and only again after walking off it", () => {
    const h = portalArrivalHarness({ x: 300, y: 400 });
    h.controller.loadMap("town", TOWN_ARRIVAL.x, TOWN_ARRIVAL.y);
    const portal = h.controller.activePortal()!;
    const onPad = () => { h.player.x = portal.x; h.player.y = portal.y - portal.height * .32; };
    onPad(); h.controller.updatePortal(1);
    expect(h.openTravel).toHaveBeenCalledOnce();
    expect(h.changeMap).not.toHaveBeenCalled();
    expect(h.onTravelStarted).not.toHaveBeenCalled();
    for (let frame = 0; frame < 5; frame++) h.controller.updatePortal(1);
    expect(h.openTravel).toHaveBeenCalledOnce();
    expect(h.closeTravel).not.toHaveBeenCalled();
    // Walking off the pad with the picker open closes it: the server would refuse a trip sent from there.
    h.player.y += 200; h.controller.updatePortal(1);
    expect(h.closeTravel).toHaveBeenCalledOnce();
    onPad(); h.controller.updatePortal(1);
    expect(h.openTravel).toHaveBeenCalledTimes(2);
  });
  it("takes Home's pad straight to the Town, with no picker", () => {
    const h = portalArrivalHarness({ x: 300, y: 400 });
    h.controller.loadMap("home_exterior", 500, 700);
    const portal = h.controller.activePortal()!;
    expect(portal).toMatchObject({ destination: "town", label: "Town" });
    h.player.x = portal.x; h.player.y = portal.y - portal.height * .32;
    h.controller.updatePortal(1);
    expect(h.openTravel).not.toHaveBeenCalled();
    expect(h.changeMap).toHaveBeenCalledWith("town", h.player.x, h.player.y);
  });
  it("travels from the Town to the picked map through the server and stops autofarm first", async () => {
    vi.useFakeTimers();
    const h = portalArrivalHarness({ x: 300, y: 400 });
    h.controller.loadMap("town", 600, 442);
    h.changeMap.mockImplementationOnce(async () => {
      h.setServerMap({ mapId: "beginner_desert", x: 360, y: 770, facing: 0 });
      return true;
    });
    const travel = h.controller.travelFromHome("beginner_desert");
    expect(h.onTravelStarted).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(650);
    expect(await travel).toBe(true);
    expect(h.changeMap).toHaveBeenCalledWith("beginner_desert", 600, 442);
    expect(h.currentMapId()).toBe("beginner_desert");
    expect(h.player).toMatchObject({ x: 360, y: 770 });
    expect(await h.controller.travelFromHome("tutorial_forest")).toBe(false);
  });
  it("remembers which map the toolbar teleport left for the Town", async () => {
    vi.useFakeTimers();
    const h = portalArrivalHarness({ x: 300, y: 400 });
    expect(h.controller.homeDeparture()).toBeNull();
    h.changeMap.mockImplementationOnce(async () => {
      h.setServerMap({ mapId: "town", x: 500, y: 700, facing: 0 });
      return true;
    });
    const travel = h.controller.teleportHome();
    await vi.advanceTimersByTimeAsync(650);
    expect(await travel).toBe(true);
    expect(h.controller.homeDeparture()).toBe("tutorial_forest");
  });
  afterEach(() => vi.useRealTimers());
  it("locks departure, waits for server state, and restores the server return point", async () => {
    vi.useFakeTimers();
    const h = portalArrivalHarness({ x: 300, y: 400 });
    h.player.x = 1234; h.player.y = 2345;
    h.changeMap.mockImplementationOnce(async () => {
      h.setServerMap({ mapId: "town", x: 500, y: 700, facing: 0 });
      return true;
    });
    const travel = h.controller.teleportHome();
    expect(h.onTravelStarted).toHaveBeenCalledOnce();
    expect(h.controller.isMapTransitioning()).toBe(true);
    expect(await h.controller.teleportHome()).toBe(false);
    expect(h.changeMap).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(650);
    expect(await travel).toBe(true);
    expect(h.currentMapId()).toBe("town");
    expect(h.changeMap).toHaveBeenCalledWith("town", 1234, 2345);
    h.player.x = 380; h.player.y = 414;
    h.changeMap.mockImplementationOnce(async () => {
      h.setServerMap({ mapId: "tutorial_forest", x: 1234, y: 2345, facing: Math.PI });
      return true;
    });
    const back = h.controller.teleportHome();
    await vi.advanceTimersByTimeAsync(650);
    expect(await back).toBe(true);
    expect(h.player).toMatchObject({ x: 1234, y: 2345, facing: Math.PI });
    expect(h.controller.isMapTransitioning()).toBe(false);
  });
  it("sends Fight from the Town as the same Town request, then follows the server back to the fight", async () => {
    vi.useFakeTimers();
    const h = portalArrivalHarness({ x: 300, y: 400 });
    h.controller.loadMap("town", 6_120, 5_110);
    h.changeMap.mockImplementationOnce(async () => {
      h.setServerMap({ mapId: "beginner_desert", x: 900, y: 1_200, facing: 0 });
      return true;
    });
    const back = h.controller.teleportHome();
    await vi.advanceTimersByTimeAsync(650);
    expect(await back).toBe(true);
    expect(h.changeMap).toHaveBeenCalledWith("town", 6_120, 5_110);
    expect(h.changeMap).not.toHaveBeenCalledWith("home_exterior", expect.anything(), expect.anything());
    expect(h.currentMapId()).toBe("beginner_desert");
    expect(h.player).toMatchObject({ x: 900, y: 1_200 });
  });
  it("never offers Home as a picked destination from the Town", async () => {
    const h = portalArrivalHarness({ x: 300, y: 400 });
    h.controller.loadMap("town", 6_120, 5_110);
    expect(await h.controller.travelFromHome("home_exterior")).toBe(false);
    expect(h.changeMap).not.toHaveBeenCalled();
  });
  it("keeps the player in place and unlocks input when travel fails", async () => {
    vi.useFakeTimers();
    const h = portalArrivalHarness({ x: 300, y: 400 });
    h.changeMap.mockResolvedValueOnce(false);
    const travel = h.controller.teleportHome();
    await vi.advanceTimersByTimeAsync(650);
    expect(await travel).toBe(false);
    expect(h.currentMapId()).toBe("tutorial_forest");
    expect(h.player).toMatchObject({ x: 100, y: 68 });
    expect(h.controller.isMapTransitioning()).toBe(false);
  });
});


it("requires leaving a failed portal before attempting it again", async () => {
  const h = portalArrivalHarness({ x: 300, y: 400 });
  h.changeMap.mockResolvedValue(false);
  h.controller.updatePortal(.016);
  await vi.waitFor(() => expect(h.controller.isMapTransitioning()).toBe(false));
  expect(h.changeMap).toHaveBeenCalledTimes(1);
  for (let frame = 0; frame < 10; frame++) h.controller.updatePortal(1);
  expect(h.changeMap).toHaveBeenCalledTimes(1);
  h.player.x = 500;
  h.controller.updatePortal(1);
  h.player.x = 100;
  h.controller.updatePortal(1);
  await vi.waitFor(() => expect(h.changeMap).toHaveBeenCalledTimes(2));
});

function expectPlayerVisible() {
  const draw = vi.fn();
  drawTownTeleport({} as CanvasRenderingContext2D, 0, 0, draw);
  expect(draw).toHaveBeenCalledOnce();
}

it.each(["reducer", "state", "assets"])("bounds a stalled home %s and ignores late completion", async stage => {
  vi.useFakeTimers();
  const h = portalArrivalHarness({ x: 300, y: 400 });
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  if (stage === "reducer") h.changeMap.mockImplementationOnce(async () => { await pending; return true; });
  if (stage !== "state") h.setServerMap({ mapId: "town", x: 500, y: 700, facing: 0 });
  if (stage === "assets") h.prepareMapAssets.mockImplementationOnce(() => pending);
  const travel = h.controller.teleportHome();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await travel).toBe(false);
  expect(h.controller.isMapTransitioning()).toBe(false);
  expectPlayerVisible();
  h.controller.loadMap("beginner_desert", 600, 900);
  finish();
  await vi.advanceTimersByTimeAsync(50);
  expect(h.currentMapId()).toBe("beginner_desert");
  expect(h.player).toMatchObject({ x: 600, y: 900 });
  expectPlayerVisible();
});

it("clears departure on reset and prevents stale cleanup unlocking a new teleport", async () => {
  vi.useFakeTimers();
  const h = portalArrivalHarness({ x: 300, y: 400 });
  let finish!: (changed: boolean) => void;
  h.changeMap.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }));
  const old = h.controller.teleportHome();
  await vi.advanceTimersByTimeAsync(700);
  h.controller.loadMap("tutorial_forest", 500, 500);
  expectPlayerVisible();
  h.changeMap.mockResolvedValueOnce(false);
  const next = h.controller.teleportHome();
  finish(false);
  expect(await old).toBe(false);
  expect(h.controller.isMapTransitioning()).toBe(true);
  await vi.advanceTimersByTimeAsync(650);
  expect(await next).toBe(false);
  expect(h.controller.isMapTransitioning()).toBe(false);
  expectPlayerVisible();
});

it.each(["reducer", "assets"])("restores visibility after rejected home %s", async stage => {
  vi.useFakeTimers();
  const h = portalArrivalHarness({ x: 300, y: 400 });
  h.setServerMap({ mapId: "town", x: 500, y: 700, facing: 0 });
  if (stage === "reducer") h.changeMap.mockRejectedValueOnce(new Error("Disconnected"));
  else h.prepareMapAssets.mockRejectedValueOnce(new Error("Asset failed"));
  const travel = h.controller.teleportHome();
  await vi.advanceTimersByTimeAsync(650);
  expect(await travel).toBe(false);
  expect(h.controller.isMapTransitioning()).toBe(false);
  expectPlayerVisible();
});

it("rejects an arrival replaced during asset loading", async () => {
  vi.useFakeTimers();
  const h = portalArrivalHarness({ x: 300, y: 400 });
  let finish!: () => void;
  h.setServerMap({ mapId: "town", x: 500, y: 700, facing: 0 });
  h.prepareMapAssets.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  const travel = h.controller.teleportHome();
  await vi.advanceTimersByTimeAsync(650);
  h.setServerMap({ mapId: "beginner_desert", x: 800, y: 900, facing: 1 });
  finish();
  expect(await travel).toBe(false);
  expectPlayerVisible();
  h.controller.reconcileMapFromServer();
  await vi.advanceTimersByTimeAsync(0);
  expect(h.currentMapId()).toBe("beginner_desert");
  expect(h.player).toMatchObject({ x: 800, y: 900 });
});

it.each(["reject", "stall"])("allows reconciliation to retry after assets %s", async mode => {
  vi.useFakeTimers();
  const h = portalArrivalHarness({ x: 300, y: 400 });
  h.setServerMap({ mapId: "town", x: 500, y: 700, facing: 0 });
  if (mode === "reject") h.prepareMapAssets.mockRejectedValueOnce(new Error("Asset failed"));
  else h.prepareMapAssets.mockImplementationOnce(() => new Promise<void>(() => {}));
  h.controller.reconcileMapFromServer();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(h.controller.isMapTransitioning()).toBe(false);
  h.controller.reconcileMapFromServer();
  await vi.advanceTimersByTimeAsync(0);
  expect(h.currentMapId()).toBe("town");
  expectPlayerVisible();
});

it("bounds portal waits even when the map reducer never acknowledges", async () => {
  vi.useFakeTimers();
  try {
    const pending = prepareMapTransition(() => new Promise<boolean>(() => {}), async () => {});
    const result = expect(pending).rejects.toThrow("Map transition timed out");
    await vi.advanceTimersByTimeAsync(30_000);
    await result;
  } finally { vi.useRealTimers(); }
});

it("reveals the next Endless portal without submitting an unsupported campaign cutscene key", () => {
  vi.stubGlobal("document", { body: { classList: { add: vi.fn(), remove: vi.fn() } } });
  const h = portalArrivalHarness({ x: 300, y: 400 });
  h.setMap("endless_40");
  expect(h.controller.startProceduralPortalCutscene()).toBe(true);
  expect(h.controller.cutscenePortal().destination).toBe("endless_41");
  expect(h.prepareMapAssets).toHaveBeenCalledWith("endless_41");
  expect(h.controller.startProceduralPortalCutscene()).toBe(false);
  h.controller.updatePortalCutscene(20);
  expect(h.controller.isCutsceneActive()).toBe(false);
  expect(h.markPortalCutsceneSeen).not.toHaveBeenCalled();
});


it.each(["samurai_garden", "ion_citadel", "endless_40"] as const)("queues %s's first portal reveal until the server confirms the unlock and the player is alive", mapId => {
  vi.stubGlobal("document", { body: { classList: { add: vi.fn(), remove: vi.fn() } } });
  const h = portalArrivalHarness({ x: 300, y: 400 });
  h.setMap(mapId);
  h.setUnlocked(false);
  h.controller.queuePortalReveal(mapId);
  h.controller.updatePortal(.1);
  expect(h.controller.isCutsceneActive()).toBe(false);
  h.setUnlocked(true);
  h.player.hp = 0;
  h.controller.updatePortal(.1);
  expect(h.controller.isCutsceneActive()).toBe(false);
  h.player.hp = 100;
  h.controller.updatePortal(.1);
  expect(h.controller.isCutsceneActive()).toBe(true);
  expect(h.controller.cutscenePortal().destination).toBe(h.bootstrap.mapConfig[mapId].secondaryPortal!.destination);
  expect(h.changeMap).not.toHaveBeenCalled();
  h.controller.updatePortalCutscene(20);
  h.controller.queuePortalReveal(mapId);
  h.controller.updatePortal(.1);
  expect(h.controller.isCutsceneActive()).toBe(false);
  expect(h.markPortalCutsceneSeen).not.toHaveBeenCalled();
});

it("discards a queued reveal when the player leaves its map", () => {
  const h = portalArrivalHarness({ x: 300, y: 400 });
  h.setMap("endless_40"); h.setUnlocked(false);
  h.controller.queuePortalReveal("endless_40");
  h.setMap("home_exterior"); h.setUnlocked(true);
  h.controller.updatePortal(.1);
  h.setMap("endless_40"); h.controller.updatePortal(.1);
  expect(h.controller.isCutsceneActive()).toBe(false);
});

it("waits for the authoritative unlock before showing a dragon portal cinematic", () => {
  vi.stubGlobal("document", { body: { classList: { add: vi.fn(), remove: vi.fn() } } });
  const h = portalArrivalHarness({ x: 300, y: 400 });
  h.setUnlocked(false);
  expect(h.controller.startBossPortalCutscene("dragon")).toBe(false);
  expect(h.controller.isCutsceneActive()).toBe(false);
  expect(h.prepareMapAssets).not.toHaveBeenCalled();
  expect(h.markPortalCutsceneSeen).not.toHaveBeenCalled();
  h.setUnlocked(true);
  expect(h.controller.startBossPortalCutscene("dragon")).toBe(true);
  expect(h.controller.isCutsceneActive()).toBe(true);
});

it("notifies intentional portal travel, but not a reconnect's map hydration", async () => {
  const h = portalArrivalHarness({ x: 300, y: 400 });
  h.controller.updatePortal(1 / 60);
  expect(h.onTravelStarted).toHaveBeenCalledOnce();
  await Promise.resolve(); await Promise.resolve();
  const reconnect = portalArrivalHarness({ x: 300, y: 400 });
  reconnect.setServerMap({ mapId: "beginner_desert", x: 300, y: 400, facing: 0 });
  reconnect.controller.reconcileMapFromServer();
  await Promise.resolve(); await Promise.resolve();
  expect(reconnect.onTravelStarted).not.toHaveBeenCalled();
});

describe("stuck at the portal", () => {
  function hiddenTabSession() {
    const { document } = parseHTML('<html><body><div id="fade" hidden></div></body></html>');
    vi.stubGlobal("document", document);
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    // A hidden tab: the background timer keeps autofarm walking into portals, but no animation frame ever comes.
    vi.stubGlobal("requestAnimationFrame", vi.fn());
    return createGameSessionController({
      fadeElement: document.querySelector<HTMLElement>("#fade")!, camera: { x: 0, y: 0, zoom: 1 },
      player: { x: 0, y: 0 }, viewport: () => ({ width: 800, height: 600 }), resetPresentationState: vi.fn(),
    } as any);
  }

  it("travels through a second portal in a hidden tab instead of locking the player in place", async () => {
    vi.useFakeTimers();
    const session = hiddenTabSession();
    const h = portalArrivalHarness({ x: 300, y: 400 }, { fadeToWorld: action => session.fadeToWorld(action) });
    h.controller.updatePortal(1 / 60);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.currentMapId()).toBe(h.desertMapId);
    expect(h.controller.isMapTransitioning()).toBe(false);

    // Out of the portal it arrived in, and back in, while the first fade still waits for a frame to lift.
    h.player.y = 400;
    h.controller.updatePortal(1 / 60);
    h.player.x = 300;
    h.player.y = 268;
    h.controller.updatePortal(1 / 60);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.changeMap).toHaveBeenCalledTimes(2);
    expect(h.currentMapId()).toBe("tutorial_forest");
    expect(h.controller.isMapTransitioning()).toBe(false);
  });

  it("loads the destination and unlocks movement even when the fade never calls back", async () => {
    vi.useFakeTimers();
    const h = portalArrivalHarness({ x: 300, y: 400 }, { fadeToWorld: vi.fn() });
    h.controller.updatePortal(1 / 60);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.currentMapId()).toBe(h.desertMapId);
    expect(h.controller.isMapTransitioning()).toBe(false);
  });

  it("runs the map change once when the fade does call back", async () => {
    vi.useFakeTimers();
    const rebuildWorld = vi.fn();
    const h = portalArrivalHarness({ x: 300, y: 400 }, { rebuildWorld });
    h.controller.updatePortal(1 / 60);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.currentMapId()).toBe(h.desertMapId);
    expect(rebuildWorld).toHaveBeenCalledOnce();
  });
});
