import { createWorldSounds } from "./world-sounds";
import { mapWorldLayout } from "../map-layout";
import { WORLD } from "../constants";
import { clamp } from "../math";
import { createSpawnSites, type MapId, type SpawnSite, type WorldDecor, type WorldPath } from "../world";
import type { Movement } from "./player-input-controller";
import type { DragonBossState, EnemyState, PlayerState, DuelScene, RuntimeDuelReplay, RuntimeDuelState } from "./types";
import { healPlayer, setPlayerBaseMaxHealth } from "./player-health";

type LocalState = { x: number; y: number; facing?: number };
type DuelPresentation = { state: { challengerHp: number; opponentHp: number } };
type PlayerInterestArea = { left: number; top: number; right: number; bottom: number };

export type PlayerController = {
  rebuildWorld: () => void;
  reset: (preserveStats: boolean, hasSavedProgress: boolean) => void;
  update: (dt: number) => void;
  isDuelResultHeld: () => boolean;
  finishDuelResult: () => void;
  resetMovementSync: () => void;
};

/** Preserves analog magnitude while capping keyboard/touch combinations. */
export function clampMovementVector(x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: 0, y: 0 };
  const length = Math.hypot(x, y);
  if (length === 0 || length <= 1) return { x, y };
  return { x: x / length, y: y / length };
}

/** Owns player world reset, movement, multiplayer sync, and duel return lifecycle. */
export function createPlayerController(options: {
  playGameSound?: import("./game-sounds").PlayGameSound;
  player: PlayerState;
  boss: DragonBossState;
  enemies: EnemyState[];
  spawnSites: SpawnSite[];
  decor: WorldDecor[];
  paths: WorldPath[];
  clearTransientCombat: () => void;
  getCurrentMapId: () => MapId;
  mapSpawn: (mapId: MapId) => { x: number; y: number };
  initialStats: Pick<PlayerState, "maxHp" | "damage" | "attackRate" | "projectileSpeed" | "projectileCount" | "attackRange" | "armor" | "regen" | "speed">;
  invalidateStaticWorld: () => void;
  spawnFromSite: (site: SpawnSite) => void;
  clearPlayerCombat: () => void;
  resetBosses: () => void;
  onResetUI: () => void;
  movement: (dt: number) => Movement;
  isMapTransitioning: () => boolean;
  resolvePortalCollision: () => void;
  /** Keeps the player out of the current map's world boss. */
  resolveBossCollision: () => void;
  applyBossKnockback: (dt: number) => void;
  viewport: () => { width: number; height: number; zoom: number };
  cameraPosition: () => { x: number; y: number };
  isConnected: () => boolean;
  syncSpeed: (speed: number) => void;
  movementSpeedMultiplier: () => number;
  regenerationPerSecond: () => number;
  healthMultiplierBonus?: () => number;
  syncMovementState: (x: number, y: number, vx: number, vy: number, inputSource: "keyboard" | "touch" | "steer", force: boolean, interestArea?: PlayerInterestArea) => void;
  autoAttack: () => void;
  isAutoAttackEnabled: () => boolean;
  activeDuel: () => RuntimeDuelState | null;
  isDueling: () => boolean;
  localIdentity: () => string | undefined;
  localState: () => LocalState | null | undefined;
  syncLiveDuelDamage: (duel: RuntimeDuelState) => DuelPresentation;
  liveDuelScene: () => DuelScene | null;
  setHeldDuelScene: (scene: DuelScene | null) => void;
  pulseDuel: () => void;
  resetLiveDuelPresentation: () => void;
  loadDuelReplay: (id: bigint) => Promise<RuntimeDuelReplay | null>;
  showDuelResult: (replay: RuntimeDuelReplay | null) => void;
  showDuelResultUnavailable: () => void;
}): PlayerController {
  const {
    player, boss, enemies, spawnSites, decor, paths, clearTransientCombat,
    getCurrentMapId, mapSpawn, initialStats, invalidateStaticWorld, spawnFromSite,
    clearPlayerCombat, resetBosses, onResetUI, movement, isMapTransitioning, resolvePortalCollision,
    resolveBossCollision, applyBossKnockback,
    viewport, cameraPosition, isConnected, syncSpeed, movementSpeedMultiplier, regenerationPerSecond, syncMovementState, autoAttack, isAutoAttackEnabled,
    activeDuel, isDueling, localIdentity, localState, syncLiveDuelDamage, liveDuelScene, setHeldDuelScene,
    pulseDuel, resetLiveDuelPresentation, loadDuelReplay, showDuelResult, showDuelResultUnavailable,
  } = options;
  const worldSounds = options.playGameSound && createWorldSounds(options.playGameSound, paths);
  let movementSyncActive = false;
  let lastSyncedSpeed = Number.NaN;
  let duelWasActive = false;
  let lastLocalDuelId: bigint | null = null;
  let duelResultHeld = false;
  let duelReturnState: LocalState | null = null;

  function rebuildWorld() {
    const mapId = getCurrentMapId();
    const layout = mapWorldLayout(player, mapId);
    decor.splice(0, decor.length, ...layout.decor);
    paths.splice(0, paths.length, ...layout.paths);
    spawnSites.splice(0, spawnSites.length, ...createSpawnSites(boss, mapId));
    invalidateStaticWorld();
  }

  function reset(preserveStats: boolean, hasSavedProgress: boolean) {
    const spawn = mapSpawn(getCurrentMapId());
    player.x = spawn.x;
    player.y = spawn.y;
    if (!preserveStats && !hasSavedProgress) {
      Object.assign(player, initialStats);
      player.baseMaxHp = initialStats.maxHp;
    }
    setPlayerBaseMaxHealth(player, player.baseMaxHp, options.healthMultiplierBonus?.() ?? 0, true);
    player.attackClock = 0;
    player.throwClock = 0;
    player.hurtClock = 0;
    player.facing = 0;
    player.combatFacing = null;
    player.moving = false;
    enemies.length = 0;
    clearTransientCombat();
    clearPlayerCombat();
    resetBosses();
    rebuildWorld();
    onResetUI();
    for (const site of spawnSites) spawnFromSite(site);
  }

  function applyDuelState() {
    const duel = activeDuel();
    if (!duel || !isDueling()) return false;
    const localIsChallenger = duel.challenger === localIdentity();
    const state = localState();
    if (state) {
      player.x = state.x;
      player.y = state.y;
      player.facing = state.facing ?? player.facing;
    }
    const presentation = syncLiveDuelDamage(duel);
    player.maxHp = localIsChallenger ? duel.challengerMaxHp : duel.opponentMaxHp;
    player.hp = duel.status === "finishing"
      ? localIsChallenger ? duel.challengerHp : duel.opponentHp
      : localIsChallenger ? presentation.state.challengerHp : presentation.state.opponentHp;
    player.moving = false;
    player.combatFacing = null;
    duelWasActive = true;
    lastLocalDuelId = duel.id;
    const liveScene = liveDuelScene();
    if (liveScene) setHeldDuelScene(liveScene);
    pulseDuel();
    return true;
  }

  function update(dt: number) {
    if (applyDuelState()) return;
    if (duelWasActive) {
      const state = localState();
      if (!state || state.x < WORLD.left + player.r || state.y < WORLD.top + player.r || state.x > WORLD.w - player.r || state.y > WORLD.h - player.r) return;
      duelReturnState = state;
      duelWasActive = false;
      duelResultHeld = true;
      resetLiveDuelPresentation();
      if (lastLocalDuelId) void loadDuelReplay(lastLocalDuelId).then((replay) => replay ? showDuelResult(replay) : showDuelResultUnavailable());
      return;
    }
    if (duelResultHeld) return;
    if (isMapTransitioning()) { player.moving = false; player.combatFacing = null; return; }
    const connected = isConnected();
    const started = connected && !movementSyncActive;
    movementSyncActive = connected;
    const movementSpeed = player.speed * movementSpeedMultiplier();
    // Speed changes on equipment, research and leaving combat, not per frame.
    if (connected && movementSpeed !== lastSyncedSpeed) { lastSyncedSpeed = movementSpeed; syncSpeed(movementSpeed); }
    const input = movement(dt);
    let { x: mx, y: my } = clampMovementVector(input.x, input.y);
    const source = input.source;
    const beforeX = player.x, beforeY = player.y;
    const strength = Math.hypot(mx, my);
    player.moving = strength > 0;
    if (player.moving) {
      player.x += mx * movementSpeed * dt;
      player.y += my * movementSpeed * dt;
      if (Math.abs(mx) > .1 && player.combatFacing === null) player.facing = Math.atan2(my, mx);
    }
    applyBossKnockback(dt);
    resolvePortalCollision();
    resolveBossCollision();
    player.x = clamp(player.x, WORLD.left + player.r, WORLD.w - player.r);
    player.y = clamp(player.y, WORLD.top + player.r, WORLD.h - player.r);
    if (worldSounds && player.hp > 0) {
      // Count only displacement along the requested movement, bounded by walking speed.
      const stride = player.moving ? Math.min(strength * movementSpeed * dt,
        Math.max(0, ((player.x - beforeX) * mx + (player.y - beforeY) * my) / strength)) : 0;
      worldSounds(getCurrentMapId(), dt, player.x, player.y, stride);
    }
    if (connected) {
      const { width, height, zoom } = viewport();
      const visibleW = width / zoom;
      const visibleH = height / zoom;
      const camera = cameraPosition();
      syncMovementState(
        player.x,
        player.y,
        player.moving ? mx * movementSpeed : 0,
        player.moving ? my * movementSpeed : 0,
        source === "none" ? "keyboard" : source,
        started,
        {
          left: camera.x,
          top: camera.y,
          right: camera.x + visibleW,
          bottom: camera.y + visibleH,
        },
      );
    }
    player.hurtClock = Math.max(0, player.hurtClock - dt);
    healPlayer(player, regenerationPerSecond() * dt, "regen");
    if (isAutoAttackEnabled()) autoAttack();
    else player.combatFacing = null;
  }

  return {
    rebuildWorld,
    reset,
    update,
    // Held from the moment the arena ends, so the loser's 0 health never reads as a death before the result shows.
    isDuelResultHeld: () => duelResultHeld || duelWasActive,
    resetMovementSync: () => { movementSyncActive = false; },
    finishDuelResult: () => {
      if (!duelResultHeld) return;
      setHeldDuelScene(null);
      if (duelReturnState) {
        player.x = duelReturnState.x;
        player.y = duelReturnState.y;
        player.facing = duelReturnState.facing ?? player.facing;
      }
      duelReturnState = null;
      // The duel replaced maxHp with True HP. Restore the map pool using the current gear and bonuses before combat resumes.
      setPlayerBaseMaxHealth(player, player.baseMaxHp, options.healthMultiplierBonus?.() ?? 0, true);
      player.hurtClock = 0;
      duelResultHeld = false;
    },
  };
}
