import type { DuelFighter } from "./duel-combat";
import { critPowerFactor, playerPowerForStats, type PlayerPowerStats } from "./player-power";
import { weaponAttackInterval, weaponHitFactor } from "./staff-skills";
import { rootedStat, truePower } from "./true-power";

/** Use the same four finished stats as the profile. Attack intervals stay in seconds. */
export function rootedFighterStats(stats: DuelFighter): DuelFighter {
  return {
    maxHp: rootedStat(stats.maxHp),
    damage: rootedStat(stats.damage),
    armor: rootedStat(stats.armor),
    regen: rootedStat(stats.regen),
    attackRate: stats.attackRate,
  };
}

/** Both simulations use the average critical hit and the equipped weapon's timing. */
export function competitiveFighter(stats: PlayerPowerStats, weapon: string) {
  const base = rootedFighterStats(stats);
  return {
    rating: truePower(playerPowerForStats(stats)),
    fighter: {
      ...base,
      damage: weapon ? base.damage * critPowerFactor(stats) * weaponHitFactor(weapon) : 0,
      attackRate: weapon ? weaponAttackInterval(weapon, base.attackRate) : 31,
    },
  };
}
