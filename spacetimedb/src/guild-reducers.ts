import { t, SenderError } from "spacetimedb/server";
import type spacetimedbType from "./index";
import type { ModuleReducerCtx } from "./index";
import type { createGuildService } from "./guild-service";
import { GUILD_CREATION_MIN_POWER } from "../../shared/guilds";
import { truePowerScore } from "../../shared/true-power";
import { readPlayerProgress } from "./wide-stats";
import { isDatabaseOwnerIdentity, requireDeveloper } from "./session-guards";
import { resetGuildDailyBattlesFor } from "./guild-coop";

export function registerGuildReducers(spacetimedb: typeof spacetimedbType, deps: {
  guildService: ReturnType<typeof createGuildService>;
  requireGuildPlayer: (ctx: ModuleReducerCtx) => void;
  requireGuildConnection: (ctx: ModuleReducerCtx) => void;
  effectivePowerForProgress: (ctx: ModuleReducerCtx, progress: NonNullable<ReturnType<ModuleReducerCtx["db"]["playerProgress"]["identity"]["find"]>>) => number;
  isPublicDisplayNameAllowed: (name: string) => boolean;
}) {
  const { guildService, requireGuildPlayer, effectivePowerForProgress, isPublicDisplayNameAllowed } = deps;
const createGuild = spacetimedb.reducer({ name: t.string() }, (ctx, { name }) => {
  requireGuildPlayer(ctx);
  const progress = readPlayerProgress(ctx, ctx.sender);
  const required = truePowerScore(GUILD_CREATION_MIN_POWER);
  // Keep the exact unlock. Scores within a point of the boundary round together.
  if (!progress || effectivePowerForProgress(ctx, progress) < GUILD_CREATION_MIN_POWER) {
    throw new SenderError(`Reach ${required} True Power to create a guild.`);
  }
  if (!isPublicDisplayNameAllowed(name)) throw new SenderError("Choose a different guild name.");
  guildService.create(ctx, name);
});
const joinGuild = spacetimedb.reducer({ guildId: t.u64() }, (ctx, { guildId }) => { requireGuildPlayer(ctx); guildService.join(ctx, guildId); });
const leaveGuild = spacetimedb.reducer((ctx) => { requireGuildPlayer(ctx); guildService.leave(ctx); });
const transferGuildLeadership = spacetimedb.reducer({ identity: t.identity() }, (ctx, { identity }) => { requireGuildPlayer(ctx); guildService.transfer(ctx, identity); });
const setGuildVicePresident = spacetimedb.reducer({ identity: t.identity(), enabled: t.bool() }, (ctx, { identity, enabled }) => { requireGuildPlayer(ctx); guildService.setVicePresident(ctx, identity, enabled); });
const setGuildOfficer = spacetimedb.reducer({ identity: t.identity(), role: t.string(), enabled: t.bool() }, (ctx, { identity, role, enabled }) => { requireGuildPlayer(ctx); guildService.setOfficer(ctx, identity, role, enabled); });
const donateGuildSupply = spacetimedb.reducer({ oreId: t.string() }, (ctx, { oreId }) => { requireGuildPlayer(ctx); guildService.donateSupply(ctx, oreId); });
const skirmishGuild = spacetimedb.reducer({ opponentGuildId: t.u64() }, (ctx, { opponentGuildId }) => { requireGuildPlayer(ctx); guildService.skirmish(ctx, opponentGuildId); });
const setGuildWeeklyBonus = spacetimedb.reducer({ bonusId: t.string() }, (ctx, { bonusId }) => { requireGuildPlayer(ctx); guildService.setWeeklyBonus(ctx, bonusId); });
const setGuildFormation = spacetimedb.reducer({ shape: t.string() }, (ctx, { shape }) => { requireGuildPlayer(ctx); guildService.setFormation(ctx, shape); });
const setGuildEmblem = spacetimedb.reducer({ emblem: t.u8() }, (ctx, { emblem }) => { requireGuildPlayer(ctx); guildService.setEmblem(ctx, emblem); });
const setGuildWarSetup = spacetimedb.reducer({ buildSlot: t.i8(), formation: t.string(), doctrine: t.string() }, (ctx, { buildSlot, formation, doctrine }) => { requireGuildPlayer(ctx); guildService.setWarSetup(ctx, buildSlot, formation, doctrine); });
const buyGuildShopItem = spacetimedb.reducer({ itemId: t.string() }, (ctx, { itemId }) => { requireGuildPlayer(ctx); guildService.buyShopItem(ctx, itemId); });
const claimGuildWeeklyReward = spacetimedb.reducer({}, (ctx) => { requireGuildPlayer(ctx); guildService.claimWeeklyReward(ctx); });
const kickGuildMember = spacetimedb.reducer({ identity: t.identity() }, (ctx, { identity }) => { requireGuildPlayer(ctx); guildService.kick(ctx, identity); });
const challengeGuild = spacetimedb.reducer({ opponentGuildId: t.u64() }, (ctx, { opponentGuildId }) => { requireGuildPlayer(ctx); guildService.challenge(ctx, opponentGuildId); });
const shareGuildBattle = spacetimedb.reducer({ battleId: t.string() }, (ctx, { battleId }) => { requireGuildPlayer(ctx); guildService.shareBattle(ctx, battleId); });
const guildAdmission = spacetimedb.reducer({ action: t.string(), guildId: t.u64(), identity: t.identity(), note: t.string() }, (ctx, { action, guildId, identity, note }) => { requireGuildPlayer(ctx); guildService.admission(ctx, action, guildId, identity, note); });
const devResetGuildDailyBattles = spacetimedb.reducer({ guildId: t.u64() }, (ctx, { guildId }) => {
  if (!isDatabaseOwnerIdentity(ctx.sender)) requireDeveloper(ctx, "dev_reset_guild_daily_battles");
  resetGuildDailyBattlesFor(ctx, guildId);
});
/** Both guilds' names and badges, for chat to show beside a battle a member shared. */
const getGuildBattleBadges = spacetimedb.procedure({ reportKey: t.string() }, t.string(), (ctx, { reportKey }) => ctx.withTx(tx => {
  deps.requireGuildConnection(tx);
  return JSON.stringify(guildService.battleBadges(tx, reportKey));
}));
  return { createGuild, joinGuild, leaveGuild, transferGuildLeadership, setGuildVicePresident, setGuildOfficer, donateGuildSupply, skirmishGuild, setGuildWeeklyBonus, setGuildFormation, setGuildEmblem, setGuildWarSetup, buyGuildShopItem, claimGuildWeeklyReward, kickGuildMember, challengeGuild, guildAdmission, shareGuildBattle, devResetGuildDailyBattles, getGuildBattleBadges };
}
