import { soulBonus } from "../../shared/soul-dimension";
import type { Identity } from "spacetimedb";
import { SenderError } from "spacetimedb/server";
import { activeCardsInPlay, normalizeActiveCards, withinOwned } from "../../shared/active-cards";
import { armorMoveSpeedFactor, armorSkillChanceFactor } from "../../shared/armor-class-perks";
import { isArrowId, type ArrowId } from "../../shared/arrows";
import { isBow, isSkillBow } from "../../shared/bow-skills";
import { BUILD_SLOTS, buildLabel, parseBuildCards, parseBuildGear } from "../../shared/builds";
import { bowSkillsWithCards } from "../../shared/card-bounds";
import { cardChance, cardStatFactors, cardTotals, cardValue } from "../../shared/card-effects";
import { criticalDamageMultiplier } from "../../shared/critical-damage";
import { daggerSkillsOf, isSkillDagger } from "../../shared/dagger-skills";
import { GUILD_MAX_RANGE, guildWeaponRange } from "../../shared/guild-combat";
import {
  DEFAULT_GUILD_DOCTRINE, DEFAULT_GUILD_FORMATION, isGuildDoctrine, isGuildFormation,
  type GuildDoctrine, type GuildFighter, type GuildFighterSkills, type GuildFormation,
  type GuildMemberWarSummary, type GuildWarSetupView,
} from "../../shared/guild-war";
import { guildWeek } from "../../shared/guilds";
import {
  bootArmorFactor, bootMoveSpeedFactor, bootSkillChanceFactor,
  equipmentDamage, equipmentMaxHealth, equipmentRegeneration, hasBootStat, weaponRatings,
} from "../../shared/items";
import {
  BLADE_STORM_EXTRA_TICKS, METEOR_SHOWER_EXTRA_FALLS, OVERCHARGE_CHAIN_BONUS,
  RAIN_OF_ARROWS_EXTRA_WAVES, duelMasteryFold, hasTechnique,
} from "../../shared/mastery-techniques";
import { playerPowerForStats } from "../../shared/player-power";
import { prestigePerkValue, prestigeReflectChance, prestigeSwingMultiplier } from "../../shared/prestige-perks";
import { effectivePlayerMovementSpeed } from "../../shared/rules";
import { isSkillStaff, weaponAttackInterval, weaponHitFactor } from "../../shared/staff-skills";
import { attackIntervalWithGear } from "../../shared/stat-rating";
import { WHIRLWIND_TICKS, isSkillSword } from "../../shared/sword-skills";
import { masteryDamageTaken, rollWithProficiency } from "../../shared/weapon-mastery";
import { activeCardIdsFor, activeCardSlotsFor } from "./active-cards";
import { aggroChallengeActive } from "./aggro-challenge";
import { nockedArrowFor } from "./arrows";
import { bonusOffFor, researchInPlay } from "./bonus-toggles";
import { bowSkillRollFor } from "./bow-skills";
import { buildKey } from "./builds";
import { cardCount } from "./gear-cards";
import { oreCount } from "./item-refine";
import { attackIntervalForProgress } from "./player-speed";
import { powerStatsFrom } from "./power-stats";
import { prestigePerkRanks } from "./prestige";
import {
  equippedChestForProgress, equippedFeetForProgress, equippedHeadForProgress,
  equippedLeftHandForProgress, equippedRightHandForProgress, inventoryForProgress,
  itemLevelFor, leaderboardAppearanceForProgress,
} from "./progress-helpers";
import { soulAttackCapFor, soulStatsFor, withSoulStats } from "./soul-dimension";
import { staffSkillRollFor } from "./staff-skills";
import { swordSkillRollFor } from "./sword-skills";
import { masteryInPlayFor } from "./weapon-mastery";
import { firstStatRoll } from "./weapon-stat-roll";
import { readCritRating, readPlayerProgress } from "./wide-stats";
import { perksInPlayFor } from "../../shared/bonus-toggles";

type Ctx = any;
type StoredSnapshot = Omit<GuildFighter, "identity" | "formation" | "doctrine">;

const LIVE_BUILD_SLOT = -1;
const MIN_GUILD_SPEED = 60;
const MAX_GUILD_SPEED = 1000;

function nowMicros(ctx: Ctx): bigint {
  return ctx.timestamp.microsSinceUnixEpoch;
}

function expansionPerksInPlay(ctx: Ctx, identity: Identity) {
  const row = aggroChallengeActive(ctx, identity) ? null : ctx.db.playerPrestigeExpansionPerk?.identity.find(identity);
  return row ? perksInPlayFor(row, bonusOffFor(ctx, identity)) : null;
}

function buildNameFor(ctx: Ctx, identity: Identity, slot: number): string {
  const row = ctx.db.playerBuildName?.key.find(buildKey(identity, slot));
  return buildLabel(slot, row?.name);
}

/**
 * Resolves equipment, active cards, and nocked arrow for either Live Loadout (-1)
 * or one of the player's 10 Saved Builds (0..9), verifying live ownership of every
 * item, card copy, and arrow stack without mutating active live gear.
 */
function resolveLoadout(ctx: Ctx, identity: Identity, progress: any, buildSlot: number) {
  const inventory = inventoryForProgress(progress);
  const saved = buildSlot >= 0 && buildSlot < BUILD_SLOTS
    ? ctx.db.playerBuild?.key.find(buildKey(identity, buildSlot))
    : null;
  if (!saved) {
    const rightHand = equippedRightHandForProgress(progress, inventory);
    const leftHand = equippedLeftHandForProgress(progress, inventory);
    const weapon = rightHand || leftHand;
    const arrow = isBow(weapon) ? nockedArrowFor(ctx, identity) : null;
    const heldArrow = arrow && oreCount(ctx, identity, arrow) > 0 ? arrow : undefined;
    return {
      virtualProgress: progress,
      head: equippedHeadForProgress(progress, inventory),
      chest: equippedChestForProgress(progress, inventory),
      feet: equippedFeetForProgress(progress, inventory),
      rightHand,
      weapon,
      cardIds: activeCardIdsFor(ctx, identity),
      arrow: heldArrow,
      label: "Current Gear",
    };
  }
  const gear = parseBuildGear(saved.gearJson);
  const owned = (itemId: string) => Boolean(itemId && inventory.includes(itemId));
  const head = owned(gear.HEAD) ? gear.HEAD : "";
  const chest = owned(gear.CHEST) ? gear.CHEST : "";
  const feet = owned(gear.FEET) ? gear.FEET : "";
  const savedHand = owned(gear.HAND) ? gear.HAND : "";
  const fallbackHand = equippedRightHandForProgress(progress, inventory) || equippedLeftHandForProgress(progress, inventory);
  const rightHand = savedHand || fallbackHand;
  const virtualProgress = {
    ...progress,
    equippedHead: head,
    equippedChest: chest,
    equippedFeet: feet,
    equippedRightHand: rightHand,
    equippedLeftHand: "",
  };
  const slots = activeCardSlotsFor(ctx, identity);
  const normalized = normalizeActiveCards(parseBuildCards(saved.cardsJson));
  const limited = {
    HAND: normalized.HAND.slice(0, slots.HAND),
    HEAD: normalized.HEAD.slice(0, slots.HEAD),
    CHEST: normalized.CHEST.slice(0, slots.CHEST),
  };
  const ownedCards = withinOwned(limited, cardId => cardCount(ctx, identity, cardId));
  const cardIds = activeCardsInPlay(ownedCards, slots);
  const savedArrow = gear.ARROW !== undefined ? (isArrowId(gear.ARROW) ? gear.ARROW : null) : nockedArrowFor(ctx, identity);
  const heldArrow = isBow(rightHand) && savedArrow && oreCount(ctx, identity, savedArrow) > 0 ? savedArrow as ArrowId : undefined;
  return {
    virtualProgress,
    head,
    chest,
    feet,
    rightHand,
    weapon: rightHand,
    cardIds,
    arrow: heldArrow,
    label: buildNameFor(ctx, identity, buildSlot),
  };
}

function compactSkills(raw: GuildFighterSkills): GuildFighterSkills | undefined {
  const out: GuildFighterSkills = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "boolean") {
      if (v) (out as Record<string, unknown>)[k] = true;
    } else if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      (out as Record<string, unknown>)[k] = Math.round(Math.min(100, v) * 100) / 100;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Computes a complete v5 guild fighter snapshot and its effective power for the
 * chosen build slot (-1 = Live Loadout, 0..9 = Saved Build).
 */
export function computeGuildWarSnapshot(ctx: Ctx, identity: Identity, buildSlot = LIVE_BUILD_SLOT): { snapshot: StoredSnapshot; power: number; label: string } {
  const profile = ctx.db.playerProfile.identity.find(identity);
  if (!profile) throw new SenderError("Player profile is unavailable.");
  const progress = readPlayerProgress(ctx, identity);
  if (!progress) throw new SenderError("Player progress is unavailable.");

  const loadout = resolveLoadout(ctx, identity, progress, buildSlot);
  const { virtualProgress, head, chest, feet, rightHand, weapon, cardIds, arrow, label } = loadout;
  const research = researchInPlay(ctx, identity);
  const ranks = prestigePerkRanks(ctx, identity);
  const expPerks = expansionPerksInPlay(ctx, identity);
  const soul = soulStatsFor(ctx, identity);
  const cap = soulAttackCapFor(ctx, identity);
  const totals = cardTotals(cardIds);
  const factors = cardStatFactors(totals);
  const levelOf = (itemId: string) => itemLevelFor(ctx, identity, itemId);

  const weaponLevel = weapon ? levelOf(weapon) : 0;
  const gearRating = weapon ? weaponRatings(weapon, weaponLevel) : { speed: 0, crit: 0 };
  const critChance = Math.min(1, (research?.criticalChance ?? 0) * .01 + prestigePerkValue(ranks, "keenEdge") + factors.critChance);
  const critMultiplier = criticalDamageMultiplier({
    researchRank: research?.criticalDamage,
    perks: ranks,
    soul: soul?.critDamage,
    rating: readCritRating(ctx, identity) + gearRating.crit,
    capRank: research?.critCap,
    card: factors.critDamage,
  });

  const baseMaxHp = equipmentMaxHealth(
    progress.maxHp + soulBonus("maxHp", progress.maxHp, soul?.maxHp ?? 0), head, chest, 1 + (research?.vitality ?? 0) * .02,
    levelOf(head), levelOf(chest),
  ) * factors.maxHp;

  const baseDamage = equipmentDamage(
    progress.damage + soulBonus("damage", progress.damage, soul?.damage ?? 0), weapon, head, chest, 1 + (research?.warcraft ?? 0) * .02,
    weaponLevel, levelOf(head), levelOf(chest),
  ) * factors.damage;
  // Double Strike folds into expected damage; Steady & Ranged Slayer evaluate live per target/tick in v5.
  const doubleStrike = 1 + cardChance(totals, "doubleStrike") / 100;
  const expectedHit = baseDamage * (1 + critChance * (critMultiplier - 1)) * prestigeSwingMultiplier(ranks) * doubleStrike * weaponHitFactor(weapon);

  const bootArmor = hasBootStat(feet) ? bootArmorFactor(feet, levelOf(feet)) : 1;
  const armor = (progress.armor + soulBonus("armor", progress.armor, soul?.armor ?? 0)) * bootArmor * (1 + (research?.precision ?? 0) * .02) * factors.armor;
  const regen = equipmentRegeneration(
    progress.regen + soulBonus("regen", progress.regen, soul?.regen ?? 0), head, chest, 1 + (research?.regeneration ?? 0) * .02,
    levelOf(head), levelOf(chest),
  ) * factors.regen;

  const runInterval = attackIntervalWithGear(attackIntervalForProgress(withSoulStats(virtualProgress, soul, cap)), gearRating.speed, cap);
  const attackInterval = weapon ? weaponAttackInterval(weapon, runInterval) : 31;
  const mastery = masteryInPlayFor(ctx, identity, rightHand, weapon);

  let fighter = { maxHp: baseMaxHp, damage: 0, armor, regen, attackRate: 31 };
  if (weapon) {
    const fold = duelMasteryFold({
      mastery,
      crit: { chance: critChance, multiplier: critMultiplier },
      damage: expectedHit,
      attackInterval,
      maxHp: baseMaxHp,
      deflect: 0,
      opponent: { damage: 0, attackInterval, ranged: false },
    });
    // Swordplay Guard folds cleanly into effective durability; Bloodlust & Mana Shield run live in v5.
    const guardTaken = masteryDamageTaken(mastery);
    fighter = {
      maxHp: baseMaxHp / guardTaken,
      damage: expectedHit * fold.damage,
      armor,
      regen: regen / guardTaken,
      attackRate: fold.attackInterval,
    };
  }

  // Weapon skills with Skill Proficiency, Magic armor, Mystic Boots, and Mastery technique scaling.
  const skillGear = armorSkillChanceFactor(head, chest) * (hasBootStat(feet) ? bootSkillChanceFactor(feet, levelOf(feet)) : 1);
  const skillsRaw: GuildFighterSkills = {};
  if (isSkillBow(weapon)) {
    const rolled = rollWithProficiency(bowSkillsWithCards(bowSkillRollFor(ctx, identity, weapon), totals), mastery.level, skillGear);
    const stormScale = hasTechnique(mastery, "rainOfArrows") ? 1 + RAIN_OF_ARROWS_EXTRA_WAVES : 1;
    skillsRaw.arrowStorm = rolled.arrowStorm * stormScale;
    skillsRaw.ricochet = rolled.ricochet;
    skillsRaw.piercingShot = rolled.piercingShot;
  } else if (isSkillSword(weapon)) {
    const rolled = rollWithProficiency(swordSkillRollFor(ctx, identity, weapon), mastery.level, skillGear);
    const wwScale = hasTechnique(mastery, "bladeStorm") ? 1 + BLADE_STORM_EXTRA_TICKS / WHIRLWIND_TICKS : 1;
    skillsRaw.whirlwind = rolled.whirlwind * wwScale;
    skillsRaw.deflect = rolled.deflect;
    skillsRaw.shockwave = rolled.shockwave;
  } else if (isSkillStaff(weapon)) {
    const rolled = rollWithProficiency(staffSkillRollFor(ctx, identity, weapon), mastery.level, skillGear);
    const meteorScale = hasTechnique(mastery, "meteorShower") ? 1 + METEOR_SHOWER_EXTRA_FALLS : 1;
    const chainScale = hasTechnique(mastery, "overcharge") ? 1 + OVERCHARGE_CHAIN_BONUS : 1;
    skillsRaw.meteor = rolled.meteor * meteorScale;
    skillsRaw.chain = rolled.chain * chainScale;
    skillsRaw.frostNova = rolled.frostNova;
  } else if (isSkillDagger(weapon)) {
    const rolled = rollWithProficiency(daggerSkillsOf(firstStatRoll(ctx, identity, weapon)), mastery.level, skillGear);
    skillsRaw.backstab = rolled.backstab;
    skillsRaw.poison = rolled.poison;
    skillsRaw.dodge = rolled.dodge;
  }
  if (hasTechnique(mastery, "cleave")) skillsRaw.cleave = true;
  if (hasTechnique(mastery, "parry")) skillsRaw.parry = true;
  if (hasTechnique(mastery, "bloodlust")) skillsRaw.bloodlust = true;
  if (hasTechnique(mastery, "manaShield")) skillsRaw.manaShield = true;
  const skills = compactSkills(skillsRaw);

  const reflectRaw = Math.min(1, prestigeReflectChance(ranks) + cardChance(totals, "reflect") / 100);
  const reflect = reflectRaw > 0 ? Math.round(reflectRaw * 10000) / 10000 : undefined;
  const iaido = cardValue(totals, "iaido") > 0 ? critMultiplier / (1 + critChance * (critMultiplier - 1)) : 1;
  const firstHit = iaido > 1.001 ? Math.round(iaido * 1000) / 1000 : undefined;

  // Real movement speed: base + research + Fleet Foot + Light/Heavy armor + Ranger Boots.
  const baseSpeed = effectivePlayerMovementSpeed(false, research?.moveSpeed ?? 0, progress.speedOverride ?? 0, research?.utilityMoveSpeed ?? 0);
  const fleetFactor = 1 + prestigePerkValue(expPerks, "fleetFoot") + factors.moveSpeed;
  const armorSpeed = armorMoveSpeedFactor(head, chest);
  const bootSpeed = hasBootStat(feet) ? bootMoveSpeedFactor(feet, levelOf(feet)) : 1;
  const moveSpeed = Math.round(Math.max(MIN_GUILD_SPEED, Math.min(MAX_GUILD_SPEED, baseSpeed * fleetFactor * armorSpeed * bootSpeed)));

  const range = Math.min(GUILD_MAX_RANGE, guildWeaponRange(weapon, Math.min(GUILD_MAX_RANGE, (progress.attackRange ?? 200) + factors.range)));
  const appearance = leaderboardAppearanceForProgress(ctx, virtualProgress, profile);

  const power = playerPowerForStats(powerStatsFrom({
    soul, cap, research, perks: ranks, cards: totals, itemLevel: levelOf,
    critRating: () => readCritRating(ctx, identity),
  })(virtualProgress));

  const snapshot: StoredSnapshot = {
    name: profile.displayName,
    fighter,
    appearance,
    moveSpeed,
    weaponItem: weapon,
    range,
    ...(skills ? { skills } : {}),
    ...(cardIds.length ? { cards: cardIds } : {}),
    ...(firstHit ? { firstHit } : {}),
    ...(reflect ? { reflect } : {}),
    ...(arrow ? { arrow } : {}),
    ...(arrow === "star_arrow" ? { critChance: Math.round(critChance * 1000) / 1000, critMultiplier: Math.round(critMultiplier * 100) / 100 } : {}),
  };

  return { snapshot, power, label };
}

function parseStoredSnapshot(json: string): StoredSnapshot | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as StoredSnapshot;
    if (!parsed || typeof parsed !== "object" || !parsed.fighter || parsed.fighter.maxHp <= 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSetupRow(ctx: Ctx, row: {
  identity: Identity; buildSlot: number; formation: GuildFormation; doctrine: GuildDoctrine;
  snapshotWeek: number; snapshotPower: number; snapshotJson: string; snapshotLabel: string; updatedAt: bigint;
}) {
  if (ctx.db.guildWarSetup.identity.find(row.identity)) ctx.db.guildWarSetup.identity.update(row);
  else ctx.db.guildWarSetup.insert(row);
}

/**
 * Resolves a guild member's battle-ready v5 fighter, automatically preserving their
 * Prestige-safe weekly peak snapshot if their live power is currently lower this week.
 */
export function resolveGuildWarFighter(ctx: Ctx, identity: Identity, persistPeak = false): Omit<GuildFighter, "identity"> {
  const week = guildWeek(nowMicros(ctx));
  const row = ctx.db.guildWarSetup?.identity.find(identity);
  const buildSlot = row ? row.buildSlot : LIVE_BUILD_SLOT;
  const formation: GuildFormation = row && isGuildFormation(row.formation) ? row.formation : DEFAULT_GUILD_FORMATION;
  const doctrine: GuildDoctrine = row && isGuildDoctrine(row.doctrine) ? row.doctrine : DEFAULT_GUILD_DOCTRINE;

  const live = computeGuildWarSnapshot(ctx, identity, buildSlot);
  const stored = row && row.snapshotWeek === week ? parseStoredSnapshot(row.snapshotJson) : null;

  if (stored && row.snapshotPower > live.power + 1e-6) {
    // Prestige-safe weekly peak stands, while keeping the player's latest display name, formation, and doctrine.
    const profileName = ctx.db.playerProfile.identity.find(identity)?.displayName ?? stored.name;
    return { ...stored, name: profileName, formation, doctrine };
  }

  if (persistPeak && ctx.db.guildWarSetup) {
    writeSetupRow(ctx, {
      identity,
      buildSlot,
      formation,
      doctrine,
      snapshotWeek: week,
      snapshotPower: live.power,
      snapshotJson: JSON.stringify(live.snapshot),
      snapshotLabel: live.label,
      updatedAt: nowMicros(ctx),
    });
  }

  return { ...live.snapshot, formation, doctrine };
}

/**
 * Called right before a Prestige resets progress so the member's pre-Prestige peak
 * stays locked for the rest of the current guild week.
 */
export function freezeGuildWarSnapshotBeforePrestige(ctx: Ctx, identity: Identity) {
  if (!ctx.db.guildWarSetup || !ctx.db.guildMember?.identity.find(identity)) return;
  try {
    const week = guildWeek(nowMicros(ctx));
    const row = ctx.db.guildWarSetup.identity.find(identity);
    const buildSlot = row ? row.buildSlot : LIVE_BUILD_SLOT;
    const formation: GuildFormation = row && isGuildFormation(row.formation) ? row.formation : DEFAULT_GUILD_FORMATION;
    const doctrine: GuildDoctrine = row && isGuildDoctrine(row.doctrine) ? row.doctrine : DEFAULT_GUILD_DOCTRINE;
    const live = computeGuildWarSnapshot(ctx, identity, buildSlot);
    if (row && row.snapshotWeek === week && row.snapshotPower >= live.power) return;
    writeSetupRow(ctx, {
      identity,
      buildSlot,
      formation,
      doctrine,
      snapshotWeek: week,
      snapshotPower: live.power,
      snapshotJson: JSON.stringify(live.snapshot),
      snapshotLabel: live.label,
      updatedAt: nowMicros(ctx),
    });
  } catch {
    // Never block a Prestige if a profile/progress row is unavailable.
  }
}

/** Updates a member's War Build, Formation Row, and Battle Doctrine, refreshing their weekly snapshot safely. */
export function setGuildWarSetupFor(ctx: Ctx, identity: Identity, args: { buildSlot: number; formation: string; doctrine: string }) {
  if (!ctx.db.guildMember.identity.find(identity)) throw new SenderError("Join a guild first.");
  const { buildSlot, formation, doctrine } = args;
  if (!Number.isInteger(buildSlot) || buildSlot < LIVE_BUILD_SLOT || buildSlot >= BUILD_SLOTS) {
    throw new SenderError("Choose your live loadout or a saved build.");
  }
  if (buildSlot >= 0 && !ctx.db.playerBuild?.key.find(buildKey(identity, buildSlot))) {
    throw new SenderError("Save that build first before setting it as your War Build.");
  }
  if (!isGuildFormation(formation)) throw new SenderError("Choose a valid formation row.");
  if (!isGuildDoctrine(doctrine)) throw new SenderError("Choose a valid battle doctrine.");

  const week = guildWeek(nowMicros(ctx));
  const existing = ctx.db.guildWarSetup.identity.find(identity);
  const live = computeGuildWarSnapshot(ctx, identity, buildSlot);
  const storedSameWeek = existing && existing.snapshotWeek === week && Boolean(parseStoredSnapshot(existing.snapshotJson));
  const changedBuild = existing ? existing.buildSlot !== buildSlot : true;
  // Preserve a much higher weekly peak (e.g. post-Prestige), while letting strong players swap between
  // comparable builds (e.g. DPS -> Tank) cleanly before Prestige.
  const keepPeak = storedSameWeek && existing.snapshotPower > live.power
    && (!changedBuild || live.power < existing.snapshotPower * .6);

  writeSetupRow(ctx, {
    identity,
    buildSlot,
    formation,
    doctrine,
    snapshotWeek: week,
    snapshotPower: keepPeak ? existing.snapshotPower : live.power,
    snapshotJson: keepPeak ? existing.snapshotJson : JSON.stringify(live.snapshot),
    snapshotLabel: keepPeak ? existing.snapshotLabel : live.label,
    updatedAt: nowMicros(ctx),
  });
}

/** Compact per-member War Setup summary for the Guild roster & War Room formation preview. */
export function memberWarSummaryFor(ctx: Ctx, identity: Identity): GuildMemberWarSummary {
  const week = guildWeek(nowMicros(ctx));
  const row = ctx.db.guildWarSetup?.identity.find(identity);
  const buildSlot = row ? row.buildSlot : LIVE_BUILD_SLOT;
  const formation: GuildFormation = row && isGuildFormation(row.formation) ? row.formation : DEFAULT_GUILD_FORMATION;
  const doctrine: GuildDoctrine = row && isGuildDoctrine(row.doctrine) ? row.doctrine : DEFAULT_GUILD_DOCTRINE;
  const live = computeGuildWarSnapshot(ctx, identity, buildSlot);
  const stored = row && row.snapshotWeek === week ? parseStoredSnapshot(row.snapshotJson) : null;
  const usingWeeklyPeak = Boolean(stored && row.snapshotPower > live.power + 1e-6);
  return {
    buildSlot,
    formation,
    doctrine,
    snapshotPower: usingWeeklyPeak ? row.snapshotPower : live.power,
    usingWeeklyPeak,
    weaponItem: usingWeeklyPeak ? stored?.weaponItem : live.snapshot.weaponItem,
    snapshotLabel: usingWeeklyPeak ? (row.snapshotLabel || live.label) : live.label,
  };
}

/** Full War Setup view for the caller, including their saved build slots for the picker. */
export function guildWarSetupViewFor(ctx: Ctx, identity: Identity): GuildWarSetupView {
  const week = guildWeek(nowMicros(ctx));
  const row = ctx.db.guildWarSetup?.identity.find(identity);
  const buildSlot = row ? row.buildSlot : LIVE_BUILD_SLOT;
  const formation: GuildFormation = row && isGuildFormation(row.formation) ? row.formation : DEFAULT_GUILD_FORMATION;
  const doctrine: GuildDoctrine = row && isGuildDoctrine(row.doctrine) ? row.doctrine : DEFAULT_GUILD_DOCTRINE;
  const live = computeGuildWarSnapshot(ctx, identity, buildSlot);
  const stored = row && row.snapshotWeek === week ? parseStoredSnapshot(row.snapshotJson) : null;
  const usingWeeklyPeak = Boolean(stored && row.snapshotPower > live.power + 1e-6);
  const savedBuilds: GuildWarSetupView["savedBuilds"] = [];
  for (let slot = 0; slot < BUILD_SLOTS; slot++) {
    const b = ctx.db.playerBuild?.key.find(buildKey(identity, slot));
    if (!b) continue;
    const gear = parseBuildGear(b.gearJson);
    savedBuilds.push({
      slot,
      name: buildNameFor(ctx, identity, slot),
      weaponItem: gear.HAND || "",
      hasGear: Boolean(gear.HAND || gear.HEAD || gear.CHEST || gear.FEET),
    });
  }
  return {
    buildSlot,
    formation,
    doctrine,
    snapshotPower: usingWeeklyPeak ? row.snapshotPower : live.power,
    livePower: live.power,
    usingWeeklyPeak,
    snapshotWeek: week,
    weaponItem: usingWeeklyPeak ? stored?.weaponItem : live.snapshot.weaponItem,
    snapshotLabel: usingWeeklyPeak ? (row.snapshotLabel || live.label) : live.label,
    savedBuilds,
  };
}

export function removeGuildWarSetup(ctx: Ctx, identity: Identity) {
  ctx.db.guildWarSetup?.identity.delete(identity);
}

export function mergeGuildWarSetup(ctx: Ctx, guest: Identity, accountIdentity: Identity) {
  const guestRow = ctx.db.guildWarSetup?.identity.find(guest);
  if (!guestRow) return;
  ctx.db.guildWarSetup.identity.delete(guest);
  const existing = ctx.db.guildWarSetup.identity.find(accountIdentity);
  if (!existing || guestRow.snapshotPower > existing.snapshotPower) {
    writeSetupRow(ctx, { ...guestRow, identity: accountIdentity });
  }
}
