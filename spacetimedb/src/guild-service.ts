import { guildAdmissionAction, guildRequestOnly } from "./guild-admissions";
import { removeMessageReactions } from "./chat-reactions";
import { guildNameModerationReason } from "./chat-moderation";
import { syncGuildTag } from "./player-name-tags";
import { questDay, questWeek } from "../../shared/weekly-quests";
import type { Identity } from "spacetimedb";
import { Range, SenderError } from "spacetimedb/server";
import type { ModuleReducerCtx } from "./index";
import type { DuelFighter } from "../../shared/duel-combat";
import { truePower, truePowerScore } from "../../shared/true-power";
import {
  GUILD_EMBLEMS, GUILD_MEMBER_LIMIT, GUILD_DAILY_ATTACKS, GUILD_DAY_MICROS,
  GUILD_RANKING_LIMIT, guildDay, guildWeek, normalizeGuildName, resolveGuildBattle,
  type GuildFighter, type GuildMemberWarSummary, type GuildSnapshot, type GuildStanding, type GuildWarSetupView,
} from "../../shared/guilds";
import { applyGuildRally, guildOpponentPreview } from "../../shared/guild-league";
import { applyGuildSupplies, GUILD_SUPPLY_GOAL } from "../../shared/guild-coop";
import { parseGuildHallLevels } from "../../shared/guild-hall";
import { isWholeGuildBattle } from "../../shared/guild-combat";
import type { GuildCrossingSummary } from "../../shared/guild-crossing";
import {
  clearGuildOfficer, deleteGuildCoopState, donateGuildSupplyFor, guildFormationShapeFor, guildOfficersOf,
  guildSkirmishViewFor, guildSuppliesViewFor, guildSupplyTotalsFor, guildTrophyViewFor,
  guildWeeklyBonusViewFor, isGuildCaptain, mergeGuildCoopAccount, recordGuildBattleTrophy,
  removeGuildCoopAccount, runGuildSkirmishFor, setGuildFormationFor, setGuildOfficerFor, setGuildWeeklyBonusFor,
} from "./guild-coop";
import {
  buyGuildShopItemFor, claimGuildWeeklyRewardFor, deleteGuildLeague,
  guildLeagueInfo, guildSealsFor, guildShopViewFor, guildWeeklyRewardViewFor,
  mergeGuildLeagueAccount, removeGuildLeagueAccount, settleGuildBattleRewards,
} from "./guild-league";

type Ctx = ModuleReducerCtx;
type Guild = NonNullable<ReturnType<Ctx["db"]["guild"]["id"]["find"]>>;
type Member = NonNullable<ReturnType<Ctx["db"]["guildMember"]["identity"]["find"]>>;
const key = (identity: Identity) => identity.toHexString();
const now = (ctx: Ctx) => ctx.timestamp.microsSinceUnixEpoch;
function fail(message: string): never { throw new SenderError(message); }
const weekPrefix = (week: number) => `${String(week).padStart(10, "0")}:`;
const rankKey = (guild: Guild) => `${weekPrefix(guild.week)}${String(999 - guild.score).padStart(3, "0")}:${String(999 - guild.wins).padStart(3, "0")}:${String(guild.battles).padStart(3, "0")}:${String(guild.id).padStart(20, "0")}`;
const standing = (ctx: Ctx, guild: Guild): GuildStanding => {
  const league = guildLeagueInfo(ctx, guild.id, guild.members);
  return {
    id: String(guild.id), name: guild.name, emblem: guild.emblem, members: guild.members,
    score: guild.score, wins: guild.wins, battles: guild.battles,
    rating: league.rating, rank: league.rank, sizeGroup: league.sizeGroup,
  };
};
function members(ctx: Ctx, guildId: bigint) { return [...ctx.db.guildMember.guildId.filter(guildId)]; }
function requireMember(ctx: Ctx) {
  return ctx.db.guildMember.identity.find(ctx.sender) ?? fail("Join a guild first.");
}
function requireLeader(ctx: Ctx) {
  const member = requireMember(ctx);
  const guild = ctx.db.guild.id.find(member.guildId) ?? fail("Guild no longer exists.");
  if (!guild.leader.equals(ctx.sender)) fail("Only the guild President can do this.");
  return guild;
}
function currentGuild(ctx: Ctx, guild: Guild) {
  const week = guildWeek(now(ctx)), day = guildDay(now(ctx));
  return { ...guild,
    ...(guild.week === week ? {} : { week, score: 0, wins: 0, battles: 0 }),
    ...(guild.attackDay === day ? {} : { attackDay: day, attacks: 0, opponents: "[]" }),
  };
}
function account(ctx: Ctx, identity: Identity) {
  return ctx.db.guildAccount.identity.find(identity) ?? ctx.db.guildAccount.insert({ identity,
    joinAfter: 0n, lastAttackDay: 0, attackGuild: 0n });
}
function assertCanJoin(ctx: Ctx, identity = ctx.sender) {
  if (ctx.db.guildMember.identity.find(identity)) fail("Leave your current guild first.");
  const previous = account(ctx, identity);
  if (previous.joinAfter !== 0n) ctx.db.guildAccount.identity.update({ ...previous, joinAfter: 0n });
}
function writeRanking(ctx: Ctx, guild: Guild) {
  ctx.db.guildRank.guildId.delete(guild.id);
  const currentStanding = standing(ctx, guild);
  if (guild.members && guild.battles) ctx.db.guildRank.insert({ guildId: guild.id,
    rankKey: rankKey(guild), payload: JSON.stringify(currentStanding) });
  const week = guildWeek(now(ctx)), prefix = weekPrefix(week);
  // The host chains transaction-local index rows before committed B-tree rows.
  // Only this guild's rank changes per operation. Include it separately, then
  // read 50 other committed candidates before sorting the at-most-51 records.
  const entries: GuildStanding[] = guild.members && guild.battles && guild.week === week ? [currentStanding] : [];
  let committed = 0;
  for (const row of ctx.db.guildRank.rankKey.filter(new Range(
    { tag: "included", value: prefix }, { tag: "excluded", value: `${prefix}~` },
  ))) {
    if (row.guildId === guild.id) continue;
    entries.push(JSON.parse(row.payload));
    if (++committed === GUILD_RANKING_LIMIT) break;
  }
  entries.sort((a, b) => b.score - a.score || b.wins - a.wins || a.battles - b.battles || (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
  const cached = { id: 0, week, entries: JSON.stringify(entries.slice(0, GUILD_RANKING_LIMIT)) };
  if (ctx.db.guildStanding.id.find(0)) ctx.db.guildStanding.id.update(cached);
  else ctx.db.guildStanding.insert(cached);
}
function deleteReport(ctx: Ctx, reportKey: string) {
  // A report has at most forty participant references; prune them with the report.
  for (const ref of ctx.db.guildReportParticipant.reportKey.filter(reportKey)) ctx.db.guildReportParticipant.key.delete(ref.key);
  ctx.db.guildBattleReport.key.delete(reportKey);
}
function anonymizeAccountReports(ctx: Ctx, identity: Identity) {
  // Follow only this account's indexed references, including old guilds and the
  // opponent's report copies. Never scan unrelated reports or guild histories.
  for (const ref of ctx.db.guildReportParticipant.identity.filter(identity)) {
    const row = ctx.db.guildBattleReport.key.find(ref.reportKey);
    if (row) {
      const report: GuildSnapshot["battles"][number] = JSON.parse(row.payload);
      if (ref.side === "attacker" || ref.side === "defender") {
        if (isWholeGuildBattle(report.result)) {
          const actor = (ref.side === "attacker" ? report.result.attackers : report.result.defenders)[ref.round];
          if (actor) { actor.name = "Deleted player"; actor.identity = ""; }
        } else if ("rounds" in report.result) {
          const round = report.result.rounds[ref.round];
          if (round) round[ref.side] = "Deleted player";
        }
        ctx.db.guildBattleReport.key.update({ ...row, payload: JSON.stringify(report) });
      }
    }
    ctx.db.guildReportParticipant.key.delete(ref.key);
  }
}
/** `onRemoved` hears of every member who goes, and whether the guild went with them (guild-hall.ts sends them out of its hall). */
type MemberRemoved = (ctx: Ctx, identity: Identity, guildId: bigint, guildDeleted: boolean) => void;
function weekBattlesCount(ctx: Ctx, guild: Guild) {
  const row = ctx.db.guildLeague?.guildId.find(guild.id);
  const leagueBattles = row && row.activeWeek === guild.week ? row.activeWeekBattles : 0;
  return Math.max(guild.battles, leagueBattles);
}
function removeMember(ctx: Ctx, member: Member, onRemoved?: MemberRemoved) {
  const guild = ctx.db.guild.id.find(member.guildId);
  const deleted = Boolean(guild) && guild!.members <= 1;
  ctx.db.guildMember.identity.delete(member.identity);
  clearGuildOfficer(ctx, member.identity);
  // Kept so a change of heart this week costs nothing: see insertMember.
  const left = { identity: member.identity, guildId: member.guildId, joinedAt: member.joinedAt, leftWeek: questWeek(questDay(now(ctx))) };
  if (ctx.db.guildRejoin.identity.find(member.identity)) ctx.db.guildRejoin.identity.update(left); else ctx.db.guildRejoin.insert(left);
  syncGuildTag(ctx, member.identity);
  const previous = account(ctx, member.identity);
  ctx.db.guildAccount.identity.update({ ...previous, joinAfter: 0n });
  onRemoved?.(ctx, member.identity, member.guildId, deleted || !guild);
  if (!guild) return;
  if (guild.members <= 1) {
    ctx.db.guild.id.delete(guild.id);
    deleteGuildLeague(ctx, guild.id);
    deleteGuildCoopState(ctx, guild.id);
    ctx.db.guildAdmissionPolicy.guildId.delete(guild.id);
    for (const row of ctx.db.guildJoinRequest.guildId.filter(guild.id)) ctx.db.guildJoinRequest.identity.delete(row.identity);
    for (const row of ctx.db.socialGuildInvite.guildId.filter(guild.id)) ctx.db.socialGuildInvite.id.delete(row.id);
    for (const row of ctx.db.socialMessage.conversation.filter(`guild:${guild.id}`)) { removeMessageReactions(ctx, "social", row.id); ctx.db.socialMessage.id.delete(row.id); }
    for (const row of ctx.db.guildBattleReport.guildId.filter(guild.id)) deleteReport(ctx, row.key);
    writeRanking(ctx, { ...guild, members: 0 });
    return;
  }
  const remaining = members(ctx, guild.id).sort((a, b) => Number(b.vicePresident) - Number(a.vicePresident)
    || (a.joinedAt < b.joinedAt ? -1 : a.joinedAt > b.joinedAt ? 1 : key(a.identity).localeCompare(key(b.identity))));
  const updated = { ...currentGuild(ctx, guild), members: guild.members - 1,
    champions: guild.champions - Number(member.champion),
    leader: guild.leader.equals(member.identity) ? remaining[0].identity : guild.leader };
  ctx.db.guild.id.update(updated);
  if (guild.leader.equals(member.identity) && remaining[0].vicePresident) {
    ctx.db.guildMember.identity.update({ ...remaining[0], vicePresident: false });
  }
  if (guild.leader.equals(member.identity)) {
    clearGuildOfficer(ctx, remaining[0].identity);
    for (const row of ctx.db.socialGuildInvite.guildId.filter(guild.id)) ctx.db.socialGuildInvite.id.delete(row.id);
  }
  writeRanking(ctx, updated);
}
function validateFighter(fighter: DuelFighter) {
  if (Object.values(fighter).some(value => !Number.isFinite(value) || value < 0) || fighter.maxHp <= 0 || fighter.attackRate < .05) fail("A member's combat stats are unavailable.");
}
/** Root wrappers authenticate the controlling session. Every battle snapshots all
 * current members from persisted stats; clients cannot submit fighters/results. */
export function createGuildService(deps: { fighterFor(ctx: Ctx, identity: Identity, persistPeak?: boolean): Omit<GuildFighter, "identity">;
  powerFor?: (ctx: Ctx, identity: Identity) => number;
  prestigeFor?: (ctx: Ctx, identity: Identity) => number;
  profileFor?: (ctx: Ctx, identity: Identity) => { displayName: string; profileIcon: number } | undefined;
  presenceFor?: (ctx: Ctx, identity: Identity) => { online: boolean; lastSeenAtMs: number };
  /** Daily quest standing for the Guild window's member list (daily-quests.ts). */
  questFor?: (ctx: Ctx, identity: Identity, guildId: bigint) => { questsDone: number; questsTotal: number; questsOpen: number; questsTaken: number; questsCollected: number; questPoints: number; joinedThisWeek?: boolean };
  /** A new member's quests from this week that counted for no guild move to theirs (daily-quests.ts). */
  onJoin?: (ctx: Ctx, identity: Identity) => void;
  /** Whether the viewer may collect members' quests this week and how many more. */
  questCollect?: (ctx: Ctx, identity: Identity) => { ready: boolean; left: number; pool: number; poolSize: number };
  /** This week's Glass Crossing cooperative challenge summary. */
  crossingFor?: (ctx: Ctx, identity: Identity, guildId: bigint, memberCount: number) => GuildCrossingSummary;
  /** Per-member War Setup summary & viewer's War Setup picker state (guild-war-roster.ts). */
  warSummaryFor?: (ctx: Ctx, identity: Identity) => GuildMemberWarSummary;
  warSetupViewFor?: (ctx: Ctx, identity: Identity) => GuildWarSetupView;
  setWarSetup?: (ctx: Ctx, identity: Identity, args: { buildSlot: number; formation: string; doctrine: string }) => void;
  removeWarSetup?: (ctx: Ctx, identity: Identity) => void;
  mergeWarSetup?: (ctx: Ctx, guest: Identity, accountIdentity: Identity) => void;
  announceBattle?: (ctx: Ctx, report: GuildSnapshot["battles"][number]) => void;
  /** Whether a battle has been posted to chat, by its replay key ("attackerId:battleId"). */
  battleShared?: (ctx: Ctx, replayKey: string) => boolean;
  /** A member left or was removed; whether the guild was deleted with them. */
  onMemberRemoved?: MemberRemoved }) {
  function team(ctx: Ctx, guildId: bigint, lineup = members(ctx, guildId)): GuildFighter[] {
    const roster = [...lineup].sort((a, b) => key(a.identity).localeCompare(key(b.identity)));
    if (!roster.length) fail("Both guilds need members to battle.");
    if (roster.some(member => member.eligibleAt > now(ctx))) fail("A member is not yet eligible for guild battles.");
    return roster.map(member => {
      // Keep matchmaking ratings out of new reports, including on clients that
      // still apply the old hit bonus whenever both ratings are present.
      const { truePower: _rating, ...snapshot } = deps.fighterFor(ctx, member.identity, true);
      validateFighter(snapshot.fighter);
      return { ...snapshot, identity: key(member.identity) };
    });
  }
  function insertMember(ctx: Ctx, guildId: bigint, identity = ctx.sender) {
    const { name } = deps.fighterFor(ctx, identity);
    ctx.db.guildJoinRequest.identity.delete(identity);
    // Back in the guild they left this quest week: they keep the join time they had, and with it this
    // week's guild bonus, which goes only to members from before the week began (players lost it by rejoining).
    const left = ctx.db.guildRejoin.identity.find(identity);
    const rejoined = left && left.guildId === guildId && left.leftWeek === questWeek(questDay(now(ctx)));
    if (left) ctx.db.guildRejoin.identity.delete(identity);
    ctx.db.guildMember.insert({ identity, guildId, name, joinedAt: rejoined ? left.joinedAt : now(ctx),
      eligibleAt: now(ctx), champion: false, fighter: "", power: 0, vicePresident: false });
    syncGuildTag(ctx, identity);
    deps.onJoin?.(ctx, identity);
  }
  function joinApproved(ctx: Ctx, guildId: bigint, identity: Identity) {
    assertCanJoin(ctx, identity);
    const guild = ctx.db.guild.id.find(guildId) ?? fail("Guild no longer exists.");
    if (guild.members >= GUILD_MEMBER_LIMIT) fail("This guild is full.");
    insertMember(ctx, guildId, identity);
    const updated = { ...currentGuild(ctx, guild), members: guild.members + 1 };
    ctx.db.guild.id.update(updated); writeRanking(ctx, updated);
  }
  return {
    admission(ctx: Ctx, action: string, guildId: bigint, identity: Identity, note = "") { guildAdmissionAction(ctx, action, guildId, identity, joinApproved, note); },
    create(ctx: Ctx, value: string) {
      assertCanJoin(ctx);
      let normalized: ReturnType<typeof normalizeGuildName>;
      try { normalized = normalizeGuildName(value); } catch (error) { return fail((error as Error).message); }
      const blocked = guildNameModerationReason(normalized.name);
      if (blocked) fail("That guild name is not allowed.");
      if (ctx.db.guild.nameKey.find(normalized.nameKey)) fail("That guild name is already taken.");
      const guild = ctx.db.guild.insert({ id: 0n, directoryId: 0n, emblem: -1, ...normalized, leader: ctx.sender, members: 1,
        champions: 0, week: guildWeek(now(ctx)), score: 0, wins: 0, battles: 0,
        attackDay: guildDay(now(ctx)), attacks: 0, opponents: "[]" });
      ctx.db.guild.id.update({ ...guild, directoryId: guild.id });
      insertMember(ctx, guild.id);
    },
    join(ctx: Ctx, guildId: bigint) {
      if (guildRequestOnly(ctx, guildId)) fail("This guild requires a join request.");
      joinApproved(ctx, guildId, ctx.sender);
    },
    /** An officer's invitation is the guild's approval: it skips a request-only guild's queue. */
    joinInvited(ctx: Ctx, guildId: bigint) { joinApproved(ctx, guildId, ctx.sender); },
    leave(ctx: Ctx) { removeMember(ctx, requireMember(ctx), deps.onMemberRemoved); },
    kick(ctx: Ctx, identity: Identity) {
      const guild = requireLeader(ctx);
      if (ctx.sender.equals(identity)) fail("Use Leave guild to leave or appoint a new President first.");
      const member = ctx.db.guildMember.identity.find(identity);
      if (!member || member.guildId !== guild.id) fail("That player is not in your guild.");
      removeMember(ctx, member, deps.onMemberRemoved);
    },
    transfer(ctx: Ctx, identity: Identity) {
      const guild = requireLeader(ctx);
      const member = ctx.db.guildMember.identity.find(identity);
      if (!member || member.guildId !== guild.id) fail("Choose a member of your guild.");
      ctx.db.guild.id.update({ ...guild, leader: identity });
      if (member.vicePresident) ctx.db.guildMember.identity.update({ ...member, vicePresident: false });
      clearGuildOfficer(ctx, identity);
      for (const row of ctx.db.socialGuildInvite.guildId.filter(guild.id)) ctx.db.socialGuildInvite.id.delete(row.id);
    },
    setVicePresident(ctx: Ctx, identity: Identity, enabled: boolean) {
      const guild = requireLeader(ctx);
      const member = ctx.db.guildMember.identity.find(identity);
      if (!member || member.guildId !== guild.id) fail("Choose a member of your guild.");
      if (guild.leader.equals(identity)) fail("The President cannot also be Vice President.");
      if (enabled) {
        clearGuildOfficer(ctx, identity);
        for (const previous of members(ctx, guild.id)) {
          if (previous.vicePresident && !previous.identity.equals(identity)) {
            ctx.db.guildMember.identity.update({ ...previous, vicePresident: false });
          }
        }
      }
      ctx.db.guildMember.identity.update({ ...member, vicePresident: enabled });
    },
    setOfficer(ctx: Ctx, identity: Identity, role: string, enabled: boolean) {
      setGuildOfficerFor(ctx, identity, role, enabled);
    },
    donateSupply(ctx: Ctx, oreId: string) {
      donateGuildSupplyFor(ctx, ctx.sender, oreId);
    },
    skirmish(ctx: Ctx, opponentId: bigint) {
      runGuildSkirmishFor(ctx, {
        identity: ctx.sender,
        opponentId,
        teamFor: (guildId, lineup) => team(ctx, guildId, lineup),
        powerFor: (identity) => deps.fighterFor(ctx, identity).truePower ?? truePower(deps.powerFor?.(ctx, identity) ?? 0),
        addGuildScore: (guildId, scoreGain) => {
          const row = ctx.db.guild.id.find(guildId);
          if (!row) return;
          const updated = { ...currentGuild(ctx, row), score: currentGuild(ctx, row).score + scoreGain };
          ctx.db.guild.id.update(updated);
          writeRanking(ctx, updated);
        },
      });
    },
    setWeeklyBonus(ctx: Ctx, bonusId: string) {
      const member = requireMember(ctx);
      const stored = ctx.db.guild.id.find(member.guildId) ?? fail("Guild no longer exists.");
      const guild = currentGuild(ctx, stored);
      const league = guildLeagueInfo(ctx, guild.id, guild.members);
      setGuildWeeklyBonusFor(ctx, ctx.sender, bonusId, weekBattlesCount(ctx, guild), league.rank);
    },
    setFormation(ctx: Ctx, shape: string) {
      setGuildFormationFor(ctx, ctx.sender, shape);
    },
    challenge(ctx: Ctx, opponentId: bigint) {
      const member = requireMember(ctx);
      const stored = ctx.db.guild.id.find(member.guildId) ?? fail("Guild no longer exists.");
      if (!stored.leader.equals(ctx.sender) && !member.vicePresident && !isGuildCaptain(ctx, ctx.sender)) {
        fail("Only the President, Vice President, or Captain can start battles.");
      }
      const guild = currentGuild(ctx, stored);
      if (guild.id === opponentId) fail("Challenge another guild.");
      const opponent = ctx.db.guild.id.find(opponentId) ?? fail("That guild no longer exists.");
      if (guild.attacks >= GUILD_DAILY_ATTACKS) fail("Your guild has used its three attacks today.");
      const opponents: string[] = JSON.parse(guild.opponents);
      if (opponents.includes(String(opponentId))) fail("You have already challenged this guild today.");
      const day = guildDay(now(ctx));
      // A member who already attacked for another guild today sits this battle
      // out; the rest of the guild still fights. One recruit must not stop a
      // guild from attacking, nor make the leader kick someone to find out who.
      const actors = members(ctx, guild.id).filter(member => {
        const participation = account(ctx, member.identity);
        return !(participation.lastAttackDay === day && participation.attackGuild !== 0n && participation.attackGuild !== guild.id);
      });
      if (!actors.length) fail("Every member has already attacked with another guild today.");
      const defenderRoster = members(ctx, opponent.id);
      const attackerLeague = guildLeagueInfo(ctx, guild.id, actors.length);
      const defenderLeague = guildLeagueInfo(ctx, opponent.id, defenderRoster.length);
      const attacking = applyGuildSupplies(
        applyGuildRally(team(ctx, guild.id, actors), attackerLeague.rallyActive),
        guildSupplyTotalsFor(ctx, guild.id, guild.week),
      );
      const defending = applyGuildSupplies(
        applyGuildRally(team(ctx, opponent.id, defenderRoster), defenderLeague.rallyActive),
        guildSupplyTotalsFor(ctx, opponent.id, guild.week),
      );
      const participatingIdentities = new Map([...actors, ...defenderRoster]
        .map(member => [key(member.identity), member.identity]));
      const result = resolveGuildBattle(attacking, defending, undefined, undefined, {
        attackerFormation: guildFormationShapeFor(ctx, guild.id),
        defenderFormation: guildFormationShapeFor(ctx, opponent.id),
      });
      const rewards = settleGuildBattleRewards(ctx, {
        attackerGuildId: guild.id,
        defenderGuildId: opponent.id,
        attackerMembers: actors.map(member => member.identity),
        defenderMembers: defenderRoster.map(member => member.identity),
        outcome: result.outcome,
        attackerRally: attackerLeague.rallyActive,
        defenderRally: defenderLeague.rallyActive,
      });
      recordGuildBattleTrophy(ctx, guild.id, guildLeagueInfo(ctx, guild.id, actors.length).rank, result.outcome === "VICTORY");
      recordGuildBattleTrophy(ctx, opponent.id, guildLeagueInfo(ctx, opponent.id, defenderRoster.length).rank, result.outcome === "DEFEAT");
      for (const member of actors) ctx.db.guildAccount.identity.update({ ...account(ctx, member.identity), lastAttackDay: day, attackGuild: guild.id });
      const updated = { ...guild, attacks: guild.attacks + 1, opponents: JSON.stringify([...opponents, String(opponentId)]),
        score: guild.score + (result.outcome === "VICTORY" ? 3 : result.outcome === "DRAW" ? 1 : 0),
        wins: guild.wins + Number(result.outcome === "VICTORY"), battles: guild.battles + 1 };
      ctx.db.guild.id.update(updated);
      writeRanking(ctx, updated);
      const currentOpponent = currentGuild(ctx, opponent);
      if (currentOpponent.battles > 0) writeRanking(ctx, currentOpponent);
      const previous = ctx.db.guildBattleCounter.id.find(0);
      const sequence = (previous?.next ?? 0n) + 1n;
      if (previous) ctx.db.guildBattleCounter.id.update({ id: 0, next: sequence });
      else ctx.db.guildBattleCounter.insert({ id: 0, next: sequence });
      const report: GuildSnapshot["battles"][number] = { id: String(sequence), attackerId: String(guild.id),
        defenderId: String(opponent.id), attacker: guild.name, defender: opponent.name, at: String(now(ctx)), result, rewards };
      for (const guildId of [guild.id, opponent.id]) {
        const history = [...ctx.db.guildBattleReport.guildId.filter(guildId)].sort((a, b) => a.sequence < b.sequence ? -1 : 1);
        // Global sequence modulo ten would evict unfairly when unrelated guilds fight.
        if (history.length >= 10) deleteReport(ctx, history[0].key);
        const reportKey = `${guildId}:${sequence}`;
        ctx.db.guildBattleReport.insert({ key: reportKey, guildId, sequence, payload: JSON.stringify(report) });
        for (const [side, lineup] of [["attacker", attacking], ["defender", defending]] as const) {
          lineup.forEach((member, round) => ctx.db.guildReportParticipant.insert({
            key: `${reportKey}:${side}:${round}`, reportKey, side, round,
            identity: participatingIdentities.get(member.identity)!,
          }));
        }
      }
      // Results are not posted on their own; a member shares one from the report (shareBattle).
    },
    /**
     * Posts a battle to the Guilds chat, once. Any member of either guild can
     * share it from their report; a second share of the same battle is refused.
     */
    shareBattle(ctx: Ctx, battleId: string) {
      const member = requireMember(ctx);
      if (!/^\d{1,20}$/.test(battleId)) fail("Choose a battle report.");
      const row = ctx.db.guildBattleReport.key.find(`${member.guildId}:${battleId}`) ?? fail("That battle report is no longer available.");
      const report: GuildSnapshot["battles"][number] = JSON.parse(row.payload);
      if (deps.battleShared?.(ctx, `${report.attackerId}:${report.id}`)) fail("This battle has already been shared.");
      deps.announceBattle?.(ctx, report);
    },
    setEmblem(ctx: Ctx, emblem: number) {
      const member = requireMember(ctx);
      const guild = ctx.db.guild.id.find(member.guildId) ?? fail("Guild no longer exists.");
      if (!guild.leader.equals(ctx.sender) && !member.vicePresident) fail("Only the President or Vice President can change the badge.");
      if (!Number.isInteger(emblem) || emblem < 0 || emblem >= GUILD_EMBLEMS.length) fail("Choose a valid guild badge.");
      const updated = { ...currentGuild(ctx, guild), emblem };
      ctx.db.guild.id.update(updated);
      writeRanking(ctx, updated);
    },
    setWarSetup(ctx: Ctx, buildSlot: number, formation: string, doctrine: string) {
      requireMember(ctx);
      if (!deps.setWarSetup) fail("War setup is unavailable.");
      deps.setWarSetup(ctx, ctx.sender, { buildSlot, formation, doctrine });
    },
    buyShopItem(ctx: Ctx, itemId: string) {
      buyGuildShopItemFor(ctx, ctx.sender, itemId);
    },
    claimWeeklyReward(ctx: Ctx) {
      claimGuildWeeklyRewardFor(ctx, ctx.sender);
    },
    /**
     * The two guilds' names and badges, for a battle shared in chat to show
     * beside them (-1: a guild that never chose one, or is gone). Only a
     * battle already shared is answered.
     */
    battleBadges(ctx: Ctx, reportKey: string) {
      if (!/^\d{1,20}:\d{1,20}$/.test(reportKey) || !deps.battleShared?.(ctx, reportKey)) fail("This battle was not shared.");
      const row = ctx.db.guildBattleReport.key.find(reportKey) ?? fail("This battle report is no longer available.");
      const report: GuildSnapshot["battles"][number] = JSON.parse(row.payload);
      const badge = (id: string) => /^\d{1,20}$/.test(id) ? ctx.db.guild.id.find(BigInt(id))?.emblem ?? -1 : -1;
      return [{ name: report.attacker, emblem: badge(report.attackerId) }, { name: report.defender, emblem: badge(report.defenderId) }];
    },
    preview(ctx: Ctx, guildId: bigint) {
      const stored = ctx.db.guild.id.find(guildId) ?? fail("Guild no longer exists.");
      const guild = currentGuild(ctx, stored), roster = members(ctx, guildId);
      const league = guildLeagueInfo(ctx, guild.id, roster.length);
      const officers = guildOfficersOf(ctx, guild.id);
      const hallRow = ctx.db.guildHall?.guildId.find(guild.id) ?? null;
      const supplyTotals = guildSupplyTotalsFor(ctx, guild.id, guildWeek(now(ctx)));
      return { id: String(guild.id), name: guild.name, emblem: guild.emblem, requestOnly: guildRequestOnly(ctx, guild.id), leader: key(guild.leader), score: guild.score,
        rating: league.rating, rank: league.rank, sizeGroup: league.sizeGroup,
        vicePresident: roster.find(row => row.vicePresident)?.identity.toHexString() ?? null,
        captain: officers.captain,
        steward: officers.steward,
        trophies: guildTrophyViewFor(ctx, guild.id, league.rank),
        formation: guildFormationShapeFor(ctx, guild.id),
        hall: { fund: hallRow?.fund ?? 0, levels: parseGuildHallLevels(hallRow?.levels) },
        supplies: {
          food: Math.min(GUILD_SUPPLY_GOAL, supplyTotals.food),
          ore: Math.min(GUILD_SUPPLY_GOAL, supplyTotals.ore),
          wood: Math.min(GUILD_SUPPLY_GOAL, supplyTotals.wood),
          goal: GUILD_SUPPLY_GOAL,
        },
        members: roster.map(row => {
          const profile = deps.profileFor?.(ctx, row.identity);
          return { identity: key(row.identity), name: profile?.displayName ?? row.name,
            power: deps.powerFor?.(ctx, row.identity) ?? 0, prestige: deps.prestigeFor?.(ctx, row.identity) ?? 0, profileIcon: profile?.profileIcon ?? 0, eligibleAt: String(row.eligibleAt),
            ...deps.presenceFor?.(ctx, row.identity) };
        }) };
    },
    snapshot(ctx: Ctx, afterId = 0n, signedIn = true, byPower = false): GuildSnapshot {
      const member = ctx.db.guildMember.identity.find(ctx.sender);
      const stored = member ? ctx.db.guild.id.find(member.guildId) : null;
      const guild = stored ? currentGuild(ctx, stored) : null;
      const roster = guild ? members(ctx, guild.id) : [];
      const memberPowers = new Map<string, number>();
      const memberPower = (identity: Identity) => {
        const id = key(identity);
        if (!memberPowers.has(id)) memberPowers.set(id, deps.powerFor?.(ctx, identity) ?? 0);
        return memberPowers.get(id)!;
      };
      const powers = new Map<bigint, number>();
      const totalPower = (guildId: bigint) => {
        if (!powers.has(guildId)) {
          const lineup = guildId === guild?.id ? roster : members(ctx, guildId);
          powers.set(guildId, lineup.reduce((sum, row) => sum + truePowerScore(memberPower(row.identity)), 0));
        }
        return powers.get(guildId)!;
      };
      const week = guildWeek(now(ctx));
      const cache = ctx.db.guildStanding.id.find(0);
      const ownLeague = guild ? guildLeagueInfo(ctx, guild.id, roster.length) : null;
      const directory: GuildSnapshot["directory"] = [];
      const challengedToday = new Set<string>(guild ? JSON.parse(guild.opponents) : []);
      let nextPage: string | null = null;
      // Only explicit opponent searches rank all guilds. Normal directory reads remain bounded.
      const matchDistanceFor = (row: Guild) => {
        if (!ownLeague || !guild) return 0;
        const other = guildLeagueInfo(ctx, row.id, row.members);
        return guildOpponentPreview(ownLeague.rating, other.rating, roster.length, row.members).matchDistance;
      };
      const ranked = byPower ? [...ctx.db.guild.iter()].filter(row => row.id !== guild?.id).sort((a, b) =>
        matchDistanceFor(a) - matchDistanceFor(b) || totalPower(b.id) - totalPower(a.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) : [];
      const rows = byPower ? ranked.slice(afterId ? Math.max(0, ranked.findIndex(row => row.id === afterId) + 1) : 0)
        : ctx.db.guild.directoryId.filter(new Range({ tag: "excluded", value: afterId }));
      for (const row of rows) {
        if (directory.length === 20) { nextPage = directory[19].id; break; }
        const other = guildLeagueInfo(ctx, row.id, row.members);
        const preview = ownLeague && guild ? guildOpponentPreview(ownLeague.rating, other.rating, roster.length, row.members) : null;
        directory.push({
          id: String(row.id), name: row.name, emblem: row.emblem, requestOnly: guildRequestOnly(ctx, row.id),
          members: row.members, totalPower: totalPower(row.id), challengedToday: challengedToday.has(String(row.id)),
          rating: other.rating, rank: other.rank, sizeGroup: other.sizeGroup,
          ...(preview ? { winSeals: preview.winSeals, hallFund: preview.hallFund, upset: preview.upset, fairMatch: preview.fairMatch, weakTarget: preview.weakTarget } : {}),
        });
      }
      return { identity: key(ctx.sender), serverNow: String(now(ctx)), week,
        nextWeekAt: String(BigInt((week + 1) * 7 - 3) * GUILD_DAY_MICROS),
        joinAfter: "0", signedIn,
        seals: guildSealsFor(ctx, ctx.sender),
        weeklyReward: guildWeeklyRewardViewFor(ctx, ctx.sender, guild?.id ?? null),
        shop: guildShopViewFor(ctx, ctx.sender),
        pendingRequest: (() => { const row = ctx.db.guildJoinRequest.identity.find(ctx.sender); return row ? { guildId: String(row.guildId), name: ctx.db.guild.id.find(row.guildId)?.name ?? "Guild" } : null; })(),
        guild: guild ? (() => {
          const officers = guildOfficersOf(ctx, guild.id);
          const canChooseBonus = guild.leader.equals(ctx.sender) || Boolean(member?.vicePresident) || isGuildCaptain(ctx, ctx.sender);
          return { id: String(guild.id), name: guild.name, emblem: guild.emblem, requestOnly: guildRequestOnly(ctx, guild.id), leader: key(guild.leader),
          vicePresident: roster.find(row => row.vicePresident)?.identity.toHexString() ?? null,
          captain: officers.captain,
          steward: officers.steward,
          attacksRemaining: GUILD_DAILY_ATTACKS - guild.attacks, score: guild.score,
          rating: ownLeague!.rating, rank: ownLeague!.rank, sizeGroup: ownLeague!.sizeGroup,
          lossStreak: ownLeague!.lossStreak, rallyActive: ownLeague!.rallyActive,
          totalPower: totalPower(guild.id),
          supplies: guildSuppliesViewFor(ctx, ctx.sender, guild.id),
          skirmish: guildSkirmishViewFor(ctx, ctx.sender, guild.id),
          weeklyBonus: guildWeeklyBonusViewFor(ctx, guild.id, weekBattlesCount(ctx, guild), canChooseBonus),
          trophies: guildTrophyViewFor(ctx, guild.id, ownLeague!.rank),
          formation: guildFormationShapeFor(ctx, guild.id),
          requests: [...ctx.db.guildJoinRequest.guildId.filter(guild.id)].sort((a, b) => a.requestedAt < b.requestedAt ? -1 : 1).map(row => ({
            identity: key(row.identity), name: deps.profileFor?.(ctx, row.identity)?.displayName ?? deps.fighterFor(ctx, row.identity).name,
            power: memberPower(row.identity), prestige: deps.prestigeFor?.(ctx, row.identity) ?? 0,
            profileIcon: deps.profileFor?.(ctx, row.identity)?.profileIcon ?? 0, requestedAt: String(row.requestedAt),
            ...deps.presenceFor?.(ctx, row.identity),
          })),
          // Repair old join-time names on read with one indexed profile lookup;
          // Reuse power reads from the directory totals.
          members: roster.map(row => {
            const profile = deps.profileFor?.(ctx, row.identity);
            return { identity: key(row.identity), name: profile?.displayName ?? row.name,
              power: memberPower(row.identity), prestige: deps.prestigeFor?.(ctx, row.identity) ?? 0, profileIcon: profile?.profileIcon ?? 0, eligibleAt: String(row.eligibleAt),
              ...deps.presenceFor?.(ctx, row.identity), ...deps.questFor?.(ctx, row.identity, guild.id),
              ...(deps.warSummaryFor ? { warSetup: deps.warSummaryFor(ctx, row.identity) } : {}) };
          }),
          questCollect: deps.questCollect?.(ctx, ctx.sender) ?? null,
          crossing: deps.crossingFor?.(ctx, ctx.sender, guild.id, roster.length) ?? null,
          warSetup: deps.warSetupViewFor?.(ctx, ctx.sender) ?? null };
        })() : null,
        directory, nextPage, standings: cache?.week === week ? JSON.parse(cache.entries) : [],
        battles: guild ? [...ctx.db.guildBattleReport.guildId.filter(guild.id)]
          .sort((a, b) => a.sequence > b.sequence ? -1 : 1).map(row => {
            const report = JSON.parse(row.payload);
            return { ...report, shared: deps.battleShared?.(ctx, `${report.attackerId}:${report.id}`) ?? false };
          }) : [] };
    },
    removeAccount(ctx: Ctx, identity: Identity) {
      ctx.db.guildJoinRequest.identity.delete(identity);
      anonymizeAccountReports(ctx, identity);
      const member = ctx.db.guildMember.identity.find(identity);
      if (member) removeMember(ctx, member, deps.onMemberRemoved);
      ctx.db.guildAccount.identity.delete(identity);
      deps.removeWarSetup?.(ctx, identity);
      removeGuildLeagueAccount(ctx, identity);
      removeGuildCoopAccount(ctx, identity);
    },
    mergeGuest(ctx: Ctx, guest: Identity, accountIdentity: Identity) {
      const pending = ctx.db.guildJoinRequest.identity.find(guest);
      if (pending) {
        ctx.db.guildJoinRequest.identity.delete(guest);
        if (!ctx.db.guildJoinRequest.identity.find(accountIdentity) && !ctx.db.guildMember.identity.find(accountIdentity)) ctx.db.guildJoinRequest.insert({ ...pending, identity: accountIdentity });
      }
      const guestMember = ctx.db.guildMember.identity.find(guest);
      const accountMember = ctx.db.guildMember.identity.find(accountIdentity);
      const guestHistory = ctx.db.guildAccount.identity.find(guest);
      const previous = account(ctx, accountIdentity);
      if (guestMember && !accountMember) {
        ctx.db.guildMember.identity.delete(guest);
        ctx.db.guildMember.insert({ ...guestMember, identity: accountIdentity, name: deps.fighterFor(ctx, accountIdentity).name });
        const guild = ctx.db.guild.id.find(guestMember.guildId);
        if (guild?.leader.equals(guest)) ctx.db.guild.id.update({ ...guild, leader: accountIdentity });
      } else if (guestMember) removeMember(ctx, guestMember, deps.onMemberRemoved);
      if (ctx.db.guildMember.identity.find(accountIdentity)) ctx.db.guildJoinRequest.identity.delete(accountIdentity);
      // Keep the stricter cooldown/most recent attack history after linking.
      const history = guestHistory && guestHistory.lastAttackDay > previous.lastAttackDay ? guestHistory : previous;
      const conflictingAttacks = guestHistory && guestHistory.lastAttackDay === previous.lastAttackDay
        && guestHistory.lastAttackDay === guildDay(now(ctx)) && guestHistory.attackGuild !== 0n && previous.attackGuild !== 0n
        && guestHistory.attackGuild !== previous.attackGuild;
      ctx.db.guildAccount.identity.update({ ...previous, lastAttackDay: history.lastAttackDay, attackGuild: conflictingAttacks ? 18_446_744_073_709_551_615n : history.attackGuild,
        joinAfter: 0n });
      ctx.db.guildAccount.identity.delete(guest);
      for (const ref of ctx.db.guildReportParticipant.identity.filter(guest)) {
        const row = ctx.db.guildBattleReport.key.find(ref.reportKey);
        if (row) {
          const report: GuildSnapshot["battles"][number] = JSON.parse(row.payload);
          if (isWholeGuildBattle(report.result)) {
            const member = (ref.side === "attacker" ? report.result.attackers : report.result.defenders)[ref.round];
            if (member) member.identity = key(accountIdentity);
            ctx.db.guildBattleReport.key.update({ ...row, payload: JSON.stringify(report) });
          }
        }
        ctx.db.guildReportParticipant.key.update({ ...ref, identity: accountIdentity });
      }
      deps.mergeWarSetup?.(ctx, guest, accountIdentity);
      mergeGuildLeagueAccount(ctx, guest, accountIdentity);
      mergeGuildCoopAccount(ctx, guest, accountIdentity);
      ctx.db.playerNameTag.identity.delete(guest);
      syncGuildTag(ctx, accountIdentity);
    },
  };
}
