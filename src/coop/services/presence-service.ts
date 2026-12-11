import { isSoulMap } from "../../../shared/soul-dimension";
import { indoors } from "../../../shared/world-bounds";
import { isGuildHallMap } from "../../../shared/guild-hall";
import { isGuildCrossingMap } from "../../../shared/guild-crossing";
import { worldBoundsFor } from "../../../shared/world-bounds";
import { parseReleaseWindow } from "../../../shared/release-window";
import { createRemoteCorpses } from "./remote-corpses";
import { recordConnectionDiagnostic } from "./connection-diagnostic-runtime";
import { monotonicNowMs, wallClockNowMs } from "../../app/trusted-clock";
import { isProceduralMap } from "../../../shared/procedural-maps";
import type { Identity } from "spacetimedb";
import { tables, type SubscriptionHandle } from "../../module_bindings";
import { remoteEquipmentFromRow, type RemoteEquipment } from "./remote-equipment";
import {
  adaptiveRemoteRenderAt,
  applyRemoteMotionCorrection,
  appendRemoteCorrectionSample,
  createRemoteMotionCorrection,
  createRemoteInterpolationClock,
  createRestartRemoteInterpolationClock,
  constrainRemoteMotionToLatestStop,
  duplicateRemoteMotionSample,
  observeRemoteSample,
  remoteMotionAt,
  remoteMotionAtServerTime,
  remoteMotionTransition,
  resetRemoteMotionCorrection,
  type RemoteInterpolationClock,
  type RemoteMotionCorrection,
} from "./remote-interpolation";
import { REGULAR_ENEMY_CONSENSUS_DELAY_MS } from "../../../shared/regular-enemy-simulation";
import { AUTO_FARM_PUPPET_DRAW_LIMIT, AUTO_FARM_PUPPET_REANCHOR_MS, puppetLegs, puppetPoseAt, puppetSites, type PuppetLeg, type PuppetPlan, type PuppetSite } from "../../../shared/autofarm-puppet";
import {
  decodePlayerMapFrame,
  decodePlayerMotionFrame,
  type PlayerMapSample,
} from "../../../shared/player-motion-frame";
import {
  hasMissingPlayerMotionDetail,
  PLAYER_MOTION_DETAIL_RECOVERY_MS,
  samePlayerMotionInterest,
  selectPlayerMotionInterest,
  shouldRecoverPlayerMotionDetail,
} from "../../../shared/player-motion-interest";
import {
  movementUpdateReason,
  sanitizeMovementVelocity,
  type MovementInputKind,
  type SentMovementState,
} from "./sparse-movement";
import { createSpeedSyncTracker } from "./speed-sync";
import { startAfterSubscriptionEnds, unsubscribeIfActive } from "./subscription-handoff";
import {
  ADVANCED_LAVA_WASTES_MAP_ID,
  BEGINNER_DESERT_MAP_ID,
  CLOUDSPIRE_MAP_ID,
  INFERNAL_DEPTHS_MAP_ID,
  INTERMEDIATE_SNOWLANDS_MAP_ID,
  MOONFEN_MAP_ID,
  CRYSTAL_HOLLOWS_MAP_ID, CLOCKWORK_RUINS_MAP_ID, DUSKFALL_ORCHARD_MAP_ID, NEON_BASTION_MAP_ID, VERDANT_CATACOMBS_MAP_ID, ION_CITADEL_MAP_ID,
  EMBER_FOUNDRY_MAP_ID, CRIMSON_KEEP_MAP_ID, SUNKEN_REEF_MAP_ID, STORM_PEAK_MAP_ID, STARFALL_SANCTUM_MAP_ID,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  SAMURAI_GARDEN_MAP_ID,
  TUTORIAL_FOREST_MAP_ID,
  WATER_REACH_MAP_ID,
} from "../../../shared/rules";
import type {
  LocalPlayerState,
  MapPlayerMarker,
  RemotePlayer,
  RemotePlayerDeath,
} from "../contracts";
import type { ChangePort, ReducerPort } from "../ports";
import type { ProfileDirectory } from "./profile-directory";
import type { DeveloperService } from "./developer-service";

type RemotePlayerSample = {
  timelineAt: number;
  serverAtMs: number;
  receivedAt: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  simulationTick: number;
  motionEpoch: number;
  facing: number;
  moving: boolean;
};

type RemotePlayerTarget = RemotePlayer & {
  samples: RemotePlayerSample[];
  interpolationClock: RemoteInterpolationClock;
  motionCorrection: RemoteMotionCorrection;
};

type PlayerInterestArea = { left: number; top: number; right: number; bottom: number };

type AutoFarmPuppetRow = { identity: Identity; mapId: string; group: string; camp: string; x: number; y: number; startedAt: { microsSinceUnixEpoch: bigint } };
/** What the local player is autofarming, and the map's spawn sites, passed along with each movement frame. */
/** A puppet's camps: a Soul Dimension farmer's soul group ("soul:armor") is every camp of that soul stat here. */
const farmPuppetSites = (sites: readonly PuppetSite[], group: string, camp: string) =>
  group.startsWith("soul:") ? sites.filter(site => site.campName.startsWith(`${group}:`)) : puppetSites(sites, group, camp);
/** `hold`: Pull brings everything it farms, so the farmer stands still; their puppet stands too. */
export type AutoFarmMovementContext = { group: string | null; camp: string | null; hold?: boolean; sites: readonly PuppetSite[] };
/**
 * A farmer holding ground sends this as their camp (autofarm never names one).
 * Viewers stand the puppet at its anchor, which the farmer renews every 30 seconds;
 * older clients find no such camp and walk it through the group.
 */
const PUPPET_HOLD_CAMP = "@hold";
/** Holding or walking must last this long to re-plan the puppet, so a moment's step does not. */
const PUPPET_HOLD_SETTLE_MS = 3_000;
type AutoFarmPuppet = { row: AutoFarmPuppetRow; plan: PuppetPlan; legs: PuppetLeg[] | null; sites: readonly PuppetSite[] | null; facing?: number };
/** What is drawn for one remote player, kept from frame to frame so a change of source is walked, never jumped. */
type Figure = { figure: RemotePlayerTarget; drawnAt: number; presentation: PlayerPresentationRow };
type FigureTarget = { pose: { x: number; y: number; facing: number; moving: boolean }; simulationX: number; simulationY: number };

type PresenceServiceDependencies = {
  multiplayerEnabled?: () => boolean;
  drainEnemyLoot?: () => Promise<boolean>;
  /** Sends what must reach the server while the player is still on this map (rocks and trees broken here). */
  beforeMapChange?: () => void;
  reducers: ReducerPort;
  changes: ChangePort;
  localIdentity: () => string;
  localDbIdentity: () => Identity | null;
  hydrationReady: () => boolean;
  worldEntryReady: () => boolean;
  sessionConflict: () => boolean;
  authTabId: () => string;
  onControllerConflict: () => void;
  directory: ProfileDirectory;
  developer: DeveloperService;
  latencyMs: () => number | null;
};

type PlayerRow = {
  identity: Identity;
  x: number;
  y: number;
  facing: number;
  motionEpoch: number;
  moving: boolean;
  speed: number;
  isVisible: boolean;
  lastInputSequence: number;
  controllerTabId: string;
  mapId: string;
};

type PlayerPresentationRow = RemoteEquipment & {
  networkId: number;
  identity: Identity;
  mapId: string;
  isVisible: boolean;
  zoneX: number;
  zoneY: number;
  displayName: string;
  profileIcon: number;
  playerSprite: number;
  skinTone: number;
  isGuest: boolean;
  gender: number;
  speed: number;
  powerLevel: number;
};

function samePlayerPresentation(left: PlayerPresentationRow | undefined, right: PlayerPresentationRow) {
  return sameProfilePresentation(left, right) && left!.speed === right.speed && left!.powerLevel === right.powerLevel;
}

/** Everything but power and speed, which only the figure shows (each kill changes power). */
function sameProfilePresentation(left: PlayerPresentationRow | undefined, right: PlayerPresentationRow) {
  if (!left) return false;
  // zoneX/zoneY are physical compatibility columns, not presentation state.
  return left.networkId === right.networkId &&
    left.mapId === right.mapId &&
    left.isVisible === right.isVisible &&
    left.displayName === right.displayName &&
    left.profileIcon === right.profileIcon &&
    left.playerSprite === right.playerSprite &&
    left.skinTone === right.skinTone &&
    left.isGuest === right.isGuest &&
    left.gender === right.gender &&
    left.feetItem === right.feetItem &&
    left.headItem === right.headItem &&
    left.chestItem === right.chestItem &&
    left.rightHandItem === right.rightHandItem &&
    left.leftHandItem === right.leftHandItem;
}

const REMOTE_SAMPLE_LIMIT = 8;
/** A figure closes a gap at its own walking speed: it walks there, never runs or jumps. */
const PUPPET_CATCH_UP = 1;
/** A single-frame jump past this distance is a teleport or respawn, not a walk; snap instead of crossing walls. */
const TELEPORT_SNAP_DISTANCE = 650;
/** A figure not drawn for this long (gone, or past the nearest few dozen) is forgotten. */
const FIGURE_FORGET_MS = 2_000;
/** Off the farm this long, our puppet ends; shorter pauses keep it, so it never flickers. */
const PUPPET_END_GRACE_MS = 3_000;
const REMOTE_PLAYER_DEATH_TTL_MS = 4_250;

function serverTimestampMs(timestamp: { microsSinceUnixEpoch: bigint }) {
  return Number(timestamp.microsSinceUnixEpoch) / 1_000;
}

function appendRemoteMotionSample(existing: RemotePlayerTarget, sample: Omit<RemotePlayerSample, "timelineAt">) {
  const latest = existing.samples[existing.samples.length - 1];
  if (!latest || sample.serverAtMs <= latest.serverAtMs) return;
  if (duplicateRemoteMotionSample(latest, sample)) return;

  const transition = remoteMotionTransition(latest, sample);
  const movementRestarted = transition === "restart";
  const motionDiscontinuity = transition === "discontinuity";
  if (!movementRestarted && !motionDiscontinuity) {
    observeRemoteSample(
      existing.interpolationClock,
      sample.serverAtMs - latest.serverAtMs,
      sample.receivedAt - latest.receivedAt,
    );
  }
  if (motionDiscontinuity) {
    existing.samples.length = 0;
    existing.samples.push({ ...sample, timelineAt: sample.receivedAt });
    existing.interpolationClock = createRemoteInterpolationClock(sample.receivedAt);
    resetRemoteMotionCorrection(existing.motionCorrection, sample.receivedAt);
  } else {
    if (movementRestarted) {
      // Keep the confirmed stationary sample. It is the missing start anchor
      // that lets the first moving frame slide forward instead of teleporting.
      existing.interpolationClock = createRestartRemoteInterpolationClock(sample.receivedAt);
    }
    const renderAt = adaptiveRemoteRenderAt(existing.interpolationClock, sample.receivedAt);
    appendRemoteCorrectionSample(existing.samples, sample, renderAt, existing.speed, existing.motionCorrection);
  }
  while (existing.samples.length > REMOTE_SAMPLE_LIMIT) existing.samples.shift();
  existing.moving = sample.moving;
}

/** The longest a tab waits between asks for missing movement detail. */
const MOTION_DETAIL_RECOVERY_MAX_MS = 30_000;
/** Swapping one watched player for a nearer one waits this long; a free slot or a departure does not. */
const MOTION_INTEREST_SWAP_MS = 3_000;
/** A failed presence subscription's first retry, and the longest wait it backs off to. */
const SUBSCRIPTION_RETRY_MIN_MS = 1_000, SUBSCRIPTION_RETRY_MAX_MS = 30_000;

export function createPresenceService(dependencies: PresenceServiceDependencies) {
  const players = new Map<string, RemotePlayerTarget>();
  const presentations = new Map<string, PlayerPresentationRow>();
  const motionIdentities = new Map<number, string>();
  const activeMotionIdentities = new Set<string>();
  const playerMaps = new Map<string, string>();
  const remotePlayerRenderBuffer: RemotePlayer[] = [];
  const mapPlayerMarkers = new Map<string, MapPlayerMarker>();
  const detailedMotionIdentities = new Set<string>();
  const detailedMotionReadyNetworkIds = new Set<number>();
  const remotePlayerDeaths = new Map<string, RemotePlayerDeath>();
  const corpses = createRemoteCorpses();
  const speedSyncTracker = createSpeedSyncTracker();
  let mapPlayerSubscription: SubscriptionHandle | null = null;
  let mapSubscriptionGeneration = 0;
  let mapSubscriptionAreaKey = "";
  let mapPlayerSubscriptionTransitioning = false;
  let mapSubscriptionRefreshPending = false;
  let mapMarkerSubscription: SubscriptionHandle | null = null;
  let mapMarkerSubscriptionGeneration = 0;
  let currentMapId = TUTORIAL_FOREST_MAP_ID;
  let localMotionNetworkId: number | null = null;
  let latestMapSamples: readonly PlayerMapSample[] = [];
  let latestMapFrameServerAtMs = 0;
  let latestMapFrameReceivedAt = 0;
  let desiredMotionNetworkIds: number[] = [];
  let submittedMotionNetworkIds: number[] = [];
  let motionInterestInFlight = false;
  let motionInterestNeedsSync = true;
  let motionInterestChangedAt = Number.NEGATIVE_INFINITY;
  let remotePlayersVisible = false;
  /** False while the local player is idle: pauses live motion frames while keeping standing/autofarm players visible. */
  let motionFramesActive = false;
  let missingMotionDetailSince: number | null = null;
  let lastMotionDetailRecoveryAt = Number.NEGATIVE_INFINITY;
  /** Each recovery that brings nothing waits twice as long for the next: every one resubscribes. */
  let motionDetailRecoveryDelayMs = PLAYER_MOTION_DETAIL_RECOVERY_MS;
  /** Whether the server shows us: it keeps no motion interest for a player it hides, so asking for detail then is futile. */
  let localVisible = true;
  /** A failed subscription is retried later and later, not every second or on every update of our row. */
  let mapSubscriptionRetryMs = SUBSCRIPTION_RETRY_MIN_MS;
  let mapSubscriptionRetryAt = Number.NEGATIVE_INFINITY;
  let mapMarkerRetryMs = SUBSCRIPTION_RETRY_MIN_MS;
  let mapMarkerRetryAt = Number.NEGATIVE_INFINITY;
  let lastSentMovement: SentMovementState | null = null;
  // Held while the eye is off; flushed the moment presence returns.
  let deferredSpeed: number | null = null;
  let nextPositionSequence = 0;
  let localSimulationTick = 0;
  let localMotionEpoch = 0;
  let localState: LocalPlayerState | null = null;
  let onlinePlayerCount = 0;
  let serverClockAnchor: { serverAtMs: number; receivedAt: number } | null = null;
  // Autofarm puppets: other farmers played locally from one row each, and our own plan as sent.
  const puppets = new Map<string, AutoFarmPuppet>();
  /**
   * One figure per remote player in sight, nearest first. Whatever says where
   * they are (the live stream for the nearest few, their autofarm puppet, or
   * the once-a-second map frame for everyone else), the figure walks there at
   * their own speed: nobody pops in and out as the nearest few change, and a
   * change of source never jumps.
   */
  const figures = new Map<string, Figure>();
  let drawnFigureCount = 0;
  /** Our farm intent went away this long ago: a moment's pause (the boss, a tap) keeps the puppet. */
  let farmIntentLostAt: number | null = null;
  let puppetSiteList: readonly PuppetSite[] = [];
  let puppetTableConnection: unknown = null;
  let farmIntent: { group: string; camp: string } | null = null;
  /** A new plan (group or camp) waiting to settle before the puppet takes it. */
  let planChange: { group: string; camp: string; at: number } | null = null;
  let sentFarmIntentKey = "";
  let lastPuppetSentAt = Number.NEGATIVE_INFINITY;
  let puppetRetryAt = Number.NEGATIVE_INFINITY;
  /** The server holds our puppet: until then (or if it refused), movement streams as usual. */
  let puppetLive = false;

  function observeServerClock(serverAtMs: number, receivedAt: number) {
    if (!Number.isFinite(serverAtMs) || !Number.isFinite(receivedAt)) return;
    if (serverClockAnchor && serverAtMs <= serverClockAnchor.serverAtMs) return;
    serverClockAnchor = { serverAtMs, receivedAt };
  }

  /**
   * A server time from a reply to one of our own calls. With other players hidden no frames arrive, and the
   * estimate would fall back to the device's own clock, which can be seconds or minutes off.
   */
  function observeServerTime(serverAtMs: number) {
    observeServerClock(serverAtMs, monotonicNowMs());
  }

  // Every clock read in this service is the one captured at boot, so a faster
  // performance.now or Date.now cannot run the server-time estimate (boss attack
  // slots, the player's boss attack cycle) or the movement throttles ahead.
  function estimatedServerNowMs(now = monotonicNowMs()) {
    if (!serverClockAnchor) return wallClockNowMs();
    const oneWayLatencyMs = Math.max(0, Math.min(500, dependencies.latencyMs() ?? 0)) / 2;
    return serverClockAnchor.serverAtMs + Math.max(0, now - serverClockAnchor.receivedAt) + oneWayLatencyMs;
  }

  function regularEnemyLocalPosition(now = monotonicNowMs()) {
    if (!localState || !lastSentMovement?.moving) return localState ? { x: localState.x, y: localState.y } : null;
    const consensusAt = now - REGULAR_ENEMY_CONSENSUS_DELAY_MS;
    const elapsedSeconds = Math.max(0, Math.min(1_500, consensusAt - lastSentMovement.sentAt)) / 1_000;
    return {
      x: Math.max(PLAYER_RADIUS, Math.min(worldBoundsFor(localState.mapId).width - PLAYER_RADIUS, localState.x + lastSentMovement.vx * elapsedSeconds)),
      y: Math.max(PLAYER_RADIUS, Math.min(worldBoundsFor(localState.mapId).height - PLAYER_RADIUS, localState.y + lastSentMovement.vy * elapsedSeconds)),
    };
  }

  function advanceLocalMotionEpoch() {
    localMotionEpoch = (localMotionEpoch + 1) & 0xffff;
    if (localMotionEpoch === 0) localMotionEpoch = 1;
  }

  function rebuildDetailedMotionIdentities() {
    detailedMotionIdentities.clear();
    for (const networkId of desiredMotionNetworkIds) {
      const identity = motionIdentities.get(networkId);
      if (identity && identity !== dependencies.localIdentity() && players.has(identity)) {
        detailedMotionIdentities.add(identity);
      }
    }
  }

  function seedSelectedPlayersFromMap() {
    if (!latestMapFrameServerAtMs || !latestMapFrameReceivedAt) return;
    let inserted = false;
    for (const sample of latestMapSamples) {
      if (
        !desiredMotionNetworkIds.includes(sample.networkId) ||
        detailedMotionReadyNetworkIds.has(sample.networkId)
      ) continue;
      const identity = motionIdentities.get(sample.networkId);
      const presentation = identity ? presentations.get(identity) : undefined;
      if (!identity || identity === dependencies.localIdentity() || !presentation) continue;
      const existing = players.get(identity);
      const latest = existing?.samples[existing.samples.length - 1];
      if (latest && latest.serverAtMs >= latestMapFrameServerAtMs) continue;
      if (!existing) {
        players.set(identity, createRemotePlayer(identity, presentation, {
          networkId: sample.networkId,
          x: sample.x,
          y: sample.y,
          vx: 0,
          vy: 0,
          simulationTick: 0,
          motionEpoch: 0,
        }, latestMapFrameServerAtMs, latestMapFrameReceivedAt));
        inserted = true;
        continue;
      }
      existing.x = sample.x;
      existing.y = sample.y;
      existing.moving = false;
      existing.samples.length = 0;
      existing.samples.push({
        timelineAt: latestMapFrameReceivedAt,
        serverAtMs: latestMapFrameServerAtMs,
        receivedAt: latestMapFrameReceivedAt,
        x: sample.x,
        y: sample.y,
        vx: 0,
        vy: 0,
        simulationTick: 0,
        motionEpoch: 0,
        facing: existing.facing,
        moving: false,
      });
      existing.interpolationClock = createRemoteInterpolationClock(latestMapFrameReceivedAt);
      resetRemoteMotionCorrection(existing.motionCorrection, latestMapFrameReceivedAt);
    }
    rebuildDetailedMotionIdentities();
    if (inserted) dependencies.changes.notify();
  }

  /**
   * Whether the server will send this tab movement detail at all. A tab another one took over, one
   * waiting for a deploy, or a player the server hides gets none however often it asks, and every ask
   * resubscribes: it waits instead.
   */
  function motionDetailServable() {
    return localVisible && !dependencies.reducers.protocolBlocked() && !dependencies.reducers.worldEntryBlocked() && !dependencies.sessionConflict();
  }

  function recoverMissingMotionDetail(now: number) {
    const missing = hasMissingPlayerMotionDetail(desiredMotionNetworkIds, detailedMotionReadyNetworkIds);
    if (!missing || !motionDetailServable()) {
      missingMotionDetailSince = null;
      if (!missing) motionDetailRecoveryDelayMs = PLAYER_MOTION_DETAIL_RECOVERY_MS;
      return;
    }
    if (missingMotionDetailSince === null) {
      missingMotionDetailSince = now;
      return;
    }
    if (
      !shouldRecoverPlayerMotionDetail({
        desiredNetworkIds: desiredMotionNetworkIds,
        readyNetworkIds: detailedMotionReadyNetworkIds,
        missingSince: missingMotionDetailSince,
        now,
      }) ||
      now - lastMotionDetailRecoveryAt < motionDetailRecoveryDelayMs
    ) return;
    lastMotionDetailRecoveryAt = now;
    motionDetailRecoveryDelayMs = Math.min(MOTION_DETAIL_RECOVERY_MAX_MS, motionDetailRecoveryDelayMs * 2);
    submittedMotionNetworkIds = [];
    submitMotionInterest();
    queueMicrotask(() => refreshMapMarkerSubscription(true));
  }

  function submitMotionInterest() {
    const connection = dependencies.reducers.connection();
    if (
      motionInterestInFlight ||
      dependencies.reducers.protocolBlocked() ||
      dependencies.reducers.worldEntryBlocked() ||
      !connection?.isActive ||
      !dependencies.hydrationReady() ||
      !dependencies.worldEntryReady() ||
      (!motionInterestNeedsSync && samePlayerMotionInterest(desiredMotionNetworkIds, submittedMotionNetworkIds))
    ) return;
    const submitted = [...desiredMotionNetworkIds];
    submittedMotionNetworkIds = submitted;
    motionInterestInFlight = true;
    motionInterestNeedsSync = false;
    dependencies.reducers.sendReducer(
      "motion interest",
      (current) => current.reducers.setPlayerMotionInterest({ networkIds: submitted }),
      () => {
        motionInterestInFlight = false;
        motionInterestNeedsSync = true;
        if (samePlayerMotionInterest(submittedMotionNetworkIds, submitted)) submittedMotionNetworkIds = [];
      },
      () => {
        motionInterestInFlight = false;
        submitMotionInterest();
      },
    );
  }

  /** A slot opened or closed, or a watched player left the map, stopped steering or went out of sight. */
  function motionInterestUrgent(next: readonly number[], available: ReadonlySet<number>) {
    if (next.length !== desiredMotionNetworkIds.length) return true;
    const sampled = new Set(latestMapSamples.map(sample => sample.networkId));
    return desiredMotionNetworkIds.some(networkId => !available.has(networkId) || !sampled.has(networkId));
  }

  function refreshMotionInterest() {
    if (mapPlayerSubscriptionTransitioning) return;
    const now = monotonicNowMs();
    const position = localState;
    // A farmer playing as a puppet needs no movement stream: the slots go to players who steer.
    const available = new Set([...motionIdentities].filter(([, identity]) => !puppets.has(identity)).map(([networkId]) => networkId));
    const next = remotePlayersVisible && motionFramesActive && position
      ? selectPlayerMotionInterest({
        samples: latestMapSamples,
        originX: position.x,
        originY: position.y,
        localNetworkId: localMotionNetworkId,
        availableNetworkIds: available,
        previousNetworkIds: desiredMotionNetworkIds,
      })
      : [];
    if (!samePlayerMotionInterest(next, desiredMotionNetworkIds) && (
      motionInterestUrgent(next, available) || now - motionInterestChangedAt >= MOTION_INTEREST_SWAP_MS
    )) {
      desiredMotionNetworkIds = next;
      motionInterestChangedAt = now;
      missingMotionDetailSince = null;
      motionDetailRecoveryDelayMs = PLAYER_MOTION_DETAIL_RECOVERY_MS;
      for (const networkId of detailedMotionReadyNetworkIds) {
        if (!desiredMotionNetworkIds.includes(networkId)) detailedMotionReadyNetworkIds.delete(networkId);
      }
    }
    seedSelectedPlayersFromMap();
    submitMotionInterest();
    recoverMissingMotionDetail(now);
  }

  function resetMotionInterest() {
    latestMapSamples = [];
    latestMapFrameServerAtMs = 0;
    latestMapFrameReceivedAt = 0;
    desiredMotionNetworkIds = [];
    submittedMotionNetworkIds = [];
    motionInterestChangedAt = Number.NEGATIVE_INFINITY;
    detailedMotionIdentities.clear();
    detailedMotionReadyNetworkIds.clear();
    motionInterestInFlight = false;
    missingMotionDetailSince = null;
    lastMotionDetailRecoveryAt = Number.NEGATIVE_INFINITY;
    motionDetailRecoveryDelayMs = PLAYER_MOTION_DETAIL_RECOVERY_MS;
  }

  function upsertPlayer(row: PlayerRow) {
    const id = row.identity.toHexString();
    if (id === dependencies.localIdentity()) {
      // A reconnect can restore an existing input watermark. Starting
      // again at sequence 1 would silently discard movement until it catches up.
      nextPositionSequence = Math.max(nextPositionSequence, row.lastInputSequence);
      localMotionEpoch = row.motionEpoch & 0xffff;
      speedSyncTracker.observe(row.speed, monotonicNowMs());
      const nextMapId = row.mapId || TUTORIAL_FOREST_MAP_ID;
      const firstLocalState = localState === null;
      const presenceChanged = dependencies.developer.api.developerPresenceVisible() !== row.isVisible;
      const conflictBefore = dependencies.sessionConflict();
      playerMaps.set(id, nextMapId);
      dependencies.developer.observePresence(row.isVisible);
      // The server drops a plan sent while we were hidden (a reload sends it before presence): send it again once seen.
      if (row.isVisible && !localVisible && farmIntent) sentFarmIntentKey = "";
      localVisible = row.isVisible;
      if (dependencies.worldEntryReady() && row.controllerTabId && row.controllerTabId !== dependencies.authTabId()) {
        dependencies.onControllerConflict();
      }
      const mapChanged = currentMapId !== nextMapId;
      currentMapId = nextMapId;
      const acceptServerPosition = firstLocalState || mapChanged || row.lastInputSequence >= (localState?.lastInputSequence ?? 0);
      localState = {
        x: acceptServerPosition ? row.x : localState?.x ?? row.x,
        y: acceptServerPosition ? row.y : localState?.y ?? row.y,
        facing: acceptServerPosition ? row.facing : localState?.facing ?? row.facing,
        speed: row.speed,
        moving: acceptServerPosition ? row.moving : localState?.moving ?? row.moving,
        lastInputSequence: Math.max(row.lastInputSequence, localState?.lastInputSequence ?? 0),
        mapId: currentMapId,
      };
      if (mapChanged) {
        const stalePresentations = [...presentations.entries()]
          .filter(([identity]) => identity !== id)
          .map(([, presentation]) => presentation);
        players.clear();
        presentations.clear();
        mapPlayerMarkers.clear();
        motionIdentities.clear();
        activeMotionIdentities.clear();
        puppets.clear(); figures.clear();
        playerMaps.clear();
        playerMaps.set(id, nextMapId);
        dependencies.changes.batch(() => {
          for (const presentation of stalePresentations) {
            dependencies.directory.tables.removeProfile(presentation);
            dependencies.directory.tables.removeAccountStatus(presentation);
          }
        });
        resetMotionInterest();
      }
      refreshMapPlayerSubscription(mapChanged);
      refreshMapMarkerSubscription(mapChanged);
      if (firstLocalState || mapChanged || presenceChanged || conflictBefore !== dependencies.sessionConflict()) {
        dependencies.changes.notify();
      }
      return;
    }
  }

  function removePlayer(row: { identity: Identity }) {
    const identity = row.identity.toHexString();
    // Remote player rows may appear briefly for profile/debug subscriptions.
    // Their lifecycle is owned exclusively by stable presentation rows.
    if (identity !== dependencies.localIdentity()) return;
    if (playerMaps.delete(identity)) dependencies.changes.notify();
  }

  function applyPresentation(player: RemotePlayerTarget, row: PlayerPresentationRow) {
    player.name = row.displayName || dependencies.directory.api.playerDisplayName(player.id);
    player.power = Number.isFinite(row.powerLevel) ? Math.max(0, row.powerLevel) : 0;
    player.speed = Number.isFinite(row.speed) && row.speed > 0 ? row.speed : PLAYER_SPEED;
    Object.assign(player, remoteEquipmentFromRow(row));
  }

  function createRemotePlayer(
    identity: string,
    row: PlayerPresentationRow,
    sample: ReturnType<typeof decodePlayerMotionFrame>[number],
    serverAtMs: number,
    receivedAt: number,
  ) {
    const moving = sample.vx !== 0 || sample.vy !== 0;
    const facing = sample.vx < 0 ? Math.PI : 0;
    const player: RemotePlayerTarget = {
      id: identity,
      name: row.displayName || dependencies.directory.api.playerDisplayName(identity),
      power: Number.isFinite(row.powerLevel) ? Math.max(0, row.powerLevel) : 0,
      x: sample.x,
      y: sample.y,
      speed: Number.isFinite(row.speed) && row.speed > 0 ? row.speed : PLAYER_SPEED,
      facing,
      moving,
      ...remoteEquipmentFromRow(row),
      samples: [{
        timelineAt: receivedAt,
        serverAtMs,
        receivedAt,
        x: sample.x,
        y: sample.y,
        vx: sample.vx,
        vy: sample.vy,
        simulationTick: sample.simulationTick,
        motionEpoch: sample.motionEpoch,
        facing,
        moving,
      }],
      interpolationClock: createRemoteInterpolationClock(receivedAt),
      motionCorrection: createRemoteMotionCorrection(receivedAt),
    };
    return player;
  }

  function upsertMotionIdentity(row: PlayerPresentationRow) {
    const identity = row.identity.toHexString();
    if (!remotePlayersVisible && identity !== dependencies.localIdentity()) return;
    const previous = presentations.get(identity);
    const presentationChanged = !samePlayerPresentation(previous, row);
    const profileChanged = !sameProfilePresentation(previous, row);
    if (identity === dependencies.localIdentity()) localMotionNetworkId = row.networkId;
    if (identity !== dependencies.localIdentity() && (!row.isVisible || row.mapId !== currentMapId)) {
      removeMotionIdentity(row);
      return;
    }
    for (const [networkId, mappedIdentity] of motionIdentities) {
      if (mappedIdentity !== identity || networkId === row.networkId) continue;
      motionIdentities.delete(networkId);
      detailedMotionReadyNetworkIds.delete(networkId);
    }
    motionIdentities.set(row.networkId, identity);
    activeMotionIdentities.add(identity);
    presentations.set(identity, row);
    if (presentationChanged) {
      const player = players.get(identity);
      if (player) applyPresentation(player, row);
      if (profileChanged) dependencies.changes.batch(() => {
        dependencies.directory.tables.upsertProfile(row);
        dependencies.directory.tables.upsertAccountStatus(row);
        if (row.isVisible && row.mapId === currentMapId) playerMaps.set(identity, row.mapId);
        else playerMaps.delete(identity);
      });
    }
    const pendingMarker = mapPlayerMarkers.get(`network:${row.networkId}`);
    if (pendingMarker) {
      mapPlayerMarkers.delete(`network:${row.networkId}`);
      mapPlayerMarkers.set(identity, { ...pendingMarker, id: identity });
    }
    refreshMotionInterest();
  }

  function removeMotionIdentity(row: { networkId: number; identity: Identity }) {
    const identity = row.identity.toHexString();
    if (identity === dependencies.localIdentity() && localMotionNetworkId === row.networkId) localMotionNetworkId = null;
    if (motionIdentities.get(row.networkId) === identity) motionIdentities.delete(row.networkId);
    presentations.delete(identity);
    detailedMotionReadyNetworkIds.delete(row.networkId);
    activeMotionIdentities.delete(identity);
    const playerRemoved = players.delete(identity);
    remotePlayerDeaths.delete(identity);
    const markerRemoved = mapPlayerMarkers.delete(identity);
    const networkMarkerRemoved = mapPlayerMarkers.delete(`network:${row.networkId}`);
    const mapRemoved = playerMaps.delete(identity);
    dependencies.changes.batch(() => {
      dependencies.directory.tables.removeProfile(row);
      dependencies.directory.tables.removeAccountStatus(row);
    });
    refreshMotionInterest();
    if (playerRemoved || markerRemoved || networkMarkerRemoved || mapRemoved) dependencies.changes.notify();
  }

  function upsertPlayerMotionFrame(row: { emittedAt: { microsSinceUnixEpoch: bigint }; playerCount: number; payload: Uint8Array }) {
    if (!remotePlayersVisible || !motionFramesActive) return;
    let samples;
    try {
      samples = decodePlayerMotionFrame(row.payload, row.playerCount);
    } catch (error) {
      console.warn("Ignored malformed WildStat movement frame:", error);
      return;
    }
    const receivedAt = monotonicNowMs();
    const serverAtMs = serverTimestampMs(row.emittedAt);
    observeServerClock(serverAtMs, receivedAt);
    let readinessChanged = false;
    for (const sample of samples) {
      if (!desiredMotionNetworkIds.includes(sample.networkId)) continue;
      const identity = motionIdentities.get(sample.networkId);
      if (!identity || identity === dependencies.localIdentity()) continue;
      let existing = players.get(identity);
      if (!existing) {
        const presentation = presentations.get(identity);
        if (!presentation) continue;
        existing = createRemotePlayer(identity, presentation, sample, serverAtMs, receivedAt);
        players.set(identity, existing);
        dependencies.changes.notify();
      } else {
        appendRemoteMotionSample(existing, {
          serverAtMs,
          receivedAt,
          x: sample.x,
          y: sample.y,
          vx: sample.vx,
          vy: sample.vy,
          simulationTick: sample.simulationTick,
          motionEpoch: sample.motionEpoch,
          facing: sample.vx < 0 ? Math.PI : sample.vx > 0 ? 0 : existing.facing,
          moving: sample.vx !== 0 || sample.vy !== 0,
        });
      }
      if (!detailedMotionReadyNetworkIds.has(sample.networkId)) {
        detailedMotionReadyNetworkIds.add(sample.networkId);
        readinessChanged = true;
      }
    }
    if (readinessChanged) {
      rebuildDetailedMotionIdentities();
      if (!hasMissingPlayerMotionDetail(desiredMotionNetworkIds, detailedMotionReadyNetworkIds)) {
        missingMotionDetailSince = null;
      }
    }
  }

  function upsertPlayerMapFrame(row: { mapId: string; emittedAt: { microsSinceUnixEpoch: bigint }; playerCount: number; payload: Uint8Array }) {
    if (!remotePlayersVisible || !motionFramesActive || row.mapId !== currentMapId) return;
    let samples;
    try {
      samples = decodePlayerMapFrame(row.payload, row.playerCount);
    } catch (error) {
      console.warn("Ignored malformed WildStat minimap frame:", error);
      return;
    }
    const receivedAt = monotonicNowMs();
    const serverAtMs = serverTimestampMs(row.emittedAt);
    observeServerClock(serverAtMs, receivedAt);
    latestMapFrameServerAtMs = serverAtMs;
    latestMapFrameReceivedAt = receivedAt;
    latestMapSamples = samples;
    mapPlayerMarkers.clear();
    for (const sample of samples) {
      if (sample.networkId === localMotionNetworkId) continue;
      const markerId = motionIdentities.get(sample.networkId) ?? `network:${sample.networkId}`;
      mapPlayerMarkers.set(markerId, { id: markerId, x: sample.x, y: sample.y });
    }
    refreshMotionInterest();
  }

  function upsertPlayerDeathFrame(row: { mapId: string; networkId: number; playerX: number; playerY: number; facing: number }) {
    if (!remotePlayersVisible) return;
    if (row.mapId !== currentMapId) return;
    const identity = motionIdentities.get(row.networkId);
    const figure = identity ? figures.get(identity)?.figure ?? players.get(identity) : undefined;
    if (!identity || identity === dependencies.localIdentity() || !figure) return;
    const death = {
      id: identity,
      mapId: row.mapId,
      x: row.playerX,
      y: row.playerY,
      facing: row.facing,
      startedAtMs: monotonicNowMs(),
    };
    remotePlayerDeaths.set(identity, death);
    corpses.add(figure, death, presentations.get(identity)?.skinTone);
  }

  let releaseWindow = parseReleaseWindow(null);
  function upsertReleaseNotice(row: { id: number; releaseJson: string }) {
    if (row.id !== 0) return;
    releaseWindow = parseReleaseWindow(row.releaseJson);
    dependencies.changes.notify();
  }
  function upsertWorldStatus(row: { id: number; onlinePlayers: number }) {
    if (row.id !== 0) return;
    onlinePlayerCount = Math.max(0, row.onlinePlayers);
    dependencies.changes.notify();
  }

  function upsertAutoFarmPuppet(row: AutoFarmPuppetRow) {
    const identity = row.identity.toHexString();
    if (!remotePlayersVisible || identity === dependencies.localIdentity() || row.mapId !== currentMapId) return;
    const existing = puppets.get(identity), shown = figures.get(identity)?.figure;
    // Realistic over accurate: a puppet keeps its own route through the
    // farmer's 30-second re-anchors, and only a new group or camp re-plans it.
    // Any plan starts where their figure already stands (from a puppet, the
    // stream or the map frame), at the speed it already walks, so it never
    // snaps onto an anchor.
    // A held puppet's new anchor is where it stands now: its figure walks there.
    if (existing && existing.row.group === row.group && existing.row.camp === row.camp) { existing.row = row; if (row.camp === PUPPET_HOLD_CAMP) existing.legs = null; return; }
    const startedAtMs = shown ? estimatedServerNowMs() : Number(row.startedAt.microsSinceUnixEpoch) / 1_000;
    puppets.set(identity, {
      row,
      plan: { seed: `${identity}:${startedAtMs}`, anchorX: shown?.x ?? row.x, anchorY: shown?.y ?? row.y, startedAtMs, speed: existing?.plan.speed ?? 0 },
      legs: null,
      sites: null,
    });
    if (!existing) refreshMotionInterest();
  }

  function removeAutoFarmPuppet(row: { identity: Identity }) {
    if (puppets.delete(row.identity.toHexString())) refreshMotionInterest();
  }

  /**
   * Moves a figure toward where it should be, never faster than a brisk walk:
   * a remote player never jumps; a gap closes as
   * walking, whether a new anchor, a clock correction or a handover to the
   * live stream opened it. Returns whether the figure has arrived.
   */
  function walkFigure(figure: RemotePlayerTarget, to: { x: number; y: number; facing: number; moving: boolean }, dt: number) {
    const gap = Math.hypot(to.x - figure.x, to.y - figure.y);
    const step = figure.speed * PUPPET_CATCH_UP * dt + 1;
    if (gap <= step) {
      figure.x = to.x; figure.y = to.y; figure.facing = to.facing; figure.moving = to.moving;
      return true;
    }
    figure.facing = to.x < figure.x ? Math.PI : to.x > figure.x ? 0 : figure.facing;
    figure.x += (to.x - figure.x) * step / gap;
    figure.y += (to.y - figure.y) * step / gap;
    figure.moving = true;
    return false;
  }

  function wireAutoFarmPuppetTable(connection: NonNullable<ReturnType<ReducerPort["connection"]>>) {
    if (puppetTableConnection === connection) return;
    puppetTableConnection = connection;
    const current = () => dependencies.reducers.connection() === connection;
    connection.db.playerAutoFarmPuppet.onInsert((_ctx, row) => { if (current()) upsertAutoFarmPuppet(row); });
    connection.db.playerAutoFarmPuppet.onUpdate((_ctx, _old, row) => { if (current()) upsertAutoFarmPuppet(row); });
    connection.db.playerAutoFarmPuppet.onDelete((_ctx, row) => { if (current()) removeAutoFarmPuppet(row); });
  }

  /** A farmer holding ground stands at their anchor, facing the nearest camp they farm. */
  function holdTarget(puppet: AutoFarmPuppet): FigureTarget {
    const { x, y } = puppet.row;
    if (!puppet.legs || puppet.sites !== puppetSiteList) {
      puppet.sites = puppetSiteList; puppet.legs = [];
      let nearest: PuppetSite | null = null;
      for (const site of farmPuppetSites(puppetSiteList, puppet.row.group, "")) if (!nearest || Math.hypot(site.x - x, site.y - y) < Math.hypot(nearest.x - x, nearest.y - y)) nearest = site;
      puppet.facing = nearest && nearest.x < x ? Math.PI : 0;
    }
    return { pose: { x, y, facing: puppet.facing ?? 0, moving: false }, simulationX: x, simulationY: y };
  }

  /** Where a puppet is now on its route, and a moment ago for the shared enemy simulation. */
  function puppetTarget(identity: string, puppet: AutoFarmPuppet, presentation: PlayerPresentationRow, serverNow: number): FigureTarget {
    // A puppet walks at the speed it was first seen at, for good: re-timing
    // its route when their speed changes (gear, leaving combat) would jump it along.
    if (puppet.row.camp === PUPPET_HOLD_CAMP) return holdTarget(puppet);
    if (!puppet.legs || puppet.sites !== puppetSiteList) {
      puppet.sites = puppetSiteList;
      if (!(puppet.plan.speed > 0)) puppet.plan = { ...puppet.plan, speed: figures.get(identity)?.figure.speed ?? presentation.speed ?? PLAYER_SPEED };
      puppet.legs = puppetLegs(puppet.plan, farmPuppetSites(puppetSiteList, puppet.row.group, puppet.row.camp));
    }
    // A route that has run out carries on from where it ended, rather than standing there for good.
    for (let more = 0; more < 4 && puppet.legs.length; more += 1) {
      const lasts = puppet.legs.reduce((sum, leg) => sum + leg.walk + leg.fight, 0) * 1_000;
      if (serverNow < puppet.plan.startedAtMs + lasts) break;
      const end = puppet.legs[puppet.legs.length - 1];
      puppet.plan = { ...puppet.plan, seed: `${puppet.plan.seed}+`, anchorX: end.x, anchorY: end.y, startedAtMs: puppet.plan.startedAtMs + lasts };
      puppet.legs = puppetLegs(puppet.plan, farmPuppetSites(puppetSiteList, puppet.row.group, puppet.row.camp));
    }
    const simulation = puppetPoseAt(puppet.plan, puppet.legs, serverNow - REGULAR_ENEMY_CONSENSUS_DELAY_MS);
    return { pose: puppetPoseAt(puppet.plan, puppet.legs, serverNow), simulationX: simulation.x, simulationY: simulation.y };
  }

  /** Draws the nearest figures toward their targets: placed when first seen or through a door, walked ever after. */
  function drawFigures(targets: Map<string, FigureTarget>, now: number, serverNow: number, out: RemotePlayer[]) {
    const origin = localState;
    // Nearest first: each distance is measured once, and the stable sort keeps ties in map order.
    const ordered = [...targets].map(([identity, target]) => ({ identity, target,
      distance: origin ? Math.hypot(target.pose.x - origin.x, target.pose.y - origin.y) : 0 }));
    if (origin) ordered.sort((a, b) => a.distance - b.distance);
    ordered.length = Math.min(ordered.length, AUTO_FARM_PUPPET_DRAW_LIMIT);
    for (const { identity, target } of ordered) {
      const presentation = presentations.get(identity);
      if (!presentation) continue;
      let shown = figures.get(identity);
      if (!shown) {
        const figure = createRemotePlayer(identity, presentation, { networkId: presentation.networkId, x: target.pose.x, y: target.pose.y,
          vx: 0, vy: 0, simulationTick: 0, motionEpoch: 0 }, serverNow, now);
        Object.assign(figure, { facing: target.pose.facing, moving: target.pose.moving });
        figures.set(identity, shown = { figure, drawnAt: now, presentation });
      } else {
        if (shown.presentation !== presentation) { applyPresentation(shown.figure, presentation); shown.presentation = presentation; }
        // Through a door or a same-map teleport/respawn: snap rather than walking across buildings or rivers.
        if (
          indoors(currentMapId, shown.figure.x, shown.figure.y) !== indoors(currentMapId, target.pose.x, target.pose.y) ||
          Math.hypot(target.pose.x - shown.figure.x, target.pose.y - shown.figure.y) > TELEPORT_SNAP_DISTANCE
        ) {
          Object.assign(shown.figure, { x: target.pose.x, y: target.pose.y, facing: target.pose.facing, moving: target.pose.moving });
        } else walkFigure(shown.figure, target.pose, Math.min(.25, Math.max(0, (now - shown.drawnAt) / 1_000)));
        shown.drawnAt = now;
      }
      Object.assign(shown.figure, { simulationX: target.simulationX, simulationY: target.simulationY, throwClock: undefined });
      out.push(shown.figure);
    }
    drawnFigureCount = out.length;
    // A figure out of sight a while is forgotten; seen again later, it is placed afresh.
    for (const [identity, shown] of figures) if (now - shown.drawnAt > FIGURE_FORGET_MS) figures.delete(identity);
  }

  /** Our own plan: sent when it starts, changes or stops, and re-anchored on a checkpoint every 30 seconds. */
  function syncAutoFarmPuppet(now: number, movementSent: boolean, x: number, y: number) {
    // The map is part of the plan: arriving somewhere new sends it again for there.
    const key = farmIntent ? `${currentMapId}|${farmIntent.group}|${farmIntent.camp}` : "";
    const changed = key !== sentFarmIntentKey && now >= puppetRetryAt;
    const reanchor = Boolean(farmIntent) && movementSent && now - lastPuppetSentAt >= AUTO_FARM_PUPPET_REANCHOR_MS;
    if (!changed && !reanchor) return;
    sentFarmIntentKey = key;
    lastPuppetSentAt = now;
    // Anchor (or end) from a fresh position: the server reads the anchor from our validated motion.
    if (changed && !movementSent) syncMovementState(x, y, lastSentMovement?.vx ?? 0, lastSentMovement?.vy ?? 0, "steer", true);
    const intent = farmIntent;
    dependencies.reducers.sendReducer(
      "autofarm puppet",
      (current) => current.reducers.setAutoFarmPuppet({ group: intent?.group ?? "", camp: intent?.camp ?? "" }),
      // Refused: try again in a few seconds, not every frame.
      () => { puppetLive = false; if (sentFarmIntentKey === key) sentFarmIntentKey = "refused"; puppetRetryAt = monotonicNowMs() + 5_000; },
      () => { if (sentFarmIntentKey === key) puppetLive = key !== ""; },
    );
    if (!intent) puppetLive = false;
  }

  function releaseMapPlayerSubscription() {
    mapSubscriptionGeneration += 1;
    unsubscribeIfActive(mapPlayerSubscription);
    mapPlayerSubscription = null;
    mapSubscriptionAreaKey = "";
    mapPlayerSubscriptionTransitioning = false;
    mapSubscriptionRefreshPending = false;
  }

  function releaseMapMarkerSubscription() {
    mapMarkerSubscriptionGeneration += 1;
    unsubscribeIfActive(mapMarkerSubscription);
    mapMarkerSubscription = null;
  }

  function refreshMapMarkerSubscription(force = false) {
    if (!remotePlayersVisible || !motionFramesActive) return;
    const connection = dependencies.reducers.connection();
    const selfIdentity = dependencies.localDbIdentity();
    if (!connection?.isActive || !dependencies.hydrationReady() || !selfIdentity) return;
    if (!force && (mapMarkerSubscription || monotonicNowMs() < mapMarkerRetryAt)) return;

    const previous = mapMarkerSubscription;
    const generation = ++mapMarkerSubscriptionGeneration;
    const mapId = currentMapId;
    const next = connection
      .subscriptionBuilder()
      .onApplied(() => {
        if (dependencies.reducers.connection() !== connection || generation !== mapMarkerSubscriptionGeneration) {
          unsubscribeIfActive(next);
          return;
        }
        unsubscribeIfActive(previous);
        mapMarkerRetryMs = SUBSCRIPTION_RETRY_MIN_MS;
      })
      .onError((ctx) => {
        if (dependencies.reducers.connection() !== connection || generation !== mapMarkerSubscriptionGeneration) return;
        console.error("WildStat map marker subscription error:", ctx.event);
        mapMarkerSubscription = previous;
        mapMarkerRetryAt = monotonicNowMs() + mapMarkerRetryMs;
        mapMarkerRetryMs = Math.min(SUBSCRIPTION_RETRY_MAX_MS, mapMarkerRetryMs * 2);
      })
      .subscribe([
        tables.playerMapFrame.where((frame) => frame.mapId.eq(mapId)),
        tables.playerMotionDetailFrame.where((frame) => frame.recipient.eq(selfIdentity)),
      ]);
    mapMarkerSubscription = next;
  }

  function reconcileMapPlayerSubscription(connection: NonNullable<ReturnType<ReducerPort["connection"]>>) {
    const motionRows = [...connection.db.playerMotionIdentity.iter()];
    const currentNetworkIds = new Set(motionRows.map((row) => row.networkId));
    const localIdentity = dependencies.localIdentity();

    dependencies.changes.batch(() => {
      let removed = false;
      for (const [networkId, identity] of motionIdentities) {
        if (currentNetworkIds.has(networkId)) continue;
        if (identity === localIdentity) continue;
        const presentation = presentations.get(identity);
        motionIdentities.delete(networkId);
        detailedMotionReadyNetworkIds.delete(networkId);
        activeMotionIdentities.delete(identity);
        presentations.delete(identity);
        playerMaps.delete(identity);
        players.delete(identity);
        remotePlayerDeaths.delete(identity);
        mapPlayerMarkers.delete(identity);
        mapPlayerMarkers.delete(`network:${networkId}`);
        if (presentation) {
          dependencies.directory.tables.removeProfile(presentation);
          dependencies.directory.tables.removeAccountStatus(presentation);
        }
        removed = true;
      }
      for (const identity of players.keys()) {
        if (identity === localIdentity || presentations.has(identity)) continue;
        players.delete(identity);
        playerMaps.delete(identity);
        removed = true;
      }
      for (const row of motionRows) upsertMotionIdentity(row);
      // Rebuilt from the table, each puppet starts again from its figure on screen.
      puppets.clear();
      for (const row of connection.db.playerAutoFarmPuppet.iter()) upsertAutoFarmPuppet(row);
      refreshMotionInterest();
      if (removed) dependencies.changes.notify();
    });
  }

  function refreshMapPlayerSubscription(force = false) {
    if (!remotePlayersVisible) return;
    const connection = dependencies.reducers.connection();
    const selfIdentity = dependencies.localDbIdentity();
    if (!connection?.isActive || !dependencies.hydrationReady() || !selfIdentity) return;
    const mapId = currentMapId;
    const areaKey = mapId;
    if (mapPlayerSubscriptionTransitioning) {
      if (force || mapSubscriptionAreaKey !== areaKey) mapSubscriptionRefreshPending = true;
      return;
    }
    if (!force && mapPlayerSubscription && mapSubscriptionAreaKey === areaKey) return;
    if (!force && !mapPlayerSubscription && mapSubscriptionAreaKey === "" && monotonicNowMs() < mapSubscriptionRetryAt) return;

    const previous = mapPlayerSubscription;
    const previousAreaKey = mapSubscriptionAreaKey;
    const generation = ++mapSubscriptionGeneration;
    mapSubscriptionAreaKey = areaKey;
    mapPlayerSubscriptionTransitioning = true;
    // Excluding our own row cost an index: map_id and is_visible are the
    // leading columns of by_map_zone, but `ne` is not a predicate an index can
    // answer, so the server fell back to a sequential scan on every one of
    // these. The base subscription already holds our row and the handler
    // already recognises it, so the client cache is unchanged either way.
    const mapPresentations = tables.playerMotionIdentity.where((row) => row
      .mapId.eq(mapId)
      .and(row.isVisible.eq(true)));
    const mapPlayerDeaths = tables.playerDeathFrame.where((row) => row.mapId.eq(mapId));
    const mapPuppets = tables.playerAutoFarmPuppet.where((row) => row.mapId.eq(mapId));
    wireAutoFarmPuppetTable(connection);

    let next: SubscriptionHandle | null = null;
    const subscribeNext = () => {
      if (dependencies.reducers.connection() !== connection || generation !== mapSubscriptionGeneration || !connection.isActive) return;
      if (mapPlayerSubscription === previous) mapPlayerSubscription = null;
      try {
        next = connection
          .subscriptionBuilder()
          .onApplied(() => {
            if (dependencies.reducers.connection() !== connection || generation !== mapSubscriptionGeneration || mapPlayerSubscription !== next) {
              unsubscribeIfActive(next);
              return;
            }
            const staleMap = currentMapId !== mapId;
            mapSubscriptionRetryMs = SUBSCRIPTION_RETRY_MIN_MS;
            if (!staleMap) reconcileMapPlayerSubscription(connection);
            mapPlayerSubscriptionTransitioning = false;
            const refreshPending = mapSubscriptionRefreshPending || staleMap;
            mapSubscriptionRefreshPending = false;
            if (refreshPending) queueMicrotask(() => refreshMapPlayerSubscription(true));
            else refreshMotionInterest();
          })
          .onError((ctx) => {
            if (dependencies.reducers.connection() !== connection || generation !== mapSubscriptionGeneration) return;
            console.error("WildStat map player subscription error:", ctx.event);
            mapPlayerSubscription = null;
            mapSubscriptionAreaKey = "";
            mapPlayerSubscriptionTransitioning = false;
            mapSubscriptionRefreshPending = false;
            const retryMs = mapSubscriptionRetryMs;
            mapSubscriptionRetryAt = monotonicNowMs() + retryMs;
            mapSubscriptionRetryMs = Math.min(SUBSCRIPTION_RETRY_MAX_MS, retryMs * 2);
            window.setTimeout(() => refreshMapPlayerSubscription(true), retryMs);
          })
          .subscribe([mapPresentations, mapPlayerDeaths, mapPuppets]);
        mapPlayerSubscription = next;
      } catch (error) {
        if (dependencies.reducers.connection() !== connection || generation !== mapSubscriptionGeneration) return;
        console.error("WildStat map player subscription error:", error);
        mapPlayerSubscription = null;
        mapSubscriptionAreaKey = "";
        mapPlayerSubscriptionTransitioning = false;
        mapSubscriptionRefreshPending = false;
        mapSubscriptionRetryAt = monotonicNowMs() + mapSubscriptionRetryMs;
        mapSubscriptionRetryMs = Math.min(SUBSCRIPTION_RETRY_MAX_MS, mapSubscriptionRetryMs * 2);
      }
    };
    startAfterSubscriptionEnds(previous, subscribeNext, (error) => {
      if (dependencies.reducers.connection() !== connection || generation !== mapSubscriptionGeneration) return;
      console.error("WildStat map player subscription handoff error:", error);
      mapPlayerSubscription = previous;
      mapSubscriptionAreaKey = previousAreaKey;
      mapPlayerSubscriptionTransitioning = false;
      mapSubscriptionRefreshPending = false;
    });
  }

  /** Reports whether the speed reached the wire, so a held one can be retried. */
  function syncSpeed(speed: number): boolean {
    if (
      dependencies.reducers.protocolBlocked() ||
      dependencies.reducers.worldEntryBlocked() ||
      !dependencies.reducers.connection()
    ) return false;
    // A hidden player's stored speed is read only by movement validation, which
    // allows the highest of the stored and progress-derived speeds. Holding it
    // therefore cannot manufacture a violation, and it keeps equipment and
    // combat churn off the wire for an invisible farmer.
    if (dependencies.multiplayerEnabled?.() === false) { deferredSpeed = speed; return false; }
    if (!speedSyncTracker.begin(speed, monotonicNowMs())) return false;
    dependencies.reducers.sendReducer(
      "speed sync",
      (connection) => connection.reducers.setSpeed({ speed }),
      () => speedSyncTracker.reject(speed, monotonicNowMs()),
      () => speedSyncTracker.accept(speed, monotonicNowMs()),
    );
    return true;
  }

  /**
   * While a map change is on its way to the server, movement is not sent: a step taken on the new map would reach
   * the server before the move and read as a jump on the old one. The player walks on locally; the map controller
   * sends where they stand once the server agrees.
   */
  let movementHeldForMapChange = false;
  /** Sends a map change, movement held until the server answers. */
  async function sendMapChange(mapId: string, send: () => unknown) {
    movementHeldForMapChange = true;
    try {
      // Kills still queued go out first but are not waited for: the server takes the map just left's for a while.
      // Waiting held the trip up to fifteen seconds on a slow reply, then refused it.
      dependencies.beforeMapChange?.();
      void dependencies.drainEnemyLoot?.().catch(() => false);
      await dependencies.reducers.runWorldReducer(send);
      recordConnectionDiagnostic("portal-complete", { detail: `destination:${mapId}` });
      return true;
    } catch (error) {
      recordConnectionDiagnostic("portal-failed", { detail: `destination:${mapId}; ${error instanceof Error ? error.message : "map-change-failed"}` });
      dependencies.reducers.handleFailure("map change", error);
      return false;
    } finally {
      movementHeldForMapChange = false;
    }
  }
  function syncMovementState(
    x: number,
    y: number,
    vx: number,
    vy: number,
    inputKind: MovementInputKind = "keyboard",
    force = false,
    interestArea?: PlayerInterestArea,
    farm?: AutoFarmMovementContext,
  ) {
    const connection = dependencies.reducers.connection();
    if (dependencies.reducers.protocolBlocked() || !connection || !Number.isFinite(x) || !Number.isFinite(y)) return;
    if (movementHeldForMapChange) return;
    if (farm) {
      puppetSiteList = farm.sites;
      // Eye on or off: an eye-off farmer is still seen, as a puppet, by players with it on.
      // A moment off the farm (a boss fight, a tap, a respawn) keeps the puppet; only a pause this long ends it.
      if (farm.group) {
        const camp = farm.hold ? PUPPET_HOLD_CAMP : farm.camp ?? "", at = monotonicNowMs();
        // The first plan is sent at once; a change, of group or camp, only once it has held. Autofarm in an
        // Aggro run can swap groups every frame, and each swap is a write to everyone on the map.
        if (!farmIntent) { farmIntent = { group: farm.group, camp }; planChange = null; }
        else if (farmIntent.group === farm.group && farmIntent.camp === camp) planChange = null;
        else {
          if (planChange?.group !== farm.group || planChange.camp !== camp) planChange = { group: farm.group, camp, at };
          if (at - planChange.at >= PUPPET_HOLD_SETTLE_MS) { farmIntent = { group: farm.group, camp }; planChange = null; }
        }
        farmIntentLostAt = null;
      }
      else if (farmIntent) {
        farmIntentLostAt ??= monotonicNowMs();
        if (monotonicNowMs() - farmIntentLostAt >= PUPPET_END_GRACE_MS) { farmIntent = null; farmIntentLostAt = null; }
      }
    }
    localSimulationTick = (localSimulationTick + 1) >>> 0;
    // Kept in the public signature for the renderer boundary; presentation is
    // stable for the whole map and does not follow camera motion.
    void interestArea;
    // The tracker makes a speed settle before sending, so a held one is offered
    // each frame until it lands rather than dropped on the first refusal.
    if (deferredSpeed !== null && dependencies.multiplayerEnabled?.() !== false
      && syncSpeed(deferredSpeed)) deferredSpeed = null;
    const now = monotonicNowMs();
    const velocity = sanitizeMovementVelocity(vx, vy);
    // While our puppet plays for us, movement drops to the hidden player's checkpoints.
    if (!movementUpdateReason({ now, velocity, inputKind, lastSent: lastSentMovement, force, position: { x, y },
      multiplayerEnabled: (dependencies.multiplayerEnabled?.() ?? true) && !(farmIntent && puppetLive) })) {
      if (farm) syncAutoFarmPuppet(now, false, x, y);
      return;
    }

    // A reconnect has a gap before this connection registers its session. The
    // server answers movement sent in it with the outdated-client error, which
    // the host logs as an Error though the client rightly ignores it. Hold the
    // packet instead: nothing is marked sent, so the first frame after
    // registration sends the current position.
    if (dependencies.reducers.protocolReady?.() === false) return;
    lastSentMovement = { ...velocity, sentAt: now, x, y };
    const sequence = ++nextPositionSequence;
    if (localState) {
      localState.x = x;
      localState.y = y;
      if (velocity.vx < 0) localState.facing = Math.PI;
      else if (velocity.vx > 0) localState.facing = 0;
      localState.moving = velocity.moving;
      localState.lastInputSequence = sequence;
    }
    dependencies.reducers.sendReducer(
      "movement state",
      (current) => current.reducers.updateMovementState({
        x,
        y,
        vx: velocity.vx,
        vy: velocity.vy,
        simulationTick: localSimulationTick,
        motionEpoch: localMotionEpoch,
        sequence,
      }),
    );
    if (farm) syncAutoFarmPuppet(now, true, x, y);
  }

  return {
    tables: {
      upsertPlayer,
      removePlayer,
      upsertMotionIdentity,
      removeMotionIdentity,
      upsertPlayerMotionFrame,
      upsertPlayerMapFrame,
      upsertPlayerDeathFrame,
      upsertWorldStatus,
      upsertReleaseNotice,
      observeServerTime,
    },
    api: {
      setRemotePlayersVisible(visible: boolean, idleKeepStatic = false) {
        const nextVisible = visible || idleKeepStatic;
        const nextFrames = visible;
        if (remotePlayersVisible === nextVisible && motionFramesActive === nextFrames) return;
        remotePlayersVisible = nextVisible;
        motionFramesActive = nextFrames;
        if (nextFrames) {
          refreshMapPlayerSubscription();
          refreshMapMarkerSubscription(true);
          motionInterestNeedsSync = true;
          refreshMotionInterest();
        } else if (nextVisible) {
          // Local player is idle: stop high-frequency motion frames & interest (zero tick load),
          // while keeping standing players and autofarm puppets visible on screen.
          refreshMapPlayerSubscription();
          releaseMapMarkerSubscription();
          detailedMotionIdentities.clear();
          detailedMotionReadyNetworkIds.clear();
          desiredMotionNetworkIds = [];
          motionInterestNeedsSync = true;
          refreshMotionInterest();
          for (const shown of figures.values()) shown.figure.moving = false;
        } else {
          releaseMapPlayerSubscription();
          releaseMapMarkerSubscription();
          players.clear();
          presentations.clear();
          motionIdentities.clear();
          activeMotionIdentities.clear();
          detailedMotionIdentities.clear();
          detailedMotionReadyNetworkIds.clear();
          remotePlayerDeaths.clear();
          corpses.clear();
          mapPlayerMarkers.clear();
          puppets.clear(); figures.clear();
          playerMaps.clear();
          latestMapSamples = [];
          desiredMotionNetworkIds = [];
          motionInterestNeedsSync = true;
          refreshMotionInterest();
        }
        dependencies.changes.notify();
      },
      releaseWindow: () => releaseWindow,
      localState: () => localState,
      syncSpeed,
      syncMovementState,
      correctMovementPosition(x: number, y: number, stop = false) {
        if (stop) advanceLocalMotionEpoch();
        const velocity = stop || !lastSentMovement ? { vx: 0, vy: 0 } : lastSentMovement;
        syncMovementState(x, y, velocity.vx, velocity.vy, "keyboard", true);
      },
      async changeMap(mapId: string, x: number, y: number) {
        recordConnectionDiagnostic("portal-start", { detail: `destination:${mapId}` });
        const connection = dependencies.reducers.connection();
        if (
          dependencies.reducers.protocolBlocked() ||
          dependencies.reducers.worldEntryBlocked() ||
          !connection ||
          !Number.isFinite(x) ||
          !Number.isFinite(y) ||
          !isProceduralMap(mapId) && !isSoulMap(mapId) && !isGuildHallMap(mapId) && !isGuildCrossingMap(mapId) && !["home_exterior", "town", TUTORIAL_FOREST_MAP_ID, BEGINNER_DESERT_MAP_ID, INTERMEDIATE_SNOWLANDS_MAP_ID, ADVANCED_LAVA_WASTES_MAP_ID, INFERNAL_DEPTHS_MAP_ID, WATER_REACH_MAP_ID, SAMURAI_GARDEN_MAP_ID, CLOUDSPIRE_MAP_ID, MOONFEN_MAP_ID, CRYSTAL_HOLLOWS_MAP_ID, CLOCKWORK_RUINS_MAP_ID, DUSKFALL_ORCHARD_MAP_ID, NEON_BASTION_MAP_ID, VERDANT_CATACOMBS_MAP_ID, ION_CITADEL_MAP_ID, EMBER_FOUNDRY_MAP_ID, CRIMSON_KEEP_MAP_ID, SUNKEN_REEF_MAP_ID, STORM_PEAK_MAP_ID, STARFALL_SANCTUM_MAP_ID].includes(mapId)
        ) return false;
        return sendMapChange(mapId, () => connection.reducers.changeMap({ mapId, x, y }));
      },
      /** The Map Guide's Travel: straight to an open map from any map, as through the Town's travel portal. */
      async travelToMap(mapId: string) {
        const connection = dependencies.reducers.connection();
        if (dependencies.reducers.protocolBlocked() || dependencies.reducers.worldEntryBlocked() || !connection) return false;
        return sendMapChange(mapId, () => connection.reducers.travelToMap({ mapId }));
      },
      /** The Town button in the Copper Hills or Timberwood: back to the Town's square. */
      async teleportToTownSquare() {
        const connection = dependencies.reducers.connection();
        if (dependencies.reducers.protocolBlocked() || dependencies.reducers.worldEntryBlocked() || !connection) return false;
        return sendMapChange("town", () => connection.reducers.teleportToTownSquare({}));
      },
      /** Research Ready's tap: the Town teleport, landing inside the Research building. */
      async teleportToResearch(x: number, y: number) {
        const connection = dependencies.reducers.connection();
        if (dependencies.reducers.protocolBlocked() || dependencies.reducers.worldEntryBlocked() || !connection || !Number.isFinite(x) || !Number.isFinite(y)) return false;
        return sendMapChange("town", () => connection.reducers.teleportToResearch({ x, y }));
      },
      remotePlayers() {
        const result = remotePlayerRenderBuffer;
        result.length = 0;
        if (!remotePlayersVisible || currentMapId === "home_exterior") return result;
        const now = monotonicNowMs(), serverNow = estimatedServerNowMs(now);
        const consensusServerAtMs = serverNow - REGULAR_ENEMY_CONSENSUS_DELAY_MS;
        const targets = new Map<string, FigureTarget>();
        // The nearest few, streamed live.
        for (const player of players.values()) {
          if (player.id === dependencies.localIdentity() || !detailedMotionIdentities.has(player.id) || puppets.has(player.id)) continue;
          const renderAt = adaptiveRemoteRenderAt(player.interpolationClock, now);
          const motion = constrainRemoteMotionToLatestStop(applyRemoteMotionCorrection(
            remoteMotionAt(player.samples, renderAt),
            player.motionCorrection,
            now,
            player.speed,
          ), player.samples);
          player.x = motion.x;
          player.y = motion.y;
          player.facing = motion.facing;
          player.moving = motion.moving;
          const simulationMotion = remoteMotionAtServerTime(player.samples, consensusServerAtMs);
          player.simulationX = simulationMotion.x;
          player.simulationY = simulationMotion.y;
          player.throwClock = undefined;
          targets.set(player.id, { pose: motion, simulationX: simulationMotion.x, simulationY: simulationMotion.y });
        }
        // Autofarmers, played locally.
        for (const [identity, puppet] of puppets) {
          const presentation = presentations.get(identity);
          if (presentation) targets.set(identity, puppetTarget(identity, puppet, presentation, serverNow));
        }
        // Everyone else on the map, standing or walking, from the once-a-second map frame (or kept in place while idle).
        for (const sample of latestMapSamples) {
          const identity = motionIdentities.get(sample.networkId);
          if (!identity || identity === dependencies.localIdentity() || targets.has(identity) || !presentations.has(identity)) continue;
          const shown = figures.get(identity)?.figure;
          const x = motionFramesActive ? sample.x : (shown?.x ?? sample.x);
          const y = motionFramesActive ? sample.y : (shown?.y ?? sample.y);
          const facing = shown?.facing ?? 0;
          targets.set(identity, { pose: { x, y, facing, moving: false }, simulationX: x, simulationY: y });
        }
        if (!motionFramesActive) {
          // Keep players who were already visible on screen standing where they are while motion frames are paused.
          for (const [identity, shown] of figures) {
            if (identity === dependencies.localIdentity() || targets.has(identity) || !presentations.has(identity)) continue;
            targets.set(identity, {
              pose: { x: shown.figure.x, y: shown.figure.y, facing: shown.figure.facing, moving: false },
              simulationX: shown.figure.x,
              simulationY: shown.figure.y,
            });
          }
        }
        drawFigures(targets, now, serverNow, result);
        return result;
      },
      remotePlayerCount() {
        return !remotePlayersVisible || currentMapId === "home_exterior" ? 0 : drawnFigureCount;
      },
      serverNowMs: () => estimatedServerNowMs(),
      regularEnemyLocalPosition: () => regularEnemyLocalPosition(),
      remotePlayerCorpses: () => remotePlayersVisible ? corpses.players(currentMapId, monotonicNowMs()) : [],
      remotePlayerDeath(identity: string) {
        const corpse = corpses.death(identity, currentMapId, monotonicNowMs());
        if (corpse) return corpse;
        const death = remotePlayerDeaths.get(identity);
        if (!death) return null;
        if (death.mapId !== currentMapId || monotonicNowMs() - death.startedAtMs > REMOTE_PLAYER_DEATH_TTL_MS) {
          remotePlayerDeaths.delete(identity);
          return null;
        }
        return { ...death };
      },
      // A puppet's dot follows the puppet: the farmer's own updates come only every 30 seconds.
      mapPlayerMarkers: () => !remotePlayersVisible || currentMapId === "home_exterior" ? [] : [...mapPlayerMarkers.values()]
        .map(marker => { const drawn = figures.get(marker.id)?.figure; return drawn ? { ...marker, x: drawn.x, y: drawn.y } : marker; }),
      onlinePlayerCount: () => onlinePlayerCount,
      hasRemotePlayerInArea(minX: number, minY: number, maxX: number, maxY: number) {
        if (!remotePlayersVisible) return false;
        for (const player of players.values()) {
          if (player.id === dependencies.localIdentity() || !detailedMotionIdentities.has(player.id) || puppets.has(player.id)) continue;
          const latest = player.samples[player.samples.length - 1];
          const x = latest?.x ?? player.x;
          const y = latest?.y ?? player.y;
          if (x >= minX && x <= maxX && y >= minY && y <= maxY) return true;
        }
        for (const { figure } of figures.values()) {
          if (figure.x >= minX && figure.x <= maxX && figure.y >= minY && figure.y <= maxY) return true;
        }
        return false;
      },
    },
    localState: () => localState,
    currentMapId: () => currentMapId,
    mapFor: (identity: string) => playerMaps.get(identity),
    hasActiveMotion: (identity: string) => activeMotionIdentities.has(identity),
    renameRemotePlayer(identity: string, displayName: string) {
      const player = players.get(identity);
      if (player) player.name = displayName;
    },
    reserveStoppedMotion() {
      localSimulationTick = (localSimulationTick + 1) >>> 0;
      return {
        sequence: ++nextPositionSequence,
        simulationTick: localSimulationTick,
        motionEpoch: localMotionEpoch,
      };
    },
    commitStoppedPosition(position: { x: number; y: number }, sequence: number) {
      lastSentMovement = { vx: 0, vy: 0, moving: false, sentAt: monotonicNowMs() };
      if (localState) {
        localState.x = position.x;
        localState.y = position.y;
        localState.moving = false;
        localState.lastInputSequence = sequence;
      }
    },
    isSubscriptionTransitioning: () => mapPlayerSubscriptionTransitioning,
    activeSubscriptionCount: () => Number(Boolean(mapPlayerSubscription)) + Number(Boolean(mapMarkerSubscription)),
    activateSubscriptions() {
      refreshMapPlayerSubscription(true);
      refreshMapMarkerSubscription(true);
      refreshMotionInterest();
    },
    beginSession(identityChanged: boolean) {
      serverClockAnchor = null;
      // The server drops a puppet with its connection; the next frame sends ours again.
      sentFarmIntentKey = "";
      puppetLive = false;
      lastSentMovement = null;
      nextPositionSequence = 0;
      localSimulationTick = 0;
      submittedMotionNetworkIds = [];
      motionInterestNeedsSync = true;
      motionInterestInFlight = false;
      advanceLocalMotionEpoch();
      speedSyncTracker.reset();
      if (identityChanged) { localState = null; corpses.clear(); }
    },
    markDisconnected() {
      serverClockAnchor = null;
      sentFarmIntentKey = "";
      puppetLive = false;
      lastSentMovement = null;
      nextPositionSequence = 0;
      localSimulationTick = 0;
      submittedMotionNetworkIds = [];
      motionInterestNeedsSync = true;
      motionInterestInFlight = false;
      speedSyncTracker.reset();
    },
    clearSession(preserveOnlineCount = false) {
      serverClockAnchor = null;
      releaseMapPlayerSubscription();
      releaseMapMarkerSubscription();
      players.clear();
      presentations.clear();
      remotePlayerDeaths.clear();
      if (!preserveOnlineCount) corpses.clear();
      mapPlayerMarkers.clear();
      motionIdentities.clear();
      activeMotionIdentities.clear();
      puppets.clear(); figures.clear();
      resetMotionInterest();
      localMotionNetworkId = null;
      if (!preserveOnlineCount) onlinePlayerCount = 0;
      playerMaps.clear();
    },
  };
}

export type PresenceService = ReturnType<typeof createPresenceService>;
