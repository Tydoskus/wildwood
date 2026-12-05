import type { Identity } from "spacetimedb";
import { SenderError } from "spacetimedb/server";
import { CARDS } from "../../shared/cards";
import { guildWeek } from "../../shared/guilds";
import {
  GUILD_RALLY_LOSSES, GUILD_SHOP_ITEMS, GUILD_STARTING_RATING,
  guildBattleRewardPlan, guildRankById, guildRankForRating, guildRatingUpdate,
  guildShopItemById, guildSizeGroup,
  type GuildBattleRewards, type GuildRankId, type GuildShopItemView, type GuildSizeGroup, type GuildWeeklyRewardView,
} from "../../shared/guild-league";
import { addCard } from "./gear-cards";
import { addGold } from "./gold";
import { creditGuildHallDirect } from "./guild-hall";
import { addOres } from "./item-refine";

type Ctx = any;
const SEALS_MAX = 4_294_967_295;
const shopKey = (identity: Identity, week: number, itemId: string) => `${identity.toHexString()}:${week}:${itemId}`;

export interface GuildLeagueInfo {
  rating: number;
  rank: GuildRankId;
  sizeGroup: GuildSizeGroup;
  lossStreak: number;
  rallyActive: boolean;
}

function defaultLeagueRow(guildId: bigint, week: number) {
  return {
    guildId,
    rating: GUILD_STARTING_RATING,
    lossStreak: 0,
    activeWeek: week,
    activeWeekBattles: 0,
    lastWeek: 0,
    lastWeekRank: "bronze",
    lastWeekBattles: 0,
  };
}

function ensureLeagueRow(ctx: Ctx, guildId: bigint, week: number) {
  const existing = ctx.db.guildLeague?.guildId.find(guildId);
  if (!existing) {
    return ctx.db.guildLeague.insert(defaultLeagueRow(guildId, week));
  }
  if (existing.activeWeek === week) return existing;
  // Lazily roll the finished previous week into lastWeek before applying any new-week mutations.
  const rolled = existing.activeWeek === week - 1 && existing.activeWeekBattles > 0
    ? {
        ...existing,
        lastWeek: existing.activeWeek,
        lastWeekRank: guildRankForRating(existing.rating).id,
        lastWeekBattles: existing.activeWeekBattles,
        activeWeek: week,
        activeWeekBattles: 0,
      }
    : {
        ...existing,
        activeWeek: week,
        activeWeekBattles: 0,
      };
  ctx.db.guildLeague.guildId.update(rolled);
  return rolled;
}

export function guildLeagueInfo(ctx: Ctx, guildId: bigint, memberCount: number): GuildLeagueInfo {
  const row = ctx.db.guildLeague?.guildId.find(guildId);
  const rating = row ? row.rating : GUILD_STARTING_RATING;
  const lossStreak = row ? row.lossStreak : 0;
  return {
    rating,
    rank: guildRankForRating(rating).id,
    sizeGroup: guildSizeGroup(memberCount),
    lossStreak,
    rallyActive: lossStreak >= GUILD_RALLY_LOSSES,
  };
}

export function guildSealsFor(ctx: Ctx, identity: Identity): number {
  return ctx.db.playerGuildSeals?.identity.find(identity)?.seals ?? 0;
}

export function addGuildSeals(ctx: Ctx, identity: Identity, amount: number) {
  const add = Math.floor(amount);
  if (!(add > 0) || !ctx.db.playerGuildSeals) return;
  const row = ctx.db.playerGuildSeals.identity.find(identity);
  if (row) ctx.db.playerGuildSeals.identity.update({ ...row, seals: Math.min(SEALS_MAX, row.seals + add) });
  else ctx.db.playerGuildSeals.insert({ identity, seals: Math.min(SEALS_MAX, add), claimedWeek: 0 });
}

export function settleGuildBattleRewards(
  ctx: Ctx,
  params: {
    attackerGuildId: bigint;
    defenderGuildId: bigint;
    attackerMembers: Identity[];
    defenderMembers: Identity[];
    outcome: "VICTORY" | "DEFEAT" | "DRAW";
    attackerRally: boolean;
    defenderRally: boolean;
  },
): GuildBattleRewards {
  const week = guildWeek(ctx.timestamp.microsSinceUnixEpoch);
  const attRow = ensureLeagueRow(ctx, params.attackerGuildId, week);
  const defRow = ensureLeagueRow(ctx, params.defenderGuildId, week);
  const attSize = params.attackerMembers.length;
  const defSize = params.defenderMembers.length;

  const rating = guildRatingUpdate(attRow.rating, defRow.rating, params.outcome, attSize, defSize);
  const plan = guildBattleRewardPlan(attRow.rating, defRow.rating, params.outcome, attSize, defSize);

  const nextAttStreak = params.outcome === "DEFEAT" ? (params.attackerRally ? 1 : attRow.lossStreak + 1) : 0;
  const nextDefStreak = params.outcome === "VICTORY" ? (params.defenderRally ? 1 : defRow.lossStreak + 1) : 0;

  ctx.db.guildLeague.guildId.update({
    ...attRow,
    rating: rating.attackerRatingAfter,
    lossStreak: nextAttStreak,
    activeWeek: week,
    activeWeekBattles: attRow.activeWeekBattles + 1,
  });
  ctx.db.guildLeague.guildId.update({
    ...defRow,
    rating: rating.defenderRatingAfter,
    lossStreak: nextDefStreak,
    activeWeek: week,
    activeWeekBattles: defRow.activeWeekBattles + 1,
  });

  for (const who of params.attackerMembers) addGuildSeals(ctx, who, plan.attackerSeals);
  for (const who of params.defenderMembers) addGuildSeals(ctx, who, plan.defenderSeals);
  creditGuildHallDirect(ctx, params.attackerGuildId, plan.attackerHallFund);
  creditGuildHallDirect(ctx, params.defenderGuildId, plan.defenderHallFund);

  return {
    attackerRatingDelta: rating.attackerDelta,
    defenderRatingDelta: rating.defenderDelta,
    attackerSeals: plan.attackerSeals,
    defenderSeals: plan.defenderSeals,
    attackerHallFund: plan.attackerHallFund,
    defenderHallFund: plan.defenderHallFund,
    ...(plan.upset ? { upset: true } : {}),
    ...(params.attackerRally ? { attackerRally: true } : {}),
    ...(params.defenderRally ? { defenderRally: true } : {}),
  };
}

function lastWeekRankSummary(ctx: Ctx, guildId: bigint, currentWeek: number) {
  const row = ctx.db.guildLeague?.guildId.find(guildId);
  if (!row) return null;
  const targetWeek = currentWeek - 1;
  if (row.lastWeek === targetWeek && row.lastWeekBattles > 0) {
    return { week: targetWeek, rank: guildRankById(row.lastWeekRank) };
  }
  if (row.activeWeek === targetWeek && row.activeWeekBattles > 0) {
    return { week: targetWeek, rank: guildRankForRating(row.rating) };
  }
  return null;
}

export function guildWeeklyRewardViewFor(ctx: Ctx, identity: Identity, guildId: bigint | null): GuildWeeklyRewardView | null {
  if (guildId === null || !ctx.db.guildLeague) return null;
  const currentWeek = guildWeek(ctx.timestamp.microsSinceUnixEpoch);
  const member = ctx.db.guildMember.identity.find(identity);
  if (!member || member.guildId !== guildId) return null;
  // Require membership before the Monday reset to prevent Monday guild-hopping for payouts.
  if (guildWeek(member.joinedAt) >= currentWeek) return null;
  const summary = lastWeekRankSummary(ctx, guildId, currentWeek);
  if (!summary) return null;
  const sealsRow = ctx.db.playerGuildSeals?.identity.find(identity);
  const claimed = (sealsRow?.claimedWeek ?? 0) >= summary.week;
  return {
    ready: !claimed,
    claimed,
    week: summary.week,
    rank: summary.rank.id,
    rankLabel: summary.rank.label,
    seals: summary.rank.weeklySeals,
  };
}

export function claimGuildWeeklyRewardFor(ctx: Ctx, identity: Identity) {
  const member = ctx.db.guildMember.identity.find(identity);
  if (!member) throw new SenderError("Join a guild first.");
  const view = guildWeeklyRewardViewFor(ctx, identity, member.guildId);
  if (!view) throw new SenderError("No weekly guild reward is ready yet.");
  if (view.claimed) throw new SenderError("You already claimed this week's guild reward.");
  const row = ctx.db.playerGuildSeals.identity.find(identity);
  if (row) {
    ctx.db.playerGuildSeals.identity.update({
      ...row,
      seals: Math.min(SEALS_MAX, row.seals + view.seals),
      claimedWeek: view.week,
    });
  } else {
    ctx.db.playerGuildSeals.insert({
      identity,
      seals: view.seals,
      claimedWeek: view.week,
    });
  }
}

export function guildShopViewFor(ctx: Ctx, identity: Identity): GuildShopItemView[] {
  const week = guildWeek(ctx.timestamp.microsSinceUnixEpoch);
  return GUILD_SHOP_ITEMS.map(item => {
    const bought = ctx.db.guildShopPurchase?.key.find(shopKey(identity, week, item.id))?.count ?? 0;
    return {
      id: item.id,
      name: item.name,
      detail: item.detail,
      cost: item.cost,
      bought,
      limit: item.weeklyLimit,
    };
  });
}

export function buyGuildShopItemFor(ctx: Ctx, identity: Identity, itemId: string) {
  const item = guildShopItemById(itemId);
  if (!item) throw new SenderError("That Guild Shop item does not exist.");
  if (!ctx.db.guildMember.identity.find(identity)) throw new SenderError("Join a guild to use the Guild Shop.");
  const week = guildWeek(ctx.timestamp.microsSinceUnixEpoch);
  const key = shopKey(identity, week, item.id);
  const existingPurchase = ctx.db.guildShopPurchase.key.find(key);
  const bought = existingPurchase?.count ?? 0;
  if (bought >= item.weeklyLimit) throw new SenderError("Weekly purchase limit reached for that item.");
  const wallet = ctx.db.playerGuildSeals.identity.find(identity);
  const balance = wallet?.seals ?? 0;
  if (balance < item.cost) throw new SenderError(`You need ${item.cost} Guild Seals.`);

  // Deduct Seals and increment weekly cap counter.
  ctx.db.playerGuildSeals.identity.update({ ...wallet, seals: balance - item.cost });
  if (existingPurchase) ctx.db.guildShopPurchase.key.update({ ...existingPurchase, count: bought + 1 });
  else ctx.db.guildShopPurchase.insert({ key, identity, week, itemId: item.id, count: 1 });

  // Deliver the real server-authoritative reward.
  if (item.reward.kind === "ore") {
    if (ctx.db.playerOre) addOres(ctx, identity, item.reward.oreId, item.reward.count);
  } else if (item.reward.kind === "gold") {
    if (ctx.db.playerGold) addGold(ctx, identity, item.reward.amount);
  } else if (item.reward.kind === "card_pack") {
    if (ctx.db.playerCard) {
      const pool = CARDS.filter(card => card.shop !== false);
      if (pool.length) {
        const roll = typeof ctx.random === "function" ? ctx.random() : 0;
        const picked = pool[Math.floor(Math.max(0, Math.min(0.9999999, roll)) * pool.length)];
        addCard(ctx, identity, picked.id, item.reward.count);
        if (ctx.db.playerCardDrop) {
          const cardIds = Array.from({ length: item.reward.count }, () => picked.id);
          const previous = ctx.db.playerCardDrop.identity.find(identity);
          const next = { identity, cardIds, sequence: (previous?.sequence ?? 0n) + BigInt(cardIds.length), droppedAt: ctx.timestamp };
          if (previous) ctx.db.playerCardDrop.identity.update(next);
          else ctx.db.playerCardDrop.insert(next);
        }
      }
    }
  }
}

export function deleteGuildLeague(ctx: Ctx, guildId: bigint) {
  ctx.db.guildLeague?.guildId.delete(guildId);
}

export function removeGuildLeagueAccount(ctx: Ctx, identity: Identity) {
  ctx.db.playerGuildSeals?.identity.delete(identity);
  if (ctx.db.guildShopPurchase) {
    for (const row of [...ctx.db.guildShopPurchase.identity.filter(identity)]) {
      ctx.db.guildShopPurchase.key.delete(row.key);
    }
  }
}

export function mergeGuildLeagueAccount(ctx: Ctx, guest: Identity, accountIdentity: Identity) {
  const guestSeals = ctx.db.playerGuildSeals?.identity.find(guest);
  if (guestSeals) {
    ctx.db.playerGuildSeals.identity.delete(guest);
    const accSeals = ctx.db.playerGuildSeals.identity.find(accountIdentity);
    if (accSeals) {
      ctx.db.playerGuildSeals.identity.update({
        ...accSeals,
        seals: Math.min(SEALS_MAX, accSeals.seals + guestSeals.seals),
        claimedWeek: Math.max(accSeals.claimedWeek, guestSeals.claimedWeek),
      });
    } else {
      ctx.db.playerGuildSeals.insert({ ...guestSeals, identity: accountIdentity });
    }
  }
  if (ctx.db.guildShopPurchase) {
    for (const row of [...ctx.db.guildShopPurchase.identity.filter(guest)]) {
      ctx.db.guildShopPurchase.key.delete(row.key);
      const nextKey = shopKey(accountIdentity, row.week, row.itemId);
      const existing = ctx.db.guildShopPurchase.key.find(nextKey);
      if (existing) ctx.db.guildShopPurchase.key.update({ ...existing, count: existing.count + row.count });
      else ctx.db.guildShopPurchase.insert({ ...row, key: nextKey, identity: accountIdentity });
    }
  }
}
