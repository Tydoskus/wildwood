import { GUILD_SUPPLIES, type GuildSuppliesView, type GuildWeeklyBonusId, type GuildWeeklyBonusView } from "../../shared/guild-coop";

type SuppliesAndBonusOptions = {
  doc: Document;
  supplies?: GuildSuppliesView | null;
  weeklyBonus?: GuildWeeklyBonusView | null;
  busy: boolean;
  onDonate: (oreId: string) => void;
  onSelectWeeklyBonus: (bonusId: GuildWeeklyBonusId) => void;
};

const EMPTY_HINT: Record<string, string> = {
  food: "Cook or catch fish to donate",
  ore: "Mine ore or craft arrows to donate",
  wood: "Chop logs to donate",
};

/**
 * Compact dark-matte Guild Supplies + Weekly Bonus sections for the Battles → Setup tab.
 * Follows WildStat UI rules: white (#fff) = active selection, solid dark buttons, hairline dividers.
 */
export function renderGuildSuppliesAndBonus(parent: HTMLElement, options: SuppliesAndBonusOptions) {
  const { doc, supplies, weeklyBonus, busy, onDonate, onSelectWeeklyBonus } = options;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  if (supplies) {
    const head = el("div", undefined, "guild-section-heading guild-supplies-heading");
    head.append(
      el("h3", "Supplies"),
      el("p", `Seals ${supplies.dailySealsEarned}/${supplies.dailySealsCap} today`),
    );
    parent.append(head);

    const list = el("div", undefined, "guild-supplies-list");
    const totals: Record<string, { points: number; bonusPct: number }> = {
      food: { points: supplies.food, bonusPct: supplies.hpBonusPct },
      ore: { points: supplies.ore, bonusPct: supplies.damageBonusPct },
      wood: { points: supplies.wood, bonusPct: supplies.armorBonusPct },
    };

    for (const def of GUILD_SUPPLIES) {
      const current = totals[def.id];
      const pct = Math.min(100, Math.round((current.points / Math.max(1, supplies.goal)) * 100));
      const bonusLabel = `+${(current.bonusPct * 100).toFixed(1).replace(/\.0$/, "")}% ${def.statLabel}`;
      const row = el("div", undefined, "guild-supply-row");

      const top = el("div", undefined, "guild-supply-top");
      top.append(
        el("strong", `${def.label} · ${bonusLabel}`),
        el("span", `${current.points}/${supplies.goal}`, "guild-supply-points"),
      );

      const track = el("div", undefined, "guild-supply-track");
      const fill = el("span", undefined, "guild-supply-fill");
      fill.style.width = `${pct}%`;
      track.append(fill);

      const donateBar = el("div", undefined, "guild-supply-actions");
      const choices = supplies.bagOptions.filter(opt => opt.kind === def.id).slice(0, 2);
      if (!choices.length) {
        donateBar.append(el("span", EMPTY_HINT[def.id], "guild-supply-empty"));
      } else {
        for (const opt of choices) {
          const canGive = opt.held >= opt.qty;
          const btn = el("button", undefined, "guild-button guild-button--secondary guild-supply-donate");
          btn.type = "button";
          btn.disabled = busy || !canGive;
          btn.dataset.focusKey = `donate-${opt.oreId}`;
          btn.append(
            el("span", `${opt.label} ×${opt.qty}`),
            el("small", `+${opt.points} (${opt.held})`),
          );
          btn.addEventListener("click", () => onDonate(opt.oreId));
          donateBar.append(btn);
        }
      }

      row.append(top, track, donateBar);
      list.append(row);
    }
    parent.append(list);
  }

  if (weeklyBonus) {
    const head = el("div", undefined, "guild-section-heading guild-bonus-heading");
    const statusText = weeklyBonus.activeLabel
      ? `Active: ${weeklyBonus.activeLabel}`
      : weeklyBonus.unlocked
        ? "Pick 1 bonus for this week"
        : `${weeklyBonus.battlesCount}/${weeklyBonus.battlesNeeded} battles to unlock`;
    head.append(el("h3", "Weekly Bonus"), el("p", statusText));
    parent.append(head);

    const grid = el("div", undefined, "guild-bonus-grid");
    for (const opt of weeklyBonus.options) {
      const active = weeklyBonus.activeId === opt.id;
      const btn = el("button", undefined, `guild-button guild-bonus-chip${active ? " is-active" : ""}`);
      btn.type = "button";
      btn.disabled = busy || !weeklyBonus.unlocked || !weeklyBonus.canChoose || active;
      btn.setAttribute("aria-pressed", String(active));
      btn.dataset.focusKey = `weekly-bonus-${opt.id}`;
      btn.append(el("strong", opt.label), el("small", opt.summary));
      btn.addEventListener("click", () => onSelectWeeklyBonus(opt.id));
      grid.append(btn);
    }
    parent.append(grid);
  }
}
