import { CAMPAIGN_MAPS, campaignClaimBit, endlessStageNumber, type CampaignMapDefinition } from "./campaign-registry";
import { MAX_BASE_ATTACKS_PER_SECOND, QUICK_DRAW_MAX_CAP_RAISE } from "./rules";
import { MAX_CARD_QUICK_DRAW } from "./cards";

export const PRESTIGE_CHALLENGE_LIMIT = 4;
export const PRESTIGE_CHALLENGE_ATTACKS_PER_SECOND = .5;
/** `parked`: a challenge run the player dropped out of, waiting for them to drop back in. */
export type PrestigeChallenge = { active: boolean; completed: number; parked?: boolean };
/** The fastest anyone attacks: the base cap, four Reflect Only wins, every Quick Draw rank and Quick Draw cards in every slot. */
export const CHALLENGE_ABSOLUTE_MIN_INTERVAL = 1 / (MAX_BASE_ATTACKS_PER_SECOND + 2 + QUICK_DRAW_MAX_CAP_RAISE + MAX_CARD_QUICK_DRAW);
export function challengeMinimumInterval(challenge: PrestigeChallenge | null | undefined) {
  return 1 / (MAX_BASE_ATTACKS_PER_SECOND + (challenge?.active ? 0 : Math.max(0, Math.min(4, challenge?.completed ?? 0))) * .5);
}
export function challengeAttackInterval(interval: number, challenge: PrestigeChallenge | null | undefined) {
  const count = challenge?.active ? 0 : Math.max(0, Math.min(PRESTIGE_CHALLENGE_LIMIT, challenge?.completed ?? 0));
  return Math.max(challengeMinimumInterval(challenge), 1 / (1 / interval + count * PRESTIGE_CHALLENGE_ATTACKS_PER_SECOND));
}

/**
 * Reflect Only requires the final campaign boss, then the first three Endless bosses.
 * Prestige's own requirement plays no part.
 */
export function challengeGoal(completed: number, maps: readonly CampaignMapDefinition[] = CAMPAIGN_MAPS) {
  const last = maps[maps.length - 1];
  const endless = Math.max(0, Math.min(PRESTIGE_CHALLENGE_LIMIT - 1, Math.floor(completed)));
  return { endless, claimBit: campaignClaimBit(last),
    label: endless ? `Clear Endless ${endlessStageNumber(endless, maps.length)}` : `Defeat ${last.bossName} (map ${maps.length})` };
}
export function challengeGoalMet(completed: number, bossRewardClaims: number, completedEndless: number) {
  const goal = challengeGoal(completed);
  return Boolean((bossRewardClaims >>> 0) & goal.claimBit) && completedEndless >= goal.endless;
}
