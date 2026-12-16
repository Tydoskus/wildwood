import { BALANCE_LATE_BOSS_TARGET_MAX_SECONDS } from "../../shared/rules";
import { formatCompactNumber } from "../ui/number-format";
import { bossReadinessTargetSeconds, type BalanceMapId } from "./map-model";
import type {
  BalanceSimulationConfig, BalanceSimulationResult, EnemyBalanceMetric, MapSummary,
  ProgressionStat, StatProgressionMetric, TimelinePoint, TrialResult,
} from "./simulator";

/** More deaths an hour than this (one every six minutes) and the map is flagged as one the build cannot hold. */
export const DEATHS_PER_HOUR_WARNING = 10;

export function quantile(values: number[], probability: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const fraction = position - lower;
  return sorted[lower + 1] === undefined ? sorted[lower] : sorted[lower] + fraction * (sorted[lower + 1] - sorted[lower]);
}

export function numericQuantile(values: number[], probability: number) {
  return quantile(values, probability) ?? 0;
}

export function timelineForTrials(trials: TrialResult[]): TimelinePoint[] {
  return trials[0].samples.map((sample, index): TimelinePoint => {
    const powers = trials.map((trial) => trial.samples[index].power);
    const dps = trials.map((trial) => trial.samples[index].dps);
    return {
      timeSeconds: sample.timeSeconds,
      powerP10: numericQuantile(powers, .1),
      powerMedian: numericQuantile(powers, .5),
      powerP90: numericQuantile(powers, .9),
      dpsMedian: numericQuantile(dps, .5),
    };
  });
}

export function buildDiagnostics(
  config: BalanceSimulationConfig,
  maps: MapSummary[],
  finalPower: BalanceSimulationResult["finalPower"],
  enemyMetrics: Record<BalanceMapId, EnemyBalanceMetric[]>,
) {
  const diagnostics: string[] = ["Model scope: clock starts after the completed tutorial; no map drops gear: kills pay gold (10% drop 1-3, a first boss clear 2-4) and Weapon Mastery (1 a kill, 50 a first boss clear), and the archer buys the highest bow, Light helmet, Light armor and Ranger Boots grade Mastery opens (the grades between skipped) once the gold is there. Mastery's range, Steady Aim and Hunter's Mark (as expected values), Tailwind, Light armor's and Ranger Boots' speed are modeled; weapon skills (so Skill Proficiency, Volley, Rain of Arrows) are not. Boss readiness and initial full clears are strategy assumptions, not unlock requirements. Each fight counts the target and every camp mate it wakes (aggro radius, group camps, chasers from the last fight), hit by hit after armor, and health carries between fights with regeneration. A death costs the fight in progress, the death screen and the walk back from the map's arrival; a camp just died to is skipped for 10 minutes, and 5 deaths in 3 minutes send the player back a map until it has 1.2× the power and 10 minutes have passed (Auto's rules). Bosses are fought from full health with every ability turn landing; a lost boss fight is a death, retried only once the build would win it. Nobody dodges or kites; gold arrives at once, one upgrade bench, no paid skips."];
  let measuredPacingTargets = 0;
  let pacingTargetsOnTrack = 0;
  let measuredPowerTargets = 0;
  let powerTargetsOnTrack = 0;
  let measuredStatMixes = 0;
  let statMixesOnTrack = 0;
  let measuredStatTimeBalances = 0;
  let statTimeBalancesOnTrack = 0;
  let measuredHeadroomMaps = 0;
  let headroomMapsOnTrack = 0;
  let measuredEncounterRhythmMaps = 0;
  let encounterRhythmMapsOnTrack = 0;
  for (let index = 1; index < maps.length; index += 1) {
    const current = maps[index];
    if (current.reachedPercent < 50) {
      diagnostics.push(`${current.name} is reached in only ${current.reachedPercent.toFixed(0)}% of runs within the selected time window.`);
      continue;
    }
    const bossDurationIsCensored = current.hasBoss && current.completedPercent < 50;
    const openWindowIsShort = !current.hasBoss && current.durationVsTarget !== null && current.durationVsTarget < .75;
    const durationIsCensored = bossDurationIsCensored || openWindowIsShort;
    if (bossDurationIsCensored) {
      diagnostics.push(`${current.name} is not completed by the median run; its displayed map time is a lower bound capped by the simulation window.`);
    } else if (openWindowIsShort) {
      diagnostics.push(`${current.name} has only ${formatDiagnosticDuration(current.durationMedianSeconds)} left in the selected campaign window; extend the simulation before judging its open-map pacing.`);
    } else if (current.durationVsTarget !== null) {
      measuredPacingTargets += 1;
      if (current.durationVsTarget > 1.25) {
        diagnostics.push(`${current.name} takes ${current.durationVsTarget.toFixed(2)}× its ${formatDiagnosticDuration(current.targetDurationSeconds)} target; lower health or improve reward cadence.`);
      } else if (current.durationVsTarget < .75) {
        diagnostics.push(`${current.name} takes only ${current.durationVsTarget.toFixed(2)}× its ${formatDiagnosticDuration(current.targetDurationSeconds)} target; it needs more progression runway.`);
      } else {
        pacingTargetsOnTrack += 1;
      }
    }
    if (current.futureHeadroom) {
      measuredHeadroomMaps += 1;
      if (current.futureHeadroom.reservePass) {
        headroomMapsOnTrack += 1;
      } else {
        diagnostics.push(`${current.name} cannot absorb the reserved ${((current.futureHeadroom.reserveMultiplier - 1) * 100).toFixed(0)}% future progression speed-up without falling below the 75% duration floor; its uniform safe ceiling is only ${current.futureHeadroom.uniformSafeMultiplier.toFixed(2)}×.`);
      }
    }
    if (!durationIsCensored && current.powerGrowthMultiplier !== null && current.targetPowerGrowthMultiplier !== null) {
      measuredPowerTargets += 1;
      const powerFit = current.powerGrowthMultiplier / current.targetPowerGrowthMultiplier;
      if (powerFit > 1.5) {
        diagnostics.push(`${current.name} grows power ${current.powerGrowthMultiplier.toFixed(1)}×, above the ${current.targetPowerGrowthMultiplier.toFixed(1)}× curve budget; flatten its reward spikes.`);
      } else if (powerFit < .65) {
        diagnostics.push(`${current.name} grows power only ${current.powerGrowthMultiplier.toFixed(1)}× against a ${current.targetPowerGrowthMultiplier.toFixed(1)}× curve budget; add smaller, more frequent gains.`);
      } else {
        powerTargetsOnTrack += 1;
      }
    }
    if (current.exitEffectiveStatsMedian) {
      measuredStatMixes += 1;
      const damageToHealth = current.exitEffectiveStatsMedian.damage / Math.max(1, current.exitEffectiveStatsMedian.maxHp);
      if (damageToHealth > .25) {
        diagnostics.push(`${current.name} exits at ${damageToHealth.toFixed(1)}× damage-to-health; damage is outrunning survivability.`);
      } else if (damageToHealth < .025) {
        diagnostics.push(`${current.name} exits at only ${damageToHealth.toFixed(2)}× damage-to-health; check whether damage rewards are keeping fights moving.`);
      } else {
        statMixesOnTrack += 1;
      }
    }
    const timeTracks = current.statProgression.filter((metric) =>
      metric.stat === "damage" ||
      metric.stat === "health" ||
      metric.stat === "armor" ||
      metric.stat === "regeneration");
    // Every map has attack speed and crit camps: the four tracks are weighed among themselves.
    const trackSeconds = timeTracks.reduce((sum, metric) => sum + metric.investmentSecondsMedian, 0);
    const trackShare = (metric: StatProgressionMetric | undefined) => metric ? metric.investmentSecondsMedian / Math.max(1e-9, trackSeconds) * 100 : 0;
    if (timeTracks.length === 4 && timeTracks.every((metric) => metric.investmentSecondsMedian >= 1)) {
      measuredStatTimeBalances += 1;
      const targetShare = 100 / timeTracks.length;
      const damageShare = trackShare(timeTracks.find((metric) => metric.stat === "damage"));
      const defensiveShares = timeTracks
        .filter((metric) => metric.stat !== "damage")
        .map(trackShare);
      const defensiveSpread = Math.max(...defensiveShares) - Math.min(...defensiveShares);
      if (
        damageShare <= targetShare * 2 &&
        Math.min(...defensiveShares) >= targetShare * .5 &&
        defensiveSpread <= targetShare
      ) {
        statTimeBalancesOnTrack += 1;
      }
    }
    if (!durationIsCensored && current.curveProgress && current.targetCurveProgress) {
      const actual = current.curveProgress;
      const target = current.targetCurveProgress;
      if (actual.p25 < target.p25 - .1) {
        diagnostics.push(`${current.name} has a flat opening: it earns ${(actual.p25 * 100).toFixed(0)}% of its log-power growth in the first quarter versus a ${(target.p25 * 100).toFixed(0)}% target.`);
      } else if (actual.p25 > target.p25 + .15) {
        diagnostics.push(`${current.name} is too front-loaded: it earns ${(actual.p25 * 100).toFixed(0)}% of its log-power growth in the first quarter versus a ${(target.p25 * 100).toFixed(0)}% target.`);
      } else if (actual.p75 < target.p75 - .1) {
        diagnostics.push(`${current.name} stalls late: it reaches ${(actual.p75 * 100).toFixed(0)}% of its log-power growth by three quarters versus a ${(target.p75 * 100).toFixed(0)}% target.`);
      }
    }
    if (!durationIsCensored && current.momentum) {
      if (current.momentum.longestGainGapSharePercent > 20) {
        diagnostics.push(`${current.name}'s longest wait for a cumulative +${current.momentum.meaningfulGainPercent.toFixed(0)}% power gain is ${formatDiagnosticDuration(current.momentum.longestGainGapSeconds)} (${current.momentum.longestGainGapSharePercent.toFixed(0)}% of the map); future accelerators may skip nearby rewards instead of fixing this stall.`);
      }
      if (current.momentum.largestSingleJumpGrowthSharePercent > 25) {
        diagnostics.push(`${current.name}'s largest single progression event supplies ${current.momentum.largestSingleJumpGrowthSharePercent.toFixed(0)}% of its logarithmic map growth; reserve smaller milestones around that spike.`);
      }
    }
    if (current.timeBudgetMedian) {
      const budget = current.timeBudgetMedian;
      const total = Object.values(budget).reduce((sum, seconds) => sum + seconds, 0);
      const waitShare = budget.respawnWaitSeconds / Math.max(1, total);
      const travelShare = budget.travelSeconds / Math.max(1, total);
      if (waitShare > .15) {
        diagnostics.push(`${current.name} spends ${(waitShare * 100).toFixed(0)}% of measured map time waiting for respawns; this is delay rather than progression.`);
      }
      if (travelShare > .35) {
        diagnostics.push(`${current.name} spends ${(travelShare * 100).toFixed(0)}% of measured map time traveling; check camp spacing before adding enemy health.`);
      }
    }
    const activeStats = current.statProgression.filter((metric) => metric.investmentSecondsMedian >= 1);
    const productiveStats = activeStats.filter(
      (metric): metric is StatProgressionMetric & { secondsPerOnePercentPower: number } =>
        metric.secondsPerOnePercentPower !== null && metric.rewardPowerGainMedian > 0,
    );
    if (productiveStats.length >= 2) {
      const fastest = [...productiveStats].sort(
        (left, right) => left.secondsPerOnePercentPower - right.secondsPerOnePercentPower,
      )[0];
      const slowest = [...productiveStats].sort(
        (left, right) => right.secondsPerOnePercentPower - left.secondsPerOnePercentPower,
      )[0];
      const efficiencyGap = slowest.secondsPerOnePercentPower / Math.max(.01, fastest.secondsPerOnePercentPower);
      if (efficiencyGap >= 4 && slowest.investmentSharePercent >= 8) {
        diagnostics.push(`${current.name}: ${progressionStatLabel(slowest.stat)} takes ${formatDiagnosticDuration(slowest.secondsPerOnePercentPower)} per +1% entry power versus ${formatDiagnosticDuration(fastest.secondsPerOnePercentPower)} for ${progressionStatLabel(fastest.stat)}, while consuming ${slowest.investmentSharePercent.toFixed(0)}% of pursued-stat time.`);
      }
    }
    const lowReturn = [...activeStats].sort(
      (left, right) =>
        (right.investmentSharePercent - right.rewardGrowthSharePercent) -
        (left.investmentSharePercent - left.rewardGrowthSharePercent),
    )[0];
    if (lowReturn && lowReturn.investmentSharePercent - lowReturn.rewardGrowthSharePercent >= 20) {
      diagnostics.push(`${current.name}: ${progressionStatLabel(lowReturn.stat)} uses ${lowReturn.investmentSharePercent.toFixed(0)}% of pursued-stat time but supplies only ${lowReturn.rewardGrowthSharePercent.toFixed(0)}% of measured map power growth.`);
    }
    const zeroReturn = activeStats.find((metric) => metric.rewardPowerGainMedian <= Number.EPSILON);
    if (zeroReturn) {
      diagnostics.push(`${current.name}: ${progressionStatLabel(zeroReturn.stat)} is still pursued for ${formatDiagnosticDuration(zeroReturn.investmentSecondsMedian)} after its direct reward has stopped increasing canonical power.`);
    }
    if (current.exitPowerComponentsMedian) {
      const equipmentShare = current.exitPowerComponentsMedian.equipmentSharePercent;
      const entryShare = current.entryPowerComponentsMedian?.equipmentSharePercent ?? 0;
      if (equipmentShare > 50) {
        diagnostics.push(`${current.name} exits with ${equipmentShare.toFixed(0)}% of canonical power supplied by equipment bonuses; test a lower equipment-strength what-if before changing enemy stats.`);
      } else if (equipmentShare - entryShare > 20) {
        diagnostics.push(`${current.name}'s equipment share jumps ${entryShare.toFixed(0)}% → ${equipmentShare.toFixed(0)}%; a drop may be acting as the map's dominant power spike.`);
      }
    }
    if (current.hasBoss && current.bossFightMedianSeconds !== null && current.durationMedianSeconds) {
      const bossShare = current.bossFightMedianSeconds / current.durationMedianSeconds;
      if (bossShare > .25) diagnostics.push(`${current.name}'s boss consumes ${(bossShare * 100).toFixed(0)}% of median map time; keep the boss as a capstone rather than the whole progression wall.`);
      if (!durationIsCensored && current.timeBudgetMedian) {
        measuredEncounterRhythmMaps += 1;
        const measuredTime = Object.values(current.timeBudgetMedian).reduce((sum, seconds) => sum + seconds, 0);
        const travelShare = current.timeBudgetMedian.travelSeconds / Math.max(1, measuredTime);
        let rhythmIsOnTrack = true;
        if (bossShare < .025) {
          diagnostics.push(`${current.name}'s boss is only ${(bossShare * 100).toFixed(1)}% of median map time; it has stopped reading as a capstone.`);
          rhythmIsOnTrack = false;
        }
        if (travelShare < .03) {
          diagnostics.push(`${current.name} spends only ${(travelShare * 100).toFixed(1)}% of measured map time traveling; shorten encounter walls or require more reward cycles so the world does not disappear.`);
          rhythmIsOnTrack = false;
        }
        if (rhythmIsOnTrack) encounterRhythmMapsOnTrack += 1;
      }
    }
    if (current.bossRewardGrowthSharePercent !== null && current.bossRewardGrowthSharePercent > 25) {
      diagnostics.push(`${current.name}'s boss reward or drop supplies ${current.bossRewardGrowthSharePercent.toFixed(0)}% of the map's total power gain; move more of that growth into regular encounters.`);
    }
    if (current.hasBoss && current.bossTtkAtExitMedianSeconds !== null) {
      const readinessTarget = bossReadinessTargetSeconds(current.mapId, config);
      const readinessRatio = current.bossTtkAtExitMedianSeconds / Math.max(1, readinessTarget);
      if (readinessRatio > 1.1) {
        diagnostics.push(`${current.name} ends at ${formatDiagnosticDuration(current.bossTtkAtExitMedianSeconds)} boss TTK, ${readinessRatio.toFixed(1)}× its ${formatDiagnosticDuration(readinessTarget)} readiness target; regular rewards are not keeping damage on pace.`);
      }
    }
    if (current.bossFirstClearEfficiencyRatioMedian !== null && current.bossFirstClearEfficiencyRatioMedian >= 1.5) {
      diagnostics.push(`${current.name}: the first-clear boss reward is ${current.bossFirstClearEfficiencyRatioMedian.toFixed(1)}× the best regular reward rate.`);
    }
  }
  for (const map of maps) {
    if (!map.repeatBossKillsMedian) continue;
    const power = map.repeatBossPowerGainMedian ?? 0;
    const ratio = (map.bossRepeatEfficiencyRatioMedian ?? 0).toFixed(1);
    diagnostics.push(power > Number.EPSILON
      ? map.name + " repeat clears add " + formatCompactNumber(power) + " median power at " + ratio + "× the best regular rate."
      : map.name + ": repeat clears grant no permanent power.");
  }
  if (measuredPacingTargets > 0) {
    diagnostics.unshift(`Pacing curve: ${pacingTargetsOnTrack}/${measuredPacingTargets} measured maps land within ±25% of their explicit duration targets.`);
  }
  const powerCurveOnTrack = measuredPowerTargets > 0 && measuredPowerTargets === powerTargetsOnTrack;
  if (powerCurveOnTrack) {
    diagnostics.splice(measuredPacingTargets > 0 ? 1 : 0, 0, `Power curve: ${powerTargetsOnTrack}/${measuredPowerTargets} measured maps stay near the ${config.targetMapPowerMultiplier.toFixed(1)}× per-map growth budget.`);
  }
  if (measuredStatMixes > 0 && measuredStatMixes === statMixesOnTrack) {
    diagnostics.splice((measuredPacingTargets > 0 ? 1 : 0) + (powerCurveOnTrack ? 1 : 0), 0, `Stat mix: ${statMixesOnTrack}/${measuredStatMixes} maps keep damage and health inside the authored combat envelope.`);
  }
  if (measuredStatTimeBalances > 0) {
    diagnostics.push(
      "Stat farming: " + statTimeBalancesOnTrack + "/" + measuredStatTimeBalances +
      " measured maps keep defensive tracks within equal-time range and damage at or below two equal-share tracks.",
    );
  }
  if (measuredHeadroomMaps > 0) {
    diagnostics.unshift(`Future-system reserve: ${headroomMapsOnTrack}/${measuredHeadroomMaps} measured maps stay above the 75% duration floor under a uniform ${((config.futureSpeedupReserveMultiplier - 1) * 100).toFixed(0)}% progression speed-up.`);
  }
  if (measuredEncounterRhythmMaps > 0) {
    diagnostics.unshift(`Encounter rhythm: ${encounterRhythmMapsOnTrack}/${measuredEncounterRhythmMaps} completed post-Forest maps keep bosses visible (≥2.5% of time) and travel present (≥3%).`);
  }
  const spread = finalPower.p10 > 0 ? finalPower.p90 / finalPower.p10 : 1;
  if (spread > 3) {
    diagnostics.push(`Runs end ${spread.toFixed(1)}× apart in final power (P90 to P10), above the current 3× hard band; inspect strategy mix and Smith purchase timing before changing base rewards.`);
  } else if (spread > 1.75) {
    diagnostics.push(`Runs end ${spread.toFixed(1)}× apart in final power (P90 to P10); this is playable but remains above the 1.75× long-term ideal.`);
  }
  for (const map of maps.filter((entry) => entry.reachedPercent >= 50)) {
    const metrics = enemyMetrics[map.mapId];
    const productive = metrics.filter((metric) => metric.combatPowerPerMinute > 0);
    const middle = productive.length ? productive[Math.floor(productive.length / 2)].combatPowerPerMinute : 0;
    const best = productive[0];
    if (best && middle > 0 && best.combatPowerPerMinute / middle >= 4) {
      diagnostics.push(`${map.name}: ${best.enemy} produces ${(best.combatPowerPerMinute / middle).toFixed(1)}× the median enemy's combat power per minute, so optimal farming collapses onto one reward track.`);
    }
    const lethal = metrics.filter((metric) => metric.hitsToDefeatPlayer <= 1);
    if (lethal.length >= Math.ceil(metrics.length / 2)) {
      diagnostics.push(`${map.name}: ${lethal.length}/${metrics.length} enemy types can one-hit the representative entry build; progression timing counts the deaths but not dodging.`);
    }
    const wall = [...metrics].sort((left, right) => right.ttkVsMapMedian - left.ttkVsMapMedian)[0];
    if (wall && wall.ttkVsMapMedian >= 2.5) {
      diagnostics.push(`${map.name}: ${wall.enemy}${wall.elite ? " (elite)" : ""} takes ${wall.ttkVsMapMedian.toFixed(1)}× the map's median enemy TTK and consumes ${wall.fullClearCombatSharePercent.toFixed(0)}% of a full clear's combat time.`);
    }
    const eliteTtks = metrics.filter((metric) => metric.elite).map((metric) => metric.timeToKillSeconds);
    const regularTtks = metrics.filter((metric) => !metric.elite).map((metric) => metric.timeToKillSeconds);
    if (eliteTtks.length && regularTtks.length) {
      const eliteGap = numericQuantile(eliteTtks, .5) / Math.max(.01, numericQuantile(regularTtks, .5));
      if (eliteGap >= 3) {
        diagnostics.push(`${map.name}'s median elite takes ${eliteGap.toFixed(1)}× as long to defeat as its median regular enemy; narrow that gap if elites feel like health walls.`);
      }
    }
    const referenceHitSizes = metrics.flatMap((metric) => metric.referenceHitPercentOfHealth === null ? [] : [metric.referenceHitPercentOfHealth]);
    if (referenceHitSizes.length) {
      const weakestReferenceHit = Math.min(...referenceHitSizes);
      const strongestReferenceHit = Math.max(...referenceHitSizes);
      if (weakestReferenceHit < 6) {
        diagnostics.push(`${map.name}: the weakest regular hit is only ${weakestReferenceHit.toFixed(1)}% of the calibrated reference build's HP after armor; this map may feel harmless even when its raw damage looks large.`);
      }
      if (strongestReferenceHit > 22) {
        diagnostics.push(`${map.name}: the strongest regular hit reaches ${strongestReferenceHit.toFixed(1)}% of the calibrated reference build's HP after armor; check for accidental one-shot pressure.`);
      }
    }
  }
  const lastReached = [...maps].reverse().find((map) => map.reachedPercent >= 50);
  if (lastReached) diagnostics.push(`The median run reaches ${lastReached.name}; map durations include travel, respawns, farming, and a solo boss attempted at the map-aware readiness target (${(config.bossTargetSeconds / 60).toFixed(1)}m minimum, ${(BALANCE_LATE_BOSS_TARGET_MAX_SECONDS / 60).toFixed(0)}m late-map cap).`);
  for (const map of maps) {
    if (map.reachedPercent < 50 || map.deathsMedian === null) continue;
    const perHour = map.deathsPerHourMedian ?? 0;
    if (perHour > DEATHS_PER_HOUR_WARNING) {
      const share = map.durationMedianSeconds ? (map.deathSecondsMedian ?? 0) / map.durationMedianSeconds * 100 : 0;
      const fellBack = (map.fallbacksMedian ?? 0) > 0
        ? ` and falls back a map ${Math.round(map.fallbacksMedian ?? 0)}× for ${formatDiagnosticDuration(map.fallbackSecondsMedian)}`
        : "";
      diagnostics.push(`${map.name}: the median run dies ${perHour.toFixed(1)} times an hour (${Math.round(map.farmDeathsMedian ?? 0)} farming, ${Math.round(map.bossDeathsMedian ?? 0)} at the boss), losing ${formatDiagnosticDuration(map.deathSecondsMedian)} (${share.toFixed(0)}% of its map time)${fellBack}; above ${DEATHS_PER_HOUR_WARNING} an hour the entry build cannot hold this map's camps.`);
    }
    if ((map.bossDeathsMedian ?? 0) >= 1) {
      diagnostics.push(`${map.name}: the boss wins the median run's first attempt at the readiness target (${Math.round(map.bossDeathsMedian ?? 0)} boss death${Math.round(map.bossDeathsMedian ?? 0) === 1 ? "" : "s"}); the readiness gate does not mean the fight is survivable, so the player farms on until it is.`);
    }
  }
  diagnostics.push("Deaths assume a player who stands and shoots: no dodging, kiting or walking away from a losing fight, and a boss lands one average ability hit per ability turn.");
  return diagnostics;
}

function progressionStatLabel(stat: ProgressionStat) {
  if (stat === "attackSpeed") return "attack speed";
  if (stat === "regeneration") return "regeneration";
  return stat;
}

function formatDiagnosticDuration(seconds: number | null) {
  if (seconds === null) return "selected";
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  if (seconds < 3_600) return `${(seconds / 60).toFixed(0)}m`;
  return `${(seconds / 3_600).toFixed(seconds < 36_000 ? 2 : 1)}h`;
}
