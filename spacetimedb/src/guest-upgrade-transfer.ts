import type { Identity } from "spacetimedb";
import type { ModuleReducerCtx as Ctx } from "./index";
import { UPGRADE_BENCH_SLOT_ONE, UPGRADE_BENCH_SLOT_TWO, UPGRADE_BENCH_SLOT_THREE, activeItemUpgradeForSlot, insertActiveItemUpgrade } from "./upgrade-bench-slots";
import { slotUpgradeKey } from "./progress-helpers";
import { removeResearchCompletionSchedules, ensureResearchCompletionSchedule } from "./research-runtime";
import { removeItemUpgradeCompletionSchedules, ensureItemUpgradeCompletionSchedule } from "./item-upgrade-runtime";
import { movePausedResearch } from "./research-pause";
import { insertSnapshotRow, updateSnapshotRow } from "./snapshot-row-writes";
import { luckRanksFor, writeLuckRanks } from "./luck-research";
import { rankTableRanksFor, writeRankTableRanks } from "./research-rank";

export function transferResearch(ctx: Ctx, guest: Identity) {
  const guestResearch = ctx.db.playerResearch.identity.find(guest);
  const accountResearch = ctx.db.playerResearch.identity.find(ctx.sender);
  if (guestResearch) {
    const nextResearch = { ...guestResearch, identity: ctx.sender, frontierMastery: 0 };
    if (accountResearch) updateSnapshotRow(ctx, "playerResearch", nextResearch);
    else insertSnapshotRow(ctx, "playerResearch", nextResearch);
    // The guest's luck and rank-table ranks come with the rest of its research.
    writeLuckRanks(ctx, ctx.sender, luckRanksFor(ctx, guest));
    writeRankTableRanks(ctx, ctx.sender, rankTableRanksFor(ctx, guest));
  }
  return guestResearch;
}

export function transferResearchTimer(ctx: Ctx, guest: Identity) {
  const guestActiveResearch = ctx.db.activeResearch.identity.find(guest);
  const accountActiveResearch = ctx.db.activeResearch.identity.find(ctx.sender);
  if (guestActiveResearch && !accountActiveResearch) {
    const transferredActiveResearch = { ...guestActiveResearch, identity: ctx.sender };
    ctx.db.activeResearch.insert(transferredActiveResearch);
    removeResearchCompletionSchedules(ctx, guest);
    ensureResearchCompletionSchedule(ctx, transferredActiveResearch);
  } else if (guestActiveResearch) {
    removeResearchCompletionSchedules(ctx, guest);
  }
  movePausedResearch(ctx, guest, ctx.sender);
  return guestActiveResearch;
}

export function transferUpgradeLevels(ctx: Ctx, guest: Identity) {
  for (const guestUpgrade of [...ctx.db.playerItemUpgrade.byIdentity.filter(guest)]) {
    // Rows are keyed by slot, so this merges a guest's tiers into
    // the account's, keeping whichever went further on each track.
    const key = slotUpgradeKey(ctx.sender, guestUpgrade.itemId);
    const accountUpgrade = ctx.db.playerItemUpgrade.key.find(key);
    const transferred = {
      key,
      identity: ctx.sender,
      itemId: guestUpgrade.itemId,
      level: Math.max(accountUpgrade?.level ?? 0, guestUpgrade.level),
    };
    if (accountUpgrade) updateSnapshotRow(ctx, "playerItemUpgrade", transferred);
    else insertSnapshotRow(ctx, "playerItemUpgrade", transferred);
  }
  for (const slot of [UPGRADE_BENCH_SLOT_ONE, UPGRADE_BENCH_SLOT_TWO, UPGRADE_BENCH_SLOT_THREE]) {
    const guestActiveItemUpgrade = activeItemUpgradeForSlot(ctx, guest, slot);
    const accountActiveItemUpgrade = activeItemUpgradeForSlot(ctx, ctx.sender, slot);
    if (guestActiveItemUpgrade && !accountActiveItemUpgrade) {
      const transferred = { ...guestActiveItemUpgrade, identity: ctx.sender };
      insertActiveItemUpgrade(ctx, slot, transferred);
      removeItemUpgradeCompletionSchedules(ctx, guest, slot);
      ensureItemUpgradeCompletionSchedule(ctx, transferred, slot);
    } else if (guestActiveItemUpgrade) {
      removeItemUpgradeCompletionSchedules(ctx, guest, slot);
    }
  }
}

export function transferUpgradeSlots(ctx: Ctx, guest: Identity) {
  const guestUpgradeBench = ctx.db.playerUpgradeBench.identity.find(guest);
  const accountUpgradeBench = ctx.db.playerUpgradeBench.identity.find(ctx.sender);
  const guestThirdSlot = ctx.db.playerUpgradeBenchThirdSlot.identity.find(guest);
  const accountThirdSlot = ctx.db.playerUpgradeBenchThirdSlot.identity.find(ctx.sender);
  if ((guestUpgradeBench?.secondSlotUnlocked || guestThirdSlot) && !accountUpgradeBench?.secondSlotUnlocked) {
    const transferred = {
      identity: ctx.sender,
      secondSlotUnlocked: true,
      updatedAt: ctx.timestamp,
    };
    if (accountUpgradeBench) ctx.db.playerUpgradeBench.identity.update(transferred);
    else ctx.db.playerUpgradeBench.insert(transferred);
  }
  if (guestThirdSlot && !accountThirdSlot) ctx.db.playerUpgradeBenchThirdSlot.insert({ identity: ctx.sender, updatedAt: ctx.timestamp });
  const guestInventoryCapacity = ctx.db.playerInventoryCapacity.identity.find(guest);
  const accountInventoryCapacity = ctx.db.playerInventoryCapacity.identity.find(ctx.sender);
  if (guestInventoryCapacity) {
    const transferred = {
      identity: ctx.sender,
      slotsUnlocked: Math.max(accountInventoryCapacity?.slotsUnlocked ?? 0, guestInventoryCapacity.slotsUnlocked),
      updatedAt: ctx.timestamp,
    };
    if (accountInventoryCapacity) ctx.db.playerInventoryCapacity.identity.update(transferred);
    else ctx.db.playerInventoryCapacity.insert(transferred);
  }
}
