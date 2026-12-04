import {
  DEFAULT_GUILD_DOCTRINE, DEFAULT_GUILD_FORMATION,
  GUILD_DOCTRINE_META, GUILD_DOCTRINES, GUILD_FORMATION_META, GUILD_FORMATIONS,
  type GuildDoctrine, type GuildFormation,
} from "../../shared/guild-war";
import type { GuildSnapshot } from "../../shared/guilds";
import { itemDefinition } from "../../shared/items";
import { formatCompactNumber } from "./number-format";

export type GuildWarDraft = {
  buildSlot: number;
  formation: GuildFormation;
  doctrine: GuildDoctrine;
};

type WarSetupOptions = {
  doc: Document;
  snapshot: GuildSnapshot;
  busy: boolean;
  draft: GuildWarDraft | null;
  onDraftChange: (next: GuildWarDraft) => void;
  onSave: (draft: GuildWarDraft) => void;
};

function weaponLabel(itemId: string | undefined) {
  if (!itemId) return "Unarmed";
  return itemDefinition(itemId)?.name ?? itemId.replace(/_/g, " ");
}

/**
 * Renders each member's War Build selector, 3-Row + Flank Formation picker,
 * Battle Doctrine selector, Prestige-safe Weekly Snapshot status, and the
 * whole guild's live formation board.
 */
export function renderGuildWarSetup(parent: HTMLElement, options: WarSetupOptions) {
  const { doc, snapshot, busy, onDraftChange, onSave } = options;
  const own = snapshot.guild;
  if (!own) return;
  const serverSetup = own.warSetup;
  const current: GuildWarDraft = options.draft ?? {
    buildSlot: serverSetup?.buildSlot ?? -1,
    formation: serverSetup?.formation ?? DEFAULT_GUILD_FORMATION,
    doctrine: serverSetup?.doctrine ?? DEFAULT_GUILD_DOCTRINE,
  };
  const dirty = Boolean(
    serverSetup && (
      current.buildSlot !== serverSetup.buildSlot
      || current.formation !== serverSetup.formation
      || current.doctrine !== serverSetup.doctrine
    ),
  );

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  // 1. Weekly Snapshot & Prestige-Safe Protection Banner.
  const banner = el("section", undefined, `guild-war-snapshot${serverSetup?.usingWeeklyPeak ? " is-peak" : ""}`);
  const snapTitle = serverSetup?.usingWeeklyPeak
    ? `Prestige-safe weekly peak active · ${formatCompactNumber(serverSetup.snapshotPower)} Power`
    : `Weekly War Snapshot · ${formatCompactNumber(serverSetup?.snapshotPower ?? 0)} Power`;
  const snapSub = serverSetup?.usingWeeklyPeak
    ? `Locked from ${serverSetup.snapshotLabel || "earlier this week"} (live ${formatCompactNumber(serverSetup.livePower)}). Prestiging mid-week will not weaken your guild.`
    : `Fighting with ${serverSetup?.snapshotLabel || "Live Loadout"} (${weaponLabel(serverSetup?.weaponItem)}). Your highest weekly combat snapshot is preserved automatically if you Prestige.`;
  banner.append(el("strong", snapTitle), el("p", snapSub));
  parent.append(banner);

  // 2. War Build Picker (Live Loadout or any of the 10 Saved Builds).
  const buildCard = el("section", undefined, "guild-war-section");
  buildCard.append(el("h4", "War Build"), el("p", "Bind a Saved Build so farming gear never changes your guild battle loadout.", "guild-war-hint"));
  const select = el("select", undefined, "guild-war-select");
  select.setAttribute("aria-label", "War Build");
  select.disabled = busy;
  const liveOpt = el("option", "Live Loadout (current gear & cards)");
  liveOpt.value = "-1";
  liveOpt.selected = current.buildSlot === -1;
  select.append(liveOpt);
  for (const saved of serverSetup?.savedBuilds ?? []) {
    const opt = el("option", `${saved.name}${saved.weaponItem ? ` · ${weaponLabel(saved.weaponItem)}` : ""}`);
    opt.value = String(saved.slot);
    opt.selected = current.buildSlot === saved.slot;
    select.append(opt);
  }
  select.addEventListener("change", () => {
    onDraftChange({ ...current, buildSlot: Number(select.value) });
  });
  buildCard.append(select);
  parent.append(buildCard);

  // 3. 3-Row Formation + Flank Selector.
  const formCard = el("section", undefined, "guild-war-section");
  formCard.append(el("h4", "Formation Row"), el("p", "Choose where you deploy when the battle opens.", "guild-war-hint"));
  const formGrid = el("div", undefined, "guild-war-choices");
  for (const key of GUILD_FORMATIONS) {
    const meta = GUILD_FORMATION_META[key];
    const btn = el("button", undefined, `guild-war-choice${current.formation === key ? " is-selected" : ""}`);
    btn.type = "button";
    btn.disabled = busy;
    btn.setAttribute("aria-pressed", String(current.formation === key));
    btn.append(el("strong", meta.label), el("span", meta.detail));
    btn.addEventListener("click", () => onDraftChange({ ...current, formation: key }));
    formGrid.append(btn);
  }
  formCard.append(formGrid);
  parent.append(formCard);

  // 4. Battle Doctrine Selector.
  const docCard = el("section", undefined, "guild-war-section");
  docCard.append(el("h4", "Battle Doctrine"), el("p", "Controls who you prioritize once the clash begins.", "guild-war-hint"));
  const docGrid = el("div", undefined, "guild-war-choices");
  for (const key of GUILD_DOCTRINES) {
    const meta = GUILD_DOCTRINE_META[key];
    const btn = el("button", undefined, `guild-war-choice${current.doctrine === key ? " is-selected" : ""}`);
    btn.type = "button";
    btn.disabled = busy;
    btn.setAttribute("aria-pressed", String(current.doctrine === key));
    btn.append(el("strong", meta.label), el("span", meta.detail));
    btn.addEventListener("click", () => onDraftChange({ ...current, doctrine: key }));
    docGrid.append(btn);
  }
  docCard.append(docGrid);
  parent.append(docCard);

  // 5. Save / Refresh Action.
  const actions = el("div", undefined, "guild-war-actions");
  const save = el("button", dirty ? "Save War Setup" : "Refresh War Snapshot", `guild-button guild-button--${dirty ? "primary" : "secondary"}`);
  save.type = "button";
  save.disabled = busy;
  save.dataset.focusKey = "save-war-setup";
  save.addEventListener("click", () => onSave(current));
  actions.append(save);
  parent.append(actions);

  // 6. Guild Formation Board (every guildmate grouped by formation row).
  const rosterCard = el("section", undefined, "guild-war-section guild-war-roster");
  rosterCard.append(el("h4", "Guild Lineup"), el("p", "How your guild deploys into battle.", "guild-war-hint"));
  for (const rowKey of GUILD_FORMATIONS) {
    const inRow = own.members
      .filter(m => (m.warSetup?.formation ?? DEFAULT_GUILD_FORMATION) === rowKey)
      .sort((a, b) => (b.warSetup?.snapshotPower ?? b.power ?? 0) - (a.warSetup?.snapshotPower ?? a.power ?? 0));
    const group = el("div", undefined, "guild-war-row-group");
    const head = el("div", undefined, "guild-war-row-head");
    head.append(el("strong", GUILD_FORMATION_META[rowKey].label), el("span", `${inRow.length}`));
    group.append(head);
    if (!inRow.length) {
      group.append(el("p", "No members assigned", "guild-war-row-empty"));
    } else {
      const list = el("ul", undefined, "guild-war-row-members");
      for (const member of inRow) {
        const ws = member.warSetup;
        const item = el("li", undefined, `guild-war-member${member.identity === snapshot.identity ? " is-self" : ""}`);
        const nameCol = el("div", undefined, "guild-war-member-main");
        nameCol.append(
          el("strong", member.name),
          el("span", `${weaponLabel(ws?.weaponItem)} · ${GUILD_DOCTRINE_META[ws?.doctrine ?? DEFAULT_GUILD_DOCTRINE].label}`),
        );
        const rightCol = el("div", undefined, "guild-war-member-meta");
        rightCol.append(el("strong", formatCompactNumber(ws?.snapshotPower ?? member.power ?? 0)));
        if (ws?.usingWeeklyPeak) rightCol.append(el("span", "Peak", "guild-war-peak-tag"));
        item.append(nameCol, rightCol);
        list.append(item);
      }
      group.append(list);
    }
    rosterCard.append(group);
  }
  parent.append(rosterCard);
}
