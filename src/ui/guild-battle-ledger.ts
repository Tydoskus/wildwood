import {
  GUILD_DOCTRINE_META, GUILD_FORMATION_META,
  type GuildBattleLedger, type GuildBattleLedgerEntry,
} from "../../shared/guild-war";
import { itemDefinition } from "../../shared/items";
import { formatCompactNumber } from "./number-format";

function shortWeapon(itemId: string | undefined) {
  if (!itemId) return "";
  return itemDefinition(itemId)?.name ?? "";
}

/**
 * Renders the Post-Battle Breakdown & MVP Ledger inside a guild battle replay:
 * MVP highlight, team totals, and sortable per-fighter Damage, Mitigated/Reflected,
 * Healing/Shields, and Knockouts.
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
  root.setAttribute("aria-label", "Battle breakdown");

  // 1. MVP Spotlight Banner.
  const mvp = ledger.entries[ledger.mvpIndex];
  if (mvp) {
    const guildTag = mvp.side === "attacker" ? names[0] : names[1];
    const mvpBox = el("div", undefined, "guild-ledger-mvp");
    const badge = el("span", "MVP", "guild-ledger-mvp-badge");
    const copy = el("div", undefined, "guild-ledger-mvp-copy");
    const subParts = [
      `[${guildTag}]`,
      GUILD_FORMATION_META[mvp.formation].label,
      GUILD_DOCTRINE_META[mvp.doctrine].label,
      shortWeapon(mvp.weaponItem),
    ].filter(Boolean);
    copy.append(
      el("strong", mvp.name),
      el("span", subParts.join(" · ")),
    );
    const statLine = el("div", undefined, "guild-ledger-mvp-stats");
    statLine.append(
      el("span", `${formatCompactNumber(mvp.damageDealt)} DMG`),
      el("span", `${formatCompactNumber(mvp.mitigated + mvp.reflected)} MIT`),
      el("span", `${formatCompactNumber(mvp.healing)} HEAL`),
      el("span", `${mvp.knockouts} KO${mvp.knockouts === 1 ? "" : "s"}`),
    );
    mvpBox.append(badge, copy, statLine);
    root.append(mvpBox);
  }

  // 2. Team Totals Summary Row.
  const totals = el("div", undefined, "guild-ledger-totals");
  for (const [side, label, sum] of [
    ["attacker", `[${names[0]}]${outcome === "VICTORY" ? " · Winner" : ""}`, ledger.attackerTotals],
    ["defender", `[${names[1]}]${outcome === "DEFEAT" ? " · Winner" : ""}`, ledger.defenderTotals],
  ] as const) {
    const box = el("div", undefined, `guild-ledger-team-total guild-ledger-team-total--${side}`);
    box.append(
      el("strong", label),
      el("span", `DMG ${formatCompactNumber(sum.damageDealt)} · MIT ${formatCompactNumber(sum.mitigated + sum.reflected)} · HEAL ${formatCompactNumber(sum.healing)} · ${sum.knockouts} KO`),
    );
    totals.append(box);
  }
  root.append(totals);

  // 3. Per-Side Fighter Breakdown Tables.
  const renderTeamTable = (side: "attacker" | "defender", label: string) => {
    const rows: GuildBattleLedgerEntry[] = ledger.entries
      .filter(entry => entry.side === side)
      .sort((a, b) => Number(b.mvp) - Number(a.mvp) || b.damageDealt - a.damageDealt || b.knockouts - a.knockouts);
    const card = el("div", undefined, "guild-ledger-team");
    card.append(el("h4", `[${label}]`));
    const table = el("table", undefined, "guild-ledger-table");
    const thead = el("thead");
    const hr = el("tr");
    for (const col of ["Fighter", "Damage", "Mit / Ref", "Heal / Shd", "KO"]) hr.append(el("th", col));
    thead.append(hr);
    table.append(thead);
    const tbody = el("tbody");
    for (const entry of rows) {
      const tr = el("tr", undefined, `${entry.mvp ? "is-mvp " : ""}${entry.survived ? "is-alive" : "is-ko"}`);
      const fighterCell = el("td", undefined, "guild-ledger-fighter");
      const titleRow = el("div", undefined, "guild-ledger-fighter-name");
      titleRow.append(el("strong", entry.name));
      if (entry.mvp) titleRow.append(el("span", "MVP", "guild-ledger-mvp-pill"));
      const metaRow = el("span", `${GUILD_FORMATION_META[entry.formation].short} · ${GUILD_DOCTRINE_META[entry.doctrine].label}`, "guild-ledger-fighter-meta");
      fighterCell.append(titleRow, metaRow);
      const mitText = entry.reflected > 0
        ? `${formatCompactNumber(entry.mitigated)} / ${formatCompactNumber(entry.reflected)}`
        : formatCompactNumber(entry.mitigated);
      tr.append(
        fighterCell,
        el("td", formatCompactNumber(entry.damageDealt)),
        el("td", mitText),
        el("td", formatCompactNumber(entry.healing)),
        el("td", String(entry.knockouts)),
      );
      tbody.append(tr);
    }
    table.append(tbody);
    card.append(table);
    return card;
  };

  const teams = el("div", undefined, "guild-ledger-teams");
  teams.append(renderTeamTable("attacker", names[0]), renderTeamTable("defender", names[1]));
  root.append(teams);
  return root;
}
