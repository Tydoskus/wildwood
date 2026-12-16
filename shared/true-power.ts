/** Every 16× increase in a finished map stat doubles its value outside the map. */
export function rootedStat(value: number) {
  return Number.isFinite(value) && value > 0 ? Math.sqrt(Math.sqrt(value)) : 0;
}

export const truePower = rootedStat;

/** Keep small improvements visible before the first hundred points. */
export function truePowerScore(mapPower: number) {
  const power = truePower(mapPower);
  const scale = power < 10 ? 100 : power < 100 ? 10 : 1;
  return Math.round(power * scale) / scale;
}

/** Only for replaying guild reports that used normalized fighters. */
export function legacyGuildHitFactor(attacker: number, target: number, version: 8 | 9) {
  if (attacker <= target) return 1;
  const lead = version === 8 ? attacker - target
    : 400 * (Math.log10(Math.max(1, attacker)) - Math.log10(Math.max(1, target)));
  return 1 + .25 * lead / (300 + lead);
}
