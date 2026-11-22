import { buildProfileSkillGuide, type ProfileSkillGuideData, type SkillUnlockEntry } from "./profile-skill-data";
import { skillVisual } from "./profile-skill-icons";
import type { ProfileSkillRow } from "./profile-skills";

const whole = (value: number) => Math.floor(value).toLocaleString("en-US");

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function openModalDialog(dialog: HTMLDialogElement) {
  if (dialog.open) return;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.open = true;
}

function closeModalDialog(dialog: HTMLDialogElement) {
  if (!dialog.open) return;
  if (typeof dialog.close === "function") dialog.close();
  else dialog.open = false;
}

type GuideState = {
  dialog: HTMLDialogElement;
  iconBox: HTMLElement;
  titleEl: HTMLElement;
  subtitleEl: HTMLElement;
  levelPill: HTMLElement;
  xpCard: HTMLElement;
  summaryEl: HTMLElement;
  bonusesEl: HTMLElement;
  tabsEl: HTMLElement;
  listEl: HTMLElement;
  currentKind: string | null;
  activeCategory: string;
  ownerName: string | undefined;
  lastRenderKey: string;
  lastGuide: ProfileSkillGuideData | null;
};

let state: GuideState | null = null;

function ensureGuide(): GuideState {
  if (state && state.dialog.isConnected) return state;

  const dialog = document.createElement("dialog");
  dialog.className = "farm-sheet quest-sheet skill-guide-dialog";
  dialog.setAttribute("aria-label", "Skill Guide");

  const header = el("header", "skill-guide-header");
  const identity = el("div", "skill-guide-identity");
  const iconBox = el("span", "skill-guide-icon");
  iconBox.setAttribute("aria-hidden", "true");
  const titleWrap = el("div", "skill-guide-title-wrap");
  const titleEl = el("h2", "skill-guide-title");
  const subtitleEl = el("div", "skill-guide-subtitle");
  titleWrap.append(titleEl, subtitleEl);
  identity.append(iconBox, titleWrap);

  const headerRight = el("div", "skill-guide-header-right");
  const levelPill = el("span", "skill-guide-level-pill");
  const closeX = el("button", "skill-guide-close", "×");
  closeX.type = "button";
  closeX.setAttribute("aria-label", "Close skill guide");
  headerRight.append(levelPill, closeX);
  header.append(identity, headerRight);

  const body = el("div", "skill-guide-body");
  const xpCard = el("section", "skill-guide-xp-card");
  const overview = el("section", "skill-guide-overview");
  const summaryEl = el("p", "skill-guide-summary");
  const bonusesEl = el("div", "skill-guide-bonuses");
  overview.append(summaryEl, bonusesEl);

  const tabsEl = el("div", "skill-guide-tabs");
  tabsEl.setAttribute("role", "tablist");
  tabsEl.setAttribute("aria-label", "Skill unlock categories");

  const listEl = el("div", "skill-guide-list");
  body.append(xpCard, overview, tabsEl, listEl);

  const footer = el("footer", "window-back-footer skill-guide-footer");
  const backBtn = el("button", "window-back-button skill-guide-back", "Back");
  backBtn.type = "button";
  footer.append(backBtn);

  dialog.append(header, body, footer);

  const close = () => {
    closeModalDialog(dialog);
    if (state) {
      state.currentKind = null;
      state.lastRenderKey = "";
    }
  };
  closeX.addEventListener("click", close);
  backBtn.addEventListener("click", close);
  dialog.addEventListener("click", event => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener("close", () => {
    if (state) {
      state.currentKind = null;
      state.lastRenderKey = "";
    }
  });

  document.body.append(dialog);
  state = {
    dialog, iconBox, titleEl, subtitleEl, levelPill, xpCard, summaryEl, bonusesEl, tabsEl, listEl,
    currentKind: null, activeCategory: "all", ownerName: undefined, lastRenderKey: "", lastGuide: null,
  };
  return state;
}

function metricCell(label: string, value: string) {
  const cell = el("div", "skill-guide-metric");
  cell.append(el("span", "skill-guide-metric-label", label), el("strong", "skill-guide-metric-value", value));
  return cell;
}

function renderXpCard(container: HTMLElement, guide: ProfileSkillGuideData) {
  const nodes: HTMLElement[] = [];
  const metrics = el("div", "skill-guide-metrics");

  if (guide.own && !guide.isStatSkill) {
    const maxed = guide.maxLevel != null && guide.numericLevel >= guide.maxLevel && guide.started;
    metrics.append(
      metricCell("Current XP", whole(guide.currentXp ?? 0)),
      metricCell(maxed ? "Status" : "Next Level", maxed ? "Maxed" : guide.nextLevelXp != null ? whole(guide.nextLevelXp) : "—"),
      metricCell(maxed ? "Unlocks" : "XP Needed", maxed ? `${guide.unlockedCount} / ${guide.unlocks.length}` : guide.xpRemaining != null ? whole(guide.xpRemaining) : "—"),
    );
  } else if (guide.own && guide.isStatSkill) {
    metrics.append(
      metricCell("Current Stat", guide.started ? whole(guide.numericLevel) : "0"),
      metricCell("Next Milestone", guide.xpRemaining != null ? `${whole(guide.xpRemaining)} away` : "All Open"),
      metricCell("Unlocks", `${guide.unlockedCount} / ${guide.unlocks.length}`),
    );
  } else {
    metrics.append(
      metricCell(guide.isStatSkill ? "Current Stat" : "Level", guide.maxLevel && guide.started ? `${guide.numericLevel} / ${guide.maxLevel}` : guide.levelText),
      metricCell("Unlocks", `${guide.unlockedCount} / ${guide.unlocks.length}`),
    );
  }
  nodes.push(metrics);

  if (guide.own && guide.progressFraction != null) {
    const pct = Math.round(guide.progressFraction * 1000) / 10;
    const barWrap = el("div", "skill-guide-progress");
    const track = el("div", "skill-guide-bar");
    track.setAttribute("aria-hidden", "true");
    const fill = el("span", "skill-guide-bar-fill");
    fill.style.width = `${pct}%`;
    track.append(fill);

    const caption = el("div", "skill-guide-progress-caption");
    const leftText = guide.isStatSkill
      ? `${whole(guide.xpInto ?? 0)} / ${whole(guide.xpNeeded ?? 0)}`
      : `Lv ${guide.numericLevel} → Lv ${guide.numericLevel + 1} · ${pct}%`;
    caption.append(el("span", "", leftText), el("span", "", guide.nextGoal ?? ""));
    barWrap.append(track, caption);
    nodes.push(barWrap);
  } else if (guide.nextGoal) {
    nodes.push(el("div", "skill-guide-next-note", guide.nextGoal));
  }

  container.replaceChildren(...nodes);
}

function renderUnlockList(container: HTMLElement, guide: ProfileSkillGuideData, category: string) {
  const filtered: SkillUnlockEntry[] = category === "all"
    ? guide.unlocks
    : guide.unlocks.filter(entry => entry.category === category);
  // Highlight the first locked entry within the visible tab so each tab shows its next goal.
  const firstLockedInTab = filtered.find(entry => !entry.unlocked);

  const rows: HTMLElement[] = [];
  for (const entry of filtered) {
    const isNext = entry === firstLockedInTab;
    const row = el("div", `skill-guide-unlock${entry.unlocked ? " is-unlocked" : isNext ? " is-next" : " is-locked"}`);

    const levelBadge = el("span", "skill-guide-unlock-lvl", entry.levelLabel);
    row.append(levelBadge);

    if (entry.iconUrl) {
      const thumb = document.createElement("img");
      thumb.className = "skill-guide-unlock-img";
      thumb.src = entry.iconUrl;
      thumb.alt = "";
      thumb.loading = "lazy";
      thumb.decoding = "async";
      row.append(thumb);
    }

    const copy = el("div", "skill-guide-unlock-copy");
    const top = el("div", "skill-guide-unlock-top");
    const nameEl = el("strong", "skill-guide-unlock-name", entry.name);
    if (entry.rarityColor) nameEl.style.color = entry.rarityColor;
    top.append(nameEl);
    if (category === "all") {
      const tag = el("span", "skill-guide-unlock-tag", entry.categoryLabel);
      if (entry.rarityColor) tag.style.color = entry.rarityColor;
      top.append(tag);
    }
    copy.append(top, el("div", "skill-guide-unlock-detail", entry.detail));
    row.append(copy);

    const status = el("span", "skill-guide-unlock-status", entry.unlocked ? "✓" : isNext ? "Next" : "");
    status.setAttribute("aria-label", entry.unlocked ? "Unlocked" : isNext ? "Next unlock" : "Locked");
    row.append(status);

    rows.push(row);
  }
  container.replaceChildren(...rows);
}

function paintGuide(ui: GuideState, guide: ProfileSkillGuideData, resetScroll: boolean) {
  const visual = skillVisual(guide.kind);
  ui.dialog.style.setProperty("--skill-accent", visual.color);
  ui.iconBox.innerHTML = visual.svg;
  ui.titleEl.textContent = guide.name;
  ui.subtitleEl.textContent = ui.ownerName ? `${ui.ownerName} · ${guide.group}` : guide.group;
  ui.levelPill.textContent = guide.maxLevel && guide.started
    ? `Lv ${guide.numericLevel} / ${guide.maxLevel}`
    : guide.levelText;

  renderXpCard(ui.xpCard, guide);
  ui.summaryEl.textContent = guide.summary;
  ui.bonusesEl.replaceChildren(...guide.bonuses.map(text => el("span", "skill-guide-bonus-chip", text)));

  const validCategory = guide.categories.some(c => c.id === ui.activeCategory) ? ui.activeCategory : "all";
  ui.activeCategory = validCategory;

  const tabNodes: HTMLElement[] = [];
  for (const cat of guide.categories) {
    const count = cat.id === "all"
      ? guide.unlocks.length
      : guide.unlocks.filter(entry => entry.category === cat.id).length;
    const btn = el("button", `skill-guide-tab${cat.id === ui.activeCategory ? " is-active" : ""}`);
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(cat.id === ui.activeCategory));
    btn.dataset.category = cat.id;
    btn.append(document.createTextNode(cat.label), el("span", "skill-guide-tab-count", String(count)));
    btn.addEventListener("click", () => {
      if (ui.activeCategory === cat.id || !ui.lastGuide) return;
      ui.activeCategory = cat.id;
      paintGuide(ui, ui.lastGuide, true);
    });
    tabNodes.push(btn);
  }
  ui.tabsEl.replaceChildren(...tabNodes);
  ui.tabsEl.hidden = guide.categories.length <= 1;

  renderUnlockList(ui.listEl, guide, ui.activeCategory);
  if (resetScroll) ui.listEl.scrollTop = 0;
  ui.lastGuide = guide;
}

export function openProfileSkillGuide(row: ProfileSkillRow, ownerName?: string) {
  const ui = ensureGuide();
  const switchedSkill = ui.currentKind !== row.kind || ui.ownerName !== ownerName;
  ui.currentKind = row.kind;
  ui.ownerName = ownerName;
  if (switchedSkill) ui.activeCategory = "all";
  const guide = buildProfileSkillGuide(row);
  ui.lastRenderKey = JSON.stringify([row.kind, row.level, row.totalXp, row.progress, ownerName, ui.activeCategory]);
  paintGuide(ui, guide, switchedSkill);
  openModalDialog(ui.dialog);
}

/** Keeps an open Skill Guide synchronized when live XP or levels tick up in the background. */
export function syncProfileSkillGuide(rows: readonly ProfileSkillRow[], ownerName?: string) {
  if (!state || !state.dialog.open || !state.currentKind) return;
  const row = rows.find(candidate => candidate.kind === state!.currentKind);
  if (!row) { closeProfileSkillGuide(); return; }
  const nextKey = JSON.stringify([row.kind, row.level, row.totalXp, row.progress, ownerName, state.activeCategory]);
  if (nextKey === state.lastRenderKey) return;
  state.ownerName = ownerName;
  state.lastRenderKey = nextKey;
  paintGuide(state, buildProfileSkillGuide(row), false);
}

export function closeProfileSkillGuide() {
  if (!state) return;
  closeModalDialog(state.dialog);
  state.currentKind = null;
  state.lastRenderKey = "";
}
