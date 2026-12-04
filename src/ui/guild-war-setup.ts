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
  applyPortrait: (target: HTMLElement, icon: number, identity?: string) => void;
  onDraftChange: (next: GuildWarDraft) => void;
  onSave: (draft: GuildWarDraft) => void;
};

type Member = NonNullable<GuildSnapshot["guild"]>["members"][number];

function weaponLabel(itemId: string | undefined) {
  if (!itemId) return "Unarmed";
  return itemDefinition(itemId)?.name ?? itemId.replace(/_/g, " ");
}

/**
 * Native dark-matte Guild Battle Setup tool:
 * - Compact summary header (your portrait, War Power, active weapon / Prestige peak status)
 * - Dark 4-slot Formation grid (Back | Middle | Front + Side) showing real guildmate portraits
 * - Single Target control row & Build chips using white selected borders (green strictly for Save CTA)
 * - Full guild lineup grouped by position below a hairline
 */
export function renderGuildWarSetup(parent: HTMLElement, options: WarSetupOptions) {
  const { doc, snapshot, busy, applyPortrait, onDraftChange, onSave } = options;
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

  const selfMember = own.members.find(member => member.identity === snapshot.identity);

  // Group guildmates by slot; reflect the viewer's draft slot right away.
  const byZone: Record<GuildFormation, Member[]> = { vanguard: [], midline: [], backline: [], flank: [] };
  for (const member of own.members) {
    const zone = member.identity === snapshot.identity
      ? current.formation
      : (member.warSetup?.formation ?? DEFAULT_GUILD_FORMATION);
    byZone[zone].push(member);
  }
  for (const zone of GUILD_FORMATIONS) {
    byZone[zone].sort((a, b) =>
      Number(b.identity === snapshot.identity) - Number(a.identity === snapshot.identity)
      || (b.warSetup?.snapshotPower ?? b.power ?? 0) - (a.warSetup?.snapshotPower ?? a.power ?? 0),
    );
  }

  // 1. Compact War Stats Strip (portrait + power + weapon / peak tag).
  const header = el("div", undefined, "guild-setup-header");
  if (selfMember) {
    const avatar = el("span", undefined, "guild-avatar");
    avatar.setAttribute("aria-hidden", "true");
    applyPortrait(avatar, selfMember.profileIcon ?? 0, selfMember.identity);
    header.append(avatar);
  }
  const headerCopy = el("div", undefined, "guild-row-copy");
  const powerLine = el("div", undefined, "guild-setup-power");
  powerLine.append(el("span", formatCompactNumber(serverSetup?.snapshotPower ?? selfMember?.power ?? 0)));
  const icon = el("img", undefined, "power-icon");
  icon.src = "assets/wildstat/icons/Icon_Battle_Candy_v2.webp";
  icon.alt = "";
  icon.setAttribute("aria-hidden", "true");
  powerLine.append(icon);
  const metaText = [
    weaponLabel(serverSetup?.weaponItem),
    serverSetup?.usingWeeklyPeak ? "Weekly peak kept" : "",
  ].filter(Boolean).join(" · ");
  headerCopy.append(powerLine, el("span", metaText, "guild-setup-meta"));
  header.append(headerCopy);
  parent.append(header);

  // 2. Dark Matte 4-Slot Position Grid (tap any slot to move yourself).
  const posGroup = el("div", undefined, "guild-setup-group");
  const posHead = el("div", undefined, "guild-setup-group-head");
  posHead.append(
    el("span", "Position", "guild-setup-kicker"),
    el("span", `${GUILD_FORMATION_META[current.formation].label} · ${own.members.length} members`, "guild-setup-hint"),
  );
  posGroup.append(posHead);

  const grid = el("div", undefined, "guild-formation-grid");
  grid.setAttribute("role", "group");
  grid.setAttribute("aria-label", "Guild formation position");

  const renderSlot = (zone: GuildFormation, slotClass: string) => {
    const selected = current.formation === zone;
    const list = byZone[zone];
    const btn = el("button", undefined, `guild-slot ${slotClass}${selected ? " is-selected" : ""}`);
    btn.type = "button";
    btn.disabled = busy;
    btn.setAttribute("aria-pressed", String(selected));
    btn.setAttribute("aria-label", `${GUILD_FORMATION_META[zone].label} (${list.length})`);

    const slotTop = el("div", undefined, "guild-slot-head");
    slotTop.append(
      el("span", GUILD_FORMATION_META[zone].label, "guild-slot-name"),
      el("span", String(list.length), "guild-slot-count"),
    );
    btn.append(slotTop);

    const avatars = el("div", undefined, "guild-slot-avatars");
    const cap = zone === "flank" ? 8 : 6;
    for (const member of list.slice(0, cap)) {
      const isSelf = member.identity === snapshot.identity;
      const portrait = el("span", undefined, `guild-slot-avatar${isSelf ? " is-self" : ""}`);
      portrait.title = `${member.name} · ${weaponLabel(member.warSetup?.weaponItem)}`;
      applyPortrait(portrait, member.profileIcon ?? 0, member.identity);
      avatars.append(portrait);
    }
    if (list.length > cap) avatars.append(el("span", `+${list.length - cap}`, "guild-slot-more"));
    btn.append(avatars);
    btn.addEventListener("click", () => onDraftChange({ ...current, formation: zone }));
    return btn;
  };

  grid.append(
    renderSlot("flank", "guild-slot--side"),
    renderSlot("backline", "guild-slot--lane"),
    renderSlot("midline", "guild-slot--lane"),
    renderSlot("vanguard", "guild-slot--lane"),
  );
  posGroup.append(grid);
  parent.append(posGroup);

  // 3. Target Row (single clean row of dark buttons; white border = active).
  const targetRow = el("div", undefined, "guild-setup-group");
  targetRow.append(el("span", "Target", "guild-setup-kicker"));
  const targetBtns = el("div", undefined, "guild-setup-buttons");
  for (const key of GUILD_DOCTRINES) {
    const selected = current.doctrine === key;
    const btn = el("button", GUILD_DOCTRINE_META[key].label, `guild-button guild-setup-choice${selected ? " is-active" : ""}`);
    btn.type = "button";
    btn.disabled = busy;
    btn.setAttribute("aria-pressed", String(selected));
    btn.addEventListener("click", () => onDraftChange({ ...current, doctrine: key }));
    targetBtns.append(btn);
  }
  targetRow.append(targetBtns);
  parent.append(targetRow);

  // 4. Build Row (only render chips if saved builds exist; otherwise a quiet single line).
  const savedBuilds = serverSetup?.savedBuilds ?? [];
  if (savedBuilds.length > 0) {
    const buildRow = el("div", undefined, "guild-setup-group");
    buildRow.append(el("span", "Build", "guild-setup-kicker"));
    const buildStrip = el("div", undefined, "guild-build-strip");
    const buildChoices: { slot: number; label: string; sub: string }[] = [
      { slot: -1, label: "Current", sub: "Equipped" },
      ...savedBuilds.map(saved => ({
        slot: saved.slot,
        label: saved.name,
        sub: saved.weaponItem ? weaponLabel(saved.weaponItem) : "Saved",
      })),
    ];
    for (const choice of buildChoices) {
      const selected = current.buildSlot === choice.slot;
      const btn = el("button", undefined, `guild-button guild-build-chip${selected ? " is-active" : ""}`);
      btn.type = "button";
      btn.disabled = busy;
      btn.setAttribute("aria-pressed", String(selected));
      btn.append(el("strong", choice.label), el("small", choice.sub));
      btn.addEventListener("click", () => onDraftChange({ ...current, buildSlot: choice.slot }));
      buildStrip.append(btn);
    }
    buildRow.append(buildStrip);
    parent.append(buildRow);
  } else {
    const inlineBuild = el("div", undefined, "guild-setup-inline-build");
    inlineBuild.append(el("span", "Build", "guild-setup-kicker"), el("span", "Current equipped"));
    parent.append(inlineBuild);
  }

  // 5. Primary Save CTA (green ONLY when there are unsaved changes).
  const save = el("button", dirty ? "Save Setup" : "Sync Stats", `guild-button guild-button--${dirty ? "primary" : "secondary"} guild-setup-save`);
  save.type = "button";
  save.disabled = busy;
  save.dataset.focusKey = "save-war-setup";
  save.addEventListener("click", () => onSave(current));
  parent.append(save);

  // 6. Full Guild Lineup (always visible below a hairline, grouped Front -> Side -> Middle -> Back).
  const lineupHeading = el("div", undefined, "guild-section-heading guild-lineup-heading");
  lineupHeading.append(el("h3", "Guild Lineup"), el("p", `${own.members.length} fighters`));
  parent.append(lineupHeading);

  const list = el("div", undefined, "guild-list");
  for (const zone of ["vanguard", "flank", "midline", "backline"] as const) {
    for (const member of byZone[zone]) {
      const isSelf = member.identity === snapshot.identity;
      const ws = member.warSetup;
      const row = el("div", undefined, `guild-row guild-lineup-row${isSelf ? " is-self" : ""}`);
      const portrait = el("span", undefined, "guild-avatar");
      applyPortrait(portrait, member.profileIcon ?? 0, member.identity);
      const copy = el("div", undefined, "guild-row-copy");
      copy.append(
        el("strong", member.name),
        el("span", `${GUILD_FORMATION_META[zone].label} · ${GUILD_DOCTRINE_META[isSelf ? current.doctrine : (ws?.doctrine ?? DEFAULT_GUILD_DOCTRINE)].label} · ${weaponLabel(ws?.weaponItem)}`),
      );
      const score = el("div", undefined, "guild-score");
      score.append(el("strong", formatCompactNumber(ws?.snapshotPower ?? member.power ?? 0)));
      if (ws?.usingWeeklyPeak) score.append(el("span", "Peak"));
      row.append(portrait, copy, score);
      list.append(row);
    }
  }
  parent.append(list);
}
