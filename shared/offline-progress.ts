import { CHALLENGE_ABSOLUTE_MIN_INTERVAL } from "./prestige-challenge";
import { damageAfterArmor } from "./combat";
import { campaignPopulation } from "./campaign-combat";
import { ENEMY_TYPES } from "./enemy-definitions";
import type { MapBalanceSnapshot } from "./map-balance-types";
import { endlessSiteLane, generateMap, generatedEnemyStats, isProceduralMap, proceduralMapId, proceduralMapNumber } from "./procedural-maps";
import { MAP_IDS, REGULAR_ENEMY_RESPAWN_SECONDS } from "./rules";
import { campaignMapUnlocked, type CampaignAccess } from "./equipment-access";
import { critPowerFactor, type PlayerPowerStats } from "./player-power";

/** The most farming one absence is worth, however long the player was gone (Offline Time research adds to it). */
export const OFFLINE_WINDOW_SECONDS = 8 * 60 * 60;
/**
 * How long a build has to hold a map for offline farming to stay on it. The
 * pressure below is tuned against an hour, shorter than the offline window, so a
 * longer window never moves anyone to an easier map.
 */
export const OFFLINE_SURVIVAL_SECONDS = 60 * 60;
/**
 * Below this there is nothing to report: a reconnect, a tab reload, or a
 * dropped socket should not open a summary for four seconds of loot.
 */
export const OFFLINE_MINIMUM_SECONDS = 60;
/** Walking to the next live enemy. Farming is not a queue of touching mobs. */
export const OFFLINE_APPROACH_SECONDS = 2.5;
/**
 * The share of a camp's swings that actually land on a player who is playing
 * properly: kiting at bow range, pulling one target at a time, stepping out of
 * a wind-up. Multiplying raw camp damage by a number this small is the whole
 * difference between a survivability check and a death sentence.
 *
 * It is calibrated, not guessed. The reference build for a map is what the
 * curve expects a player to be carrying when they farm it, so that build has
 * to clear the check on its own map with room to spare; at .25 it does. The
 * reference builds out-class the balance curve's maps, so only the upper end is pinned.
 */
export const OFFLINE_INCOMING_PRESSURE = .25;
/**
 * Endless lanes carry health, damage and rewards but no authored attack speed.
 * One swing a second is the campaign median and the harsher assumption, so it
 * is what survivability is judged against.
 */
export const OFFLINE_DEFAULT_ATTACKS_PER_SECOND = 1;
export type OfflineEnemy = {
  /** The species key for campaign maps, or the reward lane for endless ones. */
  enemy: string;
  hp: number;
  damage: number;
  attacksPerSecond: number;
  population: number;
  reward: { type: string; amount: number };
};

export type OfflineReward = { type: string; amount: number; count: number };

export type OfflineFarmOutcome = {
  mapId: string;
  survivable: boolean;
  /** Seconds of this map the player can take before dying; Infinity if never. */
  secondsToDie: number;
  killsPerSecond: number;
  kills: number;
  rewards: OfflineReward[];
};

/**
 * Every regular enemy a map can hold, collapsed to one row per reward lane.
 *
 * Offline farming never touches a boss: bosses are server-owned encounters
 * with their own budgets, and granting one away from the keyboard would hand
 * out map unlocks nobody fought for.
 */
export function offlineEnemyRoster(mapId: string, balance?: MapBalanceSnapshot): OfflineEnemy[] {
  if (isProceduralMap(mapId)) {
    const map = generateMap(mapId);
    const byLane = new Map<string, OfflineEnemy>();
    for (const camp of map.camps) {
      for (let site = 0; site < camp.count; site += 1) {
        // Mirrors the reward lane that enemyDefeatDefinition resolves per site.
        const lane = endlessSiteLane(camp, site);
        const existing = byLane.get(lane);
        if (existing) { existing.population += 1; continue; }
        const stats = balance?.lanes[lane] ?? generatedEnemyStats(map, lane);
        byLane.set(lane, {
          enemy: lane,
          hp: stats.hp,
          damage: stats.damage,
          attacksPerSecond: OFFLINE_DEFAULT_ATTACKS_PER_SECOND,
          population: 1,
          reward: { ...stats.reward },
        });
      }
    }
    return [...byLane.values()];
  }
  const roster: OfflineEnemy[] = [];
  for (const [enemy, population] of campaignPopulation(mapId) ?? []) {
    const definition = balance?.enemies[enemy] ?? ENEMY_TYPES[enemy];
    roster.push({
      enemy,
      hp: definition.hp,
      damage: definition.damage,
      attacksPerSecond: definition.attackSpeed,
      population,
      reward: { ...definition.reward },
    });
  }
  return roster;
}

/** Largest-remainder split, so the reported kills add up to the total exactly. */
function distributeKills(roster: readonly OfflineEnemy[], kills: number, totalPopulation: number) {
  const exact = roster.map((entry) => kills * entry.population / totalPopulation);
  const counts = exact.map((value) => Math.floor(value));
  let remaining = kills - counts.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((left, right) => right.remainder - left.remainder || left.index - right.index);
  for (const { index } of order) {
    if (remaining <= 0) break;
    counts[index] += 1;
    remaining -= 1;
  }
  return counts;
}

/**
 * What one map yields over an unattended window, and whether the player would
 * still be standing at the end of it.
 *
 * The throughput is closed-form rather than stepped: kills are bounded from
 * above by how fast the player's damage clears an average enemy, and from
 * above again by how fast the map can put enemies back. Whichever bound is
 * lower is the real rate. Survival is the same shape — incoming damage while
 * in contact, less regeneration, against the health pool.
 */
export function simulateOfflineFarming(
  mapId: string,
  stats: PlayerPowerStats,
  windowSeconds: number,
  options: { balance?: MapBalanceSnapshot; respawnSeconds?: number } = {},
): OfflineFarmOutcome {
  const empty: OfflineFarmOutcome = {
    mapId, survivable: false, secondsToDie: 0, killsPerSecond: 0, kills: 0, rewards: [],
  };
  const seconds = Number.isFinite(windowSeconds) ? Math.max(0, windowSeconds) : 0;
  const roster = offlineEnemyRoster(mapId, options.balance);
  const totalPopulation = roster.reduce((sum, entry) => sum + entry.population, 0);
  if (!roster.length || !totalPopulation || !seconds) return empty;

  // Crits count, as power counts them (critPowerFactor), so a crit build farms away about as fast as online.
  const dps = stats.damage * critPowerFactor(stats) / Math.max(CHALLENGE_ABSOLUTE_MIN_INTERVAL, stats.attackRate);
  if (!(dps > 0)) return empty;

  const meanFightSeconds = roster.reduce((sum, entry) => sum + entry.population * entry.hp / dps, 0) / totalPopulation;
  const cycleSeconds = meanFightSeconds + OFFLINE_APPROACH_SECONDS;
  if (!Number.isFinite(cycleSeconds) || cycleSeconds <= 0) return empty;

  const respawnSeconds = Math.max(1e-6, options.respawnSeconds ?? options.balance?.regularRespawnSeconds ?? REGULAR_ENEMY_RESPAWN_SECONDS);
  const killsPerSecond = Math.min(1 / cycleSeconds, totalPopulation / respawnSeconds);

  const meanIncomingPerSecond = roster.reduce((sum, entry) =>
    sum + entry.population * damageAfterArmor(entry.damage, stats.armor) * entry.attacksPerSecond, 0) / totalPopulation;
  const contactShare = meanFightSeconds / cycleSeconds;
  const sustainedIncoming = meanIncomingPerSecond * OFFLINE_INCOMING_PRESSURE * contactShare - stats.regen;
  const secondsToDie = sustainedIncoming <= 0 ? Infinity : stats.maxHp / sustainedIncoming;
  const survivable = secondsToDie >= Math.min(seconds, OFFLINE_SURVIVAL_SECONDS);
  if (!survivable) return { ...empty, secondsToDie, killsPerSecond };

  const kills = Math.floor(killsPerSecond * seconds);
  if (!kills) return { mapId, survivable, secondsToDie, killsPerSecond, kills: 0, rewards: [] };
  const counts = distributeKills(roster, kills, totalPopulation);
  const rewards: OfflineReward[] = [];
  roster.forEach((entry, index) => {
    if (!counts[index]) return;
    rewards.push({ type: entry.reward.type, amount: entry.reward.amount, count: counts[index] });
  });
  return { mapId, survivable, secondsToDie, killsPerSecond, kills, rewards };
}

/** Endless is a continuous range. Keep its upper bound, even for accounts thousands of stages ahead. */
export type OfflineLadder = { highestEndless: number; campaign: string[] };

export function offlineFarmableMaps(
  progress: CampaignAccess,
  endless: { completed: number; unlocked: boolean },
): OfflineLadder {
  const campaign = MAP_IDS.filter((_mapId, index) => campaignMapUnlocked(index, progress)).reverse();
  if (!campaign.includes(MAP_IDS[0])) campaign.push(MAP_IDS[0]);
  const completed = Number.isSafeInteger(endless.completed) ? Math.max(0, endless.completed) : 0;
  return { campaign, highestEndless: endless.unlocked ? Math.min(Number.MAX_SAFE_INTEGER, completed + 1) : 0 };
}

type OfflineSearchOptions = {
  balanceFor?: (mapId: string) => MapBalanceSnapshot | undefined;
  respawnSeconds?: number;
  respawnSecondsFor?: (mapId: string, balance: MapBalanceSnapshot | undefined) => number;
  /** The current visit can be on a different balance revision. */
  pinnedMapId?: string;
  /** The last viable absolute stage, before any change in campaign length. A hint only. */
  lastFarmStage?: number;
};

/**
 * Every generated stage has the same lane populations and respawn settings. Health and hits
 * increase together until capped. For a fixed build and duration, a failure rules out every
 * harder stage on this revision. Exclude the one pinned visit from that inference.
 */
function bestEndlessFarm(high: number, probe: (id: string) => OfflineFarmOutcome, options: OfflineSearchOptions) {
  const pinned = proceduralMapNumber(options.pinnedMapId ?? "") ?? 0;
  const pays = (n: number) => probe(proceduralMapId(n)).kills > 0;
  if (pays(high)) return high;
  // Search the ordinary stages by rank, skipping a pin even when it is the highest stage.
  const skip = pinned > 0 && pinned <= high;
  const stage = (rank: number) => skip && rank >= pinned ? rank + 1 : rank;
  const top = high - Number(skip);
  if (!top) return 0;
  let good = 0, bad = top + 1;
  const test = (rank: number) => {
    if (pays(stage(rank))) good = rank;
    else bad = rank;
  };
  test(top);
  const hint = (options.lastFarmStage ?? 0) - MAP_IDS.length;
  if (!good && hint > 0 && hint < high && hint !== pinned) {
    const rank = skip && hint > pinned ? hint - 1 : hint;
    if (Number.isSafeInteger(rank) && rank < bad) test(rank);
  }
  // Nearby misses are common. Double the distance until a lower bound is found.
  for (let gap = 1; !good && bad > 1; gap *= 2) test(Math.max(1, bad - gap));
  while (bad - good > 1) test(good + Math.floor((bad - good) / 2));
  const best = good ? stage(good) : 0;
  return skip && pinned > best && pays(pinned) ? pinned : best;
}

/** Explicit lists (including campaign maps) have no monotonicity requirement. */
export function resolveOfflineFarming(
  ladder: OfflineLadder | readonly string[],
  stats: PlayerPowerStats,
  windowSeconds: number,
  options: OfflineSearchOptions = {},
): OfflineFarmOutcome | null {
  const tried = new Map<string, OfflineFarmOutcome>();
  let first: OfflineFarmOutcome | null = null;
  function probe(mapId: string) {
    const cached = tried.get(mapId);
    if (cached) return cached;
    const balance = options.balanceFor?.(mapId);
    const outcome = simulateOfflineFarming(mapId, stats, windowSeconds, {
      balance,
      respawnSeconds: options.respawnSecondsFor?.(mapId, balance) ?? options.respawnSeconds,
    });
    tried.set(mapId, outcome);
    first ??= outcome;
    return outcome;
  }
  if ("highestEndless" in ladder && ladder.highestEndless > 0) {
    const best = bestEndlessFarm(ladder.highestEndless, probe, options);
    if (best) return probe(proceduralMapId(best));
  }
  for (const mapId of "campaign" in ladder ? ladder.campaign : ladder) {
    const outcome = probe(mapId);
    if (outcome.kills > 0) return outcome;
  }
  // A blocked report should name the highest map the player attempted.
  return first;
}
