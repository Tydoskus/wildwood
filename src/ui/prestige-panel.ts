import { formatPercentMultiplier } from './number-format';
import { formatPlayerPower } from '../game/power-display';
import { hasPrestiged, PRESTIGE_PERK_POINTS_PER_LEVEL, PRESTIGE_STAT_GAIN_PER_LEVEL, prestigeCapped, prestigeEndlessRequirement, prestigeRequirementHint, prestigeStatMultiplier } from '../../shared/prestige';
import { PRESTIGE_PERKS, PRESTIGE_PERK_IDS, prestigePerkCost, prestigePerkEffectLabel, prestigePerkMaxRank, prestigePerkPointsSpent, prestigePerkRank,
  type PrestigePerkId, type PrestigePerkRanks } from '../../shared/prestige-perks';
import { PRESTIGE_EXPANSION_PERK_IDS } from '../../shared/prestige-expansion';

export type PrestigeRow = { level: number; perkPoints: number; peakPower: number; prestigedAtMs?: number };
export type PrestigeResult = { ok: boolean; error?: string } | boolean | undefined;

const LOCKED_HINT = 'Defeat Aegis Prime to unlock Prestige.';
/** What a prestige takes away and what it leaves, in the words every prestige window uses. */
export const PRESTIGE_COST = 'Prestige resets your stats and map unlocks. '
  + 'You keep your equipment, still worn. '
  + 'Tech research, slot upgrade levels, ongoing research and upgrades, lifetime kills, name, gems and bought slots all stay.';
export const PRESTIGE_KEEP_COST = 'Keep Stats & Maps active: Prestige keeps your stats, map unlocks, Endless stage, and location.';
/** The warning shown once a prestige button is armed and the next press resets. */
export const PRESTIGE_ARMED_WARNING = 'This cannot be undone.';
export const PRESTIGE_KEEP_ARMED_WARNING = 'Prestige now? Your stats and map unlocks will stay.';
/** What a respec costs, spelled out before the press that does it. */
export const RESPEC_ARMED_WARNING = 'Refunds every spent perk point. Your stats, map and gear stay.';

/** The respec row's line: the points it hands back. Respec is free and keeps the run. */
export function respecLabel(spent: number) {
  return `Refund ${spent} spent point${spent === 1 ? '' : 's'} to place again. Free, and keeps your stats.`;
}

/**
 * The one way a window prestiges: the same reducer call and the same words for
 * success and failure, whether the press came from the prestige panel or from
 * the popup announcing that a level has unlocked. `level` is read after the
 * call resolves, so the message names the level just reached.
 */
export async function submitPrestige(runPrestige: () => Promise<PrestigeResult>, level: () => number)
  : Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  try {
    const result = await runPrestige();
    const ok = typeof result === 'boolean' ? result : result?.ok === true;
    if (ok) return { ok: true, message: `Prestige ${level() || ''}`.trim() + ' complete.' };
    return { ok: false, error: (typeof result === 'object' && result?.error) || "Couldn't prestige. Please try again." };
  } catch {
    return { ok: false, error: "Couldn't prestige. Please try again." };
  }
}

/**
 * What one more prestige adds, from the current level: the stat gain it brings
 * the run to, after the first with the one it has now, and its perk points.
 */
export function prestigeRewardLabel(level: number) {
  const next = Math.round(prestigeStatMultiplier(level + 1) * 100 - 100), now = Math.round(prestigeStatMultiplier(level) * 100 - 100);
  const points = PRESTIGE_PERK_POINTS_PER_LEVEL;
  return `${formatPercentMultiplier(next)} stat gain${level > 0 ? ` (now ${formatPercentMultiplier(now)})` : ''} and ${points} perk point${points === 1 ? '' : 's'}`;
}

export function createPrestigeController(options: {
  openButton: HTMLButtonElement; ownActions: HTMLElement;
  overlay: HTMLElement; closeButton: HTMLButtonElement; confirmButton: HTMLButtonElement; perkList: HTMLElement;
  level: HTMLElement; bonus: HTMLElement; points: HTMLElement; peak: HTMLElement;
  cost: HTMLElement; status: HTMLElement;
  prestige: () => PrestigeRow | null;
  perks: () => PrestigePerkRanks | null | undefined;
  /** The active perk can be switched off even when its rank is owned. */
  keepProgress?: () => boolean;
  spendPerk: (perk: PrestigePerkId) => Promise<PrestigeResult>;
  /** Whether the first Endless map is open: the campaign is complete. */
  unlocked: () => boolean;
  /** Highest Endless boss cleared on this run. */
  completed?: () => number;
  expanded?: () => boolean;
  challenge?: () => boolean;
  /** Reflect Only wins so far: each raises Reflect's cap by one. */
  challengesWon?: () => number;
  /** While Reflect Only runs: its goal, and whether this run meets it. Prestige's own requirement and cap step aside. */
  /** The challenge under way: its goal, whether this run meets it, and (when not Reflect Only) its name and reward. */
  challengeGoal?: () => { label: string; met: boolean; name?: string; reward?: string } | null;
  expansionCountdown?: () => string;
  runPrestige: () => Promise<PrestigeResult>;
  /** Refund every spent perk point for the run's power. The row stays hidden without it. */
  respec?: () => Promise<PrestigeResult>;
  /** The account's one free respec: the same refund, keeping the run's stats. */
  showMessage?: (text: string) => void;
  beforeOpen?: () => void;
}) {
  const { openButton, overlay, confirmButton, status } = options;
  let armed = false, pending = false, respecArmed = false;

  const nextLevel = () => (options.prestige()?.level ?? 0) + 1;
  const keepsProgress = () => options.keepProgress?.() ?? prestigePerkRank(options.perks(), 'keepProgress') > 0;
  const goal = () => options.challenge?.() ? options.challengeGoal?.() ?? null : null;
  const completed = () => options.completed?.() ?? 0;
  const expanded = () => options.expanded?.() ?? false;
  let previousExpanded = expanded();
  const unlocked = () => options.unlocked() && !prestigeCapped(nextLevel(), expanded()) && completed() >= prestigeEndlessRequirement(nextLevel());
  const hint = () => prestigeCapped(nextLevel(), expanded()) && options.expansionCountdown?.()
    || prestigeRequirementHint(options.unlocked(), completed(), nextLevel(), undefined, expanded());
  // Prestiging clears the campaign, which would otherwise lock a player out of
  // the window holding the point they just earned. Anyone who has prestiged,
  // or has a point banked, can always open it; only the reset stays gated.
  const canOpen = () => {
    const row = options.prestige();
    return unlocked() || hasPrestiged(row) || (row?.perkPoints ?? 0) > 0;
  };

  function disarm() {
    armed = false;
    confirmButton.textContent = 'Prestige';
    confirmButton.classList.remove('is-armed');
    respecArmed = false;
  }

  /**
   * One row per perk: what it does, the rank owned, and a button when a point
   * is banked. The rows are built once and then updated in place. Rebuilding
   * them on every render replaced the button between a press and its click,
   * which is why spending a point sometimes took several taps.
   */
  const perkRows = new Map<PrestigePerkId, { element: HTMLElement; rank: HTMLElement; value: HTMLElement; next: HTMLElement; spend: HTMLButtonElement }>();
  /**
   * Respec: every spent point back to place again, for the run's power. It
   * sits under the perks it undoes, appears once a point is spent, and is
   * armed like Prestige: the first press says exactly what it costs, the
   * second does it. The window stays open so the points can go straight back.
   */
  let respecRow: { row: HTMLElement; text: HTMLElement; button: HTMLButtonElement } | null = null;

  function buildRespecRow(create: (tag: string) => HTMLElement) {
    const row = create('div');
    row.className = 'prestige-respec';
    const text = create('div');
    text.className = 'prestige-respec-text';
    const button = create('button') as HTMLButtonElement;
    button.type = 'button';
    button.className = 'prestige-respec-btn';
    button.addEventListener('click', async () => {
      const run = options.respec;
      if (pending || button.disabled || !run) return;
      if (!respecArmed) {
        disarm();
        respecArmed = true;
        status.textContent = RESPEC_ARMED_WARNING;
        render();
        return;
      }
      respecArmed = false; pending = true;
      status.textContent = 'Refunding perk points…';
      render();
      try {
        const result = await run();
        const ok = typeof result === 'boolean' ? result : result?.ok === true;
        status.textContent = ok ? 'Perk points refunded, stats kept. Place them again.'
          : (typeof result === 'object' && result?.error) || "Couldn't respec. Please try again.";
      } catch {
        status.textContent = "Couldn't respec. Please try again.";
      } finally {
        pending = false; render();
      }
    });
    row.append(text, button);
    respecRow = { row, text, button };
    return row;
  }

  function buildPerkRows() {
    // Build from the list's own document so the panel works wherever it is mounted.
    const create = (tag: string) => options.perkList.ownerDocument.createElement(tag) as HTMLElement;
    const rows = PRESTIGE_PERK_IDS.map(id => {
      const row = create('div');
      row.className = 'prestige-perk';
      row.dataset.perk = id;
      // Closed, a row is its name, rank and what it gives now; a tap opens
      // what it does and what the next rank buys. All eight open at once is
      // a wall of small text on a phone.
      const head = create('button') as HTMLButtonElement;
      head.type = 'button';
      head.className = 'prestige-perk-head';
      head.setAttribute('aria-expanded', 'false');
      const title = create('span');
      title.className = 'prestige-perk-title';
      title.textContent = PRESTIGE_PERKS[id].title;
      const rank = create('span');
      rank.className = 'prestige-perk-rank';
      const chevron = create('span');
      chevron.className = 'prestige-perk-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      const value = create('span');
      value.className = 'prestige-perk-value';
      head.append(title, rank, chevron, value);
      const more = create('div');
      more.className = 'prestige-perk-more';
      more.id = `prestigePerkMore-${id}`;
      more.hidden = true;
      head.setAttribute('aria-controls', more.id);
      const detail = create('p');
      detail.className = 'prestige-perk-detail';
      detail.textContent = PRESTIGE_PERKS[id].detail;
      const next = create('p');
      next.className = 'prestige-perk-next';
      more.append(detail, next);
      head.addEventListener('click', () => {
        more.hidden = !more.hidden;
        head.setAttribute('aria-expanded', String(!more.hidden));
        row.classList.toggle('is-open', !more.hidden);
      });
      const spend = create('button') as HTMLButtonElement;
      spend.type = 'button';
      spend.className = 'prestige-perk-spend';
      spend.addEventListener('click', async () => {
        if (spend.disabled) return;
        // Read the rank now rather than closing over the one this row was
        // built with, which a rank bought since would have left stale.
        const rank = prestigePerkRank(options.perks(), id);
        const cost = prestigePerkCost(id);
        disarm();
        pending = true; spend.disabled = true;
        status.textContent = cost > 1
          ? `Spending ${cost} points on ${PRESTIGE_PERKS[id].title}…`
          : `Spending a point on ${PRESTIGE_PERKS[id].title}…`;
        try {
          const result = await options.spendPerk(id);
          const ok = typeof result === 'boolean' ? result : result?.ok === true;
          status.textContent = ok ? `${PRESTIGE_PERKS[id].title} is now rank ${rank + 1}.`
            : (typeof result === 'object' && result?.error) || "Couldn't spend that point.";
        } catch {
          status.textContent = "Couldn't spend that point.";
        } finally {
          pending = false; render();
        }
      });
      row.append(head, spend, more);
      perkRows.set(id, { element: row, rank, value, next, spend });
      return row;
    });
    options.perkList.replaceChildren(...rows, buildRespecRow(create));
  }

  function renderPerks(points: number) {
    if (!perkRows.size) buildPerkRows();
    const ranks = options.perks();
    for (const id of PRESTIGE_PERK_IDS) {
      const row = perkRows.get(id);
      if (!row) continue;
      const rank = prestigePerkRank(ranks, id);
      const coming = !expanded() && (PRESTIGE_EXPANSION_PERK_IDS as readonly string[]).includes(id);
      const cap = prestigePerkMaxRank(id, options.challengesWon?.() ?? 0);
      const cost = prestigePerkCost(id);
      const maxed = rank >= cap;
      row.rank.textContent = `${rank}/${cap}`;
      row.element.classList.toggle('is-unowned', rank < 1);
      // Unowned, the line says what the first point gives instead of "+0%".
      row.value.textContent = rank > 0 ? prestigePerkEffectLabel(id, rank) : `${cost > 1 ? `${cost} pts: ` : 'Rank 1: '}${prestigePerkEffectLabel(id, 1)}`;
      row.next.textContent = maxed ? 'Fully upgraded.' : cost > 1 ? `Costs ${cost} perk points.` : `Next rank: ${prestigePerkEffectLabel(id, rank + 1)}`;
      row.spend.textContent = coming ? 'Coming soon' : maxed ? 'Maxed' : cost > 1 ? `Spend (${cost})` : 'Spend';
      row.spend.disabled = Boolean(options.challenge?.()) || coming || pending || maxed || points < cost;
    }
    if (respecRow) {
      const spent = prestigePerkPointsSpent(ranks);
      respecRow.row.hidden = !options.respec || spent < 1;
      respecRow.text.textContent = respecLabel(spent);
      respecRow.button.textContent = respecArmed ? 'Yes, Respec' : 'Respec';
      respecRow.button.classList.toggle('is-armed', respecArmed);
      respecRow.button.disabled = Boolean(options.challenge?.()) || pending;
    }
  }

  function render() {
    if (previousExpanded !== expanded()) { previousExpanded = expanded(); status.textContent = ''; disarm(); }
    const row = options.prestige();
    const level = row?.level ?? 0;
    options.level.textContent = `PRESTIGE ${level}`;
    options.bonus.textContent = formatPercentMultiplier(Math.round(level * PRESTIGE_STAT_GAIN_PER_LEVEL * 100));
    options.points.textContent = String(row?.perkPoints ?? 0);
    options.peak.textContent = row?.peakPower ? formatPlayerPower(row.peakPower) : '—';
    options.cost.textContent = unlocked()
      ? `${keepsProgress() ? PRESTIGE_KEEP_COST : PRESTIGE_COST} You would earn ${prestigeRewardLabel(level)}.`
      : `Spend the points you have banked. ${hint()}`;
    const challengeGoal = goal();
    if (challengeGoal) options.cost.textContent = `${challengeGoal.name ?? 'Reflect Only'} goal: ${challengeGoal.label}. Then press Prestige to win ${challengeGoal.reward ?? '+0.5 attacks/sec'} and restore your saved run.`;
    renderPerks(row?.perkPoints ?? 0);
    // Enabled only once this prestige's whole requirement is met: the campaign and
    // the Endless stage (procedural_progress is subscribed everywhere, base-subscription.ts).
    confirmButton.disabled = pending || (challengeGoal ? !challengeGoal.met : !unlocked());
    confirmButton.hidden = false;
    if (challengeGoal) { if (!challengeGoal.met && !status.textContent) status.textContent = `${challengeGoal.name ?? 'Reflect Only'}: ${challengeGoal.label} to win.`; }
    else if (!unlocked() && (!status.textContent || status.textContent.startsWith("Prestige 20 uncapped in "))) status.textContent = hint();
  }

  /** Called whenever the profile window renders, so the button tracks progress. */
  /** Also runs on the 100ms HUD tick, so it only writes what changed. */
  function refresh(ownProfile: boolean) {
    if (options.ownActions.hidden !== !ownProfile) options.ownActions.hidden = !ownProfile;
    const open = canOpen();
    if (openButton.disabled !== !open) openButton.disabled = !open;
    const title = open ? 'Prestige' : hint() || LOCKED_HINT;
    if (openButton.title !== title) openButton.title = title;
    if (openButton.getAttribute('aria-disabled') !== String(!open)) openButton.setAttribute('aria-disabled', String(!open));
    const row = options.prestige();
    const label = row?.level ? `Prestige ${row.level}` : 'Prestige';
    if (openButton.textContent !== label) openButton.textContent = label;
    if (!overlay.hidden) render();
  }

  function open() {
    options.beforeOpen?.();
    disarm();
    // Whatever still stands in the way is shown inside, where the requirement
    // is spelled out, rather than used to keep the window shut.
    status.textContent = canOpen() ? '' : hint() || LOCKED_HINT;
    overlay.hidden = false;
    render();
  }
  function close() { overlay.hidden = true; disarm(); }

  openButton.addEventListener('click', open);
  options.closeButton.addEventListener('click', close);
  confirmButton.addEventListener('click', async () => {
    // The whole requirement, as the button's own state; the server still decides and says why if it refuses.
    const challengeGoal = goal();
    if (pending || (challengeGoal ? !challengeGoal.met : !unlocked())) {
      if (!pending) status.textContent = challengeGoal ? `${challengeGoal.name ?? 'Reflect Only'}: ${challengeGoal.label} to win.` : hint() || LOCKED_HINT;
      return;
    }
    // Losing every map unlock deserves a second press, not a single tap.
    if (!armed) {
      disarm();
      armed = true;
      confirmButton.textContent = 'Yes, prestige';
      confirmButton.classList.add('is-armed');
      status.textContent = challengeGoal ? `Win ${challengeGoal.name ?? 'Reflect Only'} and restore your saved run.` : keepsProgress() ? PRESTIGE_KEEP_ARMED_WARNING : PRESTIGE_ARMED_WARNING;
      render();   // repaints a respec this press disarmed
      return;
    }
    const completingChallenge = options.challenge?.();
    pending = true; disarm();
    status.textContent = 'Prestiging…';
    confirmButton.disabled = true;
    try {
      const outcome = await submitPrestige(options.runPrestige, () => options.prestige()?.level ?? 0);
      if (outcome.ok) {
        // Only challenge wins hand off to a separate result window. Keep the
        // current tab, scroll and expanded perks for the next level or point.
        if (completingChallenge) close();
        else if (overlay.hidden) options.showMessage?.(outcome.message);
        else status.textContent = outcome.message;
      } else {
        status.textContent = outcome.error;
      }
    } finally {
      pending = false; render();
    }
  });

  return { refresh, open, close, render, get isOpen() { return !overlay.hidden; } };
}
