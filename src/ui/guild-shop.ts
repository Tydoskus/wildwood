import { GUILD_RANKS, guildRankById } from "../../shared/guild-league";
import type { GuildSnapshot } from "../../shared/guilds";

export interface GuildShopProps {
  doc: Document;
  snapshot: GuildSnapshot;
  busy: boolean;
  onClaimWeekly: () => void;
  onBuyItem: (itemId: string) => void;
  onFindGuild: () => void;
}

const fmt = (value: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value);

export function renderGuildShop(parent: HTMLElement, props: GuildShopProps) {
  const { doc, snapshot, busy } = props;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const btn = (label: string, onClick: () => void, style: "primary" | "secondary", disabled: boolean, focusKey: string) => {
    const node = el("button", label, `guild-button guild-button--${style}`);
    node.type = "button";
    node.disabled = busy || disabled;
    node.dataset.focusKey = focusKey;
    node.addEventListener("click", onClick);
    return node;
  };

  if (!snapshot.guild) {
    const empty = el("div", undefined, "guild-empty");
    empty.append(
      el("h3", "Guild Shop"),
      el("p", "Join a guild and fight in guild battles to earn Guild Seals."),
      btn("Find a guild", props.onFindGuild, "primary", false, "shop-find-guild"),
    );
    parent.append(empty);
    return;
  }

  const seals = snapshot.seals ?? 0;
  const rank = guildRankById(snapshot.guild.rank ?? "bronze");

  // Compact top bar: current Seals + current guild Rank payout preview.
  const bar = el("div", undefined, "guild-shop-bar");
  const balance = el("div", undefined, "guild-shop-balance");
  balance.append(
    el("span", "Guild Seals", "guild-shop-label"),
    el("strong", fmt(seals), "guild-shop-value"),
  );
  const nextPayout = el("div", undefined, "guild-shop-rank-note");
  nextPayout.append(
    el("span", `${rank.label} Rank`, `guild-rank-tag guild-rank-tag--${rank.id}`),
    el("span", `Monday payout: +${rank.weeklySeals} Seals`),
  );
  bar.append(balance, nextPayout);
  parent.append(bar);

  // 1-tap Weekly Reward claim row when eligible.
  const weekly = snapshot.weeklyReward;
  if (weekly) {
    const claimRow = el("div", undefined, `guild-row guild-weekly-row${weekly.ready ? " is-ready" : ""}`);
    const copy = el("div", undefined, "guild-row-copy");
    copy.append(
      el("strong", `${weekly.rankLabel} Weekly Reward · +${weekly.seals} Seals`),
      el("span", weekly.ready ? "Ready to claim from last week's battles." : "Claimed for this week."),
    );
    claimRow.append(copy);
    if (weekly.ready) {
      claimRow.append(btn("Claim", props.onClaimWeekly, "primary", false, "claim-weekly-reward"));
    } else {
      claimRow.append(el("span", "Claimed", "guild-report-shared"));
    }
    parent.append(claimRow);
  }

  const heading = el("div", undefined, "guild-section-heading");
  heading.append(el("h3", "Weekly Shop"), el("p", "Resets Monday 00:00 UTC"));
  parent.append(heading);

  const list = el("div", undefined, "guild-list");
  for (const item of snapshot.shop ?? []) {
    const remaining = Math.max(0, item.limit - item.bought);
    const soldOut = remaining <= 0;
    const canAfford = seals >= item.cost;
    const row = el("div", undefined, "guild-row guild-shop-row");
    const copy = el("div", undefined, "guild-row-copy");
    copy.append(
      el("strong", item.name),
      el("span", `${item.detail} · ${remaining}/${item.limit} left`),
    );
    const label = soldOut ? "Sold out" : `${item.cost} Seals`;
    const buy = btn(label, () => props.onBuyItem(item.id), soldOut || !canAfford ? "secondary" : "primary", soldOut || !canAfford, `shop-buy-${item.id}`);
    row.append(copy, buy);
    list.append(row);
  }
  parent.append(list);

  // Collapsible Rank payouts reference (clean, out of the way).
  const tiers = el("details", undefined, "guild-disclosure");
  tiers.append(el("summary", "Rank payouts"));
  const tierList = el("div", undefined, "guild-rank-tiers");
  for (const def of GUILD_RANKS) {
    const line = el("div", undefined, `guild-rank-tier${def.id === rank.id ? " is-current" : ""}`);
    line.append(
      el("span", def.label, `guild-rank-tag guild-rank-tag--${def.id}`),
      el("span", def.minRating > 0 ? `${def.minRating}+` : "Under 1000", "guild-rank-tier-rating"),
      el("strong", `+${def.weeklySeals} Seals / wk`),
    );
    tierList.append(line);
  }
  tiers.append(tierList);
  parent.append(tiers);
}
