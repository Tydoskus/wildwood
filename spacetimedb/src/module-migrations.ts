// One-time data migrations: the version-gated steps runPendingModuleMigrations
// walks once per module version and the legacy balance rebases they call.
// The moduleMigrationState table, the schema
// registration and the connect/runMaintenance reducers that invoke these stay
// in index.ts; this module only owns the bodies. Helpers that still live in
// index.ts arrive through createModuleMigrations' deps. The version constant and the order of steps are history:
// append new steps, never reorder or renumber the old ones.
import { Identity, ScheduleAt, Timestamp } from "spacetimedb";
import { SenderError } from "spacetimedb/server";
import { deleteSnapshotRow, insertSnapshotRow, updateSnapshotRow } from "./snapshot-row-writes";
import { RESEARCH_DEFINITIONS, createEmptyResearchRanks, shouldBackfillLegacyRegeneration } from "../../shared/research";
import { STARTER_BOW, STARTER_STONE, WOODEN_ARMOR } from "../../shared/items";
import { normalizeSlotTier, upgradeSlotForItem } from "../../shared/slot-upgrades";
import {
  BOSS_REWARD_CLAIM_BITS,
  MAP_IDS,
  MAX_MOVEMENT_SPEED_OVERRIDE,
  movementSpeedsMatch,
  PLAYER_SPAWN,
  playerBaseMovementSpeed,
  TUTORIAL_FOREST_MAP_ID,
} from "../../shared/rules";
import { MAGMALISK_ID, TEMPEST_KIRIN_ID, MIREMAW_ID, DREADREAPER_ID, VOLTWARDEN_ID, GRAVEBLOOM_ID } from "./boss-combat";
import { NAME_CHANGE_COOLDOWN_MS } from "../../shared/name-change";
import { publishFishingFilterApologyMail, publishGearOverhaulMail, publishRebalanceMail, publishSlotUpgradeMail } from "./mailbox";
import { migrateGuildTags } from "./player-name-tags";
import { compressLegacyMapPower } from "../../shared/map-power-rescale";
import { rescaleEndgameProgress, rescaleRankingConflict, rescaleRankingStats } from "../../shared/endgame-power-rescale";
import { rebaseProgressByEffort } from "../../shared/progression-rebase";
import { QUEST_BOARD_SEEN_BIT, unlockedPortalCutsceneMask } from "../../shared/portal-cutscenes";
import { HOME_EXTERIOR_MAP_ID } from "../../shared/home";
import { isTownMap, TOWN_ARRIVAL, TOWN_MAP_ID } from "../../shared/town";
import { generateMap, isProceduralMap, proceduralMapId, proceduralMapNumber } from "../../shared/procedural-maps";
import { GEM_KILL_CREDIT_PER_GEM } from "../../shared/gem-drops";
import { syncPlayerJoinDate } from "./player-join-date";
import { enrollInPrestigeChallenge } from "./prestige-challenge";
import { readPlayerProgress, iterPlayerProgress, moveCombatColumnsOntoProgress } from "./wide-stats";
import { markQuestHoldersSeenBoard, moveSoloQuestsToGuild } from "./daily-quests";
import { rebuildParkedAggroRun } from "./aggro-challenge";
import { backfillMiningLevels } from "./mining";
import { backfillMasteryLevels } from "./weapon-mastery";
import { convertToStatRatings, trimStoredSoulCritDamage } from "./stat-rating-migration";
import { installBalanceCurve, repinMapBalances } from "./map-balance";
import { activateCardsFromGear } from "./active-cards";
import { payOutAllOldGear } from "./old-gear-payout";
import { giveEveryoneStarterWeapons } from "./starter-chest";
import { touchAllCombatProfiles } from "./combat-profile";
import { resetRunAttackSpeedAndCrit } from "./gear-rebalance-migration";
import { clearAllIgnoredDrops } from "./ignored-drops";
import { HP_REWARD_RAMP } from "../../shared/curve-steps";
import { moveTownRooms } from "./town-rooms-migration";

export const MODULE_MIGRATION_VERSION = 71;

/**
 * Migration 50: the ranking snapshot moves to leaderboard_entry_v2,
 * whose stat columns are f64, so the board is full the moment the module
 * lands rather than at the next refresh; and the retired duel wire grants are
 * cleared (duel-wire-access.ts). Both old tables are left empty.
 */
export function moveToWideTables(ctx: any) {
  for (const row of [...ctx.db.leaderboardEntryLegacy?.iter() ?? []] as any[]) {
    if (!ctx.db.leaderboardEntry.identity.find(row.identity)) ctx.db.leaderboardEntry.insert({ ...row });
    ctx.db.leaderboardEntryLegacy.identity.delete(row.identity);
  }
  for (const row of [...ctx.db.duelWireAccess?.iter() ?? []] as any[]) ctx.db.duelWireAccess.key.delete(row.key);
}

/** Migration 47's one player, matched on the whole display name, ignoring case. */
export const REFLECT_CHALLENGE_ENROLLEE = "phoe";

/** Enrols the one player with this name; logs and does nothing on no match or several. */
export function enrollPlayerByName(ctx: any, name: string) {
  const matches = [...ctx.db.playerProfile.iter() as Iterable<any>].filter(profile => String(profile.displayName).trim().toLowerCase() === name);
  if (matches.length !== 1) { console.warn(`Reflect challenge enrolment: ${matches.length} players named "${name}", none enrolled.`); return null; }
  const outcome = enrollInPrestigeChallenge(ctx, matches[0].identity);
  console.log(`Reflect challenge enrolment of "${name}": ${outcome}.`);
  return outcome;
}

export type ModuleMigrationDeps = {
  MAP_ARRIVALS: Record<string, { x: number; y: number }>;
  MAINTENANCE_INTERVAL_MICROS: bigint;
  UPGRADE_BENCH_SLOT_ONE: number;
  inventoryForProgress: (progress: any) => string[];
  equippedRightHandForProgress: (progress: any, inventory?: string[]) => string;
  equippedLeftHandForProgress: (progress: any, inventory?: string[]) => string;
  equippedFeetForProgress: (progress: any, inventory?: string[]) => string;
  equipmentPresentationForProgress: (ctx: any, progress: any, inventory?: string[]) => any;
  forestItemCountForProgress: (progress: any, itemId: string, field: "bowCount" | "woodenArmorCount") => number;
  cancelActiveItemUpgrade: (ctx: any, active: any, slot: number) => void;
  itemUpgradeLevelFor: (ctx: any, identity: any, itemId: unknown) => number;
  effectiveMovementSpeedForProgress: (ctx: any, progress: any, research?: any) => number;
  powerFieldsForProgress: (ctx: any, progress: any) => { power: number; powerLevel: number };
  effectivePowerForProgress: (ctx: any, progress: any) => number;
  effectivePowerStatsForProgress: (ctx: any, progress: any) => any;
  playerWithMotion: (ctx: any, activePlayer: any) => any;
  syncPlayerMotionIdentity: (ctx: any, activePlayer: any) => void;
  persistWorldLocation: (ctx: any, activePlayer: any) => void;
  transitionPlayerMap: (ctx: any, current: any, mapId: string, arrival: { x: number; y: number }, facing?: number) => any;
  refreshLeaderboard: (ctx: any) => void;
  markPlayerBalanceCurrent: (ctx: any, identity?: any) => void;
  playerBalanceProgress: (progress: any, version: number, includeMapRebase?: boolean) => any;
  samePlayerProgressValues: (left: any, right: any) => boolean;
  resultIncludesContributor: (latest: any, identity: any) => boolean;
  contributedToLatestPrismshell: (ctx: any, identity: any) => boolean;
  sameIdentity: (a: any, b: any) => boolean;
  ensureWorldStatus: (ctx: any) => void;
  ensureMaintenanceSweepSchedule: (ctx: any) => void;
};

export function createModuleMigrations(deps: ModuleMigrationDeps) {
  const {
    MAP_ARRIVALS, MAINTENANCE_INTERVAL_MICROS, UPGRADE_BENCH_SLOT_ONE, inventoryForProgress,
    equippedRightHandForProgress, equippedLeftHandForProgress,     equipmentPresentationForProgress, forestItemCountForProgress, cancelActiveItemUpgrade,
    itemUpgradeLevelFor, effectiveMovementSpeedForProgress, powerFieldsForProgress,
    effectivePowerForProgress, effectivePowerStatsForProgress, playerWithMotion,
    syncPlayerMotionIdentity, persistWorldLocation, transitionPlayerMap, refreshLeaderboard,
    markPlayerBalanceCurrent, playerBalanceProgress, samePlayerProgressValues,
    resultIncludesContributor, contributedToLatestPrismshell, sameIdentity, ensureWorldStatus, ensureMaintenanceSweepSchedule,
  } = deps;

  function runPendingModuleMigrations(ctx: any) {
    const state = ctx.db.moduleMigrationState.id.find(0);
    const currentVersion = state?.version ?? 0;
    if (currentVersion >= MODULE_MIGRATION_VERSION) return;
    // A migration can rewrite anyone's research or gear: every kept combat profile is built again.
    touchAllCombatProfiles(ctx);
    if (currentVersion < 1) {
      for (const research of ctx.db.playerResearch.iter() as Iterable<any>) {
        if (research.frontierMastery !== 0) updateSnapshotRow(ctx, "playerResearch", { ...research, frontierMastery: 0 });
      }
    }
    if (currentVersion < 2) {
      for (const demand of [...ctx.db.playerMovementDemand?.iter() ?? []] as any[]) {
        ctx.db.playerMovementDemand.identity.delete(demand.identity);
      }
    }
    if (currentVersion < 3) rebuildPlayerMotionMapState(ctx);
    if (currentVersion < 4) {
      for (const research of ctx.db.playerResearch.iter() as Iterable<any>) {
        if (shouldBackfillLegacyRegeneration(research)) {
          updateSnapshotRow(ctx, "playerResearch", {
            ...research,
            regeneration: RESEARCH_DEFINITIONS.regeneration.ranksPerBand,
          });
        }
      }
    }
    if (currentVersion < 5) {
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        const inventoryJson = JSON.stringify(inventoryForProgress(progress));
        const equippedRightHand = equippedRightHandForProgress(progress);
        const equippedLeftHand = equippedRightHand ? "" : equippedLeftHandForProgress(progress);
        if (progress.inventoryJson !== inventoryJson ||
          progress.equippedRightHand !== equippedRightHand ||
          progress.equippedLeftHand !== equippedLeftHand) {
          updateSnapshotRow(ctx, "playerProgress", {
            ...progress,
            inventoryJson,
            equippedRightHand,
            equippedLeftHand,
          });
        }
      }
    }
    if (currentVersion < 6) {
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        const restoredProgress = {
          ...progress,
          equippedRightHand: progress.equippedRightHand === STARTER_BOW ? STARTER_STONE : progress.equippedRightHand,
          equippedLeftHand: progress.equippedLeftHand === STARTER_BOW ? STARTER_STONE : progress.equippedLeftHand,
        };
        const inventoryJson = JSON.stringify(inventoryForProgress(restoredProgress));
        const normalizedProgress = { ...restoredProgress, inventoryJson };
        const equippedRightHand = equippedRightHandForProgress(normalizedProgress);
        const equippedLeftHand = equippedRightHand ? "" : equippedLeftHandForProgress(normalizedProgress);
        updateSnapshotRow(ctx, "playerProgress", {
          ...progress,
          inventoryJson,
          equippedRightHand,
          equippedLeftHand,
        });
      }
    }
    if (currentVersion < 7) {
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        const normalizedProgress = {
          ...progress,
          bowCount: forestItemCountForProgress(progress, STARTER_BOW, "bowCount"),
          woodenArmorCount: forestItemCountForProgress(progress, WOODEN_ARMOR, "woodenArmorCount"),
        };
        updateSnapshotRow(ctx, "playerProgress", {
          ...normalizedProgress,
          inventoryJson: JSON.stringify(inventoryForProgress(normalizedProgress)),
        });
      }
    }
    if (currentVersion < 8) {
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        const normalizedProgress = {
          ...progress,
          bowCount: Math.min(1, forestItemCountForProgress(progress, STARTER_BOW, "bowCount")),
          woodenArmorCount: Math.min(1, forestItemCountForProgress(progress, WOODEN_ARMOR, "woodenArmorCount")),
        };
        updateSnapshotRow(ctx, "playerProgress", {
          ...normalizedProgress,
          inventoryJson: JSON.stringify([...new Set(inventoryForProgress(normalizedProgress))]),
        });
      }
    }
    if (currentVersion < 9) {
      // Cancellation forfeits the unfinished timer, so return any item left
      // in a paused upgrade.
      for (const active of [...ctx.db.activeItemUpgrade.iter()] as any[]) {
        if (active.paused) cancelActiveItemUpgrade(ctx, active, UPGRADE_BENCH_SLOT_ONE);
      }
    }
    if (currentVersion < 10) {
      // Preserve obvious developer-authored custom speeds while normalizing
      // historical base values that predate the current 180/+25 equipment rule.
      const legacyDerivedSpeeds = [175, 180, 200, 205];
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        // Equipment grants no speed: every account starts from the base.
        const equipmentSpeed = playerBaseMovementSpeed(false);
        const storedSpeed = Number(progress.speed);
        const existingOverride = Number(progress.speedOverride ?? 0);
        const isLegacyDerivedSpeed = legacyDerivedSpeeds.some((speed) => movementSpeedsMatch(storedSpeed, speed));
        const speedOverride = existingOverride > 0
          ? Math.min(MAX_MOVEMENT_SPEED_OVERRIDE, existingOverride)
          : Number.isFinite(storedSpeed) && storedSpeed > 0 && !isLegacyDerivedSpeed
            ? Math.min(MAX_MOVEMENT_SPEED_OVERRIDE, storedSpeed)
            : 0;
        const nextProgress = { ...progress, speed: equipmentSpeed, speedOverride };
        updateSnapshotRow(ctx, "playerProgress", nextProgress);
        const active = ctx.db.player.identity.find(progress.identity);
        if (active) {
          updateSnapshotRow(ctx, "player", {
            ...active,
            speed: effectiveMovementSpeedForProgress(ctx, nextProgress),
          });
        }
      }
    }
    if (currentVersion < 11) {
      // Public player labels show the same power as profiles and rankings:
      // research, equipment and item upgrades applied.
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        const active = ctx.db.player.identity.find(progress.identity);
        if (active) updateSnapshotRow(ctx, "player", { ...active, ...powerFieldsForProgress(ctx, progress) });
      }
    }
    if (currentVersion < 12) {
      // Blocked damage belongs to the defender whose armor prevented it. Older
      // duel simulation stored that amount on the attacker, so repair completed
      // replays and any duel that was active during this deployment.
      for (const replay of [...ctx.db.duelReplay.iter()] as any[]) {
        ctx.db.duelReplay.id.update({
          ...replay,
          challengerBlocked: replay.opponentBlocked,
          opponentBlocked: replay.challengerBlocked,
        });
      }
      for (const activeDuel of [...ctx.db.duel.iter()] as any[]) {
        updateSnapshotRow(ctx, "duel", {
          ...activeDuel,
          challengerBlocked: activeDuel.opponentBlocked,
          opponentBlocked: activeDuel.challengerBlocked,
        });
      }
    }
    if (currentVersion < 13) {
      // Preserve the unlock for players who contributed to the latest completed
      // Magmalisk encounter before Infernal Depths existed.
      const result = ctx.db.magmaliskResult?.id.find(MAGMALISK_ID);
      if (result) {
        try {
          const contributors = JSON.parse(result.contributorsJson);
          if (Array.isArray(contributors)) {
            for (const contributor of contributors) {
              if (typeof contributor?.identity !== "string") continue;
              const identity = new Identity(contributor.identity);
              const progress = readPlayerProgress(ctx, identity);
              if (progress && !progress.infernalUnlocked) {
                updateSnapshotRow(ctx, "playerProgress", { ...progress, infernalUnlocked: true });
              }
            }
          }
        } catch {}
      }
    }
    if (currentVersion < 14) {
      // Backfill the stable map-wide presentation cache from active player rows.
      // The identity table keeps its zone columns for schema compatibility;
      // zone-only movement does not update its rows.
      for (const active of ctx.db.player.iter() as Iterable<any>) {
        syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, active));
      }
    }
    if (currentVersion < 15) {
      // Version 3 is deliberately narrow: only legacy saves beyond the measured
      // endgame envelope are soft-compressed. The logarithmic transform keeps
      // their ordering and veteran advantage while returning them to the curve.
      let changedProgress = false;
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        const currentBalance = ctx.db.playerBalanceVersion.identity.find(progress.identity);
        const migrated = playerBalanceProgress(progress, currentBalance?.version ?? 0, false);
        if (!samePlayerProgressValues(progress, migrated)) {
          updateSnapshotRow(ctx, "playerProgress", migrated);
          changedProgress = true;
          const active = ctx.db.player.identity.find(progress.identity);
          if (active) {
            const nextActive = { ...active, ...powerFieldsForProgress(ctx, migrated) };
            updateSnapshotRow(ctx, "player", nextActive);
            syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, nextActive));
          }
        }
        markPlayerBalanceCurrent(ctx, progress.identity);
      }
      if (changedProgress) refreshLeaderboard(ctx);
    }
    if (currentVersion < 16) {
      // Version 4 corrects the late-game damage/health divergence without
      // changing an account's raw damage-plus-health power budget. Accounts
      // already at or below the authored ratio remain byte-for-byte unchanged.
      let changedProgress = false;
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        const currentBalance = ctx.db.playerBalanceVersion.identity.find(progress.identity);
        const migrated = playerBalanceProgress(progress, currentBalance?.version ?? 0, false);
        if (!samePlayerProgressValues(progress, migrated)) {
          updateSnapshotRow(ctx, "playerProgress", migrated);
          changedProgress = true;
          const active = ctx.db.player.identity.find(progress.identity);
          if (active) {
            const nextActive = { ...active, ...powerFieldsForProgress(ctx, migrated) };
            updateSnapshotRow(ctx, "player", nextActive);
            syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, nextActive));
          }
        }
        markPlayerBalanceCurrent(ctx, progress.identity);
      }
      if (changedProgress) refreshLeaderboard(ctx);
    }
    // 17 gave the one-time balance apology gift; it ran live and the number stays spent.
    if (currentVersion < 18) {
      // Balance version 5 repairs only the five accounts separated from the
      // campaign by the measured legacy power gap. The shared transform also
      // migrates old pending browser saves, preventing them from restoring the
      // pre-compression values on reconnect.
      let changedProgress = false;
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        const currentBalance = ctx.db.playerBalanceVersion.identity.find(progress.identity);
        const migrated = playerBalanceProgress(progress, currentBalance?.version ?? 0, false);
        if (!samePlayerProgressValues(progress, migrated)) {
          updateSnapshotRow(ctx, "playerProgress", migrated);
          changedProgress = true;
          const active = ctx.db.player.identity.find(progress.identity);
          if (active) {
            const nextActive = { ...active, ...powerFieldsForProgress(ctx, migrated) };
            updateSnapshotRow(ctx, "player", nextActive);
            syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, nextActive));
          }
        }
        markPlayerBalanceCurrent(ctx, progress.identity);
      }
      if (changedProgress) refreshLeaderboard(ctx);
    }
    if (currentVersion < 19) {
      // Balance version 6 corrects the short-lived v5 cohort from its cached
      // pre-equipment anchor to the intended current-equipment map targets.
      let changedProgress = false;
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        const currentBalance = ctx.db.playerBalanceVersion.identity.find(progress.identity);
        const migrated = playerBalanceProgress(progress, currentBalance?.version ?? 0, false);
        if (!samePlayerProgressValues(progress, migrated)) {
          updateSnapshotRow(ctx, "playerProgress", migrated);
          changedProgress = true;
          const active = ctx.db.player.identity.find(progress.identity);
          if (active) {
            const nextActive = { ...active, ...powerFieldsForProgress(ctx, migrated) };
            updateSnapshotRow(ctx, "player", nextActive);
            syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, nextActive));
          }
        }
        markPlayerBalanceCurrent(ctx, progress.identity);
      }
      if (changedProgress) refreshLeaderboard(ctx);
    }
    if (currentVersion < 20) {
      // Players who cleared Tempest Kirin before Moonfen shipped keep the unlock
      // they already earned when the new destination becomes available.
      const result = ctx.db.tempestKirinResult?.id.find(TEMPEST_KIRIN_ID);
      if (result) {
        try {
          const contributors = JSON.parse(result.contributorsJson);
          if (Array.isArray(contributors)) {
            for (const contributor of contributors) {
              if (typeof contributor?.identity !== "string") continue;
              const identity = new Identity(contributor.identity);
              const progress = readPlayerProgress(ctx, identity);
              if (progress && !progress.moonfenUnlocked) {
                updateSnapshotRow(ctx, "playerProgress", { ...progress, moonfenUnlocked: true });
              }
            }
          }
        } catch {}
      }
    }
    if (currentVersion < 21) {
      // Preserve the latest recorded Miremaw clear, without inferring a victory
      // from stats or merely being present in Moonfen.
      const result = ctx.db.miremawResult?.id.find(MIREMAW_ID);
      if (result) {
        for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
          if (!progress.crystalHollowsUnlocked && resultIncludesContributor(result, progress.identity)) {
            updateSnapshotRow(ctx, "playerProgress", { ...progress, crystalHollowsUnlocked: true });
          }
        }
      }
    }
    if (currentVersion < 22) {
      // Existing map access proves the corresponding first-clear reward was
      // already earned. Seed the append-only ledger before repeat encounters;
      // Prismshell has no downstream unlock, so only its latest recorded
      // contributor list is safe evidence for that bit. The ledger is metadata
      // only: every clear pays the full authored reward.
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        let bossRewardClaims = Number(progress.bossRewardClaims ?? 0) >>> 0;
        if (progress.desertUnlocked) bossRewardClaims |= BOSS_REWARD_CLAIM_BITS.dragon;
        if (progress.snowlandsUnlocked) bossRewardClaims |= BOSS_REWARD_CLAIM_BITS.spider;
        if (progress.lavaUnlocked) bossRewardClaims |= BOSS_REWARD_CLAIM_BITS.frostclaw;
        if (progress.infernalUnlocked) bossRewardClaims |= BOSS_REWARD_CLAIM_BITS.magmalisk;
        if (progress.waterUnlocked) bossRewardClaims |= BOSS_REWARD_CLAIM_BITS.gloomroot;
        if (progress.samuraiUnlocked) bossRewardClaims |= BOSS_REWARD_CLAIM_BITS.tidewyrm;
        if (progress.cloudspireUnlocked) bossRewardClaims |= BOSS_REWARD_CLAIM_BITS.koiShogun;
        if (progress.moonfenUnlocked) bossRewardClaims |= BOSS_REWARD_CLAIM_BITS.tempestKirin;
        if (progress.crystalHollowsUnlocked) bossRewardClaims |= BOSS_REWARD_CLAIM_BITS.miremaw;
        if (contributedToLatestPrismshell(ctx, progress.identity)) bossRewardClaims |= BOSS_REWARD_CLAIM_BITS.prismshell;
        if (bossRewardClaims !== Number(progress.bossRewardClaims ?? 0)) {
          updateSnapshotRow(ctx, "playerProgress", { ...progress, bossRewardClaims });
        }
      }
    }
    if (currentVersion < 23) {
      // Bosses are personal, so this step seeds no shared-boss rows.
      ensureWorldStatus(ctx);
      ensureMaintenanceSweepSchedule(ctx);
    }
    if (currentVersion < 24) rebaseLegacyPlayersToMaps(ctx);
    if (currentVersion < 25) {
      // The existing claim ledger preserves every prior Prismshell victory.
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        if ((progress.bossRewardClaims & BOSS_REWARD_CLAIM_BITS.prismshell) !== 0 || contributedToLatestPrismshell(ctx, progress.identity)) {
          updateSnapshotRow(ctx, "playerProgress", { ...progress, clockworkRuinsUnlocked: true });
        }
      }
    }
    if (currentVersion < 26) rebasePlayersToEndgame(ctx);
    if (currentVersion < 27) migrateGuildTags(ctx);
    if (currentVersion < 28) {
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        if (!progress.neonBastionUnlocked && ((progress.bossRewardClaims & BOSS_REWARD_CLAIM_BITS.dreadreaper) || contributedToLatestDreadreaper(ctx, progress.identity))) {
          updateSnapshotRow(ctx, "playerProgress", { ...progress, neonBastionUnlocked: true });
        }
      }
    }
    if (currentVersion < 29) {
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        if (!progress.verdantCatacombsUnlocked && ((progress.bossRewardClaims & BOSS_REWARD_CLAIM_BITS.voltwarden) || contributedToLatestVoltwarden(ctx, progress.identity))) {
          updateSnapshotRow(ctx, "playerProgress", { ...progress, verdantCatacombsUnlocked: true });
        }
      }
    }
    if (currentVersion < 30) {
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        if (!progress.ionCitadelUnlocked && ((progress.bossRewardClaims & BOSS_REWARD_CLAIM_BITS.gravebloom) || contributedToLatestGravebloom(ctx, progress.identity))) {
          updateSnapshotRow(ctx, "playerProgress", { ...progress, ionCitadelUnlocked: true });
        }
      }
    }
    if (currentVersion < 31 && !ctx.db.startupTelemetryCleanupSchedule.scheduledId.find(0n)) {
      ctx.db.startupTelemetryCleanupSchedule.insert({ scheduledId: 0n,
        scheduledAt: ScheduleAt.interval(15n * MAINTENANCE_INTERVAL_MICROS) });
    }
    if (currentVersion < 32) {
      // Reset only the wait, retaining whether the free name change was used.
      const resetAt = new Timestamp(ctx.timestamp.microsSinceUnixEpoch - BigInt(NAME_CHANGE_COOLDOWN_MS) * 1000n);
      for (const row of ctx.db.playerNameCooldown.iter()) {
        ctx.db.playerNameCooldown.identity.update({ ...row, changedAt: resetAt });
      }
      for (const progress of iterPlayerProgress(ctx) as Iterable<any>) {
        const next = rebaseEndlessPlayer(ctx, progress);
        markPlayerBalanceCurrent(ctx, progress.identity);
        const active = ctx.db.player.identity.find(progress.identity);
        if (active) {
          const updated = { ...active, ...powerFieldsForProgress(ctx, next), ...equipmentPresentationForProgress(ctx, next), speed: effectiveMovementSpeedForProgress(ctx, next) };
          updateSnapshotRow(ctx, "player", updated);
          syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, updated));
        }
      }
      refreshLeaderboard(ctx);
    }
    if (currentVersion < 33) publishRebalanceMail(ctx);
    // 34 seated map-shard members in a route table. Sharding is gone; the number stays spent.
    // 35: restore research a prestige cleared, from the rebase archive's last
    // complete row, without reducing any progress earned since.
    if (currentVersion < 35) restorePrestigeResearch(ctx);
    if (currentVersion < 38) convertItemUpgradesToSlotTiers(ctx);
    // 39: a make-good for the slot upgrades a prestige wiped, and for the
    // ones a sweep threw away while they were still running.
    if (currentVersion < 39) publishSlotUpgradeMail(ctx);
    // 40 granted one account's early gem heart; it ran live and the number stays spent.
    // Scale the previous 2,000-credit ledger exactly into the new 6,000-credit
    // unit before any defeat is credited at the Auto Farm rate.
    if (currentVersion < 41) {
      for (const progress of ctx.db.gemKillProgress.iter() as Iterable<any>) {
        ctx.db.gemKillProgress.identity.update({ ...progress, credit: progress.credit * (GEM_KILL_CREDIT_PER_GEM / 2_000n) });
      }
    }
    // 42: copy every join date out of player_lifetime for the mailbox view.
    if (currentVersion < 42) {
      for (const lifetime of ctx.db.playerLifetime.iter() as Iterable<any>) syncPlayerJoinDate(ctx, lifetime.identity, lifetime.joinedAt);
    }
    // 47: one player's hand-played Reflect Only run joins the challenge where
    // it stands instead of restarting.
    if (currentVersion < 47) enrollPlayerByName(ctx, REFLECT_CHALLENGE_ENROLLEE);
    // 36, 37, 43-46, 48 and 49 reshaped the balance before the curve; every database that ran them is past
    // them, and one with no balance yet has nothing for them to change.
    if (currentVersion < 50) moveToWideTables(ctx);
    // 51: quests count for a guild from the moment of joining; each member's
    // guildless quests from this week move to it.
    if (currentVersion < 51) for (const member of [...ctx.db.guildMember.iter()] as any[]) moveSoloQuestsToGuild(ctx, member.identity);
    // 52: one player's Aggro run lost on drop-out is rebuilt and parked at
    // the power it had, about 317k.
    if (currentVersion < 52) rebuildParkedAggroRun(ctx, "phoe", 317_000);
    // 53: critical damage is capped, 100× at the most; soul critical
    // damage that put a player's total above 100× is trimmed to it.
    if (currentVersion < 53) trimStoredSoulCritDamage(ctx);
    // 54: attack speed and crit damage become ratings; soul stats converted so nobody is weaker (stat-rating-migration.ts).
    if (currentVersion < 54) convertToStatRatings(ctx);
    // 55 and 58 re-pinned visits when swords and staffs joined the loot; 64 re-pins every visit, so they are spent.
    // 56: profiles show Mining; player_mining_level copies it from the pickaxes already out.
    if (currentVersion < 56) backfillMiningLevels(ctx);
    // 57: the crit rating and stats past f32 move onto player_progress (shared/progress-row.ts).
    if (currentVersion < 57) moveCombatColumnsOntoProgress(ctx);
    // 59: gear stops holding cards; slotted cards return and the worn ones' best become active (active-cards.ts).
    if (currentVersion < 59) activateCardsFromGear(ctx);
    // 60: the balance curve, every factor at 1, as the next revision, with every pinned visit moved onto it.
    if (currentVersion < 60) installBalanceCurve(ctx);
    // 61: profiles show Mastery; player_mastery_level copies it from the points earned since Mastery began.
    if (currentVersion < 61) backfillMasteryLevels(ctx);
    // 62: graded gear replaces map gear; every old piece, wherever it is held, is wiped and paid in gold (old-gear-payout.ts).
    if (currentVersion < 62) { payOutAllOldGear(ctx); publishGearOverhaulMail(ctx); }
    // 63: new players pick a weapon from the Starter Chest; everyone already here gets all three Crude ones (starter-chest.ts).
    if (currentVersion < 63) giveEveryoneStarterWeapons(ctx);
    // 64: the curve steps 2.15 a map over a raised floor (curve-steps.ts); every pinned visit moves onto it at once, not at travel.
    if (currentVersion < 64) repinMapBalances(ctx);
    // 65: the Dragon hits 5x harder (curve-shape.ts); visits in the Forest move onto it at once.
    if (currentVersion < 65) repinMapBalances(ctx);
    // 66: Forest Brambles, King Slimes and Spitters re-tuned (curve-shape.ts); visits in the Forest move onto it at once.
    if (currentVersion < 66) repinMapBalances(ctx);
    // 67: the HUD shows quests only after a Quest Board visit; everyone who already has quests keeps them.
    if (currentVersion < 67) markQuestHoldersSeenBoard(ctx);
    // 68: attack speed and crit come from weapons; every run's own goes back to base (gear-rebalance-migration.ts).
    // Kills pay less and bosses 3 and 4 hit harder (curve-steps.ts, curve-shape.ts): every pinned visit moves onto it.
    if (currentVersion < 68) {
      repinMapBalances(ctx);
      for (const identity of resetRunAttackSpeedAndCrit(ctx)) {
        const active = ctx.db.player.identity.find(identity);
        if (active) updateSnapshotRow(ctx, "player", { ...active, ...powerFieldsForProgress(ctx, readPlayerProgress(ctx, identity)) });
      }
      refreshLeaderboard(ctx);
    }
    // 69: the Loot Filter window was removed in 0.917.10, leaving saved slot filters blocking fishing treasures
    // with no UI to clear them. Wipe all leftover rows and send the apology gem letter (which also anchors 24h 2x treasure odds).
    if (currentVersion < 69) {
      clearAllIgnoredDrops(ctx);
      publishFishingFilterApologyMail(ctx);
    }
    // 70: update late-map HP payouts before the next offline grant or kill on a pinned visit.
    if (currentVersion < 70) {
      repinMapBalances(ctx, map => isProceduralMap(map) || MAP_IDS.indexOf(map) >= HP_REWARD_RAMP.start);
    }
    // 71: the Town's rooms moved past the end of the forest laid round it.
    if (currentVersion < 71) moveTownRooms(ctx);
    const next = { id: 0, version: MODULE_MIGRATION_VERSION };
    if (state) ctx.db.moduleMigrationState.id.update(next);
    else ctx.db.moduleMigrationState.insert(next);
  }

  /**
   * Moves upgrades from the item onto the slot it goes in.
   *
   * Every account keeps what it earned: each slot starts at the highest level
   * any item in it had reached, so a +10 helmet becomes a HEAD track at tier
   * 10 and the work is not lost. The per-item rows are rewritten in place,
   * keyed by slot, because a new table would strand the ones already written.
   *
   * A job running when this lands is left alone. Its row names an item rather
   * than a slot, so it cannot complete into a tier; cancelling it is
   * the player's to do, and its target was one tier either way.
   */
  function convertItemUpgradesToSlotTiers(ctx: any) {
    const best = new Map<string, { identity: any; slot: string; tier: number }>();
    const stale: string[] = [];
    for (const row of ctx.db.playerItemUpgrade.iter() as Iterable<any>) {
      stale.push(row.key);
      const slot = upgradeSlotForItem(row.itemId);
      if (!slot) continue;
      const key = `${row.identity.toHexString()}:${slot}`;
      const tier = normalizeSlotTier(row.level);
      const current = best.get(key);
      if (!current || tier > current.tier) best.set(key, { identity: row.identity, slot, tier });
    }
    for (const key of stale) deleteSnapshotRow(ctx, "playerItemUpgrade", key);
    for (const [key, { identity, slot, tier }] of best) {
      if (tier <= 0) continue;
      insertSnapshotRow(ctx, "playerItemUpgrade", { key, identity, itemId: slot, level: tier });
    }
  }

  function restorePrestigeResearch(ctx: any) {
    const fields = ["warcraft", "foraging", "frontierMastery", "vitality", "precision", "criticalChance", "moveSpeed", "prosperity", "criticalDamage", "regeneration"] as const;
    for (const prestige of ctx.db.playerPrestige.iter() as Iterable<any>) {
      const backup = ctx.db.playerEndlessRebaseBackup.identity.find(prestige.identity);
      if (!backup?.contextJson) continue;
      let archivedResearch: any;
      try { archivedResearch = JSON.parse(backup.contextJson).research; } catch { continue; }
      if (!archivedResearch) continue;
      const current = ctx.db.playerResearch.identity.find(prestige.identity);
      const nextResearch: any = {
        identity: prestige.identity,
        ...createEmptyResearchRanks(),
        ...current,
        ...Object.fromEntries(fields.map((field) => [field, Math.max(Number(current?.[field] ?? 0), Number(archivedResearch[field] ?? 0))])),
      };
      const changed = !current || fields.some((field) => Number(current[field] ?? 0) !== nextResearch[field]);
      if (!changed) continue;
      if (current) updateSnapshotRow(ctx, "playerResearch", nextResearch);
      else insertSnapshotRow(ctx, "playerResearch", nextResearch);

      const active = ctx.db.activeResearch.identity.find(prestige.identity);
      if (active && Number(nextResearch[active.researchId] ?? 0) >= Number(active.targetRank)) {
        ctx.db.activeResearch.identity.delete(prestige.identity);
        for (const schedule of [...ctx.db.researchCompletionSchedule.iter()] as any[]) {
          if (sameIdentity(schedule.identity, prestige.identity)) ctx.db.researchCompletionSchedule.scheduledId.delete(schedule.scheduledId);
        }
      }

      const progress = readPlayerProgress(ctx, prestige.identity);
      const player = ctx.db.player.identity.find(prestige.identity);
      if (progress && player) {
        const updated = {
          ...player,
          ...powerFieldsForProgress(ctx, progress),
          speed: effectiveMovementSpeedForProgress(ctx, progress, nextResearch),
          ...equipmentPresentationForProgress(ctx, progress),
        };
        updateSnapshotRow(ctx, "player", updated);
        syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, updated));
      }
    }
  }

  function rebuildPlayerMotionMapState(ctx: any) {
    for (const state of [...ctx.db.playerMotionMapState.iter()] as any[]) {
      ctx.db.playerMotionMapState.mapId.delete(state.mapId);
    }
    const counts = new Map<string, { playerCount: number; visibleCount: number }>();
    for (const motion of [...ctx.db.playerMotion.iter()] as any[]) {
      const mapping = ctx.db.playerMotionIdentity.networkId.find(motion.networkId);
      const player = ctx.db.player.identity.find(motion.identity);
      const isVisible = mapping?.isVisible ?? player?.isVisible ?? motion.isVisible;
      if (motion.isVisible !== isVisible) {
        ctx.db.playerMotion.networkId.update({ ...motion, isVisible });
      }
      const current = counts.get(motion.mapId) ?? { playerCount: 0, visibleCount: 0 };
      current.playerCount += 1;
      if (isVisible) current.visibleCount += 1;
      counts.set(motion.mapId, current);
    }
    for (const [mapId, count] of counts) {
      ctx.db.playerMotionMapState.insert({ mapId, ...count });
    }
  }

  function contributedToLatestDreadreaper(ctx: any, identity: any) {
    return resultIncludesContributor(ctx.db.dreadreaperResult?.id.find(DREADREAPER_ID), identity);
  }
  function contributedToLatestVoltwarden(ctx: any, identity: any) {
    return resultIncludesContributor(ctx.db.voltwardenResult?.id.find(VOLTWARDEN_ID), identity);
  }
  function contributedToLatestGravebloom(ctx: any, identity: any) {
    return resultIncludesContributor(ctx.db.gravebloomResult?.id.find(GRAVEBLOOM_ID), identity);
  }

  function rebaseLegacyPlayersToMaps(ctx: any) {
    const plans = [...iterPlayerProgress(ctx) as Iterable<any>].map((progress) => {
      const archived = ctx.db.playerPowerRebaseBackup?.identity.find(progress.identity);
      const next = archived ? progress : compressLegacyMapPower(progress);
      return { progress, next, archived, before: effectivePowerForProgress(ctx, progress), after: effectivePowerForProgress(ctx, next) };
    });
    // Check the actual current population and Float32-rounded saved stats before
    // writing anything. A changed cohort must be re-audited, never silently reordered.
    const ranked = [...plans].sort((a, b) => a.before - b.before);
    for (let i = 1; i < ranked.length; i++) {
      const previous = ranked[i - 1], current = ranked[i];
      if (Math.sign(previous.before - current.before) !== Math.sign(previous.after - current.after)) {
        throw new SenderError("Player power rescale needs a fresh ranking audit; no stats changed.");
      }
    }
    for (const { progress, next, archived, before, after } of plans) {
      if (!archived) ctx.db.playerPowerRebaseBackup?.insert({
        identity: progress.identity, version: 7, maxHp: progress.maxHp, damage: progress.damage,
        armor: progress.armor, regen: progress.regen, attackRate: progress.attackRate,
        beforePower: before, afterPower: after, recordedAt: ctx.timestamp,
      });
      if (!samePlayerProgressValues(progress, next)) updateSnapshotRow(ctx, "playerProgress", next);
      markPlayerBalanceCurrent(ctx, progress.identity);
      const active = ctx.db.player.identity.find(progress.identity);
      if (active) {
        const updated = { ...active, ...powerFieldsForProgress(ctx, next) };
        updateSnapshotRow(ctx, "player", updated);
        syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, updated));
      }
    }
    refreshLeaderboard(ctx);
  }

  function rebasePlayersToEndgame(ctx: any) {
    const stats = (progress: any) => {
      const effective = effectivePowerStatsForProgress(ctx, progress);
      return rescaleRankingStats(effective);
    };
    const plans = [...iterPlayerProgress(ctx) as Iterable<any>].map((progress) => {
      const archived = ctx.db.playerEndgameRebaseBackup?.identity.find(progress.identity);
      const next = archived ? progress : rescaleEndgameProgress(progress);
      return { progress, next, archived, before: stats(progress), after: stats(next) };
    });
    const displayedPlans = plans.flatMap((plan) => {
      const entry = ctx.db.leaderboardEntry.identity.find(plan.progress.identity);
      return entry ? [{ before: { ...entry, power: entry.powerLevel || entry.power }, after: plan.after }] : [];
    });
    const conflict = rescaleRankingConflict(plans) ?? rescaleRankingConflict(displayedPlans);
    if (conflict) throw new SenderError(`Endgame rescale needs a fresh ${conflict} ranking audit; no stats changed.`);
    for (const { progress, next, archived, before, after } of plans) {
      if (!archived) ctx.db.playerEndgameRebaseBackup?.insert({
        identity: progress.identity, maxHp: progress.maxHp, damage: progress.damage,
        armor: progress.armor, regen: progress.regen, attackRate: progress.attackRate,
        beforePower: before.power, afterPower: after.power, recordedAt: ctx.timestamp,
      });
      if (!samePlayerProgressValues(progress, next)) updateSnapshotRow(ctx, "playerProgress", next);
      markPlayerBalanceCurrent(ctx, progress.identity);
      const active = ctx.db.player.identity.find(progress.identity);
      if (active) {
        const updated = { ...active, ...powerFieldsForProgress(ctx, next) };
        updateSnapshotRow(ctx, "player", updated);
        syncPlayerMotionIdentity(ctx, playerWithMotion(ctx, updated));
      }
    }
    refreshLeaderboard(ctx);
  }

  function rebaseEndlessPlayer(ctx: any, progress: any) {
    if (ctx.db.playerEndlessRebaseBackup.identity.find(progress.identity)) return progress;
    const procedural = ctx.db.proceduralProgress.identity.find(progress.identity);
    const result = rebaseProgressByEffort(progress.desertUnlocked ? { ...progress, inventoryJson: JSON.stringify(inventoryForProgress(progress)) } : progress,
      ctx.db.playerResearch.identity.find(progress.identity), id => itemUpgradeLevelFor(ctx, progress.identity, id), procedural?.completed ?? 0);
    const next = result.progress;
    const json = (value: unknown) => JSON.stringify(value, (_key, value) => typeof value === "bigint" ? value.toString() : value);
    ctx.db.playerEndlessRebaseBackup.insert({ identity: progress.identity,
      maxHp: progress.maxHp, damage: progress.damage, armor: progress.armor, regen: progress.regen, attackRate: progress.attackRate,
      beforePower: result.beforePower, afterPower: result.afterPower, recordedAt: ctx.timestamp,
      progressJson: json(progress), earnedSeconds: result.earnedSeconds,
      contextJson: json({ procedural, location: ctx.db.playerLastLocation.identity.find(progress.identity),
        homeReturn: ctx.db.homeReturnLocation.identity.find(progress.identity), cutscenes: ctx.db.playerCutsceneHistory.identity.find(progress.identity),
        research: ctx.db.playerResearch.identity.find(progress.identity), upgrades: [...ctx.db.playerItemUpgrade.byIdentity.filter(progress.identity)] }) });
    if (!samePlayerProgressValues(progress, next)) updateSnapshotRow(ctx, "playerProgress", next);
    if (procedural && procedural.completed !== result.completedEndless) ctx.db.proceduralProgress.identity.update({ ...procedural, completed: result.completedEndless });
    const history = ctx.db.playerCutsceneHistory.identity.find(progress.identity);
    if (history) ctx.db.playerCutsceneHistory.identity.update({ ...history, seenMask: history.seenMask & (unlockedPortalCutsceneMask(next) | QUEST_BOARD_SEEN_BIT), generation: history.generation + 1 });
    const allowed = (mapId: string) => mapId === HOME_EXTERIOR_MAP_ID || isTownMap(mapId) || mapId === "first_steps"
      || (isProceduralMap(mapId) ? result.mapIndex === 15 && proceduralMapNumber(mapId)! <= result.completedEndless + 1
        : MAP_IDS.indexOf(mapId) >= 0 && MAP_IDS.indexOf(mapId) <= result.mapIndex);
    const fallbackMap = result.mapIndex === 15 ? proceduralMapId(result.completedEndless + 1) : MAP_IDS[result.mapIndex];
    const fallback = isProceduralMap(fallbackMap) ? generateMap(fallbackMap).arrival : fallbackMap === TUTORIAL_FOREST_MAP_ID ? PLAYER_SPAWN : MAP_ARRIVALS[fallbackMap as keyof typeof MAP_ARRIVALS];
    for (const table of [ctx.db.playerLastLocation, ctx.db.homeReturnLocation]) {
      const saved = table.identity.find(progress.identity);
      if (progress.desertUnlocked && saved && !allowed(saved.mapId)) table.identity.update({ ...saved, mapId: fallbackMap, ...fallback, facing: 0 });
    }
    const active = ctx.db.player.identity.find(progress.identity);
    if (progress.desertUnlocked && active && !allowed(active.mapId)) {
      // Moving to the Town prevents a weakened character reconnecting into a hostile camp.
      const moved = transitionPlayerMap({ ...ctx, sender: progress.identity }, active, TOWN_MAP_ID, TOWN_ARRIVAL);
      const homeReturn = { identity: progress.identity, mapId: fallbackMap, ...fallback, facing: 0 };
      if (ctx.db.homeReturnLocation.identity.find(progress.identity)) ctx.db.homeReturnLocation.identity.update(homeReturn);
      else ctx.db.homeReturnLocation.insert(homeReturn);
      persistWorldLocation(ctx, moved);
    }
    // Old DPS/time credit must never validate kills after a stat reduction.
    for (const row of ctx.db.enemyDefeatBudget.identity.filter(progress.identity)) ctx.db.enemyDefeatBudget.key.delete(row.key);
    ctx.db.playerDefeatClock?.identity.delete(progress.identity);
    // Keep accepted-loot sequence cursors: deleting them would permit double rewards.
    return next;
  }

  return { runPendingModuleMigrations };
}
