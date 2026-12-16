import { formatCompactNumber } from "../../shared/compact-number";
import { ONBOARDING_MAP_ID } from "../../shared/onboarding";
import { isProceduralMap } from "../../shared/procedural-map-core";
import { MAP_IDS } from "../../shared/rules";
import { isSoulMap } from "../../shared/soul-dimension";
import { rootedStat, truePowerScore } from "../../shared/true-power";

const fightingMaps = new Set(MAP_IDS);

/** A duel can take place over a fighting map. The arena takes precedence. */
export function showsMapPower(mapId: string, inArena: boolean) {
  return !inArena && (fightingMaps.has(mapId) || isProceduralMap(mapId) || isSoulMap(mapId) || mapId === ONBOARDING_MAP_ID);
}

export function formatPlayerPower(mapPower: number, onMap = false) {
  return onMap ? formatCompactNumber(mapPower) : formatScore(truePowerScore(mapPower));
}

/** A guild sum or gain is already rooted. Never apply the conversion to it again. */
export function formatScore(score: number) {
  return score < 100 ? String(Number(score.toFixed(score < 10 ? 2 : 1))) : formatCompactNumber(score);
}

/** Town receives map HP. Duels already carry True HP, including fractional values. */
export function healthPool(hp: number, maxHp: number, shield: number, view: "map" | "town" | "duel") {
  const ratio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
  if (view === "map") return {
    ratio,
    text: `${formatCompactNumber(Math.max(0, Math.ceil(hp)))} / ${formatCompactNumber(Math.ceil(maxHp))}`,
    shield: shield > 0 ? ` +${formatCompactNumber(shield)}` : "",
  };
  const capacity = view === "duel" ? maxHp : rootedStat(maxHp);
  return {
    ratio,
    text: `${formatScore(capacity * ratio)} / ${formatScore(capacity)}`,
    shield: shield > 0 && maxHp > 0 ? ` +${formatScore(capacity * (shield / maxHp))}` : "",
  };
}
