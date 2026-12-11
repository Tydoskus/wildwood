import { awardDrops } from "./enemy-loot-award";
import { FISHING_TREASURE_BOOST_DURATION_MS, FISHING_TREASURE_BOOST_MULTIPLIER, fishingTimeFactor, rollFishingTreasure } from "../../shared/fishing-treasures";
import { FISHING_FILTER_MAIL_ID } from "../../shared/mailbox";
import { touchCombatProfile, keepsCombatProfile } from "./combat-profile";
import { SenderError, table, t } from "spacetimedb/server";
import type { Identity } from "spacetimedb";
import type spacetimedbType from "./index";
import {
  FISHING_MOVE_GRACE_MS, FISHING_RATE_SLACK, FISHING_SERVER_REACH, FISHING_SPOTS, GUILD_POND_SERVER_REACH, GUILD_POND_SPOT,
  fishingCatchSeconds, fishingLevel, fishingSpotAt, normalizeFishingExperience, rollFish,
} from "../../shared/fishing";
import { GUILD_HALL_POND, guildHallBonus, guildHallGuildId, isGuildHallMap, parseGuildHallLevels } from "../../shared/guild-hall";
import type { OreId } from "../../shared/refine";
import { TOWN_FEET_OFFSET } from "../../shared/town";
import { isTownMap } from "./town";
import { withinStationReach } from "./door-reach";
import { readPlayerProgress } from "./wide-stats";
import { addOres, oreCountsFor } from "./item-refine";
import { extraCopiesOf } from "./equipment-copies";
import { bagCapacityFor } from "./bag-capacity";
import { roomForOres } from "../../shared/ore-bag";
import { toolBonusYield } from "../../shared/tools";
import type { MiningDeps } from "./mining";
import { equippedFields, millisOf } from "./gather-batch";
import { toolLevelFor } from "./tools";
import { guildHallBonusFor } from "./guild-hall-bonus";
import { guildHallMember } from "./guild-hall";
import { serverBoostGatherMultiplierAt } from "./server-boost-tables";
import {
  fishingTimeFactorWithResearch, fishingTreasureMultiplierWithResearch, fishingXpMultiplierWithResearch, fishingYieldBonusWithResearch,
} from "../../shared/utility-research";
import { researchRankFor } from "./research-rank";
import { fortuneGatherBonusInPlay } from "./prestige";

/**
 * Fishing (shared/fishing.ts): a player's Fishing experience and their last catch, in a private table read through
 * the caller's own view; the level is copied to a public table for profiles. Fish go into the bag as ores do and can be cooked.
 * Fishing treasures use the same equipment award and full-bag handling as other gear.
 *
 * No player_fishing row means no fish caught yet: level 1, no experience. `fishCaught` counts up with every catch,
 * so the client can tell a new one from the row it found on connect; `lastFish` says which fish that was.
 */
export const playerFishing = table({ name: "player_fishing", public: false }, {
  identity: t.identity().primaryKey(),
  experience: t.u32(),
  fishCaught: t.u32(),
  lastCatchAt: t.timestamp(),
  lastFish: t.string(),
});

/** Each player's Fishing level, public, for profiles; writeFishingLevel keeps it in step. */
export const playerFishingLevel = table({ name: "player_fishing_level", public: true }, {
  identity: t.identity().primaryKey(),
  level: t.u32(),
});

type Ctx = any;
const U32_MAX = 4_294_967_295;

/** Copies a player's Fishing level to player_fishing_level, or removes it with no row. */
export function writeFishingLevel(ctx: Ctx, identity: Identity) {
  const row = ctx.db.playerFishing.identity.find(identity), level = ctx.db.playerFishingLevel.identity.find(identity);
  if (!row) { if (level) ctx.db.playerFishingLevel.identity.delete(identity); return; }
  const reached = fishingLevel(row.experience);
  if (!level) ctx.db.playerFishingLevel.insert({ identity, level: reached });
  else if (level.level !== reached) ctx.db.playerFishingLevel.identity.update({ identity, level: reached });
}

/** Reset Save and a deleted account take Fishing. Prestige keeps it. */
export function removeFishingData(ctx: Ctx, identity: Identity) {
  if (ctx.db.playerFishing.identity.find(identity)) ctx.db.playerFishing.identity.delete(identity);
  writeFishingLevel(ctx, identity);
}

/** A guest's save replaces the account's on link, Fishing with it. */
export function mergeFishingData(ctx: Ctx, guest: Identity, account: Identity) {
  removeFishingData(ctx, account);
  const fishing = ctx.db.playerFishing.identity.find(guest);
  if (!fishing) return;
  ctx.db.playerFishing.identity.delete(guest);
  ctx.db.playerFishing.insert({ ...fishing, identity: account });
  writeFishingLevel(ctx, guest);
  writeFishingLevel(ctx, account);
}

/** Temporary 2x fishing treasure rate for 24h after the leftover loot-filter apology mail lands (Migration 69). */
export function fishingTreasureBoostMultiplierAt(ctx: Ctx, nowMs: number) {
  const letter = ctx.db.mailboxLetter?.id.find(FISHING_FILTER_MAIL_ID);
  if (!letter) return 1;
  const startMs = millisOf(letter.createdAt);
  return nowMs >= startMs && nowMs < startMs + FISHING_TREASURE_BOOST_DURATION_MS ? FISHING_TREASURE_BOOST_MULTIPLIER : 1;
}

/** Whether the spot stood at this site now, or a moment ago: a catch may land just after the spot moved on. */
function spotWasAt(spot: number, site: number, nowMs: number) {
  return fishingSpotAt(spot, nowMs).site === site || fishingSpotAt(spot, nowMs - FISHING_MOVE_GRACE_MS).site === site;
}

/**
 * One catch: from where the server last heard the player stood (with the walk since), within reach of a spot's
 * site while the spot is there, and no sooner than the wait for a bite after their last catch.
 */
export function catchFishFor(ctx: Ctx, args: { spot: number; site: number }, deps: MiningDeps) {
  const player = deps.requireControllingPlayer(ctx);
  const nowMs = millisOf(ctx.timestamp);
  let pondLevel = 0, pondBonus = 0;
  if (args.spot === GUILD_POND_SPOT && args.site === 0) {
    if (!isGuildHallMap(player.mapId)) {
      throw new SenderError("There is no fishing pond here.");
    }
    if (!guildHallMember(ctx, ctx.sender, player.mapId)) {
      throw new SenderError("Only this guild's members can fish in this pond.");
    }
    const hall = ctx.db.guildHall.guildId.find(guildHallGuildId(player.mapId));
    const levels = parseGuildHallLevels(hall?.levels);
    pondLevel = levels.pond;
    if (pondLevel < 1) throw new SenderError("Your guild hall does not have a Fishing Pond yet.");
    pondBonus = guildHallBonus(levels, "pond");
    if (!withinStationReach(ctx, player, { x: GUILD_HALL_POND.x, y: GUILD_HALL_POND.y - TOWN_FEET_OFFSET }, GUILD_POND_SERVER_REACH)) {
      throw new SenderError("Walk up to the fishing pond first.");
    }
  } else {
    const spot = FISHING_SPOTS[args.spot], point = spot?.sites[args.site];
    if (!spot || !point || !Number.isInteger(args.spot) || !Number.isInteger(args.site)) throw new SenderError("There is no fishing spot there.");
    if (!spotWasAt(args.spot, args.site, nowMs)) throw new SenderError("The fishing spot moved.");
    if (!isTownMap(player.mapId) || !withinStationReach(ctx, player, { x: point.x, y: point.y - TOWN_FEET_OFFSET }, FISHING_SERVER_REACH)) {
      throw new SenderError("Walk up to the fishing spot first.");
    }
  }
  if (deps.activeDuelFor(ctx, ctx.sender)) throw new SenderError("Finish your duel first.");
  const row = ctx.db.playerFishing.identity.find(ctx.sender), experience = normalizeFishingExperience(row?.experience);
  const sinceMicros = row ? Number(ctx.timestamp.microsSinceUnixEpoch - row.lastCatchAt.microsSinceUnixEpoch) : Infinity;
  const progress = readPlayerProgress(ctx, ctx.sender);
  const rod = toolLevelFor(ctx, ctx.sender, "rod");
  const fishingSpeedRank = researchRankFor(ctx, ctx.sender, "fishingSpeed");
  const timeFactor = fishingTimeFactor(progress?.equippedHead, progress?.equippedChest)
    * fishingTimeFactorWithResearch(fishingSpeedRank) / (1 + pondBonus);
  if (sinceMicros < fishingCatchSeconds(experience, rod) * timeFactor * FISHING_RATE_SLACK * 1_000_000) throw new SenderError("Still fishing.");
  // A fish not held yet needs a free bag slot; with none, one of the kinds already held bites instead.
  const ores = oreCountsFor(ctx, ctx.sender), held = (fishId: string) => (ores[fishId as OreId] ?? 0) > 0;
  const rarityBoost = pondLevel * .75;
  let fish = rollFish(experience, ctx.random(), undefined, rarityBoost);
  if (fish && !held(fish.id)) {
    const { room } = roomForOres({
      owned: progress && deps.inventoryForProgress ? deps.inventoryForProgress(progress) : [], equipped: progress ? equippedFields(progress) : [],
      extraCopies: extraCopiesOf(ctx, ctx.sender).length, ores, capacity: bagCapacityFor(ctx, ctx.sender),
    }, [fish.id]);
    if (!room) fish = rollFish(experience, ctx.random(), candidate => held(candidate.id), rarityBoost);
  }
  if (!fish) throw new SenderError("Your bag is full. Free a slot for your fish.");
  const extraChance = guildHallBonusFor(ctx, ctx.sender, "courtyard")
    + fortuneGatherBonusInPlay(ctx, ctx.sender)
    + fishingYieldBonusWithResearch(researchRankFor(ctx, ctx.sender, "fishingYield"));
  const extra = (rod > 0 ? toolBonusYield(rod, ctx.random()) : 0) + (extraChance > 0 && ctx.random() < extraChance ? 1 : 0);
  const boost = serverBoostGatherMultiplierAt(ctx, nowMs);
  addOres(ctx, ctx.sender, fish.id, (1 + extra) * boost);
  const treasureBoost = fishingTreasureBoostMultiplierAt(ctx, nowMs)
    * fishingTreasureMultiplierWithResearch(researchRankFor(ctx, ctx.sender, "fishingTreasure"));
  const treasure = rollFishingTreasure(fishingLevel(experience), ctx.random() / ((1 + pondBonus) * treasureBoost));
  if (treasure) {
    awardDrops(ctx, new Map([[treasure.id, 1]]));
    touchCombatProfile(ctx, ctx.sender);
  }
  const xpMult = fishingXpMultiplierWithResearch(researchRankFor(ctx, ctx.sender, "fishingXp"));
  const xpGain = Math.round(fish.experience * (1 + pondBonus) * xpMult) * boost;
  const next = {
    identity: ctx.sender,
    experience: Math.min(U32_MAX, experience + xpGain),
    fishCaught: ((row?.fishCaught ?? 0) + 1) % (U32_MAX + 1),
    lastCatchAt: ctx.timestamp,
    lastFish: fish.id,
  };
  if (row) ctx.db.playerFishing.identity.update(next);
  else ctx.db.playerFishing.insert(next);
  writeFishingLevel(ctx, ctx.sender);
}

/** A catch, and the caller's own Fishing. */
export function registerFishing(spacetimedb: typeof spacetimedbType, deps: MiningDeps) {
  const catchFish = spacetimedb.reducer({ spot: t.u32(), site: t.u32() },
    keepsCombatProfile((ctx: any, args: { spot: number; site: number }) => catchFishFor(ctx, args, deps)));
  const myFishing = spacetimedb.view({ name: "my_fishing", public: true }, t.array(playerFishing.rowType), (ctx: any) => {
    const row = ctx.db.playerFishing.identity.find(ctx.sender);
    return row ? [row] : [];
  });
  return { catchFish, myFishing };
}
