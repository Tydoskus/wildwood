import { unroundedPlayerPower, type PlayerPowerStats } from "./player-power";
import { classSetDamageMultiplier } from "./items";
import { weaponAttackInterval } from "./staff-skills";
import { truePower } from "./true-power";

/**
 * Duels and guild fights spend the same budget. Each stat's share of Map Power
 * steers the build, so scaling every stat together changes only the rating.
 * Keep attack timing and price each strike from DPS, before skills and Mastery.
 */
export function competitiveFighter(stats: PlayerPowerStats, weapon: string,
  options: { head?: string; chest?: string; savedInterval?: number } = {}) {
  // Preserve the matching class set's stated 5% on the final hit. Strip it out
  // of the build weights first so it doesn't also take budget from defense.
  const set = classSetDamageMultiplier(weapon, options.head, options.chest);
  const mapPower = unroundedPlayerPower(stats);
  const total = set === 1 ? mapPower : unroundedPlayerPower({ ...stats, damage: stats.damage / set });
  const health = total ? stats.maxHp / total : 0;
  const armor = total ? 3 * stats.armor / total : 0;
  const regen = total ? 10 * stats.regen / total : 0;
  const attack = Math.max(0, 1 - health - armor - regen);
  const attackRate = weapon ? options.savedInterval ?? weaponAttackInterval(weapon, stats.attackRate) : 31;
  return {
    rating: truePower(Math.round(mapPower)),
    fighter: {
      maxHp: 9000 + 4000 * health,
      armor: 25 + 300 * armor,
      regen: 100 * regen,
      damage: weapon && stats.damage > 0 ? (900 + 400 * attack) * attackRate * set : 0,
      attackRate,
    },
  };
}
