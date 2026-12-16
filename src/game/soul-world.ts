import { formatCompactNumber } from "../../shared/compact-number";
import { SOUL_STAT_DETAILS, SOUL_XP_PER_KILL, soulStatsUnlocked, type SoulCamp, type SoulStatId } from "../../shared/soul-dimension";
import type { EnemyKind } from "./enemies";

/** Which forest creature wears each soul stat. */
export const SOUL_ENEMY_SPECIES: Readonly<Record<SoulStatId, EnemyKind>> = {
  damage: "Spitter", health: "Bramble", armor: "Mossback", regen: "Brood", attackSpeed: "Needle", critDamage: "Dread Warden",
};
export const SOUL_ENEMY_KINDS: readonly EnemyKind[] = [...new Set(Object.values(SOUL_ENEMY_SPECIES))];
/** The Soul Defense Force (runtime/soul-defense-force.ts): an Angry Evilmass, the Endless monster with its brain showing. */
export const SOUL_DEFENSE_FORCE_KIND: EnemyKind = "Angry Evilmass";

/** The soul stat a camp is for a player at this tier, or null before the first tier. */
export function soulCampStat(camp: Pick<SoulCamp, "roll">, tier: number): SoulStatId | null {
  const unlocked = soulStatsUnlocked(tier);
  return unlocked.length ? unlocked[Math.min(unlocked.length - 1, Math.floor(camp.roll * unlocked.length))] : null;
}

/** A soul enemy's camp name carries its stat and camp, so a kill knows what it paid. */
export const soulCampName = (stat: SoulStatId, camp: Pick<SoulCamp, "key">) => `soul:${stat}:${camp.key}`;
export function soulStatOfCampName(campName: string | undefined): SoulStatId | null {
  if (!campName?.startsWith("soul:")) return null;
  const stat = campName.split(":")[1] as SoulStatId;
  return stat in SOUL_ENEMY_SPECIES ? stat : null;
}

export const SOUL_XP_REWARD_TEXT = "+" + SOUL_XP_PER_KILL + " Soul XP";

/** All kills pay XP. The last two camps also train a rating. */
export function soulRewardText(stat: SoulStatId, multiplier = 1) {
  if (!SOUL_STAT_DETAILS[stat].reward) return SOUL_XP_REWARD_TEXT;
  const value = SOUL_STAT_DETAILS[stat].reward * Math.max(1, multiplier);
  // Small rewards keep their decimals (+0.1); big ones shorten (+5.63qd).
  const reward = value < 1_000 ? Number(value.toPrecision(4)) : formatCompactNumber(value);
  // Soul crit damage is paid as the multiplier it adds (soulCritRatingAfterKills), attack speed as attacks a second.
  return stat === "critDamage" ? `+${reward}×` : stat === "attackSpeed" ? `+${reward}/s` : `+${reward}`;
}
