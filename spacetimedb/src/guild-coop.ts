import type { Identity } from "spacetimedb";
import { SenderError } from "spacetimedb/server";
import {
  GUILD_SKIRMISH_DAILY_SCORE_CAP, GUILD_SKIRMISH_DRAW_SEALS, GUILD_SKIRMISH_LOSS_HALL_FUND,
  GUILD_SKIRMISH_LOSS_SEALS, GUILD_SKIRMISH_WIN_HALL_FUND, GUILD_SKIRMISH_WIN_SEALS,
  GUILD_SUPPLY_DAILY_SEALS_CAP, GUILD_SUPPLY_GOAL, GUILD_SUPPLY_HALL_FUND_PER_DONATION,
  GUILD_SUPPLY_SEALS_PER_DONATION, GUILD_WEEKLY_BONUSES, GUILD_WEEKLY_BONUS_MIN_BATTLES,
  applyGuildSupplies, guildSupplyBonuses, guildSupplyDonationFor, guildTrophyView,
  guildWeeklyBonusById, higherGuildRank, isGuildOfficerRole, pickSkirmishRoster,
  type GuildOfficerRole, type GuildSkirmishView, type GuildSuppliesView, type GuildSupplyKind,
  type GuildSupplyTotals, type GuildTrophyView, type GuildWeeklyBonusView,
} from "../../shared/guild-coop";
import { guildRankById, type GuildRankId } from "../../shared/guild-league";
import { isGuildFormationShape, normalizeGuildFormationShape, type GuildFormationShape } from "../../shared/guild-formations";
import { guildDay, guildWeek, resolveGuildBattle, type GuildFighter, type GuildSnapshot } from "../../shared/guilds";
import { creditGuildHallDirect } from "./guild-hall";
import { addGuildSeals } from "./guild-league";
import { oreCountsFor, takeOres } from "./item-refine";

type Ctx = any;
const SUPPLY_MAX = 4_294_967_295;
const supplyKey = (week: number, guildId: bigint) => `${week}:${guildId}`;
const skirmishDayKey = (day: number, guildId: bigint) => `${day}:${guildId}`;
const SUPPLY_KIND_ORDER: Record<GuildSupplyKind, number> = { food: 0, ore: 1, wood: 2 };

function nowMicros(ctx: Ctx): bigint {
  return ctx.timestamp?.microsSinceUnixEpoch ?? 0n;
}

export function guildOfficerRoleFor(ctx: Ctx, identity: Identity): GuildOfficerRole | null {
  const row = ctx.db.guildOfficer?.identity.find(identity);
  return row && isGuildOfficerRole(row.role) ? row.role : null;
}

export function guildOfficersOf(ctx: Ctx, guildId: bigint): { captain: string | null; steward: string | null } {
  let captain: string | null = null;
  let steward: string | null = null;
  if (!ctx.db.guildOfficer) return { captain, steward };
  for (const row of ctx.db.guildOfficer.guildId.filter(guildId)) {
    if (row.role === "captain") captain = row.identity.toHexString();
    else if (row.role === "steward") steward = row.identity.toHexString();
  }
  return { captain, steward };
}

export function isGuildCaptain(ctx: Ctx, identity: Identity): boolean {
  return guildOfficerRoleFor(ctx, identity) === "captain";
}

export function isGuildSteward(ctx: Ctx, identity: Identity): boolean {
  return guildOfficerRoleFor(ctx, identity) === "steward";
}

export function clearGuildOfficer(ctx: Ctx, identity: Identity) {
  ctx.db.guildOfficer?.identity.delete(identity);
}

/** President appoints or removes a Captain or Steward. Exclusive with Vice President and other officer roles. */
export function setGuildOfficerFor(ctx: Ctx, targetIdentity: Identity, roleRaw: string, enabled: boolean) {
  if (!isGuildOfficerRole(roleRaw)) throw new SenderError("Choose Captain or Steward.");
  const caller = ctx.db.guildMember.identity.find(ctx.sender);
  if (!caller) throw new SenderError("Join a guild first.");
  const guild = ctx.db.guild.id.find(caller.guildId);
  if (!guild) throw new SenderError("Guild no longer exists.");
  if (!guild.leader.equals(ctx.sender)) throw new SenderError("Only the guild President can assign officers.");
  const target = ctx.db.guildMember.identity.find(targetIdentity);
  if (!target || target.guildId !== guild.id) throw new SenderError("Choose a member of your guild.");
  if (guild.leader.equals(targetIdentity)) throw new SenderError("The President cannot also hold an officer role.");

  const existing = ctx.db.guildOfficer.identity.find(targetIdentity);
  if (!enabled) {
    if (existing && existing.role === roleRaw) ctx.db.guildOfficer.identity.delete(targetIdentity);
    return;
  }
  // Remove any previous holder of this role in the guild.
  for (const row of [...ctx.db.guildOfficer.guildId.filter(guild.id)]) {
    if (row.role === roleRaw && !row.identity.equals(targetIdentity)) {
      ctx.db.guildOfficer.identity.delete(row.identity);
    }
  }
  // A member holds at most one leadership role.
  if (target.vicePresident) {
    ctx.db.guildMember.identity.update({ ...target, vicePresident: false });
  }
  if (existing) {
    ctx.db.guildOfficer.identity.update({ identity: targetIdentity, guildId: guild.id, role: roleRaw });
  } else {
    ctx.db.guildOfficer.insert({ identity: targetIdentity, guildId: guild.id, role: roleRaw });
  }
}

export function guildSupplyTotalsFor(ctx: Ctx, guildId: bigint, week = guildWeek(nowMicros(ctx))): GuildSupplyTotals {
  const row = ctx.db.guildSupplies?.key.find(supplyKey(week, guildId));
  return row ? { food: row.food, ore: row.ore, wood: row.wood } : { food: 0, ore: 0, wood: 0 };
}

export function donateGuildSupplyFor(ctx: Ctx, identity: Identity, oreId: string) {
  const member = ctx.db.guildMember.identity.find(identity);
  if (!member) throw new SenderError("Join a guild first.");
  const spec = guildSupplyDonationFor(oreId);
  if (!spec) throw new SenderError("That item cannot be donated to Guild Supplies.");
  if (!takeOres(ctx, identity, { [spec.oreId]: spec.qty })) {
    throw new SenderError(`You need at least ${spec.qty} ${spec.label} to donate.`);
  }
  const micros = nowMicros(ctx);
  const week = guildWeek(micros);
  const day = guildDay(micros);
  const key = supplyKey(week, member.guildId);
  const current = ctx.db.guildSupplies.key.find(key);
  const next = current
    ? {
        ...current,
        food: Math.min(SUPPLY_MAX, current.food + (spec.kind === "food" ? spec.points : 0)),
        ore: Math.min(SUPPLY_MAX, current.ore + (spec.kind === "ore" ? spec.points : 0)),
        wood: Math.min(SUPPLY_MAX, current.wood + (spec.kind === "wood" ? spec.points : 0)),
      }
    : {
        key,
        guildId: member.guildId,
        week,
        food: spec.kind === "food" ? spec.points : 0,
        ore: spec.kind === "ore" ? spec.points : 0,
        wood: spec.kind === "wood" ? spec.points : 0,
      };
  if (current) ctx.db.guildSupplies.key.update(next);
  else ctx.db.guildSupplies.insert(next);

  // Pay up to GUILD_SUPPLY_DAILY_SEALS_CAP Guild Seals per day + Guild Hall Fund.
  const dayRow = ctx.db.playerGuildSupplyDay.identity.find(identity);
  const earnedToday = dayRow && dayRow.day === day ? dayRow.sealsEarned : 0;
  const sealsGain = Math.max(0, Math.min(GUILD_SUPPLY_SEALS_PER_DONATION, GUILD_SUPPLY_DAILY_SEALS_CAP - earnedToday));
  if (sealsGain > 0) {
    addGuildSeals(ctx, identity, sealsGain);
    const nextDayRow = { identity, day, sealsEarned: earnedToday + sealsGain };
    if (dayRow) ctx.db.playerGuildSupplyDay.identity.update(nextDayRow);
    else ctx.db.playerGuildSupplyDay.insert(nextDayRow);
  }
  creditGuildHallDirect(ctx, member.guildId, GUILD_SUPPLY_HALL_FUND_PER_DONATION);
}

export function guildSuppliesViewFor(ctx: Ctx, identity: Identity, guildId: bigint): GuildSuppliesView {
  const micros = nowMicros(ctx);
  const week = guildWeek(micros);
  const day = guildDay(micros);
  const totals = guildSupplyTotalsFor(ctx, guildId, week);
  const bonus = guildSupplyBonuses(totals);
  const dayRow = ctx.db.playerGuildSupplyDay?.identity.find(identity);
  const dailySealsEarned = dayRow && dayRow.day === day ? dayRow.sealsEarned : 0;
  const counts = ctx.db.playerOre ? oreCountsFor(ctx, identity) : {};
  const bagOptions: GuildSuppliesView["bagOptions"] = [];
  for (const [oreId, held] of Object.entries(counts)) {
    if (!held || held <= 0) continue;
    const spec = guildSupplyDonationFor(oreId);
    if (!spec) continue;
    bagOptions.push({
      kind: spec.kind,
      oreId: spec.oreId,
      label: spec.label,
      held,
      qty: spec.qty,
      points: spec.points,
    });
  }
  bagOptions.sort((a, b) =>
    SUPPLY_KIND_ORDER[a.kind] - SUPPLY_KIND_ORDER[b.kind]
    || Number(b.held >= b.qty) - Number(a.held >= a.qty)
    || b.held - a.held
    || b.points - a.points
    || a.oreId.localeCompare(b.oreId));
  // Cap per category (4 food, 4 ore, 4 wood) so holding many fish kinds never crowds out ore or wood.
  const perKind: Record<GuildSupplyKind, number> = { food: 0, ore: 0, wood: 0 };
  const selectedOptions = bagOptions.filter(option => {
    if (perKind[option.kind] >= 4) return false;
    perKind[option.kind] += 1;
    return true;
  });
  return {
    week,
    food: Math.min(GUILD_SUPPLY_GOAL, totals.food),
    ore: Math.min(GUILD_SUPPLY_GOAL, totals.ore),
    wood: Math.min(GUILD_SUPPLY_GOAL, totals.wood),
    goal: GUILD_SUPPLY_GOAL,
    hpBonusPct: bonus.hpPct,
    damageBonusPct: bonus.damagePct,
    armorBonusPct: bonus.armorPct,
    dailySealsEarned,
    dailySealsCap: GUILD_SUPPLY_DAILY_SEALS_CAP,
    bagOptions: selectedOptions,
  };
}

interface StoredSkirmishSummary {
  opponentName: string;
  outcome: "VICTORY" | "DEFEAT" | "DRAW";
  seals: number;
  hallFund: number;
  scoreGain: number;
  at: string;
  reportJson: string;
}

/** Runs a daily 3v3 member skirmish against another guild without changing main guild Elo. */
export function runGuildSkirmishFor(
  ctx: Ctx,
  params: {
    identity: Identity;
    opponentId: bigint;
    teamFor: (guildId: bigint, lineup: any[]) => GuildFighter[];
    powerFor: (identity: Identity) => number;
    addGuildScore: (guildId: bigint, scoreGain: number) => void;
  },
) {
  const member = ctx.db.guildMember.identity.find(params.identity);
  if (!member) throw new SenderError("Join a guild first.");
  const guild = ctx.db.guild.id.find(member.guildId);
  if (!guild) throw new SenderError("Guild no longer exists.");
  if (guild.id === params.opponentId) throw new SenderError("Choose another guild to skirmish.");
  const opponent = ctx.db.guild.id.find(params.opponentId);
  if (!opponent) throw new SenderError("That guild no longer exists.");

  const micros = nowMicros(ctx);
  const day = guildDay(micros);
  const week = guildWeek(micros);
  const existing = ctx.db.playerGuildSkirmish.identity.find(params.identity);
  if (existing && existing.day === day) {
    throw new SenderError("You have already completed your daily skirmish today.");
  }

  const ownMembers = [...ctx.db.guildMember.guildId.filter(guild.id)]
    .map(row => ({ row, identity: row.identity.toHexString(), power: params.powerFor(row.identity) }));
  const oppMembers = [...ctx.db.guildMember.guildId.filter(opponent.id)]
    .map(row => ({ row, identity: row.identity.toHexString(), power: params.powerFor(row.identity) }));
  if (!ownMembers.length || !oppMembers.length) throw new SenderError("Both guilds need members to skirmish.");

  const attSquad = pickSkirmishRoster(ownMembers, { leadIdentity: params.identity.toHexString() });
  const targetAvgPower = attSquad.reduce((sum, entry) => sum + entry.power, 0) / Math.max(1, attSquad.length);
  const defSquad = pickSkirmishRoster(oppMembers, { targetAvgPower });

  const attTotals = guildSupplyTotalsFor(ctx, guild.id, week);
  const defTotals = guildSupplyTotalsFor(ctx, opponent.id, week);
  const attacking = applyGuildSupplies(params.teamFor(guild.id, attSquad.map(entry => entry.row)), attTotals);
  const defending = applyGuildSupplies(params.teamFor(opponent.id, defSquad.map(entry => entry.row)), defTotals);

  const result = resolveGuildBattle(attacking, defending, undefined, undefined, {
    attackerFormation: guildFormationShapeFor(ctx, guild.id),
    defenderFormation: guildFormationShapeFor(ctx, opponent.id),
  });
  const seals = result.outcome === "VICTORY"
    ? GUILD_SKIRMISH_WIN_SEALS
    : result.outcome === "DRAW"
      ? GUILD_SKIRMISH_DRAW_SEALS
      : GUILD_SKIRMISH_LOSS_SEALS;
  const hallFund = result.outcome === "VICTORY" ? GUILD_SKIRMISH_WIN_HALL_FUND : GUILD_SKIRMISH_LOSS_HALL_FUND;
  const rawScore = result.outcome === "VICTORY" ? 2 : result.outcome === "DRAW" ? 1 : 0;

  // Enforce the daily guild skirmish score cap (+6/guild/day).
  const sKey = skirmishDayKey(day, guild.id);
  const guildDayRow = ctx.db.guildSkirmishDay.key.find(sKey);
  const earnedScoreToday = guildDayRow?.scoreEarned ?? 0;
  const scoreGain = Math.max(0, Math.min(rawScore, GUILD_SKIRMISH_DAILY_SCORE_CAP - earnedScoreToday));
  if (scoreGain > 0) {
    if (guildDayRow) ctx.db.guildSkirmishDay.key.update({ ...guildDayRow, scoreEarned: earnedScoreToday + scoreGain });
    else ctx.db.guildSkirmishDay.insert({ key: sKey, guildId: guild.id, day, scoreEarned: scoreGain });
    params.addGuildScore(guild.id, scoreGain);
  }

  addGuildSeals(ctx, params.identity, seals);
  creditGuildHallDirect(ctx, guild.id, hallFund);

  const report: GuildSnapshot["battles"][number] = {
    id: `skirmish-${day}`,
    attackerId: String(guild.id),
    defenderId: String(opponent.id),
    attacker: `${guild.name} (3v3)`,
    defender: `${opponent.name} (3v3)`,
    at: String(micros),
    result,
    rewards: {
      attackerRatingDelta: 0,
      defenderRatingDelta: 0,
      attackerSeals: seals,
      defenderSeals: 0,
      attackerHallFund: hallFund,
      defenderHallFund: 0,
    },
  };
  const summary: StoredSkirmishSummary = {
    opponentName: opponent.name,
    outcome: result.outcome,
    seals,
    hallFund,
    scoreGain,
    at: String(micros),
    reportJson: JSON.stringify(report),
  };
  const row = { identity: params.identity, day, guildId: guild.id, lastReportJson: JSON.stringify(summary) };
  if (existing) ctx.db.playerGuildSkirmish.identity.update(row);
  else ctx.db.playerGuildSkirmish.insert(row);
}

export function guildSkirmishViewFor(ctx: Ctx, identity: Identity, guildId: bigint): GuildSkirmishView {
  const day = guildDay(nowMicros(ctx));
  const row = ctx.db.playerGuildSkirmish?.identity.find(identity);
  const guildDayRow = ctx.db.guildSkirmishDay?.key.find(skirmishDayKey(day, guildId));
  let lastSkirmish: GuildSkirmishView["lastSkirmish"] = null;
  if (row?.lastReportJson && row.guildId === guildId) {
    try {
      lastSkirmish = JSON.parse(row.lastReportJson) as StoredSkirmishSummary;
    } catch {
      lastSkirmish = null;
    }
  }
  return {
    usedToday: Boolean(row && row.day === day),
    guildScoreToday: guildDayRow?.scoreEarned ?? 0,
    guildScoreCap: GUILD_SKIRMISH_DAILY_SCORE_CAP,
    lastSkirmish,
  };
}

function ensureWeeklyBonusRow(ctx: Ctx, guildId: bigint, defaultRank: GuildRankId = "bronze") {
  const existing = ctx.db.guildWeeklyBonus.guildId.find(guildId);
  if (existing) return existing;
  return ctx.db.guildWeeklyBonus.insert({
    guildId,
    week: 0,
    bonusId: "",
    bestRank: defaultRank,
    totalWins: 0,
    totalBattles: 0,
  });
}

export function recordGuildBattleTrophy(ctx: Ctx, guildId: bigint, currentRank: GuildRankId, won: boolean) {
  if (!ctx.db.guildWeeklyBonus) return;
  const row = ensureWeeklyBonusRow(ctx, guildId, currentRank);
  const prevBest = guildRankById(row.bestRank).id;
  ctx.db.guildWeeklyBonus.guildId.update({
    ...row,
    bestRank: higherGuildRank(prevBest, currentRank),
    totalWins: row.totalWins + (won ? 1 : 0),
    totalBattles: row.totalBattles + 1,
  });
}

export function setGuildWeeklyBonusFor(ctx: Ctx, identity: Identity, bonusId: string, currentBattles: number, currentRank: GuildRankId) {
  const def = guildWeeklyBonusById(bonusId);
  if (!def) throw new SenderError("Choose a valid Weekly Guild Bonus.");
  const member = ctx.db.guildMember.identity.find(identity);
  if (!member) throw new SenderError("Join a guild first.");
  const guild = ctx.db.guild.id.find(member.guildId);
  if (!guild) throw new SenderError("Guild no longer exists.");
  const allowed = guild.leader.equals(identity) || member.vicePresident || isGuildCaptain(ctx, identity);
  if (!allowed) throw new SenderError("Only the President, Vice President, or Captain can pick the Weekly Bonus.");
  if (currentBattles < GUILD_WEEKLY_BONUS_MIN_BATTLES) {
    throw new SenderError(`Fight ${GUILD_WEEKLY_BONUS_MIN_BATTLES - currentBattles} more guild battle${GUILD_WEEKLY_BONUS_MIN_BATTLES - currentBattles === 1 ? "" : "s"} this week to unlock the Weekly Bonus.`);
  }
  const week = guildWeek(nowMicros(ctx));
  const row = ensureWeeklyBonusRow(ctx, guild.id, currentRank);
  ctx.db.guildWeeklyBonus.guildId.update({
    ...row,
    week,
    bonusId: def.id,
    bestRank: higherGuildRank(guildRankById(row.bestRank).id, currentRank),
  });
}

export function guildWeeklyBonusViewFor(
  ctx: Ctx,
  guildId: bigint,
  battlesCount: number,
  canChoose: boolean,
): GuildWeeklyBonusView {
  const week = guildWeek(nowMicros(ctx));
  const row = ctx.db.guildWeeklyBonus?.guildId.find(guildId);
  const activeDef = row && row.week === week ? guildWeeklyBonusById(row.bonusId) : null;
  const unlocked = battlesCount >= GUILD_WEEKLY_BONUS_MIN_BATTLES;
  return {
    unlocked,
    battlesCount,
    battlesNeeded: GUILD_WEEKLY_BONUS_MIN_BATTLES,
    activeId: activeDef?.id ?? null,
    activeLabel: activeDef?.label ?? null,
    activeSummary: activeDef?.summary ?? null,
    canChoose,
    options: GUILD_WEEKLY_BONUSES.map(entry => ({ id: entry.id, label: entry.label, summary: entry.summary })),
  };
}

export function guildTrophyViewFor(ctx: Ctx, guildId: bigint, currentRank: GuildRankId): GuildTrophyView {
  const row = ctx.db.guildWeeklyBonus?.guildId.find(guildId);
  const bestRank = row ? higherGuildRank(guildRankById(row.bestRank).id, currentRank) : currentRank;
  return guildTrophyView(bestRank, row?.totalWins ?? 0, row?.totalBattles ?? 0);
}

export function guildFormationShapeFor(ctx: Ctx, guildId: bigint): GuildFormationShape {
  return normalizeGuildFormationShape(ctx.db.guildFormation?.guildId.find(guildId)?.shape);
}

export function setGuildFormationFor(ctx: Ctx, identity: Identity, shapeRaw: string) {
  if (!isGuildFormationShape(shapeRaw)) throw new SenderError("Choose a valid formation shape.");
  const member = ctx.db.guildMember.identity.find(identity);
  if (!member) throw new SenderError("Join a guild first.");
  const guild = ctx.db.guild.id.find(member.guildId);
  if (!guild) throw new SenderError("Guild no longer exists.");
  const allowed = guild.leader.equals(identity) || member.vicePresident || isGuildCaptain(ctx, identity);
  if (!allowed) throw new SenderError("Only the President, Vice President, or Captain can set the formation.");
  const existing = ctx.db.guildFormation.guildId.find(guild.id);
  if (existing) ctx.db.guildFormation.guildId.update({ guildId: guild.id, shape: shapeRaw });
  else ctx.db.guildFormation.insert({ guildId: guild.id, shape: shapeRaw });
}

export function deleteGuildCoopState(ctx: Ctx, guildId: bigint) {
  ctx.db.guildWeeklyBonus?.guildId.delete(guildId);
  ctx.db.guildFormation?.guildId.delete(guildId);
  if (ctx.db.guildOfficer) {
    for (const row of [...ctx.db.guildOfficer.guildId.filter(guildId)]) {
      ctx.db.guildOfficer.identity.delete(row.identity);
    }
  }
  if (ctx.db.guildSupplies) {
    for (const row of [...ctx.db.guildSupplies.guildId.filter(guildId)]) {
      ctx.db.guildSupplies.key.delete(row.key);
    }
  }
  if (ctx.db.guildSkirmishDay) {
    for (const row of [...ctx.db.guildSkirmishDay.guildId.filter(guildId)]) {
      ctx.db.guildSkirmishDay.key.delete(row.key);
    }
  }
}

export function removeGuildCoopAccount(ctx: Ctx, identity: Identity) {
  ctx.db.guildOfficer?.identity.delete(identity);
  ctx.db.playerGuildSupplyDay?.identity.delete(identity);
  ctx.db.playerGuildSkirmish?.identity.delete(identity);
}

export function mergeGuildCoopAccount(ctx: Ctx, guest: Identity, accountIdentity: Identity) {
  const guestOfficer = ctx.db.guildOfficer?.identity.find(guest);
  if (guestOfficer) {
    ctx.db.guildOfficer.identity.delete(guest);
    const accMember = ctx.db.guildMember.identity.find(accountIdentity);
    if (accMember && accMember.guildId === guestOfficer.guildId && !ctx.db.guildOfficer.identity.find(accountIdentity)) {
      ctx.db.guildOfficer.insert({ identity: accountIdentity, guildId: guestOfficer.guildId, role: guestOfficer.role });
    }
  }
  const guestSupplyDay = ctx.db.playerGuildSupplyDay?.identity.find(guest);
  if (guestSupplyDay) {
    ctx.db.playerGuildSupplyDay.identity.delete(guest);
    const accSupplyDay = ctx.db.playerGuildSupplyDay.identity.find(accountIdentity);
    if (!accSupplyDay || guestSupplyDay.day > accSupplyDay.day) {
      const next = { identity: accountIdentity, day: guestSupplyDay.day, sealsEarned: guestSupplyDay.sealsEarned };
      if (accSupplyDay) ctx.db.playerGuildSupplyDay.identity.update(next);
      else ctx.db.playerGuildSupplyDay.insert(next);
    } else if (guestSupplyDay.day === accSupplyDay.day) {
      ctx.db.playerGuildSupplyDay.identity.update({
        ...accSupplyDay,
        sealsEarned: Math.min(GUILD_SUPPLY_DAILY_SEALS_CAP, Math.max(accSupplyDay.sealsEarned, guestSupplyDay.sealsEarned)),
      });
    }
  }
  const guestSkirmish = ctx.db.playerGuildSkirmish?.identity.find(guest);
  if (guestSkirmish) {
    ctx.db.playerGuildSkirmish.identity.delete(guest);
    const accSkirmish = ctx.db.playerGuildSkirmish.identity.find(accountIdentity);
    if (!accSkirmish || guestSkirmish.day > accSkirmish.day) {
      const next = { ...guestSkirmish, identity: accountIdentity };
      if (accSkirmish) ctx.db.playerGuildSkirmish.identity.update(next);
      else ctx.db.playerGuildSkirmish.insert(next);
    }
  }
}

/** Developer/owner helper: clears today's guild battle attack counters, challenged opponents, and daily skirmish locks. Pass guildId=0n to reset every guild. */
export function resetGuildDailyBattlesFor(ctx: Ctx, guildId: bigint) {
  const all = guildId === 0n;
  const guilds = all ? [...ctx.db.guild.iter()] : [ctx.db.guild.id.find(guildId)].filter(Boolean);
  for (const guild of guilds) {
    ctx.db.guild.id.update({ ...guild, attacks: 0, opponents: "[]" });
    if (ctx.db.guildSkirmishDay) {
      for (const row of [...ctx.db.guildSkirmishDay.guildId.filter(guild.id)]) {
        if (row.scoreEarned !== 0) ctx.db.guildSkirmishDay.key.update({ ...row, scoreEarned: 0 });
      }
    }
    for (const member of [...ctx.db.guildMember.guildId.filter(guild.id)]) {
      const account = ctx.db.guildAccount?.identity.find(member.identity);
      if (account && (account.lastAttackDay !== 0 || account.attackGuild !== 0n)) {
        ctx.db.guildAccount.identity.update({ ...account, lastAttackDay: 0, attackGuild: 0n });
      }
      const skirmish = ctx.db.playerGuildSkirmish?.identity.find(member.identity);
      if (skirmish && skirmish.day !== 0) {
        ctx.db.playerGuildSkirmish.identity.update({ ...skirmish, day: 0 });
      }
    }
  }
  if (all) {
    for (const account of [...(ctx.db.guildAccount?.iter() ?? [])]) {
      if (account.lastAttackDay !== 0 || account.attackGuild !== 0n) {
        ctx.db.guildAccount.identity.update({ ...account, lastAttackDay: 0, attackGuild: 0n });
      }
    }
    for (const skirmish of [...(ctx.db.playerGuildSkirmish?.iter() ?? [])]) {
      if (skirmish.day !== 0) ctx.db.playerGuildSkirmish.identity.update({ ...skirmish, day: 0 });
    }
  }
}
