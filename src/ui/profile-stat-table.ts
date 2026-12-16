import type { ProfileStatDisplayRow, ProfileStatDisplaySource } from "./profile-stat-steps";

/** Keep the source, change and running total in the same columns for every step. */
export function renderStatRows(grid: HTMLElement, identity: string, rows: ProfileStatDisplayRow[]) {
  const doc = grid.ownerDocument;
  const expanded = new Set(grid.dataset.identity === identity
    ? Array.from(grid.querySelectorAll<HTMLElement>("details[open], button[aria-expanded=true]"), item => item.dataset.stat)
    : []);
  const element = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string, text?: string) => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const line = (step: ProfileStatDisplaySource, compare = false) => {
    const row = element(step.details ? "summary" : "div", "profile-stat-step");
    row.append(element("span", "profile-stat-label", step.label));
    if (compare) {
      row.classList.add("profile-stat-compare");
      row.append(element("span", "profile-stat-original", step.unrootedValue),
        element("span", "profile-stat-arrow", step.unrootedValue ? "→" : ""));
    }
    row.append(element("span", "profile-stat-change", step.value),
      element("span", "profile-stat-equals", step.operator ?? (step.value ? "=" : "")), element("span", "profile-stat-result", step.result));
    return row;
  };
  const pairs: HTMLElement[] = [];
  for (const [index, stat] of rows.entries()) {
    // Keep both summaries in place. Either calculation can use the full row below them.
    if (index % 2 === 0) pairs.push(element("div", "profile-stat-pair"));
    const summary = element("button", `profile-stat-summary profile-stat-${stat.kind}`);
    summary.type = "button";
    summary.dataset.stat = stat.kind;
    summary.append(element("span", "profile-stat-label", stat.label), element("span", "profile-stat-total", stat.total));
    const calculation = element("div", "profile-stat-steps");
    calculation.id = `profile-steps-${stat.kind}`;
    summary.setAttribute("aria-controls", calculation.id);
    const toggle = (open: boolean) => {
      calculation.hidden = !open;
      summary.setAttribute("aria-expanded", String(open));
    };
    toggle(expanded.has(stat.kind));
    summary.addEventListener("click", () => toggle(calculation.hidden));
    const compare = stat.unrootedMultiplier !== undefined && stat.sources.some(step => step.unrootedValue);
    const heading = line({ label: stat.label, unrootedValue: compare ? "Unrooted" : undefined, value: compare ? "True" : "Change",
      operator: "", result: "Total" }, compare);
    heading.classList.add("profile-stat-heading");
    calculation.append(heading, line({ label: "Base", value: "", result: stat.base }, compare));
    for (const step of stat.sources) {
      if (!step.details) {
        calculation.append(line(step, compare));
        continue;
      }
      const equipment = element("details", "profile-stat-gear");
      equipment.dataset.stat = `${stat.kind}-gear`;
      equipment.open = expanded.has(equipment.dataset.stat);
      const breakdown = element("div", "profile-stat-parts");
      breakdown.append(...step.details.map(part => line(part)));
      equipment.append(line(step, compare), breakdown);
      calculation.append(equipment);
    }
    if (stat.multiplier && stat.sources.length > 1) {
      const total = line({ label: "Combined", value: `×${stat.multiplier}`,
        unrootedValue: compare ? `×${stat.unrootedMultiplier}` : undefined, result: stat.total }, compare);
      total.classList.add("profile-stat-final");
      calculation.append(total);
    }
    if (stat.alternatives?.length) {
      const extra = element("div", "profile-stat-parts");
      extra.append(element("div", "profile-stat-note", "With Bounty cards"));
      for (const item of stat.alternatives) extra.append(line({ label: item.label, value: "", result: item.total }));
      calculation.append(extra);
    }
    if (stat.expandedDetail) calculation.append(element("div", "profile-stat-note", stat.expandedDetail));
    pairs[pairs.length - 1].append(summary, calculation);
  }
  grid.dataset.identity = identity;
  grid.replaceChildren(...pairs);
}
