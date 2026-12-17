import { BOSS_REWARD_CLAIM_BITS } from "./rules";
import { CAMPAIGN_MAPS, campaignClaimBit, endlessIndexForStage, type CampaignMapDefinition } from "./campaign-registry";
import { PRESTIGE_LEGACY_CAP } from "./prestige-expansion";

/**
 * Prestige trades a finished campaign for permanent account bonuses. The reset
 * it performs is the ordinary progress reset, unlock flags included, so the
 * next prestige is earned from the forest up rather than from the last map.
 */
export const PRESTIGE_STAT_GAIN_PER_LEVEL = .1;

/** A past prestige keeps feature access across the power reset. Never use this for rewards or badges. */
export function hasPrestiged(row?: { level: number; prestigedAtMs?: number; prestigedAt?: { microsSinceUnixEpoch: bigint } } | null) {
  return !!row && (row.level > 0 || (row.prestigedAtMs ?? 0) > 0 || (row.prestigedAt?.microsSinceUnixEpoch ?? 0n) > 0n);
}
/** One perk point per level, so a rerun plays differently and not merely faster. */
export const PRESTIGE_PERK_POINTS_PER_LEVEL = 1;
/**
 * The original ceiling stays until the shared launch countdown finishes.
 * After it, levels are uncapped and unused perk points can be banked.
 */
export const PRESTIGE_MAX_LEVEL = PRESTIGE_LEGACY_CAP;
export function prestigeCapped(nextLevel: number, expanded = false) {
  return !expanded && nextLevel > PRESTIGE_MAX_LEVEL;
}
export const PRESTIGE_CAP_HINT = `Prestige is capped at level ${PRESTIGE_MAX_LEVEL} until more perks arrive.`;

/** The campaign's last boss is down: the clearance Endless itself needs. */
export function campaignComplete(bossRewardClaims: number) {
  return Boolean(bossRewardClaims & BOSS_REWARD_CLAIM_BITS[CAMPAIGN_MAPS[CAMPAIGN_MAPS.length - 1].bossKind]);
}

/** One prestige per consecutive boss, starting with the boss on Map 15. */
export const PRESTIGE_FIRST_MAP = 15;
function prestigeLevelNumber(nextLevel: number) {
  return Math.max(1, Math.floor(Number.isFinite(nextLevel) ? nextLevel : 1));
}
export function prestigeRequiredMap(nextLevel: number) {
  return PRESTIGE_FIRST_MAP + prestigeLevelNumber(nextLevel) - 1;
}
export function prestigeEndlessRequirement(nextLevel: number, campaignLength = CAMPAIGN_MAPS.length) {
  // The save counts only bosses beyond the campaign. Unlocking the first one is zero clears.
  return endlessIndexForStage(prestigeRequiredMap(nextLevel), campaignLength);
}
export function prestigeCampaignTarget(nextLevel: number, maps: readonly CampaignMapDefinition[] = CAMPAIGN_MAPS) {
  return maps[Math.min(prestigeRequiredMap(nextLevel), maps.length) - 1];
}
export function prestigeCampaignComplete(bossRewardClaims: number, nextLevel: number, maps: readonly CampaignMapDefinition[] = CAMPAIGN_MAPS) {
  const target = prestigeCampaignTarget(nextLevel, maps);
  return Boolean(target && (bossRewardClaims & campaignClaimBit(target)));
}
export function prestigeUnlocked(bossRewardClaims: number, completedEndless = 0, nextLevel = 1, maps: readonly CampaignMapDefinition[] = CAMPAIGN_MAPS, expanded = false) {
  return !prestigeCapped(nextLevel, expanded) && prestigeCampaignComplete(bossRewardClaims, nextLevel, maps)
    && completedEndless >= prestigeEndlessRequirement(nextLevel, maps.length);
}
/** The target can be an authored boss or a stage after the campaign. */
export function prestigeRequirementHint(campaignDone: boolean, completedEndless: number, nextLevel: number, maps: readonly CampaignMapDefinition[] = CAMPAIGN_MAPS, expanded = false) {
  if (prestigeCapped(nextLevel, expanded)) return PRESTIGE_CAP_HINT;
  const stage = prestigeRequiredMap(nextLevel);
  const required = prestigeEndlessRequirement(nextLevel, maps.length);
  if (required) return campaignDone && completedEndless >= required ? "" : `Clear the Endless ${stage} boss to prestige.`;
  const target = maps[stage - 1];
  return campaignDone ? "" : `Defeat ${target?.bossName ?? `the Map ${stage} boss`} to unlock Prestige.`;
}

/** What one kill's stat reward is worth after `level` prestiges. */
export function prestigeStatMultiplier(level: number) {
  return 1 + Math.max(0, Math.floor(Number.isFinite(level) ? level : 0)) * PRESTIGE_STAT_GAIN_PER_LEVEL;
}

/** A flat mark, so it stays crisp at the twelve pixels a name tag allows. */
export const PRESTIGE_BADGE_ASSET = "assets/wildstat/ui/prestige-shield.svg";
/**
 * One size for the badge wherever it appears: the tag over a player's head,
 * chat, the HUD and the profile. The tag is drawn on a canvas and the rest are
 * DOM, so without a shared number the two drift apart on every layout change.
 * game.css carries the same value as --prestige-badge-size.
 */
export const PRESTIGE_BADGE_PX = 19;
/** Width relative to shield height, leaving room for the outline around each digit. */
export const prestigeBadgeWidthRatio = (level: number) => 1 + .57 * (String(level).length - 1);
