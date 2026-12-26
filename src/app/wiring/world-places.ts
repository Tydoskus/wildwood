import { installWorldBoss } from "../../ui/world-boss-window";
import { TOWN_ARRIVAL } from "../../../shared/town";
import { DRAGON_MAP } from "../../../shared/dragon-field";
import type { createGameRuntimeHud } from "../../ui/game-ui-runtime";
import { createTravelController } from "../../ui/travel-controller";
import { createQuestBoardRuntime } from "../../ui/quest-board-controller";
import { createQuestTrackerSetting } from "../../ui/quest-tracker";
import type { MapId, SpawnSite } from "../../game/world";
import type { CoopAccess } from "../../game/runtime/coop-access";
import type { createGameBootstrap } from "../../game/runtime/game-bootstrap";
import { proceduralMapId } from "../../../shared/procedural-map-core";
import { kingRootsShare } from "../../../shared/king-ranks";
import { createDungeon } from "./dungeon";
import { createGuildHall } from "./guild-hall";
import type { createMapController } from "../../game/runtime/map-controller";
import type { PlayerCombatController } from "../../game/runtime/player-combat-controller";
import type { createPlayerInputController } from "../../game/runtime/player-input-controller";
import type { Camera } from "../../game/runtime/render/camera";
import type { createResearchController } from "../../game/runtime/research-controller";
import { soulMultiplierText } from "../../ui/soul-level-hud";
import { createSoulDimension } from "./soul-dimension";
import { autoQuestUnlockedFor, createAutoQuestController, type AutoQuestFarm } from "../../game/runtime/auto-farm/auto-quest-controller";

type RuntimeHud = ReturnType<typeof createGameRuntimeHud>;
type FadeToWorld = (action: () => void | Promise<void>, durationMs?: number) => void;

export type WorldPlacesDeps = {
  worldBossButton: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  spawnDamageNumber: (x: number, y: number, amount: number, critical?: boolean, taken?: boolean) => void;
  minimize: () => void;
  playGameSound: import("../../game/runtime/game-sounds").PlayGameSound;
  coop: CoopAccess;
  world: ReturnType<typeof createGameBootstrap>;
  currentMapId: () => MapId;
  spawnFromSite: (site: SpawnSite) => void;
  mapController: ReturnType<typeof createMapController>;
  playerInput: Pick<ReturnType<typeof createPlayerInputController>, "clear">;
  playerCombat: PlayerCombatController;
  research: Pick<ReturnType<typeof createResearchController>, "effectiveArmor" | "criticalDamageMultiplier">;
  regenerationPerSecond: () => number;
  autoFarm: AutoQuestFarm;
  isBusy: () => boolean;
  logPickup: (text: string, color: string, value?: number) => void;
  showMessage: (text: string, color?: string, durationSeconds?: number) => void;
  spawnBurst: (x: number, y: number, color: string, count?: number, speed?: number) => void;
  camera: Camera;
  /** Systems created after these places, read once the player is in one. */
  later: {
    invalidateDepthOrder: () => void;
    fadeToWorld: FadeToWorld;
    showProgressCompletion: RuntimeHud["showProgressCompletion"];
  };
};

/**
 * Places beyond the campaign maps: the Weekly Quests board, the Town's travel
 * picker, the Soul Dimension and guild halls.
 */
export function createWorldPlaces(deps: WorldPlacesDeps) {
  const { coop, world, mapController, playerCombat, later, currentMapId } = deps;
  const { player, mapConfig } = world;
  const source = () => coop.client;
  const atHome = () => currentMapId() === "town";
  const clearInput = deps.playerInput.clear;

  const questTracker = createQuestTrackerSetting(localStorage);
  const quests = createQuestBoardRuntime({
    source, atHome, tracker: questTracker, pause: () => {}, clearInput,
    mapName: id => mapConfig[id as MapId]?.name ?? id,
    // The tracker and Upgrade Tasks already display each kill. Only announce completion.
    showProgress: (_label, count, target) => { if (count >= target) deps.showMessage("Quest complete"); },
  });
  const travel = createTravelController({
    source, travel: mapController.travelFromHome, departure: mapController.homeDeparture, atHome, pause: () => {}, clearInput,
    mapName: id => mapConfig[id].name, guildHall: () => guildHall.hallMap(),
  });
  const soulDimension = createSoulDimension({
    playGameSound: deps.playGameSound,
    source, player, inventory: world.inventory, enemies: world.enemies, spawnSites: world.spawnSites, decor: world.decor,
    currentMapId, spawnFromSite: deps.spawnFromSite, invalidateDepthOrder: later.invalidateDepthOrder, townMap: mapConfig.town,
    strength: () => ({
      dps: playerCombat.expectedDps(), maxHp: player.maxHp, armor: deps.research.effectiveArmor(), regen: deps.regenerationPerSecond(),
    }),
    fullDps: () => playerCombat.expectedFullDps(), logPickup: deps.logPickup,
    damagePlayer: (damage, enemy) => playerCombat.damagePlayer(damage, enemy),
    message: deps.showMessage, burst: deps.spawnBurst, sendToTown: () => mapController.teleportHome(),
    researchCritMultiplier: deps.research.criticalDamageMultiplier,
    levelUp: (level, multiplier) => later.showProgressCompletion("Soul Level", "Lv " + level + " · " + soulMultiplierText(multiplier) + " Stats", "✦", "#fff"),
    attackCap: coop.attackCap, travel: mapController.travelFromHome, clearInput, fadeToWorld: later.fadeToWorld, camera: deps.camera,
  });
  const guildHall = createGuildHall({
    source, player, decor: world.decor, currentMapId, invalidateDepthOrder: later.invalidateDepthOrder, clearInput,
    fadeToWorld: later.fadeToWorld, camera: deps.camera, showMessage: deps.showMessage,
    travel: mapId => {
      deps.autoFarm.stop("Autofarm stopped for the Guild Hall");
      return mapController.teleportToMap(mapId, async () => Boolean(await coop.client?.changeMap?.(mapId, player.x, player.y)));
    },
  });

  const dungeon = createDungeon({
    source, player, enemies: world.enemies, mapConfig, currentMapId, damagePlayer: playerCombat.damagePlayer, foeDefeated: playerCombat.serverFoeDefeated,
    showMessage: deps.showMessage, logPickup: deps.logPickup, spawnBurst: deps.spawnBurst, invalidateDepthOrder: later.invalidateDepthOrder,
    stopAutoFarm: () => deps.autoFarm.stop("Autofarm stopped for the cave"),
    rootsUp: rank => later.showProgressCompletion("King's Roots", `Rank ${rank} · +${Math.round(kingRootsShare(rank) * 100)}% Damage`, "✦", "#fff"),
    endlessOpen: () => coop.mapUnlocked(proceduralMapId(1)),
    travel: mapController.travelFromHome, clearInput,
  });

  const worldBoss = installWorldBoss({
    coop: coop.client, button: deps.worldBossButton, map: currentMapId, player, camera: deps.camera, canvas: deps.canvas,
    serverTime: coop.serverNowMs, announce: (text, seconds) => deps.showMessage(text, undefined, seconds), sound: deps.playGameSound,
    burst: deps.spawnBurst, damage: deps.spawnDamageNumber,
    playing: () => !deps.isBusy() && player.hp > 0,
    traveling: () => mapController.isMapTransitioning() || mapController.isCutsceneActive() || mapController.isArrivalPending(),
    prepare: () => { clearInput(); deps.minimize(); deps.autoFarm.stop(); },
    square: () => mapController.teleportToMap("town", async () => await coop.client?.teleportToTownSquare?.()
      ? { mapId: "town", ...TOWN_ARRIVAL, facing: 0 } : false),
    enter: () => mapController.travelFromHome(DRAGON_MAP),
    returnToTown: mapController.teleportHome,
  });

  const autoQuest = createAutoQuestController({
    unlocked: () => autoQuestUnlockedFor(coop.client?.prestigePerks?.()),
    activeQuests: () => quests.trackerView(currentMapId())?.items ?? [],
    currentMapId,
    mapUnlocked: coop.mapUnlocked,
    travelTo: mapId => currentMapId() === "town"
      ? mapController.travelFromHome(mapId, true)
      : mapController.teleportToMap(mapId, async () => Boolean(await coop.client?.travelToMap?.(mapId))),
    isTraveling: () => mapController.isMapTransitioning() || mapController.isCutsceneActive() || mapController.isArrivalPending(),
    isBusy: () => player.hp <= 0 || deps.isBusy() || worldBoss.isOpen() || worldBoss.blocksInput() || currentMapId() === DRAGON_MAP,
    autoFarm: deps.autoFarm,
    showMessage: deps.showMessage,
  });

  return { questTracker, quests, travel, soulDimension, guildHall, dungeon, autoQuest, worldBoss };
}
