/** A tenfold gain on fighting maps always adds 100 True Power, at any point in progression. */
export function truePower(mapPower: number) {
  return Number.isFinite(mapPower) && mapPower > 1 ? 100 * Math.log10(mapPower) : 0;
}

/** Whole points for identity labels and guild totals. Don't abbreviate 1,247 as 1.2k. */
export function truePowerScore(mapPower: number) {
  return Math.round(truePower(mapPower));
}

/** Compare unrounded scores. A 300 point lead earns half of the maximum 25% hit bonus. */
export function powerHitFactor(attacker: number, target: number) {
  const lead = Math.max(0, attacker - target);
  return 1 + .25 * lead / (300 + lead);
}
