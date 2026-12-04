import {
  GUILD_DOCTRINE_META, GUILD_FORMATION_META,
  type GuildBattleLedger, type GuildBattleLedgerEntry,
} from "../../shared/guild-war";
import { formatCompactNumber } from "./number-format";

/**
 * Post-Battle Stats & MVP Breakdown matching WildStat's native Guild window aesthetic:
 * solid beveled controls, hairline rows, crisp outlined numbers, and tabbed teams for phones.
 */
export function renderGuildBattleLedger(
  doc: Document,
  ledger: GuildBattleLedger,
  names: [string, string],
  outcome: "VICTORY" | "DEFEAT" | "DRAW",
): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  const root = el("section", undefined, "guild-ledger");
  root.setAttribute("aria-label", "Battle stats");

  // 1. Clean MVP Headline Bar (no soft neon gradient card).
  const mvp = ledger.entries[ledger.mvpIndex];
  if (mvp) {
    const tag = mvp.side === "attacker" ? names[0] : names[1];
    const bar = el("div", undefined, "guild-ledger-mvp");
    bar.append(
      el("span", "MVP", "guild-ledger-mvp-badge"),
      el("strong", `${mvp.name} [${tag}]`),
      el("span", `${formatCompactNumber(mvp.damageDealt)} DMG · ${mvp.knockouts} KO`, "guild-ledger-mvp-stat"),
    );
    root.append(bar);
  }

  // 2. Team Switcher Tabs (keeps the table crisp and readable on narrow phone screens).
  let activeSide: "attacker" | "defender" = outcome === "DEFEAT" ? "defender" : "attacker";
  const tabs = el("div", undefined, "guild-battle-tabs guild-ledger-tabs");
  const body = el("div", undefined, "guild-ledger-body");

  const renderSide = () => {
    const sum = activeSide === "attacker" ? ledger.attackerTotals : ledger.defenderTotals;
    const rows: GuildBattleLedgerEntry[] = ledger.entries
      .filter(entry => entry.side === activeSide)
      .sort((a, b) => Number(b.mvp) - Number(a.mvp) || b.damageDealt - a.damageDealt || b.knockouts - a.knockouts);

    const summary = el("div", undefined, "guild-ledger-summary");
    summary.append(
      el("span", `DMG ${formatCompactNumber(sum.damageDealt)}`),
      el("span", `MIT ${formatCompactNumber(sum.mitigated + sum.reflected)}`),
      el("span", `HEAL ${formatCompactNumber(sum.healing)}`),
      el("span", `${sum.knockouts} KO`),
    );

    const table = el("table", undefined, "guild-ledger-table");
    const thead = el("thead");
    const hr = el("tr");
    for (const col of ["Player", "DMG", "MIT", "HEAL", "KO"]) hr.append(el("th", col));
    thead.append(hr);
    table.append(thead);

    const tbody = el("tbody");
    for (const entry of rows) {
      const tr = el("tr", undefined, `${entry.mvp ? "is-mvp " : ""}${entry.survived ? "is-alive" : "is-ko"}`);
      const cell = el("td", undefined, "guild-ledger-fighter");
      const name = el("strong", entry.mvp ? `★ ${entry.name}` : entry.name);
      const sub = el("span", `${GUILD_FORMATION_META[entry.formation].short} · ${GUILD_DOCTRINE_META[entry.doctrine].label}`, "guild-ledger-fighter-meta");
      cell.append(name, sub);
      tr.append(
        cell,
        el("td", formatCompactNumber(entry.damageDealt)),
        el("td", formatCompactNumber(entry.mitigated + entry.reflected)),
        el("td", formatCompactNumber(entry.healing)),
        el("td", String(entry.knockouts)),
      );
      tbody.append(tr);
    }
    table.append(tbody);
    body.replaceChildren(summary, table);
  };

  for (const [side, label] of [
    ["attacker", `[${names[0]}]${outcome === "VICTORY" ? " · Win" : ""}`],
    ["defender", `[${names[1]}]${outcome === "DEFEAT" ? " · Win" : ""}`],
  ] as const) {
    const btn = el("button", label, "guild-button guild-button--quiet");
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(activeSide === side));
    btn.addEventListener("click", () => {
      activeSide = side;
      for (const child of tabs.children) child.setAttribute("aria-pressed", String(child === btn));
      renderSide();
    });
    tabs.append(btn);
  }

  renderSide();
  root.append(tabs, body);
  return root;
}
