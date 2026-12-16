import { rootedStat } from "../../shared/true-power";
import { formatCompactNumber, formatMultiplierChange } from "./number-format";

export type ProfileStatDisplaySource = {
  label: string;
  value: string;
  unrootedValue?: string;
  operator?: string;
  result: string;
  details?: ProfileStatDisplaySource[];
};

export type ProfileStatDisplayRow = {
  kind: string;
  label: string;
  base: string;
  total: string;
  multiplier?: string;
  unrootedMultiplier?: string;
  expandedDetail?: string;
  sources: ProfileStatDisplaySource[];
  alternatives?: { label: string; total: string }[];
};

/** Keep the running value at combat precision. Round only the numbers drawn on screen. */
export function statSteps(base: number, format: (value: number) => string, unrooted = true) {
  const scale = unrooted ? (amount: number) => amount : rootedStat;
  const display = (amount: number) => format(scale(amount));
  const sources: ProfileStatDisplaySource[] = [];
  let amount = base;
  function multiply(label: string, factor: number, details?: ProfileStatDisplaySource[]) {
    if (factor === 1) return;
    amount *= factor;
    sources.push({ label, value: formatMultiplierChange(scale(factor)), result: display(amount),
      ...(!unrooted && { unrootedValue: formatMultiplierChange(factor) }), ...(details ? { details } : {}) });
  }
  function add(label: string, increase: number) {
    if (Math.abs(increase) < 1e-10) return;
    amount += increase;
    const change = format(increase);
    // A very small share of a rating near the cap can round to zero. Keep it in the sum without a "+0" row.
    if (change !== format(0)) sources.push({ label, value: (increase > 0 ? "+" : "") + change, result: display(amount) });
  }
  function cap(limit: number) {
    if (amount <= limit) return;
    amount = limit;
    sources.push({ label: "Cap", value: "", result: display(amount) });
  }
  function equipment(gear: { equipment: number; slotUpgrade: number; refine: number }) {
    const bare = 1 + gear.equipment, upgraded = bare + gear.slotUpgrade, full = upgraded + gear.refine;
    if (full === 1) return;
    // The item inspection already includes the slot and refine. Only its final bonus enters the main calculation.
    const details: ProfileStatDisplaySource[] = [{ label: "Base item", value: "", result: formatMultiplierChange(bare) }];
    if (gear.slotUpgrade) details.push({ label: "Slot upgrade", value: formatMultiplierChange(upgraded / bare), result: formatMultiplierChange(upgraded) });
    if (gear.refine) details.push({ label: "Refine", value: formatMultiplierChange(full / upgraded), result: formatMultiplierChange(full) });
    if (!unrooted) details.push({ label: "Fourth root", value: formatMultiplierChange(full), operator: "→", result: formatMultiplierChange(scale(full)) });
    multiply("Equipment", full, details.length > 1 ? details : undefined);
  }
  function row(kind: string, label: string, options: { total?: string; multiplier?: number; expandedDetail?: string } = {}): ProfileStatDisplayRow {
    const multiplier = (n: number) => n >= 1_000_000 ? formatCompactNumber(n) : n.toFixed(2);
    return { kind, label, base: display(base), total: options.total ?? display(amount), sources,
      multiplier: options.multiplier === undefined ? undefined : multiplier(scale(options.multiplier)),
      ...(!unrooted && options.multiplier !== undefined && { unrootedMultiplier: multiplier(options.multiplier) }),
      expandedDetail: options.expandedDetail };
  }
  return { multiply, add, cap, equipment, row };
}
