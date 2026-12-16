import { rootedStat } from "../../shared/true-power";
import { unroundedPlayerPower, type PlayerPowerStats } from "../../shared/player-power";

export const TRACKED_STATS = ['power', 'hp', 'damage', 'armor', 'regen', 'attackSpeed', 'critDamage', 'kills'] as const;
export type TrackedStat = typeof TRACKED_STATS[number];
export type TrackerValues = Record<TrackedStat, number>;
type RunStats = Pick<PlayerPowerStats, "maxHp" | "damage" | "armor" | "regen">;
/**
 * Which build the figures belong to. `run` names the run (the main one, or a
 * challenge's); `basePower` is the power of the stats kills raise, before gear
 * and research, which only climbs within one run.
 */
export type TrackerBuild = {
  run: string;
  basePower: number;
  earned?: RunStats;
  offense?: Pick<PlayerPowerStats, "attackRate" | "critChance" | "critMultiplier">;
};
/**
 * `carried`: gains banked from earlier runs of this session, kept when a prestige does not reset it.
 * `runGain`: the most each stat has gained this run, so a prestige that lowers stats before its level
 * row arrives still banks what the run made.
 */
type Session = { startedAt: number; baseline: TrackerValues; startStats?: RunStats; lastKills: number; prestigeLevel: number; run?: string; peakBasePower?: number;
  carried?: Partial<TrackerValues>; rootedCarried?: Partial<TrackerValues>; runGain?: Partial<TrackerValues>; rootedRunGain?: Partial<TrackerValues> };
const rootable = new Set<TrackedStat>(["power", "hp", "damage", "armor", "regen"]);
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * A fall in base power past this share is another run: an Aggro run started
 * over after a death, or a prestige whose level row came first. Autofarm's
 * gain meter starts over on a fall in power the same way.
 */
export const RUN_POWER_FALL = .1;
/**
 * A changed run must hold this long before the session starts over: a
 * reconnect reads every challenge as off, and research as none, until the
 * rows come back.
 */
export const RUN_SETTLE_MS = 5_000;

function validValues(value: unknown): value is TrackerValues {
  return Boolean(value && typeof value === 'object' && TRACKED_STATS.every(key => {
    const number = (value as TrackerValues)[key];
    return Number.isFinite(number) && number >= 0;
  }));
}
const validBuild = (build: TrackerBuild | undefined) =>
  build && typeof build.run === 'string' && Number.isFinite(build.basePower) && build.basePower >= 0 ? build : undefined;

/**
 * A weaker loadout can leave Power below its starting value for hours. Price the stats actually
 * earned since the start with today's multipliers. Sum their Power separately, so a small camp's
 * gain survives even when adding it to a much larger HP pool would round it away.
 */
function earnedGains(start: RunStats | undefined, build: TrackerBuild | undefined, values: TrackerValues): Partial<TrackerValues> {
  const now = build?.earned;
  if (!now || !start) return {};
  const growth = (key: keyof RunStats, effective: number) =>
    now[key] > start[key] && start[key] >= 0 ? effective * ((now[key] - start[key]) / now[key]) : 0;
  const hp = growth("maxHp", values.hp), damage = growth("damage", values.damage);
  const armor = growth("armor", values.armor), regen = growth("regen", values.regen);
  const power = build.offense ? unroundedPlayerPower({ maxHp: hp, damage, armor, regen, ...build.offense }) : 0;
  return { hp, damage, armor, regen, power };
}

/** Factor the difference of fourth powers to keep gains smaller than one digit of the starting Power. */
function trueGain(base: number, gain: number) {
  if (!(gain > 0)) return 0;
  const end = base + gain;
  return gain / (Math.sqrt(end) + Math.sqrt(base)) / (rootedStat(end) + rootedStat(base));
}

/** Exact own-character values; elapsed time includes time away, as in tracker v2.8. */
export function createStatTrackerModel(storage: Store, now = Date.now) {
  let prestigeLevel = 0;
  let identity = '', session: Session | null = null, current: TrackerValues | null = null;
  let build: TrackerBuild | undefined, changedRunSince: number | null = null;
  /** Off: a prestige keeps the timer running and carries the gains so far into the next run. */
  let resetOnPrestige = true;
  const key = () => `wildstat-native-stat-tracker-v1:${identity}`;
  function save() {
    if (identity && session) try { storage.setItem(key(), JSON.stringify(session)); } catch {}
  }
  function reset() {
    if (!current) return;
    changedRunSince = null;
    session = { startedAt: now(), baseline: { ...current }, startStats: build?.earned, lastKills: current.kills, prestigeLevel,
      ...(build ? { run: build.run, peakBasePower: build.basePower } : {}) };
    save();
  }
  /** A prestige with resetting off: the gains so far are banked and the new run is measured from here; the timer runs on. */
  function carryOver() {
    if (!current || !session) return;
    const carried = { ...session.carried };
    const rootedCarried = { ...session.rootedCarried };
    for (const stat of TRACKED_STATS) {
      const gain = session.runGain?.[stat] ?? 0;
      const base = session.baseline[stat];
      if (rootable.has(stat)) rootedCarried[stat] = (rootedCarried[stat] ?? 0) + (session.rootedRunGain?.[stat] ?? trueGain(base, gain));
      carried[stat] = (carried[stat] ?? 0) + gain;
    }
    changedRunSince = null;
    session = { ...session, baseline: { ...current }, startStats: build?.earned, carried, rootedCarried, runGain: {}, rootedRunGain: {},
      ...(build ? { run: build.run, peakBasePower: build.basePower } : {}) };
    save();
  }
  /** Another run than the session's: a challenge started or ended, or the build fell back toward starting stats. */
  function runChanged() {
    if (!session || !build) return false;
    if (session.run !== undefined && session.run !== build.run) return true;
    return session.peakBasePower !== undefined && build.basePower < session.peakBasePower * (1 - RUN_POWER_FALL);
  }
  function update(nextIdentity: string, values: TrackerValues, nextPrestigeLevel = 0, nextBuild?: TrackerBuild, rooted = false) {
    if (!nextIdentity || !validValues(values)) return null;
    if (identity !== nextIdentity) {
      save();
      identity = nextIdentity;
      session = null;
      changedRunSince = null;
      try {
        const saved = JSON.parse(storage.getItem(key()) || 'null');
        // A saved session missing a stat starts that stat from now, rather than starting over.
        if (saved && saved.baseline && typeof saved.baseline === 'object') saved.baseline = { ...values, ...saved.baseline };
        if (saved && Number.isFinite(saved.startedAt) && saved.startedAt >= 0 && saved.startedAt <= now()
          && validValues(saved.baseline) && Number.isFinite(saved.lastKills) && saved.lastKills >= 0) {
          session = { ...saved, prestigeLevel: Number.isSafeInteger(saved.prestigeLevel) && saved.prestigeLevel >= 0 ? saved.prestigeLevel : 0,
            run: typeof saved.run === 'string' ? saved.run : undefined,
            peakBasePower: Number.isFinite(saved.peakBasePower) && saved.peakBasePower >= 0 ? saved.peakBasePower : undefined };
        }
      } catch {}
    }
    prestigeLevel = Number.isSafeInteger(nextPrestigeLevel) && nextPrestigeLevel >= 0 ? nextPrestigeLevel : 0;
    current = { ...values };
    build = validBuild(nextBuild);
    // Prestige keeps lifetime kills. A temporarily absent prestige row reads as
    // zero and must not erase a session's known level during hydration.
    if (!session || values.kills < session.lastKills) reset();
    else if (prestigeLevel > (session.prestigeLevel ?? 0)) { if (resetOnPrestige) reset(); else carryOver(); }
    // A challenge swaps the whole build, so its gains and time are its own.
    // The new run's figures become the baseline once the change has held.
    if (runChanged()) {
      changedRunSince ??= now();
      // The same run falling back is a prestige (its level row can come second): carried over when resetting is off.
      const fellBack = session!.run === build?.run;
      if (now() - changedRunSince >= RUN_SETTLE_MS) { if (fellBack && !resetOnPrestige) carryOver(); else reset(); }
    } else {
      changedRunSince = null;
      // A saved session with no run takes the run it is read in.
      if (build) {
        session!.run ??= build.run;
        session!.peakBasePower = Math.max(session!.peakBasePower ?? 0, build.basePower);
      }
    }
    prestigeLevel = Math.max(prestigeLevel, session!.prestigeLevel ?? 0);
    session!.prestigeLevel = prestigeLevel;
    session!.lastKills = values.kills;
    // Older saved timers have no per-stat starting values. Keep the timer and start measuring growth now.
    const active = session!;
    active.startStats ??= build?.earned;
    const earned = changedRunSince === null ? earnedGains(active.startStats, build, values) : {};
    const elapsedMs = Math.max(0, now() - active.startedAt);
    const peak = active.runGain ??= {}, rootedPeak = active.rootedRunGain ??= {};
    return {
      elapsedMs,
      rows: TRACKED_STATS.map(stat => {
        // Keep upgrades that raised the total, and count earned stats even in a weaker loadout.
        const net = values[stat] - active.baseline[stat];
        const runGain = Math.max(0, net, earned[stat] ?? 0);
        const start = runGain > net ? Math.max(0, values[stat] - runGain) : active.baseline[stat];
        const gainInTrueStats = rootable.has(stat) ? trueGain(start, runGain) : 0;
        if (runGain > (peak[stat] ?? 0)) {
          peak[stat] = runGain;
          if (rootable.has(stat)) rootedPeak[stat] = gainInTrueStats;
        }
        const convert = rooted && rootable.has(stat);
        const value = convert ? rootedStat(values[stat]) : values[stat];
        const gain = convert ? gainInTrueStats + (active.rootedCarried?.[stat] ?? 0) : runGain + (active.carried?.[stat] ?? 0);
        return { stat, current: value, gain, perHour: elapsedMs >= 1000 ? gain * (3_600_000 / elapsedMs) : 0 };
      }),
    };
  }
  return { update, reset, save, setResetOnPrestige(on: boolean) { resetOnPrestige = on; } };
}
