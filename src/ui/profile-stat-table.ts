import type { ProfileStatDisplayRow, ProfileStatDisplaySource } from "./profile-stat-steps";

/** Keep the source, change and running total in the same columns for every step. */
export function renderStatRows(grid: HTMLElement, identity: string, rows: ProfileStatDisplayRow[]) {
  const doc = grid.ownerDocument;
  const expanded = new Set(grid.dataset.identity === identity
    ? Array.from(grid.querySelectorAll<HTMLDetailsElement>("details[open]"), item => item.dataset.stat)
    : []);
  const element = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string, text?: string) => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const disclosure = (key: string, className: string, summary: HTMLElement) => {
    const details = element("details", className);
    details.dataset.stat = key;
    details.open = expanded.has(key);
    details.append(summary);
    return details;
  };
  const line = (step: ProfileStatDisplaySource) => {
    const row = element(step.details ? "summary" : "div", "profile-stat-step");
    row.append(element("span", "profile-stat-label", step.label), element("span", "profile-stat-change", step.value),
      element("span", "profile-stat-equals", step.value ? "=" : ""), element("span", "profile-stat-result", step.result));
    return row;
  };
  const columns = [0, 1].map(() => element("div", "profile-stat-column"));
  for (const [index, stat] of rows.entries()) {
    const summary = element("summary", "profile-stat-summary");
    summary.append(element("span", "profile-stat-label", stat.label), element("span", "profile-stat-total", stat.total));
    const row = disclosure(stat.kind, `profile-stat-row profile-stat-${stat.kind}`, summary);
    row.style.order = String(index);
    const calculation = element("div", "profile-stat-steps");
    calculation.append(line({ label: "Base", value: "", result: stat.base }));
    for (const step of stat.sources) {
      if (!step.details) {
        calculation.append(line(step));
        continue;
      }
      const equipment = disclosure(`${stat.kind}-gear`, "profile-stat-gear", line(step));
      const breakdown = element("div", "profile-stat-parts");
      breakdown.append(...step.details.map(line));
      equipment.append(breakdown);
      calculation.append(equipment);
    }
    if (stat.multiplier && stat.sources.length > 1) {
      const total = line({ label: "Total", value: `×${stat.multiplier}`, result: stat.total });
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
    row.append(calculation);
    columns[index % columns.length].append(row);
  }
  grid.dataset.identity = identity;
  grid.replaceChildren(...columns);
}
