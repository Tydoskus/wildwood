import { unroundedPlayerPower, type PlayerPowerStats } from "./player-power";
import { classSetDamageMultiplier } from "./items";
import { weaponAttackInterval } from "./staff-skills";
import { rootedStat, truePower } from "./true-power";

/**
 * Duels and guild fights spend the same budget. Each rooted contribution
 * steers the build, so scaling every stat together changes only the rating.
 * Keep attack timing and price each strike from DPS, before skills and Mastery.
 */
export function competitiveFighter(stats: PlayerPowerStats, weapon: string,
  options: { head?: string; chest?: string; savedInterval?: number } = {}) {
  // Preserve the matching class set's stated 5% on the final hit. Strip it out
  // of the build weights first so it doesn't also take budget from defense.
  const set = classSetDamageMultiplier(weapon, options.head, options.chest);
  const mapPower = unroundedPlayerPower(stats);
  const health = rootedStat(stats.maxHp);
  const armor = rootedStat(3 * stats.armor);
  const regen = rootedStat(10 * stats.regen);
  const attack = rootedStat(unroundedPlayerPower({ ...stats, damage: stats.damage / set, maxHp: 0, armor: 0, regen: 0 }));
  const total = health + armor + regen + attack || 1;
  const attackRate = weapon ? options.savedInterval ?? weaponAttackInterval(weapon, stats.attackRate) : 31;
  return {
    rating: truePower(Math.round(mapPower)),
    fighter: {
      maxHp: 9000 + 4000 * health / total,
      armor: 25 + 300 * armor / total,
      regen: 100 * regen / total,
      damage: weapon && stats.damage > 0 ? (900 + 400 * attack / total) * attackRate * set : 0,
      attackRate,
    },
  };
}
