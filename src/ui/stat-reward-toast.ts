import { attackCapInterval, attackSpeedLabel, type AttackCapArg } from "../../shared/stat-rating";
import { formatCompactNumber } from "./number-format";

type StatRewardPresentation = {
  label: string;
};

export type StatRewardToastModel = StatRewardPresentation & {
  stat: string;
  amount: string;
  value: number;
  capped: boolean;
};

const STAT_REWARD_PRESENTATION: Readonly<Record<string, StatRewardPresentation>> = {
  DAMAGE: { label: "Damage" },
  "MAX HEALTH": { label: "Max Health" },
  ARMOR: { label: "Armor" },
  "ATK/SEC": { label: "Attack Speed" },
  "ATTACK SPEED": { label: "Attack Speed" },
  "CRIT DAMAGE": { label: "Crit Damage" },
  "HP/SEC": { label: "Regeneration" },
  // Soul kills (soul-dimension-runtime.ts): shown as stat gains, kept apart from the run's own so totals never mix.
  "SOUL XP": { label: "Soul XP" },
  "SOUL DAMAGE": { label: "Soul Damage" },
  "SOUL HEALTH": { label: "Soul Health" },
  "SOUL ARMOR": { label: "Soul Armor" },
  "SOUL REGEN": { label: "Soul Regen" },
  "SOUL ATTACK SPEED": { label: "Soul Attack Speed" },
  "SOUL CRIT DAMAGE": { label: "Soul Crit Damage" },
};
/** Stats whose gains read as a percentage (+0.2%): none, crit damage is a rating. */
const PERCENT_STATS = new Set<string>();
/** Stats whose gains read as a multiplier (+0.002×): a soul crit damage kill (soulRewardText). */
const MULTIPLIER_STATS = new Set<string>(["SOUL CRIT DAMAGE"]);
/** Stats whose gains read as attacks a second (+0.001/s): a soul attack speed kill (soulRewardText). */
const RATE_STATS = new Set<string>(["SOUL ATTACK SPEED"]);
/** Every name an attack speed gain goes by: each shows Capped at the cap. */
const ATTACK_SPEED_STATS = new Set<string>(["ATK/SEC", "ATTACK SPEED", "SOUL ATTACK SPEED"]);

/**
 * Whether attack speed reads as capped: the same rule the profile's "(Max)"
 * uses (attackSpeedLabel), under the player's whole cap, Quick Draw and
 * Reflect Only both in. The rating curve only closes in on the cap, so the
 * interval itself never reaches it.
 */
export function attackSpeedReadsCapped(interval: number, cap: AttackCapArg) {
  const fastest = attackCapInterval(cap);
  if (!(interval > 0) || !Number.isFinite(interval)) return false;
  return attackSpeedLabel(1 / Math.max(interval, fastest), 1 / fastest).endsWith("(Max)");
}

const COMPACT_MULTIPLIERS: Readonly<Record<string, number>> = {
  "": 1,
  k: 1e3,
  m: 1e6,
  b: 1e9,
  t: 1e12,
  qd: 1e15,
  qn: 1e18,
  sx: 1e21,
  sp: 1e24,
  oc: 1e27,
  no: 1e30,
  dc: 1e33,
  ud: 1e36,
  dd: 1e39,
  td: 1e42,
  qad: 1e45,
  qid: 1e48,
  sxd: 1e51,
  spd: 1e54,
  ocd: 1e57,
  nod: 1e60,
  vg: 1e63,
};

function statRewardValue(amount: string) {
  if (amount.endsWith("×")) amount = amount.slice(0, -1);
  if (amount.endsWith("/s")) amount = amount.slice(0, -2);
  if (amount.endsWith("%")) { const value = Number(amount.slice(1, -1)); return amount.startsWith("+") && Number.isFinite(value) ? value : null; }
  // Scientific notation (a setting) reads as mantissa and exponent: +5.00e6.
  const scientific = /^\+([0-9]+(?:\.[0-9]+)?)e([0-9]+)$/i.exec(amount);
  if (scientific) { const value = Number(scientific[1]) * 10 ** Number(scientific[2]); return Number.isFinite(value) ? value : null; }
  const match = /^\+([0-9]+(?:\.[0-9]+)?)([a-z]*)$/i.exec(amount);
  if (!match) return null;
  const multiplier = COMPACT_MULTIPLIERS[match[2].toLowerCase()];
  if (multiplier === undefined) return null;
  const value = Number(match[1]) * multiplier;
  return Number.isFinite(value) ? value : null;
}

export function formatStatRewardToastAmount(stat: string, value: number) {
  if (PERCENT_STATS.has(stat)) return `+${+value.toFixed(2)}%`;
  if (MULTIPLIER_STATS.has(stat)) return `+${+value.toFixed(3)}×`;
  if (RATE_STATS.has(stat)) return `+${+value.toFixed(3)}/s`;
  if (stat === "ATK/SEC" || (Math.abs(value) < 1_000 && !Number.isInteger(value))) {
    return `+${value.toFixed(2)}`;
  }
  return `+${formatCompactNumber(value)}`;
}

export function statRewardToastModel(text: string, attackSpeedCapped = false): StatRewardToastModel | null {
  const match = /^(\+\S+)\s+(.+)$/.exec(text.trim());
  if (!match) return null;
  const stat = match[2].toUpperCase();
  const presentation = STAT_REWARD_PRESENTATION[stat];
  const value = statRewardValue(match[1]);
  if (!presentation || value === null) return null;
  const capped = ATTACK_SPEED_STATS.has(stat) && attackSpeedCapped;
  return { stat, amount: capped ? "Capped" : match[1], value: capped ? 0 : value, capped, ...presentation };
}

export function createStatRewardToast(text: string, color: string, attackSpeedCapped = false) {
  const entry = document.createElement("div");
  entry.className = "pickup";

  const model = statRewardToastModel(text, attackSpeedCapped);
  if (!model) {
    entry.textContent = text;
    entry.style.color = color;
    return entry;
  }

  entry.classList.add("stat-reward-toast", "stat-gain-toast");
  if (model.capped) entry.classList.add("is-capped");
  entry.style.setProperty("--stat-reward-accent", color);
  entry.setAttribute("role", "status");
  entry.setAttribute("aria-label", `${model.label} ${model.amount}`);

  const label = document.createElement("span");
  label.className = "stat-reward-label";
  label.textContent = model.label;

  const amount = document.createElement("strong");
  amount.className = "stat-reward-value";
  amount.textContent = model.amount;

  entry.append(label, amount);
  return entry;
}

export type CardCopy = { name: string; count: number; color: string; artSource: string };
/** Another copy of a card already owned: its portrait, name and how many are owned now, in its rarity's colour. */
export function createCardCopyToast(copy: CardCopy) {
  const entry = document.createElement("div");
  entry.className = "pickup stat-reward-toast progress-completion-toast card-copy-toast";
  entry.style.setProperty("--stat-reward-accent", copy.color);
  entry.setAttribute("role", "status");
  const amount = `×${copy.count.toLocaleString("en-US")}`;
  entry.setAttribute("aria-label", `${copy.name} ${amount}`);
  const icon = document.createElement("span");
  icon.className = "stat-reward-icon card-copy-art";
  icon.setAttribute("aria-hidden", "true");
  if (copy.artSource) icon.style.backgroundImage = `url(${copy.artSource})`;
  const label = document.createElement("span");
  label.className = "stat-reward-label";
  label.textContent = copy.name;
  const value = document.createElement("strong");
  value.className = "stat-reward-value";
  value.textContent = amount;
  entry.append(icon, label, value);
  return entry;
}

export type ProgressCompletionKind = "Research" | "Slot Upgrade" | "Soul Level";
/** Uses the enemy reward card for completed account progression, and a Soul Level reached. */
export function createProgressCompletionToast(kind: ProgressCompletionKind, detail: string, iconText: string, color: string) {
  const title = kind === "Soul Level" ? "Soul Level Up" : `${kind} Complete`;
  const entry = document.createElement("div");
  entry.className = "pickup stat-reward-toast progress-completion-toast";
  entry.style.setProperty("--stat-reward-accent", color);
  entry.setAttribute("role", "status");
  entry.setAttribute("aria-label", `${title}: ${detail}`);

  const icon = document.createElement("span");
  icon.className = "stat-reward-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = iconText;
  const label = document.createElement("span");
  label.className = "stat-reward-label";
  label.textContent = title;
  const value = document.createElement("strong");
  value.className = "stat-reward-value";
  value.textContent = detail;
  entry.append(icon, label, value);
  return entry;
}
