import { GRADE_WEAPON_KINDS, type GradeWeaponKind } from "../../shared/grade-equipment";
import { weaponRollLines } from "../../shared/weapon-skills";
import type { UpgradeSlot } from "../../shared/items";
import { itemDefinition, itemDisplayName, itemStats } from "../../shared/items";
import {
  REFINE_MAX, REFINE_ORES, isRefinableItem, refineCost, refineSafeLimit, refineSuccessChance, type OreId,
} from "../../shared/refine";
import { itemArtMarkup } from "../game/item-presentation";
import { itemInspectionButtonLabel } from "./item-inspection-controller";
import { formatEquipmentStat } from "./equipment-stat-format";
import { refineStars } from "./refine-badge";
import { REFINE_ORE_ORDER } from "../../shared/ore-bag";
import { itemGradeRank } from "../../shared/item-tier";
import { craftDepsFor, createCraftSection, renderMaterialList, type CraftCoop, type CraftSectionDeps } from "./craft-section";
import { mountToolSection, toolDepsFor, type ToolSectionDeps } from "./tool-section";
import { asDetail, renderStationGrid, stationViewMarkup, type StationTile } from "./station-grid";
import { createAutoRefine } from "./auto-refine";
import { bindNonModalEscape, closeNonModalDialog, mountNonModalSheet, openNonModalDialog } from "./non-modal-sheet";

type Result = { ok: boolean; error?: string } | undefined;
type RefineResult = { itemId: string; copyId: bigint; fromLevel: number; toLevel: number; succeeded: boolean };
/** One copy of an item the player holds: copy id 0 is the first copy, the one a slot holds. */
export type SmithItem = { itemId: string; copyId: bigint; equipped: boolean };

const key = (item: { itemId: string; copyId: bigint }) => `${item.itemId}:${item.copyId}`;
/** The bag's filters for the gear the Smith works on. */
const SMITH_FILTERS = [["ALL", "All"], ["HAND", "Weapon"], ["HEAD", "Helmet"], ["CHEST", "Armor"], ["FEET", "Boots"]] as const;
const nameOf = (itemId: string) => itemInspectionButtonLabel(itemDisplayName(itemId));
// Refine Luck moves the odds by fractions of a percent, so they keep their decimals (2.2%, 0.031%).
const percent = (chance: number) => {
  const value = chance * 100;
  return `${Number(value.toFixed(value >= 10 ? 1 : value >= 1 ? 2 : 3))}%`;
};

/** The Smith's tabs, one job each; the last picked is kept on the device. Buying is the sellers' (gear-seller-window.ts). */
export type SmithView = "craft" | "reforge" | "refine" | "upgrade" | "tools";
type UpgradeView = {
  element: HTMLElement;
  setShown: (shown: boolean) => void;
  chooseTarget: (slot: UpgradeSlot) => void;
};
const BAG_PAGE_SIZE = 5;
const VIEW_STORE = "wildstat.smithView";
const VIEW_NAMES: Readonly<Record<SmithView, string>> = { upgrade: "Upgrade", craft: "Craft", reforge: "Reforge", refine: "Refine", tools: "Tools" };
// Tabs a device kept before these.
const OLD_VIEWS: Readonly<Record<string, SmithView>> = { gear: "craft", buy: "craft", slots: "upgrade" };
function stored(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function store(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* this visit only */ }
}

/**
 * The Smith's window, in the Town's smithy: he makes and improves gear. Craft a new piece, Reforge a weapon held,
 * Refine a copy (see what a try costs and how likely it is), and upgrade the tools. The server rolls and decides
 * (craft_grade_item, reforge_weapon, refine_item, upgrade_tool); this window only shows the odds, asks, and shows how it went.
 */
export function createSmithController(deps: {
  inTown: () => boolean;
  connected?: () => boolean;
  clearInput?: () => void;
  items: () => SmithItem[];
  refineLevel: (itemId: string, copyId: bigint) => number;
  /** The slot's tier, for the stat preview: refines multiply the stat as the slot tier has left it. */
  slotTier: (itemId: string) => number;
  ores: () => Readonly<Partial<Record<OreId, number>>>;
  refine: (itemId: string, copyId: bigint, expectedLevel: number) => Promise<Result>;
  /** Refine Luck's rank, which raises the odds the server rolls against. */
  refineLuck?: () => number;
  /** Fails in a row on a copy at its level, which raise its next try's chance. */
  refineFails?: (itemId: string, copyId: bigint, level: number) => number;
  showMessage: (text: string, color: string) => void;
  /** The Mining (shared/mining.ts) and Woodcutting (shared/woodcutting.ts) stats, beside where the ore and wood are. */
  mining?: () => number;
  woodcutting?: () => number;
  /** Smithing, Fletching and Enchanting: every line crafted here, on the Craft tab, and Reforge (craft-section.ts). */
  craft?: CraftSectionDeps;
  upgrades?: UpgradeView;
  identity?: () => string;
  tools?: ToolSectionDeps;
}) {
  const dialog = document.createElement("dialog");
  dialog.className = "farm-sheet quest-sheet smith-sheet station-sheet smith-workshop";
  dialog.setAttribute("aria-labelledby", "smithTitle");
  dialog.innerHTML = `<header class="farm-header"><h2 id="smithTitle" class="window-banner"><span>The Smith</span></h2></header>`
    + `<div class="quest-body"><div class="smith-views-bar"><div class="inventory-filters smith-views" role="group" aria-label="Smith view"></div></div>`
    + `<section class="smith-view smith-recipe" data-view="craft"><div class="station-scroll">`
    + `<div class="smith-recipe-picker"></div><div class="inventory-items station-grid station-arrows" role="listbox" aria-label="Arrows to craft"></div></div>`
    + `<section class="station-detail" aria-live="polite"></section></section>`
    + `<section class="smith-view smith-upgrade" data-view="upgrade"></section>`
    + stationViewMarkup("reforge", "Weapons to reforge", {
      after: `<p class="farm-map smith-intro">Roll a weapon's skills again for the same materials as crafting it. Each skill keeps the better roll.</p>`,
    })
    + stationViewMarkup("refine", "Bag", {
      className: "smith-refine-view",
      before: `<div class="inventory-filters smith-filters" role="group" aria-label="Show gear"></div>`
        + `<section class="smith-equipped"><h3>Equipped</h3><div class="inventory-items station-grid" role="listbox" aria-label="Equipped"></div></section>`
        + `<div class="smith-bag-head"><h3>Bag</h3><div class="smith-pages"><button type="button" aria-label="Previous gear">‹</button><span></span><button type="button" aria-label="Next gear">›</button></div></div>`,
      after: `<details class="smith-ore-info"><summary>Ores &amp; refining</summary><p class="smith-ores" aria-label="Your ores"></p>`
        + `<p class="smith-intro">Above the safe level, a failed refine costs ore. Your gear keeps its stars.</p></details>`,
    })
    // Tools: the five tools, and where their ore and wood come from.
    + `<section class="smith-view smith-tools-view" data-view="tools">`
    + `<div class="smith-tools"></div>`
    + `<div class="smith-mining"><span class="smith-mining-text"></span></div>`
    + `<div class="smith-mining"><span class="smith-woodcutting-text"></span></div>`
    + `</section></div>`

    + `<footer class="farm-footer"><div class="farm-actions"><button type="button" class="window-back-button">Back</button></div></footer>`;
  mountNonModalSheet(dialog);
  const viewPart = (view: SmithView, selector: string) => dialog.querySelector<HTMLElement>(`[data-view="${view}"] ${selector}`)!;
  const focus = viewPart("refine", ".station-detail");
  focus.classList.add("smith-focus");
  const costDetails = document.createElement("details");
  const skillDetails = document.createElement("details");
  skillDetails.className = "smith-rolls";
  const equipped = viewPart("refine", ".smith-equipped");
  const bagHead = viewPart("refine", ".smith-bag-head");
  const pages = viewPart("refine", ".smith-pages");
  const [previousPage, nextPage] = pages.querySelectorAll<HTMLButtonElement>("button");
  const bag = viewPart("refine", '[aria-label="Bag"]');
  let page = 0;
  function turnPage(delta: number) {
    auto.stop();
    if (selected && !deps.items().some(item => item.equipped && key(item) === selected)) selected = null;
    page += delta;
    render();
  }
  previousPage.addEventListener("click", () => turnPage(-1));
  nextPage.addEventListener("click", () => turnPage(1));
  const oreLine = dialog.querySelector<HTMLElement>(".smith-ores")!;
  const back = dialog.querySelector<HTMLButtonElement>(".farm-footer .window-back-button")!;
  const actions = back.parentElement!;
  const secondary = pillButton("", () => switchView(view === "tools" ? "upgrade" : "tools"));
  secondary.id = "smithTools";
  back.id = "smithBack";
  const refineCraft = pillButton("Refine this", () => {
    const target = craftedCopy();
    if (target) openCopy(target);
  });
  refineCraft.id = "smithRefineCraft";
  actions.prepend(secondary, refineCraft);
  if (deps.upgrades) {
    const panel = deps.upgrades.element;
    panel.setAttribute("role", "region");
    panel.removeAttribute("aria-modal");
    dialog.querySelector('.smith-upgrade')!.append(panel);
  }
  const miningText = dialog.querySelector<HTMLElement>(".smith-mining-text")!;
  const woodcuttingText = dialog.querySelector<HTMLElement>(".smith-woodcutting-text")!;
  const filterBar = dialog.querySelector<HTMLElement>(".smith-filters")!;
  const viewBar = dialog.querySelector<HTMLElement>(".smith-views")!;
  // Only expose the shortcut when the new copy can be identified uniquely.
  let crafted: { itemId: string; before: Set<string>; resolved?: string } | undefined;
  function craftedCopy(): SmithItem | undefined {
    if (!crafted || crafted.itemId !== crafts?.selectedItem()) return;
    const { itemId, before } = crafted;
    const fresh = deps.items().filter(item => item.itemId === itemId && !before.has(key(item)));
    if (fresh.length > 1 || (crafted.resolved && (!fresh.length || crafted.resolved !== key(fresh[0])))) {
      crafted = undefined;
      return;
    }
    if (fresh.length) crafted.resolved = key(fresh[0]);
    return fresh[0];
  }
  const crafts = deps.craft ? createCraftSection(deps.craft, {
    identity: deps.identity,
    onChange: () => { if (dialog.open) render(); },
    beforeCraft: itemId => {
      const before = new Set(deps.items().map(key));
      crafted = undefined;
      return () => { if (dialog.open) crafted = { itemId, before }; };
    },
  }) : null;
  if (crafts) viewPart("craft", ".station-scroll").append(crafts.element);
  const tools = mountToolSection(dialog, deps.tools, () => { if (dialog.open) render(); });
  const hasTools = Boolean(deps.tools || deps.mining || deps.woodcutting);
  const views: SmithView[] = [...(crafts ? ["craft" as const] : []), "refine"];
  if (deps.upgrades) views.push("upgrade");
  else if (hasTools) views.push("tools");
  const primary = (name: SmithView) => name === "reforge" ? "refine" : name === "tools" && deps.upgrades ? "upgrade" : name;
  const storedView = () => {
    const name = stored(VIEW_STORE) ?? "";
    return views.find(each => each === primary(OLD_VIEWS[name] ?? name as SmithView));
  };
  let view: SmithView = storedView() ?? views[0];
  let benchOnly = false;
  function switchView(next: SmithView) {
    if (benchOnly && next !== "upgrade") return;
    auto.stop();
    view = next;
    for (const section of dialog.querySelectorAll<HTMLElement>(".smith-view")) section.scrollTop = 0;
    if (!benchOnly) store(VIEW_STORE, primary(view));
    render();
  }
  for (const each of views) {
    const button = pillButton(VIEW_NAMES[each], () => switchView(each));
    button.dataset.view = each;
    viewBar.append(button);
  }
  /** The gear shown, as the bag filters it: everything, or one kind. */
  let shown: (typeof SMITH_FILTERS)[number][0] = "ALL";
  let weaponFilter: GradeWeaponKind | null = null;
  const weaponFilters = document.createElement("div");
  weaponFilters.className = "inventory-filters smith-filters";
  weaponFilters.setAttribute("role", "group");
  weaponFilters.setAttribute("aria-label", "Weapon type");
  filterBar.after(weaponFilters);
  for (const type of GRADE_WEAPON_KINDS) {
    const button = pillButton(type[0].toUpperCase() + type.slice(1), () => {
      auto.stop();
      page = 0;
      weaponFilter = weaponFilter === type ? null : type;
      render();
    });
    button.dataset.weapon = type;
    weaponFilters.append(button);
  }
  for (const [kind, label] of SMITH_FILTERS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "inventory-filter";
    button.dataset.filter = kind;
    button.textContent = label;
    button.addEventListener("click", () => { if (shown !== kind) { auto.stop(); page = 0; shown = kind; weaponFilter = null; render(); } });
    filterBar.append(button);
  }
  /** The piece picked on each tab, kept while the window is closed. */
  let selected: string | null = null;
  let reforgeKey: string | null = null;
  let refining = false;
  let renderedState = "";
  const auto = createAutoRefine({
    valid: item => dialog.open && view === "refine" && deps.inTown() && (deps.connected?.() ?? true)
      && deps.items().some(held => key(held) === key(item)),
    next: item => { const next = nextTry(item); return { level: next.level, ready: !refining && next.ready }; },
    attempt: (item, level) => refine({ ...item, equipped: false }, level, true),
    onStop: () => { queueMicrotask(() => { if (dialog.open) render(); }); },
  });

  function choices() {
    return deps.items().filter(item => {
      if (!isRefinableItem(item.itemId)) return false;
      const definition = itemDefinition(item.itemId);
      if (shown !== "ALL" && definition?.slot !== shown) return false;
      if (shown !== "HAND" || !weaponFilter) return true;
      const weapon = definition?.weapon;
      const type = weapon?.dagger ? "dagger" : weapon?.mode === "MELEE" ? "sword" : weapon?.projectile === "BOLT" ? "staff" : "bow";
      return type === weaponFilter;
    })
      // Worn first, then the bag by grade as the bag sorts it, highest first; a kept copy after its first copy.
      .sort((a, b) => Number(b.equipped) - Number(a.equipped) || (itemGradeRank(b.itemId) ?? -1) - (itemGradeRank(a.itemId) ?? -1)
        || nameOf(a.itemId).localeCompare(nameOf(b.itemId)) || (a.copyId < b.copyId ? -1 : 1));
  }

  /** A copy's next try: what it costs, and whether it can be made now. */
  function nextTry(item: Pick<SmithItem, "itemId" | "copyId">) {
    const level = deps.refineLevel(item.itemId, item.copyId), atTop = level >= REFINE_MAX;
    const cost = atTop ? null : refineCost(item.itemId, level + 1), held = deps.ores();
    const short = cost ? Object.entries(cost).filter(([oreId, count]) => (held[oreId as OreId] ?? 0) < (count ?? 0)) : [];
    return { level, atTop, cost, short, ready: !atTop && short.length === 0 };
  }

  function renderFocus(item: SmithItem | undefined) {
    if (!item) {
      focus.innerHTML = `<p class="smith-empty"></p>`;
      focus.firstElementChild!.textContent = choices().length ? "Choose gear to refine" : shown === "ALL" ? "No gear to refine" : "No matching gear";
      return;
    }
    const { level, atTop, cost, short } = nextTry(item), next = level + 1, tier = deps.slotTier(item.itemId);
    const safe = refineSafeLimit(item.itemId), luck = deps.refineLuck?.() ?? 0, fails = deps.refineFails?.(item.itemId, item.copyId, level) ?? 0;
    const base = atTop ? 0 : refineSuccessChance(item.itemId, next, luck), chance = atTop ? 0 : refineSuccessChance(item.itemId, next, luck, fails);
    // A small step can round away at two decimals (×1.05 → ×1.05); then both sides show three.
    const pair = (decimals: number) => [itemStats(item.itemId, { tier, refine: level }, decimals)[0], atTop ? "" : itemStats(item.itemId, { tier, refine: next }, decimals)[0]];
    let [now, after] = pair(2);
    if (now === after) [now, after] = pair(3);
    focus.replaceChildren();
    // Title case, as the item window shows stats ("Damage ×1.07").
    const stat = formatEquipmentStat(itemInspectionButtonLabel(now ?? ""));
    const head = itemHead(item, atTop ? `${stat} · Fully Refined` : `${stat} → ${formatEquipmentStat(after?.split(" ").pop() ?? "")}`);
    const facts = document.createElement("dl");
    facts.className = "smith-facts";
    const fact = (label: string, value: string, tone = "") => {
      const row = document.createElement("div");
      if (tone) row.className = tone;
      row.innerHTML = "<dt></dt><dd></dd>";
      row.querySelector("dt")!.textContent = label;
      row.querySelector("dd")!.textContent = value;
      facts.append(row);
    };
    if (!atTop) {
      fact("Chance", next <= safe ? "Safe" : percent(chance), next <= safe ? "is-safe" : "is-risky");
      // Each fail in a row adds a little, so a dry streak still shows progress.
      if (next > safe && chance > base) fact(`${fails} Fails`, `+${percent(chance - base)}`);
      fact("Safe to", `★${safe}`);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "farm-start smith-refine";
    button.textContent = atTop ? `★${REFINE_MAX}` : refining ? "Refining…" : `Refine to ★${next}`;
    button.disabled = atTop || refining || auto.running() || short.length > 0;
    if (short.length) button.textContent = `Need ${short.map(([oreId]) => REFINE_ORES[oreId as OreId].name).join(" + ")}`;
    button.addEventListener("click", () => { void refine(item, level); });
    const weapon = deps.craft?.weapons().find(row => key(row) === key(item));
    const copy = document.createElement("span");
    copy.className = "smith-copy-info";
    copy.textContent = item.equipped ? "Equipped" : item.copyId ? `Bag · Copy #${item.copyId}` : "Bag · First copy";
    head.querySelector(".smith-copy")!.prepend(copy);
    const change = pillButton("Change gear", () => {
      auto.stop();
      selected = null;
      render();
      filterBar.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    });
    change.classList.add("smith-change");
    focus.append(change, head, facts);
    // What the try costs, each ore held against needed.
    if (cost) focus.append(renderMaterialList(costDetails, cost, deps.ores()));
    auto.setManualButton(button);
    auto.update(item);
    focus.append(auto.element);
    if (weapon) {
      const more = document.createElement("div");
      more.className = "smith-more";
      const skills = weaponRollLines(item.itemId, weapon.roll);
      if (skills.length) {
        const summary = document.createElement("summary");
        summary.textContent = "Weapon skills";
        skillDetails.replaceChildren(summary, skills.join(" · "));
        more.append(skillDetails);
      }
      if (crafts?.reforgeTiles().some(tile => tile.key === key(item))) {
        const reforge = pillButton("Reforge skills", () => {
          reforgeKey = key(item);
          switchView("reforge");
        });
        reforge.id = "smithReforge";
        reforge.disabled = refining || auto.running();
        more.append(reforge);
      }
      if (more.childElementCount) focus.append(more);
    }
  }

  function itemHead(item: SmithItem, line: string) {
    const head = document.createElement("div");
    head.className = "smith-item";
    head.innerHTML = `<span class="smith-art">${itemArtMarkup(item.itemId)}</span><span class="smith-copy"><strong></strong><span class="smith-stat"></span></span>`;
    head.querySelector("strong")!.textContent = `${nameOf(item.itemId)} ${refineStars(deps.refineLevel(item.itemId, item.copyId))}`.trim();
    head.querySelector(".smith-stat")!.textContent = line;
    return head;
  }


  function render() {
    if (view === "craft") crafts?.render();
    if (view === "tools") tools?.render();
    deps.upgrades?.setShown(view === "upgrade" && dialog.open);
    viewBar.parentElement!.hidden = benchOnly || views.length < 2;
    secondary.hidden = benchOnly || !hasTools || !deps.upgrades || primary(view) !== "upgrade";
    secondary.textContent = view === "tools" ? "Slots" : "Tools";
    const fresh = view === "craft" && craftedCopy();
    refineCraft.hidden = !fresh;
    if (fresh) refineCraft.textContent = `Refine ${nameOf(fresh.itemId)}`;
    const items = choices();
    const refineTiles: StationTile[] = items.map(item => ({
      key: key(item), itemId: item.itemId, copyId: item.copyId, refine: deps.refineLevel(item.itemId, item.copyId),
      tier: deps.slotTier(item.itemId), badge: item.equipped ? "Equipped" : item.copyId ? `Bag #${item.copyId}` : "Bag", waits: !nextTry(item).ready,
    }));
    if (selected && !refineTiles.some(tile => tile.key === selected)) {
      auto.stop();
      selected = null;
    }
    const wornTiles = refineTiles.filter((_, i) => items[i].equipped);
    const bagTiles = refineTiles.filter((_, i) => !items[i].equipped);
    const pageCount = Math.ceil(bagTiles.length / BAG_PAGE_SIZE);
    const target = bagTiles.findIndex(tile => tile.key === selected);
    page = target >= 0 ? Math.floor(target / BAG_PAGE_SIZE) : Math.max(0, Math.min(page, pageCount - 1));
    const chosen = items.find(item => key(item) === selected);
    auto.update(chosen);
    // Only the tab on screen lists its tiles; picking another tab renders it.
    const reforgeTiles = view === "reforge" && crafts ? crafts.reforgeTiles() : [];
    if (view === "reforge" && reforgeKey && !reforgeTiles.some(tile => tile.key === reforgeKey)) reforgeKey = null;
    // Presence updates also refresh open windows. Keep focus and buttons in place until this window changes.
    const state = JSON.stringify([
      view, shown, weaponFilter, page, selected, reforgeKey, refining, auto.running(), deps.refineLuck?.(),
      chosen && deps.refineFails?.(chosen.itemId, chosen.copyId, deps.refineLevel(chosen.itemId, chosen.copyId)),
      deps.ores(), deps.mining?.(), deps.woodcutting?.(), crafts?.state(), refineTiles,
    ], (_key, value) => typeof value === "bigint" ? String(value) : value);
    if (state === renderedState) return;
    renderedState = state;
    for (const section of dialog.querySelectorAll<HTMLElement>(".smith-view")) section.hidden = section.dataset.view !== view;
    for (const button of viewBar.querySelectorAll<HTMLButtonElement>("[data-view]")) button.setAttribute("aria-pressed", String(button.dataset.view === primary(view)));
    for (const button of filterBar.querySelectorAll<HTMLButtonElement>(".inventory-filter")) button.setAttribute("aria-pressed", String(button.dataset.filter === shown));
    weaponFilters.hidden = shown !== "HAND";
    for (const button of weaponFilters.querySelectorAll<HTMLButtonElement>("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.weapon === weaponFilter));
    }
    const held = deps.ores();
    oreLine.textContent = REFINE_ORE_ORDER.map(oreId => `${REFINE_ORES[oreId].name} ${held[oreId] ?? 0}`).join(" · ");
    // Where the ore and wood come from: every player holds a pickaxe and a hatchet.
    miningText.textContent = `Mining ${deps.mining?.() ?? 0} · Ore is in the Copper Hills, east of Town`;
    woodcuttingText.textContent = `Woodcutting ${deps.woodcutting?.() ?? 0} · Wood is in Timberwood, west of Town`;
    if (view === "refine") {
      focus.parentElement!.classList.toggle("has-copy", Boolean(chosen));
      renderFocus(chosen);
      const pick = (id: string) => {
        if (selected !== id) auto.stop();
        selected = id;
        render();
        focus.parentElement!.scrollTop = 0;
      };
      equipped.hidden = wornTiles.length === 0;
      renderStationGrid(equipped.querySelector<HTMLElement>(".station-grid")!, wornTiles, selected, pick);
      bagHead.hidden = bag.hidden = !pageCount;
      pages.hidden = pageCount <= 1;
      pages.querySelector("span")!.textContent = `${page + 1} / ${pageCount}`;
      previousPage.disabled = page === 0;
      nextPage.disabled = page >= pageCount - 1;
      renderStationGrid(bag, bagTiles.slice(page * BAG_PAGE_SIZE, (page + 1) * BAG_PAGE_SIZE), selected, pick);
    } else if (view === "craft" && crafts) {
      const arrows = crafts.arrowTiles();
      const recipe = crafts.renderRecipe(viewPart("craft", ".smith-recipe-picker"), arrows[0]?.key);
      viewPart("craft", ".station-detail").replaceChildren(...detailOf(recipe));
      const grid = viewPart("craft", ".station-arrows");
      grid.hidden = !crafts.recipes.arrows();
      if (!grid.hidden) renderStationGrid(grid, arrows, crafts.recipes.key(), crafts.recipes.pickArrow);
    } else if (view === "reforge" && crafts) {
      viewPart("reforge", ".station-detail").replaceChildren(...detailOf(reforgeKey ? crafts.reforgeDetail(reforgeKey) : null, "Choose a weapon to reforge."));
      renderStationGrid(viewPart("reforge", ".station-grid"), reforgeTiles, reforgeKey ?? null, pick => { reforgeKey = pick; render(); });
    }
  }

  /** The picked piece's row as the pinned detail, or a line saying there is nothing to pick. */
  function detailOf(row: HTMLElement | null | undefined, empty = "") {
    if (row) return [asDetail(row)];
    if (!empty) return [];
    const note = document.createElement("p");
    note.className = "smith-empty";
    note.textContent = empty;
    return [note];
  }

  async function refine(item: SmithItem, level: number, automatic = false): Promise<boolean> {
    if (refining || (!automatic && auto.running()) || !dialog.open || view !== "refine"
      || selected !== key(item) || !deps.items().some(row => key(row) === selected)) return false;
    refining = true;
    if (!automatic) auto.manualStart(item, level);
    render();
    try {
      const result = await deps.refine(item.itemId, item.copyId, level);
      if (!result?.ok) {
        if (!automatic) auto.manualError(result?.error ?? 'Not connected');
        deps.showMessage(result?.error ?? "Not Connected", "#ff9b91");
      }
      return Boolean(result?.ok);
    } catch {
      if (!automatic) auto.manualError("Refine error");
      return false;
    } finally {
      refining = false;
      if (dialog.open) render();
    }
  }

  /** The server's verdict on a try (player_refine_result), shown where the player is looking. */
  function showResult(result: RefineResult) {
    auto.result(result);
    const name = `${nameOf(result.itemId)} ${refineStars(result.toLevel) || "★0"}`;
    deps.showMessage(result.succeeded ? `Refined · ${name}` : `Refine Failed · ${name}`, result.succeeded ? "#ffd75e" : "#ff9b91");
    if (dialog.open) render();
  }

  function close() {
    auto.stop();
    deps.upgrades?.setShown(false);
    if (!dialog.open) return false;
    closeNonModalDialog(dialog);
    deps.clearInput?.();
    return true;
  }

  /** Opens on the tab asked for, else the one last picked. */
  function openCopy(item: Pick<SmithItem, "itemId" | "copyId">) {
    if (benchOnly && dialog.open) close();
    shown = "ALL";
    weaponFilter = null;
    selected = key(item);
    if (dialog.open) switchView("refine");
    else open("refine");
  }

  function open(on?: SmithView, fromBench = false) {
    if (!deps.inTown() || dialog.open) return;
    benchOnly = fromBench;
    crafted = undefined;
    renderedState = "";
    view = on && (views.includes(on) || on === "reforge" && crafts || on === "tools" && hasTools) ? on : storedView() ?? views[0];
    crafts?.reset();
    render();
    deps.clearInput?.();
    openNonModalDialog(dialog);
    render();
    back.focus();
  }

  back.addEventListener("click", () => {
    const tier = viewPart("craft", ".smith-recipe-picker").querySelector("details[open]");
    if (view === "craft" && tier) { tier.removeAttribute("open"); return; }
    if (primary(view) !== view) switchView(primary(view));
    else close();
  });
  bindNonModalEscape(dialog, close);
  dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
  dialog.addEventListener("close", () => { if (!dialog.open) { auto.stop(); deps.upgrades?.setShown(false); } });
  const visibility = () => { if (document.hidden) auto.stop(); };
  document.addEventListener("visibilitychange", visibility);
  return {
    open, openCopy,
    openSlot(slot: UpgradeSlot) {
      if (dialog.open) switchView("upgrade");
      else open("upgrade");
      deps.upgrades?.chooseTarget(slot);
    },
    clearCopy(itemId: string) {
      if (selected?.startsWith(itemId + ":") || reforgeKey?.startsWith(itemId + ":")) {
        auto.stop();
        selected = null;
        reforgeKey = null;
        if (dialog.open) render();
      }
      if (crafted?.itemId === itemId) crafted = undefined;
    },
    fromBench: () => benchOnly, close, isOpen: () => dialog.open, render, showResult, destroy() { close(); document.removeEventListener("visibilitychange", visibility); dialog.remove(); },
  };
}

/** A pill in a toggle: pressed is the one shown. */
function pillButton(label: string, onClick: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "inventory-filter";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

/** The Smith as main.ts uses it: crafting and refining through the coop session, the bag's copies, and each try's verdict. */
export function createSmithRuntime(deps: {
  upgrades?: UpgradeView;
  identity?: () => string;
  coop: () => (CraftCoop & {
    mining?: () => number;
    woodcutting?: () => number;
    itemRefine?: (itemId: string, copyId?: bigint) => number;
    itemUpgradeLevel?: (itemId: string) => number;
    ores?: () => Readonly<Partial<Record<OreId, number>>>;
    refineItem?: (itemId: string, copyId: bigint, expectedLevel: number) => Promise<Result>;
    refineFails?: (itemId: string, copyId: bigint, level: number) => number;
    researchInPlay?: () => { refineLuck?: number };
    setOnRefineResult?: (callback: ((result: RefineResult) => void) | null) => void;
    isConnected?: () => boolean;
  }) | null | undefined;
  inventory: { itemIds: string[]; equippedHead: string; equippedChest: string; equippedFeet?: string; equippedRightHand: string; equippedLeftHand: string };
  showMessage: (text: string, color: string) => void;
  clearInput?: () => void;
  inTown: () => boolean;
}) {
  const { inventory } = deps;
  const worn = () => new Set([inventory.equippedHead, inventory.equippedChest, inventory.equippedFeet ?? "", inventory.equippedRightHand, inventory.equippedLeftHand]);
  const smith = createSmithController({
    inTown: deps.inTown, clearInput: deps.clearInput, showMessage: deps.showMessage,
    connected: () => deps.coop()?.isConnected?.() ?? false,
    items: () => {
      const wearing = worn();
      return [
        ...[...new Set(inventory.itemIds)].map(itemId => ({ itemId, copyId: 0n, equipped: wearing.has(itemId) })),
        ...(deps.coop()?.equipmentCopies?.() ?? []).map(copy => ({ itemId: copy.itemId, copyId: copy.id, equipped: false })),
      ];
    },
    refineLevel: (itemId, copyId) => deps.coop()?.itemRefine?.(itemId, copyId) ?? 0,
    slotTier: itemId => deps.coop()?.itemUpgradeLevel?.(itemId) ?? 0,
    ores: () => deps.coop()?.ores?.() ?? {},
    refine: async (itemId, copyId, expectedLevel) => deps.coop()?.refineItem?.(itemId, copyId, expectedLevel) ?? { ok: false, error: "Not Connected" },
    refineLuck: () => deps.coop()?.researchInPlay?.()?.refineLuck ?? 0,
    refineFails: (itemId, copyId, level) => deps.coop()?.refineFails?.(itemId, copyId, level) ?? 0,
    mining: () => deps.coop()?.mining?.() ?? 0,
    woodcutting: () => deps.coop()?.woodcutting?.() ?? 0,
    upgrades: deps.upgrades, identity: deps.identity,
    craft: craftDepsFor(deps.coop, inventory, deps.showMessage),
    tools: toolDepsFor(deps.coop, deps.showMessage),
  });
  let listening = false;
  function listen() {
    const coop = deps.coop();
    if (!listening && coop?.setOnRefineResult) { coop.setOnRefineResult(result => smith.showResult(result)); listening = true; }
  }
  return {
    ...smith,
    open(view?: SmithView, fromBench = false) { listen(); smith.open(view, fromBench); },
    openCopy(item: Pick<SmithItem, "itemId" | "copyId">) { listen(); smith.openCopy(item); },
  };
}
