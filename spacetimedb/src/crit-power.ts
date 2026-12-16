import { criticalDamageMultiplier } from "../../shared/critical-damage";
import type { PrestigePerkRanks } from "../../shared/prestige-perks";
import { critChanceFor } from "../../shared/player-stats";
import { cardStatFactors, type CardTotals } from "../../shared/card-effects";
import type { SoulStats } from "../../shared/soul-dimension";

/**
 * A player's crit chance and multiplier in play, for power (critPowerFactor, shared/player-power.ts):
 * the weapon, research, Keen Edge and cards for the chance. The rating passed by powerStatsFrom already
 * includes the weapon's own roll. Duels and guild battles take the same fields.
 */
export function critPowerFrom(parts: { research: any; perks: PrestigePerkRanks; cards: CardTotals; soul: SoulStats | null }) {
  const { research, perks } = parts, cards = cardStatFactors(parts.cards);
  return (rating: number, weapon: string) => ({
    critChance: critChanceFor(research, perks, cards.critChance, weapon),
    critMultiplier: criticalDamageMultiplier({ researchRank: research?.criticalDamage, perks,
      soul: parts.soul?.critDamage, rating, capRank: research?.critCap, card: cards.critDamage }),
  });
}
