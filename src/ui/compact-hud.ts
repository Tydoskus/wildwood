import { renderBooleanSetting } from "./settings";
import { installQuickSettings } from "./quick-settings";
import { installUpgradeTasks } from "./upgrade-tasks";

const choices = [
  ["compactHud", "Compact HUD"],
  ["pinGuild", "Pin Guilds"],
  ["pinRank", "Pin Leaderboard"],
  ["pinChat", "Keep two chat lines"],
] as const;
type Preference = typeof choices[number][0];
const storageKey = (id: Preference) => `wildstat.hud.${id}`;

/** Keep the original buttons, including their permissions, cooldowns, key bindings and unread state. */
export function installCompactHud(doc: Document) {
  const win = doc.defaultView;
  const hud = doc.getElementById("hud");
  const settings = doc.getElementById("statTrackerToggle")?.closest(".setting-row");
  if (!win || !hud || !settings || doc.getElementById("compactMenu")) return;
  const root = doc.documentElement;
  const find = (id: string) => doc.getElementById(id)!;
  const toolbar = find("toolbar"), shop = find("shopBtn"), wallet = find("hudGemWallet");
  const gold = find("hudGoldWallet"), mail = find("mailboxToggle"), visibility = find("playerVisibilityToggle");
  const rank = find("leaderboardBtn"), guild = find("guildBtn");
  const inventory = find("inventoryBtn"), town = find("townBtn"), inventoryTitle = find("inventoryTitle");
  if (![toolbar, shop, wallet, gold, mail, visibility, rank, guild, inventory, town, inventoryTitle].every(Boolean)) return;
  const rankLabel = rank.querySelector(".toolbar-label");
  const originalRankLabel = rankLabel?.textContent;
  const players = doc.getElementById("minimapPlayers");
  const version = doc.getElementById("minimapVersion");
  const compactDefault = win.matchMedia?.("(pointer: coarse), (max-width: 960px)")?.matches ?? false;
  function read(id: Preference) {
    const fallback = id === "compactHud" && compactDefault;
    try {
      const saved = win!.localStorage?.getItem(storageKey(id));
      return saved == null ? fallback : saved === "true";
    } catch { return fallback; }
  }
  const enabled = { compactHud: read("compactHud"), pinGuild: read("pinGuild"), pinRank: read("pinRank"), pinChat: read("pinChat") };
  const markup = choices.map(([id, label]) => `<div class="setting-row"><span>${label}</span><button id="${id}Toggle" class="setting-toggle" type="button" aria-label="${label}"></button></div>`).join("");
  settings.insertAdjacentHTML("beforebegin", markup
    + '<div class="setting-row"><span>HUD positions</span><button id="resetHudPositions" class="setting-toggle" type="button">Reset</button></div>'
    + '<div class="setting-row"><span>Release notes</span><button id="hudReleaseNotes" class="setting-toggle" type="button">Open</button></div>');
  hud.insertAdjacentHTML("beforeend", `<button type="button" id="compactMenuButton" aria-controls="compactMenu" aria-label="Menu" aria-expanded="false" hidden>
    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1.5"/><rect x="14" y="2" width="8" height="8" rx="1.5"/><rect x="2" y="14" width="8" height="8" rx="1.5"/><rect x="14" y="14" width="8" height="8" rx="1.5"/></svg>Menu
    </button><section id="compactMenu" aria-labelledby="compactMenuTitle" hidden>
      <h2 class="window-banner window-banner--gray"><span id="compactMenuTitle">Menu</span></h2>
      <div id="compactLinks">
        <button type="button" id="compactTimers" aria-controls="compactTimerList">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>
          <span class="toolbar-label">Upgrade Tasks</span>
        </button>
        <button type="button" id="compactSettings" aria-controls="compactQuickSettings"><img class="toolbar-icon" src="assets/wildstat/icons/Icon_Settings.webp" alt=""><span class="toolbar-label">Quick Settings</span></button>
      </div>
      <div id="compactTimerList" hidden></div>
      <div id="compactQuickSettings" role="group" aria-label="Show on screen" hidden></div>
      <div class="compact-menu-footer">
        <button type="button" id="compactMenuBack" class="window-back-button">Back</button>
        <button type="button" id="compactAllSettings" aria-controls="settingsPanel" hidden>All Settings</button>
      </div>
    </section>`);
  const menu = find("compactMenu"), trigger = find("compactMenuButton"), links = find("compactLinks");
  const timers = find("compactTimerList"), heading = find("compactMenuTitle");
  const quick = find("compactQuickSettings"), allSettings = find("compactAllSettings");
  const showTasks = installUpgradeTasks(timers);
  const refreshQuickSettings = installQuickSettings(quick);
  // Keep balances above the tab strip so every inventory view shows the same live totals.
  const inventoryHeader = doc.createElement("header");
  inventoryHeader.id = "compactInventoryHeader";
  const balances = doc.createElement("div");
  balances.id = "inventoryWallet";
  balances.setAttribute("role", "group");
  balances.setAttribute("aria-label", "Gold and Gems");
  inventoryHeader.append(balances);
  const parked = new Map<HTMLElement, Comment>();
  for (const node of [inventory, shop, town, wallet, gold, mail, visibility, guild, rank, players, version]) {
    if (!node) continue;
    const marker = doc.createComment(node.id);
    node.before(marker);
    parked.set(node, marker);
  }
  function restore(node: HTMLElement) { parked.get(node)?.after(node); }
  function showPage(page: "Menu" | "Upgrade Tasks" | "Quick Settings") {
    links.hidden = page !== "Menu";
    showTasks(page === "Upgrade Tasks");
    quick.hidden = allSettings.hidden = page !== "Quick Settings";
    if (!quick.hidden) {
      refreshQuickSettings();
      quick.scrollTop = 0;
    }
    heading.textContent = page;
  }
  function close() {
    showPage("Menu");
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }
  function apply() {
    const compact = enabled.compactHud;
    if (!compact) close();
    root.classList.toggle("compact-hud", compact);
    root.classList.toggle("hud-pin-chat", compact && enabled.pinChat);
    root.classList.toggle("hud-pin-guild", compact && enabled.pinGuild);
    root.classList.toggle("hud-pin-rank", compact && enabled.pinRank);
    trigger.hidden = !compact;
    if (rankLabel) rankLabel.textContent = compact ? "Rank" : originalRankLabel ?? "Leaderboard";
    if (compact) {
      if (!inventoryHeader.isConnected) {
        inventoryTitle.before(inventoryHeader);
        inventoryHeader.prepend(inventoryTitle);
      }
      balances.append(gold, wallet);
      find("compactTimers").before(inventory, shop, town, guild, rank, mail);
      // Keep the live multiplayer control so its idle state and cooldown stay in sync.
      if (visibility.parentElement !== quick) quick.append(visibility);
      if (enabled.pinGuild) restore(guild);
      if (enabled.pinRank) parked.get(gold)?.after(rank);
      if (players) (doc.querySelector(".map-guide-heading") ?? links).append(players);
      if (version) find("hudReleaseNotes").before(version);
      find("hudReleaseNotes").hidden = !!version;
    } else {
      if (inventoryHeader.isConnected) inventoryHeader.replaceWith(inventoryTitle);
      for (const element of parked.keys()) restore(element);
      find("hudReleaseNotes").hidden = false;
    }
    for (const [id] of choices) {
      const control = find(id + "Toggle") as HTMLButtonElement;
      renderBooleanSetting(control, enabled[id]);
      if (id !== "compactHud") control.closest<HTMLElement>(".setting-row")!.hidden = !compact;
    }
  }
  apply();
  for (const [id] of choices) {
    find(id + "Toggle").addEventListener("click", () => {
      enabled[id] = !enabled[id];
      try { win.localStorage.setItem(storageKey(id), String(enabled[id])); } catch { /* Session only. */ }
      apply();
      if (id === "compactHud") {
        win.dispatchEvent(new win.Event("wildstat:hud-layout"));
        win.dispatchEvent(new win.Event("resize"));
      }
    });
  }
  find("resetHudPositions").addEventListener("click", () => win.dispatchEvent(new win.Event("wildstat:hud-reset")));
  find("hudReleaseNotes").addEventListener("click", () => {
    find("closeSettingsBtn")?.click();
    find("minimapVersion")?.click();
  });
  trigger.addEventListener("click", event => {
    if (!menu.hidden) { close(); return; }
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    links.scrollTop = 0;
    if (event.detail === 0) inventory.focus();
  });
  find("compactSettings").addEventListener("click", () => showPage("Quick Settings"));
  find("compactTimers").addEventListener("click", () => showPage("Upgrade Tasks"));
  allSettings.addEventListener("click", () => find("playerHudProfileGear").click());
  find("compactMenuBack").addEventListener("click", () => {
    if (links.hidden) showPage("Menu");
    else { close(); trigger.focus(); }
  });
  menu.addEventListener("click", event => {
    const button = (event.target as Element).closest("button");
    if (button && !["compactMenuBack", "compactTimers", "compactSettings", "playerVisibilityToggle"].includes(button.id)) close();
  });
  doc.addEventListener("pointerdown", e => {
    if (!menu.hidden && !menu.contains(e.target as Node) && !trigger.contains(e.target as Node)) close();
  }, true);
  doc.addEventListener("keydown", e => {
    if (!menu.hidden && e.key === "Escape") {
      e.stopImmediatePropagation();
      e.preventDefault();
      close();
      trigger.focus();
    }
  }, true);
  if (win.MutationObserver) {
    new win.MutationObserver(() => {
      if (!menu.hidden && root.classList.contains("has-fullscreen-window")) close();
    }).observe(root, { attributes: true, attributeFilter: ["class"] });
  }
  const chat = doc.getElementById("chatPanel"), messages = doc.getElementById("chatMessages");
  if (messages && chat && win.MutationObserver) {
    let fade: number | undefined;
    new win.MutationObserver(() => {
      if (!enabled.compactHud || enabled.pinChat || chat.classList.contains("is-large") || chat.hidden) return;
      chat.classList.add("show-recent");
      win.clearTimeout(fade);
      fade = win.setTimeout(() => chat.classList.remove("show-recent"), 4800);
    }).observe(messages, { childList: true });
  }
}
