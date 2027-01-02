import { isStaff, weaponHitFactor } from "../../shared/staff-skills";
import { isBow } from "../../shared/bow-skills";
import { arrowHitMultiplier, type ArrowId } from "../../shared/arrows";
import { isDagger } from "../../shared/dagger-skills";
import { MAX_PLAYER_STAT } from "../../shared/rules";
import { statSteps } from "./profile-stat-steps";
import { renderStatRows } from "./profile-stat-table";
import { rootedStat } from "../../shared/true-power";
import { formatDamageNumber, formatScore } from "../game/power-display";
import type { PlayerProfileData, PlayerResearch } from "../wildstat-coop";
import { createEmptyResearchRanks } from "../../shared/research";
import { PRESTIGE_PERKS, type PrestigePerkRanks } from "../../shared/prestige-perks";
import { CRITICAL_DAMAGE_BASE, criticalDamage } from "../../shared/critical-damage";
import { computePlayerStats, playerStatPower, type PlayerStatInputs } from "../../shared/player-stats";
import { itemLevelFor, slotTierFor } from "../../shared/item-level";
import { formatCompactNumber, formatMultiplierChange, formatRate } from "./number-format";
import { attackSpeedLabel, critDamageLabel, type AttackCapArg } from "../../shared/stat-rating";
import { cleanSoulStats, withSoulStats, type SoulStats } from "../../shared/soul-dimension";
import { cardStatFactors, cardStatGainFactor, cardTotals } from "../../shared/card-effects";
import { STAT_NAMES } from "../../shared/card-text";
import { bonusesInPlay, masteryInPlayAtLevels } from "../../shared/bonuses-in-play";
import { masteryAttackRange } from "../../shared/weapon-mastery";
import { MOMENTUM_MAX, hasTechnique } from "../../shared/mastery-techniques";
import { prestigeBonusesOff } from "../../shared/aggro-challenge";
import { prestigeStatGainOn } from "../../shared/bonus-toggles";

export function formatPlayedTime(seconds: number) {
  const wholeMinutes = Math.max(0, Math.floor(seconds / 60));
  const days = Math.floor(wholeMinutes / 1440);
  const hours = Math.floor(wholeMinutes % 1440 / 60);
  const minutes = wholeMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function profilePresenceText(online: boolean, lastSeenAtMs: number) {
  if (online) return "Online";
  if (!Number.isFinite(lastSeenAtMs) || lastSeenAtMs <= 0) return "LAST SEEN —";
  const lastSeen = new Date(lastSeenAtMs);
  const options: Intl.DateTimeFormatOptions = lastSeen.getFullYear() === new Date().getFullYear()
    ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }
    : { year: "numeric", month: "short", day: "numeric" };
  return `LAST SEEN ${lastSeen.toLocaleString([], options).toUpperCase()}`;
}

/**
 * A profile's stats as shared/player-stats.ts takes them: the saved run, its worn gear at each slot's tier
 * and the item's refine, and the active cards. `extra` adds the soul, perks, cap and stat gain parts.
 */
export function profileStatInputs(
  progress: PlayerProfileData["progress"],
  research: PlayerResearch = createEmptyResearchRanks(),
  itemUpgradeLevels: Record<string, number> = {},
  itemRefines: Record<string, number> = {},
  activeCards: readonly string[] = [],
  extra: Partial<PlayerStatInputs> = {},
  weaponStats: PlayerProfileData["weaponStats"] = {},
): PlayerStatInputs {
  return {
    base: { maxHp: progress.maxHp, damage: progress.damage, armor: progress.armor, regen: progress.regen, attackInterval: progress.attackRate,
      attackRange: progress.attackRange, moveSpeed: progress.speedOverride > 0 ? progress.speedOverride : progress.speed, critRating: progress.critRating },
    loadout: { head: progress.equippedHead, chest: progress.equippedChest, feet: progress.equippedFeet ?? "",
      rightHand: progress.equippedRightHand, leftHand: progress.equippedLeftHand },
    // Tiers are keyed by slot, not by item: a lookup by item id missed every time and the panel showed bare gear.
    itemLevel: itemId => ({ ...itemLevelFor(itemUpgradeLevels, itemRefines, itemId), ...weaponStats?.[itemId] }),
    research, cards: cardTotals(activeCards),
    ...extra,
  };
}

/** A tier is the slot's, so resolve the item to its slot before looking up. */
export const slotUpgradeLevelFor = (itemUpgradeLevels: Record<string, number>, itemId: string) => slotTierFor(itemUpgradeLevels, itemId);

type ProfileStatRows = Partial<Pick<PlayerProfileData, "research" | "prestigePerks" | "soulStats" | "activeCards" | "bonusOff"
  | "prestigeChallenge" | "aggroChallenge" | "mastery">>;

/** A profile's research, perks, soul, cards, cap and Mastery in play, as the server reads that player's own. */
export function profileInPlay(profile: ProfileStatRows) {
  return bonusesInPlay({ research: profile.research, perks: profile.prestigePerks, soul: profile.soulStats, activeCards: profile.activeCards,
    bonusOff: profile.bonusOff, prestigeChallenge: profile.prestigeChallenge, aggroChallenge: profile.aggroChallenge, mastery: profile.mastery });
}

/**
 * Another player's soul stats in play, as combat counts them: each one not switched off in a normal run, none
 * while their challenge (Reflect Only or Aggro) is active. The local player uses the Soul Dimension runtime's own.
 */
export function profileSoulInPlay(profile: ProfileStatRows): SoulStats | null {
  return profileInPlay(profile).soul;
}

/** A profile's active cards in play: one of each type during an Aggro run, more with Card Slots perks in play. */
export function profileActiveCardIds(profile: ProfileStatRows) {
  return profileInPlay(profile).cardIds;
}

/** Another player's attack speed cap: their Reflect Only wins and Quick Draw, and the Quick Draw cards they wear. */
export function profileAttackCap(profile: ProfileStatRows) {
  return profileInPlay(profile).attackCap;
}

/** The prestige level their stat gain counts, as the server pays it: none during an Aggro run or with Stat Gain switched off. */
export function profilePrestigeStatLevel(profile: Pick<PlayerProfileData, "prestigeLevel" | "aggroChallenge" | "bonusOff">) {
  return !prestigeBonusesOff(profile.aggroChallenge) && prestigeStatGainOn(new Set(profile.bonusOff ?? [])) ? profile.prestigeLevel ?? 0 : 0;
}

/** The profile's power as the server counts it: research, perks and cards in play, the soul stats in play added, crits counted. */
export function profilePower(profile: PlayerProfileData, soul: Partial<SoulStats> | null = null) {
  const inPlay = profileInPlay(profile), clean = cleanSoulStats(soul);
  const progress = withSoulStats(profile.progress, clean, inPlay.attackCap);
  return Math.round(playerStatPower(profileStatInputs(progress, inPlay.research ?? undefined, profile.itemUpgradeLevels, profile.itemRefines,
    inPlay.cardIds, { perks: inPlay.perks, soul: clean, attackCap: inPlay.attackCap }, profile.weaponStats)));
}

type LiveBonuses = {
  food?: PlayerStatInputs["food"]; serverBoost?: number; soulCombat?: boolean;
  mapHit?: { arrow: ArrowId | null };
};

export function profileStatDisplayRows(
  profile: PlayerProfileData,
  armorReduction: (armor: number) => string,
  attackCap: AttackCapArg,
  research?: PlayerResearch,
  prestigeLevel = profile.prestigeLevel ?? 0,
  perks: Partial<PrestigePerkRanks> | null | undefined = profile.prestigePerks,
  guildBonus = 1,
  soulStats: Partial<SoulStats> | null = null,
  unrooted = true,
  live: LiveBonuses = {},
) {
  // Use the boosted values in combat and show the multiplier separately in each equation.
  const soul = cleanSoulStats(soulStats);
  const progress = withSoulStats(profile.progress, soul, attackCap);
  const ranks = research ?? profile.research ?? createEmptyResearchRanks();
  const statValue = (value: number) => Math.abs(value) >= 1_000_000 ? formatCompactNumber(value) : Math.round(value).toLocaleString();
  const inPlay = profileInPlay(profile);
  // Long Shot cards and Archery's range on top of the saved range, as the world adds them (progress-controller.ts addedRange).
  const masteryNow = masteryInPlayAtLevels(inPlay.mastery, progress.equippedRightHand, progress.equippedRightHand || progress.equippedLeftHand);
  const addedRange = { cards: cardStatFactors(inPlay.cards).range, mastery: masteryAttackRange(masteryNow) };
  // Swordplay's Momentum swings past the cap after hits in a row (mastery-technique-runtime.ts).
  const momentum = hasTechnique(masteryNow, "momentum") ? MOMENTUM_MAX : 0;
  const ranged = { ...progress, attackRange: progress.attackRange + addedRange.cards + addedRange.mastery };
  const inputs = profileStatInputs(ranged, ranks, profile.itemUpgradeLevels, profile.itemRefines, inPlay.cardIds, {
    soul, attackCap, prestigeLevel, guildBonus, food: unrooted || live.soulCombat ? live.food : undefined,
    // Long Shot and Fleet Foot pay outside an Aggro run, as the server pays them; the other perks show as given.
    perks: profile.aggroChallenge?.active ? { ...perks, longShot: 0, fleetFoot: 0 } : perks,
  }, profile.weaponStats);
  const stats = computePlayerStats(inputs);
  const from = stats.sources;
  const weapon = progress.equippedRightHand || progress.equippedLeftHand;
  // The damage row can be in True units while a hit on this map uses the
  // full damage, including food. Show one ordinary impact before skill effects.
  function hitDetail() {
    if (!live.mapHit) return;
    const arrow = isBow(weapon) ? live.mapHit.arrow : null;
    const damage = stats.damage * (inputs.food ? 1 : live.food?.damage ?? 1) * weaponHitFactor(weapon);
    const normal = formatDamageNumber(damage * arrowHitMultiplier(arrow, false));
    const crit = formatDamageNumber(damage * stats.critMultiplier * arrowHitMultiplier(arrow, true));
    return `Map hit ${normal}` + (stats.critChance > 0 ? ` · Crit ${crit}` : "");
  }
  // Fourth roots distribute over products. Each running total in True Stats stays in the same units as the header.
  const core = (key: "maxHp" | "damage" | "armor" | "regen", label: string) => {
    const source = from[key], base = profile.progress[key];
    const format = key === "regen" ? (value: number) => `${formatRate(value)}/s`
      : (value: number) => unrooted && value >= 100 ? statValue(value) : formatScore(value);
    const steps = statSteps(base, format, unrooted);
    steps.multiply("Soul", 1 + soul[key]);
    steps.cap(MAX_PLAYER_STAT);
    steps.multiply("Tech", 1 + source.techPercent / 100);
    if ("boots" in source) steps.multiply("Boots", source.boots);
    else steps.equipment(source);
    if ("classSet" in source) steps.multiply("Class set", source.classSet);
    steps.multiply("Cards", source.cards);
    steps.multiply("Food", source.food);
    const final = key === "regen" ? stats.regenPerSecond : stats[key];
    const value = unrooted ? final : rootedStat(final);
    return steps.row(key === "maxHp" ? "health" : key, label, {
      multiplier: stats.multipliers[key] * (base > 0 ? progress[key] / base : 1 + soul[key]),
      total: format(value), expandedDetail: key === "armor" ? `${armorReduction(value)} block` : key === "damage" ? hitDetail() : undefined,
    });
  };

  // Soul and weapon rating add attacks per second up to the cap. The weapon's own pace applies afterward.
  const rate = (interval: number) => 1 / Math.max(stats.capInterval, interval);
  const attack = statSteps(rate(profile.progress.attackRate), n => `${n.toFixed(n < .01 ? 3 : 2)}/s`);
  attack.add("Soul", rate(progress.attackRate) - rate(profile.progress.attackRate));
  attack.add("Equipment", from.attackSpeed.equipment);
  attack.multiply(isStaff(weapon) ? "Staff" : isDagger(weapon) ? "Dagger" : "Bow", stats.attackInterval / stats.weaponInterval);
  const attackRow = attack.row("attack", "Attack Speed", {
    total: stats.weaponInterval === stats.attackInterval ? attackSpeedLabel(stats.attackRate, 1 / stats.capInterval) : undefined,
    expandedDetail: `${(1 / stats.capInterval).toFixed(2)}/s cap before weapon`
      + (momentum ? ` · Up to +${Math.round(momentum * 100)}% with Momentum` : ""),
  });

  const range = statSteps(stats.range - from.range.tech - from.range.prestige - addedRange.cards - addedRange.mastery, statValue);
  range.add("Tech", from.range.tech);
  range.add("Prestige", from.range.prestige);
  range.add("Cards", addedRange.cards);
  range.add("Mastery", addedRange.mastery);

  const movement = statSteps(inputs.base.moveSpeed, statValue), speed = from.moveSpeed;
  movement.multiply("Tech", 1 + speed.techPercent / 100);
  movement.add("Utility", speed.techFlat);
  // Both shares use the same pre-gear speed, so show their flat additions instead of compounding them.
  movement.add("Prestige", speed.research * speed.prestige);
  movement.add("Cards", speed.research * speed.cards);
  movement.add("Black Boots", speed.blackBoots);
  movement.multiply("Armor", speed.armor);
  movement.multiply("Boots", speed.boots);

  const gain = statSteps(1, formatMultiplierChange), boost = live.serverBoost ?? 1;
  gain.multiply("Tech", from.statGain.tech);
  gain.multiply("Prestige", from.statGain.prestige);
  gain.multiply("Guild", from.statGain.guild);
  gain.multiply("Server boost", boost);
  gain.multiply("Cards", from.statGain.cards);
  const gainRow = gain.row("stat-gain", "Stat Gain");
  // Bounty and all-stat cards add to one card bonus. Show separate totals for the affected rewards.
  gainRow.alternatives = from.statGain.singleStat.map(([stat]) => ({
    label: STAT_NAMES[stat as keyof typeof STAT_NAMES],
    total: formatMultiplierChange(stats.statGain * boost * cardStatGainFactor(inPlay.cards, stat)),
  }));

  const percent = (fraction: number) => `${Math.round(fraction * 1000) / 10}%`;
  const chance = statSteps(0, percent);
  chance.add("Tech", from.critChance.techPercent / 100);
  chance.add("Prestige", from.critChance.prestige);
  chance.add("Cards", from.critChance.cards);
  chance.add("Bow", from.critChance.weapon);
  chance.cap(1);

  const crit = from.critDamage;
  const critical = statSteps(CRITICAL_DAMAGE_BASE, n => `${n.toFixed(2)}×`);
  const earned = criticalDamage({ rating: profile.progress.critRating }).fromRating;
  critical.add("Run", earned);
  critical.add("Equipment", crit.fromRating - earned);
  if (crit.research + crit.perk > 0) {
    const tech = crit.fromBonuses * crit.research / (crit.research + crit.perk);
    critical.add("Tech", tech);
    critical.add("Prestige", crit.fromBonuses - tech);
  }
  critical.add("Soul", crit.fromSoul);
  critical.multiply("Cards", 1 + cardStatFactors(inPlay.cards).critDamage);
  critical.cap(crit.cap);

  const rows = [
    core("maxHp", "Max HP"), core("damage", "Damage"), core("armor", "Armor"), attackRow,
    range.row("range", "Attack Range"), core("regen", "Regen"), movement.row("speed", "Move Speed"), gainRow,
    chance.row("critical", "Critical Chance"),
    critical.row("critical-damage", "Critical Damage", {
      total: critDamageLabel(crit.multiplier, crit.cap), expandedDetail: crit.capped ? undefined : `${Number(crit.cap.toFixed(2))}× cap`,
    }),
  ];
  const perkRow = (perk: keyof PrestigePerkRanks, kind: string, expandedDetail: string, chances: { prestige: number; cards: number }) => {
    if (!chances.prestige && !chances.cards) return;
    const steps = statSteps(0, percent);
    steps.add("Prestige", chances.prestige);
    steps.add("Cards", chances.cards);
    steps.cap(1);
    rows.push(steps.row(kind, PRESTIGE_PERKS[perk].title, { expandedDetail }));
  };
  perkRow("doubleStrike", "double-strike", "Chance a hit lands twice", from.doubleStrike);
  perkRow("splitShot", "split-shot", "Chance to strike a second enemy", from.splitShot);
  perkRow("riposte", "riposte", "Reflects damage before armor, up to half your max HP. No cap in Reflect Only. Half damage in duels.", from.reflect);
  return rows;
}

export function renderProfileStats(
  profile: PlayerProfileData,
  statGrid: HTMLElement,
  armorReduction: (armor: number) => string,
  attackCap: AttackCapArg,
  research?: PlayerResearch,
  prestigeLevel = profile.prestigeLevel ?? 0,
  perks: Partial<PrestigePerkRanks> | null | undefined = profile.prestigePerks,
  guildBonus = 1,
  soulStats: Partial<SoulStats> | null = null,
  unrooted = false,
  live: LiveBonuses = {},
) {
  const rows = profileStatDisplayRows(profile, armorReduction, attackCap, research, prestigeLevel, perks, guildBonus, soulStats, unrooted, live);
  renderStatRows(statGrid, profile.identity, rows);
}
