import type { BossSimulationKind } from "./boss-simulation";
import entries from "./campaign-registry.json";

export type CampaignMapDefinition = typeof entries[number];
/** Append new maps here; claimIndex is permanent save metadata, not an array index. */
export const CAMPAIGN_MAPS: readonly CampaignMapDefinition[] = entries;

/** Claim bits are stored as a u32. Reject an invalid bit before it can silently
 * disappear in a bitwise operation. */
export function campaignClaimBit(map: CampaignMapDefinition) {
  if (!Number.isInteger(map.claimIndex) || map.claimIndex < 0 || map.claimIndex >= 32) {
    throw new RangeError(`Campaign claim ${map.claimIndex} for ${map.id} does not fit the u32 save field`);
  }
  return 2 ** map.claimIndex;
}

export function recordCampaignClaim(claims: number, map: CampaignMapDefinition) {
  return (claims | campaignClaimBit(map)) >>> 0;
}

/** Claims for the first count clears, including saves whose claim order differs from play order. */
export function campaignClaimsThrough(count: number, maps: readonly CampaignMapDefinition[] = CAMPAIGN_MAPS) {
  if (!Number.isInteger(count) || count < 0 || count > maps.length) throw new RangeError("Invalid campaign clear count");
  let claims = 0;
  for (let index = 0; index < count; index++) claims = recordCampaignClaim(claims, maps[index]);
  return claims;
}

/** The save uses the original kind even when the boss gets new art and a new name. */
const mapsByBoss = new Map(CAMPAIGN_MAPS.map(map => [map.bossKind, map]));
export function campaignMapForBoss(kind: BossSimulationKind) {
  const map = mapsByBoss.get(kind);
  if (!map) throw new Error(`Missing campaign map for boss ${kind}`);
  return map;
}

export function campaignEndpoint(maps: readonly CampaignMapDefinition[] = CAMPAIGN_MAPS) {
  if (!maps.length) throw new Error("Campaign must contain at least one map.");
  const last = maps[maps.length - 1];
  return { mapId: last.id, bossKind: last.bossKind, bossArt: last.bossArt, mapNumber: maps.length,
    // Desert is tier zero: the tier immediately after the final campaign map.
    endlessTier: maps.length - 1 };
}
export const CAMPAIGN_ENDPOINT = campaignEndpoint();

/** Players see one sequence of maps. Saves, procedural IDs and difficulty keep counting from 1. */
export function endlessStageNumber(index: number, campaignLength = CAMPAIGN_ENDPOINT.mapNumber) {
  return campaignLength + index;
}

/** Returns zero for a campaign stage, otherwise the one-based Endless index. */
export function endlessIndexForStage(stage: number, campaignLength = CAMPAIGN_ENDPOINT.mapNumber) {
  return Math.max(0, stage - campaignLength);
}

