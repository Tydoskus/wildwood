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

const SVG_NS = "http://www.w3.org/2000/svg";

/** Start coordinates (%) inside the battlefield viewBox for each friendly zone. */
const ZONE_ANCHOR: Record<GuildFormation, { x: number; y: number }> = {
  backline: { x: 13, y: 63 },
  midline: { x: 30, y: 63 },
  vanguard: { x: 47, y: 63 },
  flank: { x: 30, y: 21 },
};

/** Landing coordinates (%) on the enemy side for each target choice. */
const TARGET_ANCHOR: Record<GuildDoctrine, { x: number; y: number }> = {
  hold: { x: 69, y: 63 },
  focus_backline: { x: 89, y: 63 },
  focus_fire: { x: 79, y: 50 },
  counter_ranged: { x: 86, y: 26 },
};

function weaponLabel(itemId: string | undefined) {
  if (!itemId) return "Unarmed";
  return itemDefinition(itemId)?.name ?? itemId.replace(/_/g, " ");
}

/** Bold cartoon-outlined arrow connecting your position to your target on the enemy half. */
function buildAimArrow(doc: Document, from: GuildFormation, doctrine: GuildDoctrine): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "guild-field-aim");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");

  const s = ZONE_ANCHOR[from], e = TARGET_ANCHOR[doctrine];
  const lift = from === "flank" ? -10 : doctrine === "focus_backline" || doctrine === "counter_ranged" ? -26 : -9;
  const cx = (s.x + e.x) / 2;
  const cy = Math.max(8, (s.y + e.y) / 2 + lift);
  const d = `M ${s.x} ${s.y} Q ${cx} ${cy} ${e.x} ${e.y}`;

  // Thick black outline under bright gold stroke matches WildStat's bold outlined art style.
  const outline = doc.createElementNS(SVG_NS, "path");
  outline.setAttribute("d", d);
  outline.setAttribute("class", "guild-field-aim-outline");
  const fill = doc.createElementNS(SVG_NS, "path");
  fill.setAttribute("d", d);
  fill.setAttribute("class", "guild-field-aim-stroke");

  // Arrowhead oriented along the final tangent of the quadratic Bezier (from control point to end).
  const angle = Math.atan2(e.y - cy, e.x - cx);
  const headLen = 5.2, wing = .55;
  const x1 = e.x - Math.cos(angle - wing) * headLen, y1 = e.y - Math.sin(angle - wing) * headLen;
  const x2 = e.x - Math.cos(angle + wing) * headLen, y2 = e.y - Math.sin(angle + wing) * headLen;
  const head = doc.createElementNS(SVG_NS, "polygon");
  head.setAttribute("points", `${e.x},${e.y} ${x1},${y1} ${x2},${y2}`);
  head.setAttribute("class", "guild-field-aim-head");

  svg.append(outline, fill, head);
  return svg;
}

/**
 * Handcrafted WildStat Guild Battle Setup:
 * - Single glanceable power line with the game's crossed-swords icon
 * - Interactive 2-sided meadow: tap left to place yourself, tap right to aim
 * - Chunky beveled game buttons for Target and Saved Builds (zero web dropdowns or SaaS cards)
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

  // Group guildmates by zone; place viewer in their active draft zone immediately.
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

  // 1. Clean 1-line power strip (uses WildStat's real power icon, no SaaS alert box).
  const powerBar = el("div", undefined, "guild-setup-powerbar");
  const powerValue = el("span", formatCompactNumber(serverSetup?.snapshotPower ?? 0), "guild-setup-power");
  const icon = el("img", undefined, "power-icon");
  icon.src = "assets/wildstat/icons/Icon_Battle_Candy_v2.webp";
  icon.alt = "";
  icon.setAttribute("aria-hidden", "true");
  powerValue.append(icon);
  powerBar.append(powerValue);
  if (serverSetup?.usingWeeklyPeak) {
    const peak = el("span", "Peak Locked", "guild-peak-badge");
    peak.title = `Weekly peak saved from ${serverSetup.snapshotLabel || "earlier this week"} (Prestiging won't lower it)`;
    powerBar.append(peak);
  } else {
    powerBar.append(el("span", weaponLabel(serverSetup?.weaponItem), "guild-setup-weapon"));
  }
  parent.append(powerBar);

  // 2. Interactive 2-Sided Battlefield Meadow (tap left to move, tap right to pick target).
  const arena = el("section", undefined, "guild-meadow");
  arena.setAttribute("aria-label", "Battlefield formation");

  const renderZone = (zone: GuildFormation, extraClass: string) => {
    const selected = current.formation === zone;
    const btn = el("button", undefined, `guild-zone guild-zone--${zone} ${extraClass}${selected ? " is-selected" : ""}`);
    btn.type = "button";
    btn.disabled = busy;
    btn.setAttribute("aria-pressed", String(selected));
    btn.setAttribute("aria-label", `${GUILD_FORMATION_META[zone].label} position`);

    const label = el("span", GUILD_FORMATION_META[zone].label, "guild-zone-label");
    btn.append(label);

    const grid = el("div", undefined, "guild-zone-portraits");
    const list = byZone[zone];
    const cap = zone === "flank" ? 6 : 6;
    for (const member of list.slice(0, cap)) {
      const isSelf = member.identity === snapshot.identity;
      const portrait = el("span", undefined, `guild-zone-portrait${isSelf ? " is-self" : ""}`);
      portrait.title = `${member.name} · ${weaponLabel(member.warSetup?.weaponItem)}`;
      applyPortrait(portrait, member.profileIcon ?? 0, member.identity);
      grid.append(portrait);
    }
    if (list.length > cap) grid.append(el("span", `+${list.length - cap}`, "guild-zone-more"));
    btn.append(grid);
    btn.addEventListener("click", () => onDraftChange({ ...current, formation: zone }));
    return btn;
  };

  const leftHalf = el("div", undefined, "guild-meadow-friendly");
  leftHalf.append(
    renderZone("flank", "guild-zone--side"),
    renderZone("backline", "guild-zone--lane"),
    renderZone("midline", "guild-zone--lane"),
    renderZone("vanguard", "guild-zone--lane"),
  );

  // Right half: clickable enemy zones so tapping Enemy Front / Back / Ranged sets your Target directly!
  const rightHalf = el("div", undefined, "guild-meadow-enemy");
  const enemyTargets: { doctrine: GuildDoctrine; label: string; extra: string }[] = [
    { doctrine: "counter_ranged", label: "Ranged", extra: "guild-enemy-zone--top" },
    { doctrine: "hold", label: "Front", extra: "guild-enemy-zone--lane" },
    { doctrine: "focus_fire", label: "Low HP", extra: "guild-enemy-zone--lane" },
    { doctrine: "focus_backline", label: "Back", extra: "guild-enemy-zone--lane" },
  ];
  for (const item of enemyTargets) {
    const selected = current.doctrine === item.doctrine;
    const btn = el("button", undefined, `guild-enemy-zone ${item.extra}${selected ? " is-targeted" : ""}`);
    btn.type = "button";
    btn.disabled = busy;
    btn.setAttribute("aria-pressed", String(selected));
    btn.setAttribute("aria-label", `Target ${GUILD_DOCTRINE_META[item.doctrine].label}`);
    btn.append(el("span", item.label, "guild-zone-label"));
    btn.addEventListener("click", () => onDraftChange({ ...current, doctrine: item.doctrine }));
    rightHalf.append(btn);
  }

  arena.append(leftHalf, rightHalf, buildAimArrow(doc, current.formation, current.doctrine));
  parent.append(arena);

  // 3. Target Row (chunky beveled game buttons matching .guild-button).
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

  // 4. Build Row (tactile game buttons — zero browser <select> chrome).
  const buildRow = el("div", undefined, "guild-setup-group");
  buildRow.append(el("span", "Build", "guild-setup-kicker"));
  const buildStrip = el("div", undefined, "guild-build-strip");
  const buildChoices: { slot: number; label: string; sub: string }[] = [
    { slot: -1, label: "Current", sub: "Equipped" },
    ...(serverSetup?.savedBuilds ?? []).map(saved => ({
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

  // 5. Save Button (lights up green when changed; compact refresh when already synced).
  const save = el("button", dirty ? "Save" : "Sync Stats", `guild-button guild-button--${dirty ? "primary" : "secondary"} guild-setup-save`);
  save.type = "button";
  save.disabled = busy;
  save.dataset.focusKey = "save-war-setup";
  save.addEventListener("click", () => onSave(current));
  parent.append(save);

  // 6. Compact Guild Lineup Disclosure (clean native .guild-row hairlines).
  const details = el("details", undefined, "guild-disclosure guild-lineup-details");
  details.append(el("summary", `Lineup · ${own.members.length}`));
  const list = el("div", undefined, "guild-list");
  for (const zone of GUILD_FORMATIONS) {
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
  details.append(list);
  parent.append(details);
}
