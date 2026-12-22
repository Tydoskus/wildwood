import { guildCrossingMember, guildCrossingSpawnFor, isGuildCrossingMap } from "./guild-crossing";
import { DUNGEON_DOOR_OUTSIDE, isDungeonMap } from "../../shared/dungeon";
import { dungeonOpenFor, dungeonReturnPoint } from "./dungeon-places";
import { grantOfflineProgress, type OfflineGrantPorts } from "./offline-progress";
import { ensureRunTiming } from "./run-timing";
import { needsOnboarding } from "./onboarding";
import { syncWornSkill } from "./worn-skill";
import { PLAYER_SKIN_TONES } from "../../shared/player-skin-tones";
import { effectiveMovementSpeedForProgress, savedAttackRange } from "./player-speed";
import { endlessReturnFallback } from "./procedural-maps";
import { lentLooksFor } from "./patreon";
import { HOME_EXTERIOR_MAP_ID } from "../../shared/home";
import { TOWN_ARRIVAL, TOWN_MAP_ID } from "./town";
import { guildHallExists, guildHallReturnPointFor, memberEnteredWorld, isGuildHallMap } from "./guild-hall";
import { isSoulMap, soulDimensionOpenFor, worldBoundsFor } from "./soul-dimension";
import { insertSnapshotRow, updateSnapshotRow } from "./snapshot-row-writes";
import { SenderError } from "spacetimedb/server";
import { PLAYER_GENDER_UNSET } from "../../shared/player-gender";
import { playerZone, playerWithMotion, stoppedMotionFields, syncPlayerMotion, syncPlayerMotionIdentity, ensureRealtimeFrameSchedules, syncPlayerMapMarker } from "./presence-runtime";
import { activeDuelFor } from "./duel-runtime";
import { ensureCutsceneHistory } from "./account-lifecycle";
import { finishAnalyticsSession, recordAnalyticsSessionStart } from "./analytics";
import { PLAYER_BASE_HP, PLAYER_RADIUS, PLAYER_SPAWN, playerBaseMovementSpeed, TUTORIAL_FOREST_MAP_ID } from "../../shared/rules";
import { readPlayerProgress } from "./wide-stats";
import { sameConnection, requireCurrentLegalConsent, requireSupportedSessionProtocol, isDeveloperIdentity, touchPlayerAccessAudit, backfillKnownAccessAudit } from "./session-guards";
import { defaultPlayerProgress, inventoryForProgress, equippedHeadForProgress, equippedChestForProgress, equippedFeetForProgress, equippedRightHandForProgress, equippedLeftHandForProgress, cosmeticEquipmentForProgress, equipmentPresentationForProgress } from "./progress-helpers";
import { researchForPlayer } from "./research-runtime";
import { ensurePlayerLifetime, powerFieldsForProgress } from "./player-power";
import { ensureGemWallet, ensureDailyGemBonusState } from "./gem-wallet";
import { generatedDisplayName, repairModeratedDisplayName } from "./display-names";
import { WORLD, VALID_MAP_IDS, canonicalMapId, MAP_ARRIVALS } from "./map-travel";
import type { ConnectionId, Identity } from "spacetimedb";
import type { ModuleReducerCtx as Ctx } from "./index";

type Progress = NonNullable<ReturnType<Ctx["db"]["playerProgress"]["identity"]["find"]>>;
type Session = NonNullable<ReturnType<Ctx["db"]["playerSession"]["connectionId"]["find"]>>;
type EntryServices = {
  offlineGrants: OfflineGrantPorts;
  syncSenderAccountStatus: (ctx: Ctx) => void;
  savedWorldLocation: (ctx: Ctx, identity: Identity, progress: Progress) => { mapId: string; x: number; y: number; facing: number };
};

export function sessionAnalytics(ctx: Ctx, connectionId: ConnectionId) {
  return ctx.db.playerSessionAnalytics.connectionId.find(connectionId);
}
export function writeSessionAnalytics(ctx: Ctx, connectionId: ConnectionId, changes: { clientVersion?: string; analyticsStartedAtMicros?: bigint }) {
  const current = sessionAnalytics(ctx, connectionId);
  const next = { connectionId, clientVersion: current?.clientVersion ?? "",
    analyticsStartedAtMicros: current?.analyticsStartedAtMicros ?? 0n, ...changes };
  if (current) ctx.db.playerSessionAnalytics.connectionId.update(next);
  else ctx.db.playerSessionAnalytics.insert(next);
}

function finishSessionIfStarted(ctx: Ctx, session: Session) {
  const analytics = sessionAnalytics(ctx, session.connectionId);
  if (analytics?.analyticsStartedAtMicros) {
    const mapId = ctx.db.player.identity.find(ctx.sender)?.mapId ?? TUTORIAL_FOREST_MAP_ID;
    finishAnalyticsSession(ctx, { ...session, ...analytics }, mapId);
  }
}

/** Only the controlling tab can start a session or collect time away. */
function claimController(ctx: Ctx, session: Session, connectionId: ConnectionId, normalizedTabId: string, forceTakeover: boolean) {
  const controller = ctx.db.playerController.identity.find(ctx.sender);
  if (controller && !sameConnection(controller.connectionId, connectionId)) {
    const controllerSession = ctx.db.playerSession.connectionId.find(controller.connectionId);
    const sameTab = controllerSession?.tabId && controllerSession.tabId === normalizedTabId;
    if (controllerSession?.enteredWorld && !sameTab) {
      if (!forceTakeover) throw new SenderError("Wildstat is active in another tab.");
      finishSessionIfStarted(ctx, controllerSession);
      ctx.db.playerSession.connectionId.update({ ...controllerSession, enteredWorld: false });
    }
    ctx.db.playerController.identity.update({ identity: ctx.sender, connectionId });
  } else if (!controller) {
    ctx.db.playerController.insert({ identity: ctx.sender, connectionId });
  }

  if (!session.enteredWorld || session.tabId !== normalizedTabId) {
    if (session.enteredWorld) finishSessionIfStarted(ctx, session);
    ctx.db.playerSession.connectionId.update({ ...session, enteredWorld: true, tabId: normalizedTabId });
  }
}

function loadEntryProgress(ctx: Ctx, deps: EntryServices, virtual: boolean, supportsTutorial: boolean) {
  let existingProfile = ctx.db.playerProfile.identity.find(ctx.sender);
  if (!existingProfile) {
    insertSnapshotRow(ctx, "playerProfile", {
      identity: ctx.sender,
      displayName: generatedDisplayName(ctx.sender),
      profileIcon: 0,
      playerSprite: 0,
      skinTone: ctx.random.integerInRange(0, PLAYER_SKIN_TONES.length - 1),
      gender: PLAYER_GENDER_UNSET,
    });
  } else {
    existingProfile = repairModeratedDisplayName(ctx, existingProfile);
  }
  ensureGemWallet(ctx, ctx.sender);
  ensureDailyGemBonusState(ctx, ctx.sender);

  const lifetime = ensurePlayerLifetime(ctx);

  let existingProgress: Progress | null = readPlayerProgress(ctx, ctx.sender);
  if (!existingProgress) {
    existingProgress = defaultPlayerProgress(ctx.sender);
    if (supportsTutorial && !existingProfile && !virtual) ctx.db.playerOnboarding.insert({ identity: ctx.sender, step: 1 });
    insertSnapshotRow(ctx, "playerProgress", existingProgress);
  } else {
    // Balance v9 unlocks are authoritative. Historical shared-boss results and
    // a stale presence row must not re-open maps deliberately locked by rebalancing.
    const inventory = inventoryForProgress(existingProgress);
    const equippedFeet = equippedFeetForProgress(existingProgress, inventory);
    const equippedHead = equippedHeadForProgress(existingProgress, inventory);
    const equippedChest = equippedChestForProgress(existingProgress, inventory);
    // Hands the player emptied stay empty (unarmed Reflect runs); only gear locked away or lost is replaced.
    const handsEmpty = !existingProgress.equippedRightHand && !existingProgress.equippedLeftHand;
    const equippedRightHand = handsEmpty ? "" : equippedRightHandForProgress(existingProgress, inventory);
    const equippedLeftHand = handsEmpty || equippedRightHand ? "" : equippedLeftHandForProgress(existingProgress, inventory);
    const restored = {
      maxHp: Math.max(PLAYER_BASE_HP, existingProgress.maxHp),
      attackRange: savedAttackRange(ctx, ctx.sender),
      speed: playerBaseMovementSpeed(false),
      inventoryJson: JSON.stringify(inventory),
      equippedHead, equippedChest, equippedFeet, equippedRightHand, equippedLeftHand,
      ...cosmeticEquipmentForProgress(existingProgress, lentLooksFor(ctx, ctx.sender), inventory),
    };
    const saved = existingProgress;
    const fields = Object.keys(restored) as (keyof typeof restored)[];
    if (fields.some(field => saved[field] !== restored[field])) {
      const migratedProgress = { ...saved, ...restored };
      updateSnapshotRow(ctx, "playerProgress", migratedProgress);
      existingProgress = migratedProgress;
    }
  }

  ensureCutsceneHistory(ctx, ctx.sender);
  researchForPlayer(ctx, ctx.sender);
  deps.syncSenderAccountStatus(ctx);
  // Price the offline offer with the restored research ranks. Only claiming
  // the offer pays it. A character still in the tutorial has no farm map.
  if (!virtual) {
    if (!needsOnboarding(ctx, ctx.sender)) grantOfflineProgress(ctx, existingProgress, deps.offlineGrants);
    ensureRunTiming(ctx, ctx.sender);
  }
  return { existingProgress, lifetime };
}

function syncPresence(ctx: Ctx) {
  const player = ctx.db.player.identity.find(ctx.sender);
  syncPlayerMotion(ctx, player);
  syncPlayerMotionIdentity(ctx, player);
  syncPlayerMapMarker(ctx, player, true);
  ensureRealtimeFrameSchedules(ctx);
}

export function createWorldEntry(deps: EntryServices) {
  return function enterWorldPresence(ctx: Ctx, tabId: string, forceTakeover = false, supportsTutorial = false) {
    const session = requireSupportedSessionProtocol(ctx);
    requireCurrentLegalConsent(ctx);
    syncWornSkill(ctx, ctx.sender);
    if (!ctx.connectionId) return;
    const normalizedTabId = tabId.trim();
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(normalizedTabId)) throw new SenderError("Invalid Wildstat tab session.");
    const virtualRegistration = ctx.db.virtualPlayer.identity.find(ctx.sender);
    claimController(ctx, session, ctx.connectionId, normalizedTabId, forceTakeover);
    const { existingProgress: loadedProgress, lifetime } = loadEntryProgress(ctx, deps, Boolean(virtualRegistration), supportsTutorial);

    if (!virtualRegistration && (!session.enteredWorld || session.tabId !== normalizedTabId)) {
      const updatedSession = ctx.db.playerSession.connectionId.find(ctx.connectionId);
      if (updatedSession) {
        writeSessionAnalytics(ctx, updatedSession.connectionId, { analyticsStartedAtMicros: ctx.timestamp.microsSinceUnixEpoch });
        recordAnalyticsSessionStart(ctx, ctx.db.player.identity.find(ctx.sender)?.mapId ?? TUTORIAL_FOREST_MAP_ID);
      }
    }
    touchPlayerAccessAudit(ctx, session.protocolVersion);
    backfillKnownAccessAudit(ctx);
    if (!virtualRegistration) memberEnteredWorld(ctx);

    let existingProgress = loadedProgress;
    const existing = playerWithMotion(ctx, ctx.db.player.identity.find(ctx.sender));
    const presencePreference = ctx.db.developerPresencePreference.identity.find(ctx.sender);
    // Cached mobile builds cannot complete the tutorial. Entering from one
    // skips it without rewards rather than hiding the player.
    if (!supportsTutorial && needsOnboarding(ctx, ctx.sender)) {
      const onboarding = ctx.db.playerOnboarding.identity.find(ctx.sender)!;
      ctx.db.playerOnboarding.identity.update({ ...onboarding, step: 6 });
      existingProgress = { ...existingProgress, introComplete: true };
      updateSnapshotRow(ctx, "playerProgress", existingProgress);
    }
    const visibleOnEntry = (ctx.db.playerMultiplayerPreference.identity.find(ctx.sender)?.enabled ?? false)
      && !needsOnboarding(ctx, ctx.sender) && (isDeveloperIdentity(ctx.sender)
      ? presencePreference?.visible ?? existing?.isVisible ?? false
      : true);
    if (isDeveloperIdentity(ctx.sender) && !presencePreference) {
      ctx.db.developerPresencePreference.insert({ identity: ctx.sender, visible: visibleOnEntry });
    }
    if (!existing) {
      ctx.db.playerLifetime.identity.update({ ...lifetime, sessionStartedAt: ctx.timestamp });
    }
    const equipmentPresentation = equipmentPresentationForProgress(ctx, existingProgress);
    if (existing) {
      if (["countdown", "active", "finishing"].includes(activeDuelFor(ctx, ctx.sender)?.status)) {
        updateSnapshotRow(ctx, "player", {
          ...existing,
          mapId: canonicalMapId(existing.mapId),
          ...playerZone(existing.x, existing.y),
          ...powerFieldsForProgress(ctx, existingProgress),
          speed: effectiveMovementSpeedForProgress(ctx, existingProgress),
          ...stoppedMotionFields(existing, true),
          ...equipmentPresentation,
          isVisible: visibleOnEntry,
          protocolVersion: session.protocolVersion,
          controllerTabId: normalizedTabId,
          lastInputAt: ctx.timestamp,
        });
        syncPresence(ctx);
        return;
      }
      const normalizedMapId = canonicalMapId(existing.mapId);
      const redirect = virtualRegistration ? null : endlessReturnFallback(ctx, ctx.sender, normalizedMapId, existingProgress);
      const entryMapId = redirect?.mapId ?? (VALID_MAP_IDS.has(normalizedMapId) && normalizedMapId !== HOME_EXTERIOR_MAP_ID && (!isSoulMap(normalizedMapId) || soulDimensionOpenFor(ctx, ctx.sender))
        && (!isGuildHallMap(normalizedMapId) || guildHallExists(ctx, normalizedMapId))
        && (!isDungeonMap(normalizedMapId) || dungeonOpenFor(ctx, ctx.sender, normalizedMapId))
        && (!isGuildCrossingMap(normalizedMapId) || guildCrossingMember(ctx, ctx.sender, normalizedMapId)) ? normalizedMapId // Home is retired: its players arrive in the Town.
        : isSoulMap(normalizedMapId) || isGuildHallMap(normalizedMapId) || isGuildCrossingMap(normalizedMapId) || isDungeonMap(normalizedMapId) || normalizedMapId === HOME_EXTERIOR_MAP_ID ? TOWN_MAP_ID : TUTORIAL_FOREST_MAP_ID);
      const fallbackPosition = redirect ?? (entryMapId === TOWN_MAP_ID ? TOWN_ARRIVAL : MAP_ARRIVALS[entryMapId as keyof typeof MAP_ARRIVALS] ?? PLAYER_SPAWN);
      const entryPosition = entryMapId === normalizedMapId && isGuildHallMap(entryMapId) ? guildHallReturnPointFor(ctx, entryMapId, existing.x, existing.y)
        : entryMapId === normalizedMapId && isGuildCrossingMap(entryMapId) ? guildCrossingSpawnFor(ctx, entryMapId)
        : entryMapId === normalizedMapId && isDungeonMap(entryMapId) ? dungeonReturnPoint(ctx, entryMapId, existing.x, existing.y)
        : isDungeonMap(normalizedMapId) ? DUNGEON_DOOR_OUTSIDE
        : entryMapId === normalizedMapId ? {
          x: Math.max(PLAYER_RADIUS, Math.min(worldBoundsFor(entryMapId).width - PLAYER_RADIUS, existing.x)),
          y: Math.max(PLAYER_RADIUS, Math.min(worldBoundsFor(entryMapId).height - PLAYER_RADIUS, existing.y)),
        }
        : fallbackPosition;
      updateSnapshotRow(ctx, "player", {
        ...existing,
        mapId: entryMapId,
        x: entryPosition.x,
        y: entryPosition.y,
        ...playerZone(entryPosition.x, entryPosition.y),
        facing: !redirect && Number.isFinite(existing.facing) ? existing.facing : 0,
        ...stoppedMotionFields(existing, true),
        ...powerFieldsForProgress(ctx, existingProgress),
        speed: effectiveMovementSpeedForProgress(ctx, existingProgress),
        protocolVersion: session.protocolVersion,
        controllerTabId: normalizedTabId,
        lastInputAt: ctx.timestamp,
        lastInputSequence: 0,
        ...equipmentPresentation,
        isVisible: visibleOnEntry,
      });
      syncPresence(ctx);
      return;
    }

    const savedLocation = virtualRegistration
      ? {
        mapId: VALID_MAP_IDS.has(virtualRegistration.mapId) ? virtualRegistration.mapId : TUTORIAL_FOREST_MAP_ID,
        x: Math.max(PLAYER_RADIUS, Math.min(WORLD.width - PLAYER_RADIUS, virtualRegistration.spawnX)),
        y: Math.max(PLAYER_RADIUS, Math.min(WORLD.height - PLAYER_RADIUS, virtualRegistration.spawnY)),
        facing: 0,
      }
      : deps.savedWorldLocation(ctx, ctx.sender, existingProgress);
    const insertedPlayer = {
      identity: ctx.sender,
      x: savedLocation.x,
      y: savedLocation.y,
      ...playerZone(savedLocation.x, savedLocation.y),
      mapId: savedLocation.mapId,
      facing: savedLocation.facing,
      // Required by the player table's schema. These are never synchronized.
      hp: existingProgress.maxHp,
      maxHp: existingProgress.maxHp,
      ...powerFieldsForProgress(ctx, existingProgress),
      // Cosmetic boots never affect movement stats.
      speed: effectiveMovementSpeedForProgress(ctx, existingProgress),
      ...stoppedMotionFields({ simulationTick: 0, motionEpoch: 0 }, true),
      lastInputAt: ctx.timestamp,
      lastInputSequence: 0,
      protocolVersion: session.protocolVersion,
      controllerTabId: normalizedTabId,
      ...equipmentPresentation,
      isVisible: visibleOnEntry,
    };
    insertSnapshotRow(ctx, "player", insertedPlayer);
    syncPlayerMotion(ctx, insertedPlayer);
    syncPlayerMotionIdentity(ctx, insertedPlayer);
    syncPlayerMapMarker(ctx, insertedPlayer, true);
    ensureRealtimeFrameSchedules(ctx);
  };
}
