import { guildWeeklyBonusById } from "../../shared/guild-coop";
import { guildHallBonus, parseGuildHallLevels, type GuildHallPart } from "../../shared/guild-hall";
import { guildWeek } from "../../shared/guilds";

/** Active Weekly Guild Bonus for a specific guild and hall part (0 if none or expired). Safe in views without ctx.timestamp. */
export function activeGuildWeeklyBonusForGuild(ctx: any, guildId: bigint | null | undefined, part: GuildHallPart): number {
  if (guildId === undefined || guildId === null || !ctx.db.guildWeeklyBonus) return 0;
  const row = ctx.db.guildWeeklyBonus.guildId.find(guildId);
  if (!row || !row.bonusId) return 0;
  const micros = ctx.timestamp?.microsSinceUnixEpoch;
  if (micros !== undefined && row.week !== guildWeek(micros)) return 0;
  const def = guildWeeklyBonusById(row.bonusId);
  return def && def.hallPart === part ? def.value : 0;
}

/** A member's bonus from their guild hall's upgrade plus any active Weekly Guild Bonus; 0 outside a guild. */
export function guildHallBonusFor(ctx: any, identity: any, part: GuildHallPart) {
  const guildId = ctx.db.guildMember.identity.find(identity)?.guildId;
  return guildHallBonusForGuild(ctx, guildId, part);
}

/** Combined guild hall + Weekly Guild Bonus for a known guildId. */
export function guildHallBonusForGuild(ctx: any, guildId: bigint | null | undefined, part: GuildHallPart) {
  if (guildId === undefined || guildId === null) return 0;
  const levels = guildHallLevelsOf(ctx, guildId);
  return (levels ? guildHallBonus(levels, part) : 0) + activeGuildWeeklyBonusForGuild(ctx, guildId, part);
}

/** A guild's hall upgrades, for a caller that already knows the guild and wants several parts; null without a hall. */
export function guildHallLevelsOf(ctx: any, guildId: bigint | null | undefined) {
  if (guildId === undefined || guildId === null) return null;
  const row = ctx.db.guildHall.guildId.find(guildId);
  return row ? parseGuildHallLevels(row.levels) : null;
}

/** Card factors with the Courtyard's chance of an extra ore or log added. */
export function withCourtyardFind<T extends { oreFind: number; logFind: number }>(ctx: any, identity: any, cards: T): T {
  const find = guildHallBonusFor(ctx, identity, "courtyard");
  return find ? { ...cards, oreFind: cards.oreFind + find, logFind: cards.logFind + find } : cards;
}

/** A whole number of points with `share` more, the fraction kept as a chance, so small amounts still gain. */
export const withBonusShare = (points: number, share: number, random: () => number) =>
  share > 0 ? Math.floor(points * (1 + share) + random()) : points;
