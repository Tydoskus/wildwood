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

function weaponKindTag(itemId: string | undefined): "sword" | "bow" | "staff" | "dagger" | "other" {
  const w = itemDefinition(itemId)?.weapon;
  if (!w) return "other";
  if (w.dagger) return "dagger";
  if (w.projectile === "BOLT") return "staff";
  if (w.projectile === "ARROW") return "bow";
  if (w.mode === "MELEE") return "sword";
  return "other";
}

function weaponBadgeColor(kind: ReturnType<typeof weaponKindTag>) {
  if (kind === "sword") return "#f5b855";
  if (kind === "bow") return "#69e56f";
  if (kind === "staff") return "#7bc8ff";
  if (kind === "dagger") return "#ff758f";
  return "#aeb3bb";
}

/** Coordinates (%) inside the visual battlefield board for each friendly zone center. */
const ZONE_ANCHOR: Record<GuildFormation, { x: number; y: number }> = {
  backline: { x: 14, y: 50 },
  midline: { x: 31, y: 50 },
  vanguard: { x: 47, y: 50 },
  flank: { x: 36, y: 16 },
};

/** Where the aiming arc lands on the enemy half of the board for each Target choice. */
const TARGET_ANCHOR: Record<GuildDoctrine, { x: number; y: number; label: string }> = {
  hold: { x: 67, y: 50, label: "Enemy Front" },
  focus_backline: { x: 89, y: 50, label: "Enemy Back" },
  focus_fire: { x: 78, y: 42, label: "Lowest HP" },
  counter_ranged: { x: 86, y: 30, label: "Bows & Staffs" },
};

const SVG_NS = "http://www.w3.org/2000/svg";

function buildAimOverlay(doc: Document, from: GuildFormation, doctrine: GuildDoctrine): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "guild-field-aim");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");

  const start = ZONE_ANCHOR[from];
  const end = TARGET_ANCHOR[doctrine];
  // Curve up and over the frontline when diving Back Row, Flanking, or hunting Ranged.
  const arcLift = from === "flank" ? -12 : doctrine === "focus_backline" || doctrine === "counter_ranged" ? -24 : -8;
  const cx = (start.x + end.x) / 2;
  const cy = Math.max(8, (start.y + end.y) / 2 + arcLift);

  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("d", `M ${start.x} ${start.y} Q ${cx} ${cy} ${end.x} ${end.y}`);
  path.setAttribute("class", "guild-field-aim-line");
  svg.append(path);

  const ring = doc.createElementNS(SVG_NS, "circle");
  ring.setAttribute("cx", String(end.x));
  ring.setAttribute("cy", String(end.y));
  ring.setAttribute("r", "4.2");
  ring.setAttribute("class", "guild-field-aim-reticle");
  svg.append(ring);

  const dot = doc.createElementNS(SVG_NS, "circle");
  dot.setAttribute("cx", String(end.x));
  dot.setAttribute("cy", String(end.y));
  dot.setAttribute("r", "1.6");
  dot.setAttribute("class", "guild-field-aim-dot");
  svg.append(dot);

  return svg;
}

/**
 * Interactive visual battlefield formation board: tap any zone directly on the
 * field to move your character, see where your guildmates deploy, pick your
 * target with a live aiming arc, and bind a Saved Build.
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

  // Group members by zone, placing the viewer into their live draft zone immediately for instant tactile feedback.
  const membersByZone: Record<GuildFormation, Member[]> = { vanguard: [], midline: [], backline: [], flank: [] };
  for (const member of own.members) {
    const isSelf = member.identity === snapshot.identity;
    const zone = isSelf ? current.formation : (member.warSetup?.formation ?? DEFAULT_GUILD_FORMATION);
    membersByZone[zone].push(member);
  }
  for (const zone of GUILD_FORMATIONS) {
    membersByZone[zone].sort((a, b) =>
      Number(b.identity === snapshot.identity) - Number(a.identity === snapshot.identity)
      || (b.warSetup?.snapshotPower ?? b.power ?? 0) - (a.warSetup?.snapshotPower ?? a.power ?? 0),
    );
  }

  // 1. Compact Status Strip (Power + Weekly Peak protection).
  const status = el("div", undefined, `guild-field-status${serverSetup?.usingWeeklyPeak ? " is-peak" : ""}`);
  const powerLabel = formatCompactNumber(serverSetup?.snapshotPower ?? 0);
  const statusLeft = el("div", undefined, "guild-field-status-copy");
  statusLeft.append(
    el("strong", serverSetup?.usingWeeklyPeak ? `Peak Saved · ${powerLabel}` : `Battle Power · ${powerLabel}`),
    el("span", serverSetup?.usingWeeklyPeak
      ? `Protected from Prestige (${serverSetup.snapshotLabel || "Weekly Peak"})`
      : `${serverSetup?.snapshotLabel || "Current Gear"} · ${weaponLabel(serverSetup?.weaponItem)}`),
  );
  status.append(statusLeft);
  if (serverSetup?.usingWeeklyPeak) status.append(el("span", "Peak", "guild-war-peak-tag"));
  parent.append(status);

  // 2. Interactive Visual Battlefield Board.
  const board = el("section", undefined, "guild-field-board");
  board.setAttribute("aria-label", "Guild battle field position");

  const boardHeader = el("div", undefined, "guild-field-labels");
  boardHeader.append(
    el("span", "Tap a zone to move", "guild-field-hint"),
    el("span", `→ ${TARGET_ANCHOR[current.doctrine].label}`, "guild-field-target-tag"),
  );
  board.append(boardHeader);

  const arena = el("div", undefined, "guild-field-arena");

  // Friendly clickable zones (Back, Middle, Front, plus Side lane across the top/bottom).
  const renderZone = (zone: GuildFormation, extraClass: string) => {
    const selected = current.formation === zone;
    const btn = el("button", undefined, `guild-field-zone guild-field-zone--${zone} ${extraClass}${selected ? " is-selected" : ""}`);
    btn.type = "button";
    btn.disabled = busy;
    btn.setAttribute("aria-pressed", String(selected));
    btn.setAttribute("aria-label", `${GUILD_FORMATION_META[zone].label} position: ${GUILD_FORMATION_META[zone].detail}`);

    const zoneHead = el("span", undefined, "guild-field-zone-head");
    zoneHead.append(el("strong", GUILD_FORMATION_META[zone].label));
    if (membersByZone[zone].length) zoneHead.append(el("em", String(membersByZone[zone].length)));
    btn.append(zoneHead);

    const tokens = el("div", undefined, "guild-field-tokens");
    const list = membersByZone[zone];
    const maxVisible = zone === "flank" ? 6 : 5;
    list.slice(0, maxVisible).forEach(member => {
      const isSelf = member.identity === snapshot.identity;
      const token = el("span", undefined, `guild-field-token${isSelf ? " is-self" : ""}`);
      token.title = `${member.name} · ${weaponLabel(member.warSetup?.weaponItem)} · ${GUILD_DOCTRINE_META[isSelf ? current.doctrine : (member.warSetup?.doctrine ?? DEFAULT_GUILD_DOCTRINE)].label}`;
      const avatar = el("span", undefined, "guild-field-avatar");
      applyPortrait(avatar, member.profileIcon ?? 0, member.identity);
      const dot = el("span", undefined, "guild-field-weapon-dot");
      dot.style.background = weaponBadgeColor(weaponKindTag(member.warSetup?.weaponItem));
      token.append(avatar, dot);
      if (isSelf) token.append(el("b", "YOU", "guild-field-you"));
      tokens.append(token);
    });
    if (list.length > maxVisible) {
      tokens.append(el("span", `+${list.length - maxVisible}`, "guild-field-more"));
    }
    btn.append(tokens);
    btn.addEventListener("click", () => onDraftChange({ ...current, formation: zone }));
    return btn;
  };

  const friendly = el("div", undefined, "guild-field-friendly");
  friendly.append(
    renderZone("flank", "guild-field-zone--wing"),
    renderZone("backline", "guild-field-zone--col"),
    renderZone("midline", "guild-field-zone--col"),
    renderZone("vanguard", "guild-field-zone--col"),
  );

  // Enemy side (visual context so players intuitively see where Front / Back / Side face!).
  const enemy = el("div", undefined, "guild-field-enemy");
  enemy.setAttribute("aria-hidden", "true");
  const enemyCols: { label: string; highlight: boolean; dots: number }[] = [
    { label: "Front", highlight: current.doctrine === "hold", dots: 3 },
    { label: "Mid", highlight: current.doctrine === "focus_fire", dots: 2 },
    { label: "Back", highlight: current.doctrine === "focus_backline" || current.doctrine === "counter_ranged", dots: 3 },
  ];
  for (const col of enemyCols) {
    const lane = el("div", undefined, `guild-field-enemy-col${col.highlight ? " is-targeted" : ""}`);
    lane.append(el("span", col.label));
    const pawns = el("div", undefined, "guild-field-enemy-pawns");
    for (let k = 0; k < col.dots; k++) pawns.append(el("i", undefined, "guild-field-enemy-pawn"));
    lane.append(pawns);
    enemy.append(lane);
  }

  arena.append(friendly, enemy, buildAimOverlay(doc, current.formation, current.doctrine));
  board.append(arena);

  // Active zone explanation line (one crisp sentence).
  const tip = el("p", `${GUILD_FORMATION_META[current.formation].label}: ${GUILD_FORMATION_META[current.formation].detail}  ${GUILD_DOCTRINE_META[current.doctrine].label}: ${GUILD_DOCTRINE_META[current.doctrine].detail}`, "guild-field-tip");
  board.append(tip);
  parent.append(board);

  // 3. Target Priority Strip (4 compact tactile pills).
  const targetWrap = el("section", undefined, "guild-war-section");
  targetWrap.append(el("h4", "Target"));
  const targetStrip = el("div", undefined, "guild-target-strip");
  for (const key of GUILD_DOCTRINES) {
    const meta = GUILD_DOCTRINE_META[key];
    const selected = current.doctrine === key;
    const btn = el("button", meta.label, `guild-target-pill${selected ? " is-selected" : ""}`);
    btn.type = "button";
    btn.disabled = busy;
    btn.setAttribute("aria-pressed", String(selected));
    btn.title = meta.detail;
    btn.addEventListener("click", () => onDraftChange({ ...current, doctrine: key }));
    targetStrip.append(btn);
  }
  targetWrap.append(targetStrip);
  parent.append(targetWrap);

  // 4. Battle Build Selector (compact inline control).
  const buildCard = el("section", undefined, "guild-war-section");
  buildCard.append(el("h4", "Build"));
  const select = el("select", undefined, "guild-war-select");
  select.setAttribute("aria-label", "Battle build");
  select.disabled = busy;
  const liveOpt = el("option", "Current Gear");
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

  // 5. Save / Update Action.
  const actions = el("div", undefined, "guild-war-actions");
  const save = el("button", dirty ? "Save Setup" : "Update Snapshot", `guild-button guild-button--${dirty ? "primary" : "secondary"}`);
  save.type = "button";
  save.disabled = busy;
  save.dataset.focusKey = "save-war-setup";
  save.addEventListener("click", () => onSave(current));
  actions.append(save);
  parent.append(actions);

  // 6. Collapsible Guild Lineup Details (keeps the board front-and-center while letting officers inspect everyone).
  const details = el("details", undefined, "guild-disclosure guild-lineup-details");
  details.append(el("summary", `Guild Lineup (${own.members.length})`));
  for (const rowKey of GUILD_FORMATIONS) {
    const inRow = membersByZone[rowKey];
    if (!inRow.length) continue;
    const group = el("div", undefined, "guild-war-row-group");
    const head = el("div", undefined, "guild-war-row-head");
    head.append(el("strong", GUILD_FORMATION_META[rowKey].label), el("span", String(inRow.length)));
    group.append(head);
    const list = el("ul", undefined, "guild-war-row-members");
    for (const member of inRow) {
      const ws = member.warSetup;
      const isSelf = member.identity === snapshot.identity;
      const item = el("li", undefined, `guild-war-member${isSelf ? " is-self" : ""}`);
      const nameCol = el("div", undefined, "guild-war-member-main");
      nameCol.append(
        el("strong", member.name),
        el("span", `${weaponLabel(ws?.weaponItem)} · ${GUILD_DOCTRINE_META[isSelf ? current.doctrine : (ws?.doctrine ?? DEFAULT_GUILD_DOCTRINE)].label}`),
      );
      const rightCol = el("div", undefined, "guild-war-member-meta");
      rightCol.append(el("strong", formatCompactNumber(ws?.snapshotPower ?? member.power ?? 0)));
      if (ws?.usingWeeklyPeak) rightCol.append(el("span", "Peak", "guild-war-peak-tag"));
      item.append(nameCol, rightCol);
      list.append(item);
    }
    group.append(list);
    details.append(group);
  }
  parent.append(details);
}
