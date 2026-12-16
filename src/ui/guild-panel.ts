import { createGuildPanelElements, guildDate, formatGuildCount } from "./guild-panel-elements";
import { renderGuildBattles, type GuildBattleState } from "./guild-battles";
import { renderGuildQuests } from "./guild-quests";
import { renderGuildMemberName } from "./guild-member-name";
import { truePowerScore } from "../../shared/true-power";
import { formatScore } from "../game/power-display";
import { guildMemberPresence } from './guild-presence';
import { createGuildBattleReplay, type GuildReplayAssets } from "./guild-battle-replay";
import { markGuildCardPackReveal } from "./card-drop-feedback";
import { createGuildCrossingView } from "./guild-crossing";
import { renderGuildShop } from "./guild-shop";
import { guildEmblemFor } from '../game/guild-emblems';
import { guildHallShown } from '../game/guild-hall';
import { isWholeGuildBattle } from "../../shared/guild-combat";
import { guildRankById, guildSizeGroupLabel } from "../../shared/guild-league";
import { GUILD_CREATION_MIN_POWER, GUILD_EMBLEMS, GUILD_MEMBER_LIMIT, type GuildSnapshot, type GuildReport } from "../../shared/guilds";
import type { GuildAction, GuildApi } from "../coop/services/guild-service";
import { applyProfileIcon } from "../app/profile-icons";
import { createGuildPreview } from './guild-preview';
import { syncGuildOverlayOpen } from "./guild-overlay-open";
import type { GuildQuestStanding } from "./quest-board-controller";

type Section = "guild" | "battles" | "shop" | "rankings" | "quests";
type Member = NonNullable<GuildSnapshot["guild"]>["members"][number];
type Options = {
  api: () => GuildApi | undefined;
  sessionKey: () => string;
  beforeOpen: () => void;
  onClose: () => void;
  onOpenPlayer?: (identity: string, name: string) => void;
  document?: Document;
  replayAssets?: GuildReplayAssets;
  lowPerformanceMode?: () => boolean;
  /** The guild's quest week: its points, its bonus, and every guild's ranking. */
  questStanding?: () => GuildQuestStanding;
  /** Opens the Guild Hall window: the hall's upgrades and the way in. */
  openHall?: () => void;
  /** Teleports directly into another guild's hall to visit. */
  visitHall?: (guildId: string) => void;
  /** Teleports directly into the playable in-world Glass Crossing map. */
  enterCrossing?: (guildId?: string) => void;
};
export function createGuildPanel(options: Options) {
  const doc = options.document ?? document;
  const tools = createGuildPanelElements(doc, () => busy, applyProfileIcon);
  const { element, button, mark, heading, empty, row } = tools;
  const root = element("div", undefined, "guild-overlay");
  root.id = "guildOverlay"; root.hidden = true;
  const dialog = element("section", undefined, "guild-window");
  dialog.setAttribute("role", "dialog"); dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "guildTitle"); dialog.tabIndex = -1;
  root.append(dialog); doc.body.append(root);
  const otherGuild = createGuildPreview({ document: doc,
    load: id => { const api = options.api(); if (!api) return Promise.reject(new Error('Connect to view this guild.')); return api.loadGuildPreview(id); },
    openPlayer: (identity, name) => options.onOpenPlayer?.(identity, name),
    visitHall: options.visitHall ? id => { close(); options.visitHall?.(id); } : undefined,
  });
  let replay: ReturnType<typeof createGuildBattleReplay> | undefined;
  let crossingView: ReturnType<typeof createGuildCrossingView> | undefined;
  let activeReplay: GuildReport | null = null;
  let crossingOpen = false;
  let replayFromChat = false;
  let section: Section = "guild";
  let snapshot: GuildSnapshot | null = null;
  let busy = false;
  let error = "", notice = "", page = "0", session = "", draftName = "";
  let serial = 0, clockOffset = 0;
  let creating = false, choosingEmblem = false;
  const battles: GuildBattleState = { view: null, draft: null, sandbox: null };
  let managedMember: string | null = null;
  let confirmation: { title: string; detail: string; label: string; action: GuildAction } | null = null;
  let previousFocus: HTMLElement | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  function now() { return Date.now() + clockOffset; }
  function isLeader() { return snapshot?.guild?.leader === snapshot?.identity; }
  function canEditBadge() { return Boolean(snapshot?.guild && (isLeader() || snapshot.guild.vicePresident === snapshot.identity)); }
  function canStartBattles() { return Boolean(snapshot?.guild && (isLeader() || snapshot.guild.vicePresident === snapshot.identity || snapshot.guild.captain === snapshot.identity)); }
  function canManageAdmissions() { return Boolean(snapshot?.guild && (isLeader() || snapshot.guild.vicePresident === snapshot.identity || snapshot.guild.steward === snapshot.identity)); }
  function ask(title: string, detail: string, label: string, action: GuildAction) {
    confirmation = { title, detail, label, action }; render();
    dialog.querySelector<HTMLElement>(".guild-confirm button")?.focus();
  }
  function current(id: number) { return !root.hidden && serial === id && session === options.sessionKey(); }
  async function load(action?: GuildAction) {
    if (session !== options.sessionKey()) { close(); return; }
    if (busy) return;
    const api = options.api();
    if (!api) { error = "Connect to your character to view guilds."; render(); return; }
    const id = ++serial;
    const previousReports = new Set(snapshot?.battles.map(battle => battle.id) ?? []);
    const focusKey = (doc.activeElement as HTMLElement | null)?.dataset?.focusKey;
    busy = true; error = ""; notice = ""; confirmation = null; render();
    let saved = false;
    try {
      if (action) {
        if (action.kind === "buyShop" && action.itemId === "card_pack") markGuildCardPackReveal();
        await api.guildAction(action);
        saved = true;
      }
      if (!current(id)) return;
      const next = await api.loadGuild(page, section === "battles");
      if (!current(id)) return;
      snapshot = next;
      if (next.guild?.supplies) {
        guildHallShown.supplies = {
          food: next.guild.supplies.food,
          ore: next.guild.supplies.ore,
          wood: next.guild.supplies.wood,
          goal: next.guild.supplies.goal,
        };
      }
      if (action?.kind === "collectQuests") notice = "Collected. They are on your Quest Board in the Town Inn.";
      if (action?.kind === "shareBattle") notice = "Shared to the Guilds chat.";
      if (action?.kind === "warSetup") { battles.draft = null; notice = "Battle setup saved."; }
      if (action?.kind === "claimWeekly") notice = "Weekly Guild Seals claimed.";
      if (action?.kind === "buyShop") notice = "Purchased from the Guild Shop.";
      if (action?.kind === "officer") notice = action.enabled ? `${action.role === "captain" ? "Captain" : "Steward"} appointed.` : "Officer role removed.";
      if (action?.kind === "weeklyBonus") notice = "Weekly Guild Bonus activated.";
      if (action?.kind === "formation") {
        if (battles.sandbox) battles.sandbox = { ...battles.sandbox, myShape: action.shape };
        notice = "Guild formation saved.";
      }
      if (action?.kind === "skirmish") {
        section = "battles"; battles.view = "opponents";
        const last = next.guild?.skirmish?.lastSkirmish;
        if (last) {
          notice = `Skirmish ${last.outcome.toLowerCase()} vs ${last.opponentName} · +${last.seals} Seals`;
          try {
            const parsed = JSON.parse(last.reportJson) as GuildReport;
            if (isWholeGuildBattle(parsed.result)) { activeReplay = parsed; replayFromChat = false; }
          } catch { /* ignore malformed report */ }
        }
      }
      if (action?.kind === "admission") notice = action.action === "request" ? "Join request sent." : action.action === "cancel" ? "Request cancelled." : action.action === "accept" ? "Member accepted." : action.action === "decline" ? "Request declined." : "Guild admission updated.";
      clockOffset = guildDate(next.serverNow).getTime() - Date.now();
      if (action?.kind === "create" || action?.kind === "join" || action?.kind === "leave") {
        section = "guild"; creating = false; managedMember = null; draftName = ""; battles.draft = null;
      }
      if (action?.kind === "challenge") {
        section = "battles"; battles.view = "history"; notice = "Battle complete. Share it to chat from its report if you like.";
        const battle = next.battles.find(report => report.attackerId === next.guild?.id &&
          report.defenderId === action.opponentGuildId && !previousReports.has(report.id) && isWholeGuildBattle(report.result));
        if (battle) { activeReplay = battle; replayFromChat = false; }
      }
    } catch (failure) {
      if (current(id)) {
        if (saved) {
          snapshot = null;
          error = "Your change was saved. Refresh to load the latest guild details.";
        } else error = failure instanceof Error ? failure.message : "Could not load guilds. Try again.";
      }
    } finally {
      if (current(id)) {
        busy = false; render();
        if (doc.activeElement === dialog && focusKey) {
          const control = [...dialog.querySelectorAll<HTMLButtonElement>("button[data-focus-key]")].find(node => node.dataset.focusKey === focusKey && !node.disabled);
          control?.focus();
        }
      }
    }
  }
  const act = (action: GuildAction) => { void load(action); };
  function switchSection(next: Section) {
    const body = dialog.querySelector(".guild-content"); if (body) body.scrollTop = 0;
    const refreshDirectory = section === "battles" || next === "battles";
    if (refreshDirectory) page = "0";
    section = next; activeReplay = null; confirmation = null; managedMember = null; notice = ""; render();
    dialog.querySelector<HTMLElement>(`[data-focus-key="tab-${next}"]`)?.focus();
    if (refreshDirectory) void load();
  }
  function backFromWindow() {
    if (confirmation) { confirmation = null; render(); }
    else close();
  }
  function renderCreate(parent: HTMLElement) {
    parent.append(element("p", `Requires ${truePowerScore(GUILD_CREATION_MIN_POWER)} True Power`, "guild-create-requirement"));
    if (!creating) {
      parent.append(button("Create a guild", () => { creating = true; render(); doc.getElementById("guildName")?.focus(); }, "primary", !canJoin()));
      return;
    }
    const form = element("form", undefined, "guild-create");
    const label = element("label", "Guild name · 4 letters"); label.htmlFor = "guildName";
    const input = element("input"); input.id = "guildName"; input.name = "guildName";
    input.value = draftName; input.placeholder = "e.g. FIRE"; input.maxLength = 4; input.minLength = 4; input.pattern = "[A-Za-z]{4}";
    input.required = true; input.disabled = busy || !canJoin(); input.autocomplete = "off";
    input.dataset.focusKey = "guild-name";
    input.addEventListener("input", () => { draftName = input.value; });
    const create = button("Create guild", () => {}, "primary", !canJoin()); create.type = "submit";
    const controls = element("div", undefined, "guild-actions");
    controls.append(create, button("Cancel", () => { creating = false; render(); }, "quiet"));
    form.append(label, input, controls);
    form.addEventListener("submit", event => {
      event.preventDefault(); if (!busy && canJoin() && /^[A-Za-z]{4}$/.test(input.value.trim())) act({ kind: "create", name: input.value.trim() });
    }); parent.append(form);
  }
  function canJoin() { return Boolean(snapshot); }
  function renderDirectory(parent: HTMLElement, challenge = false) {
    const g = snapshot!;
    const entries = g.directory.filter(entry => entry.id !== g.guild?.id);
    if (!entries.length) empty(parent, challenge ? "No opponents yet" : "No guilds here yet", challenge ? "Other guilds will appear here as players create them." : "Be the first to create one, or check another page.");
    const list = element("div", undefined, "guild-list"); parent.append(list);
    for (const entry of entries) {
      const rankLabel = entry.rank ? `${guildRankById(entry.rank).label} ${entry.rating ?? 1000}` : "";
      const payoutTag = challenge && entry.winSeals
        ? `${entry.upset ? "Upset" : entry.fairMatch ? "Matched" : entry.weakTarget ? "Low payout" : "Win"} · +${entry.winSeals} Seals`
        : "";
      const detail = challenge
        ? [rankLabel, `${entry.members}/${GUILD_MEMBER_LIMIT}`, payoutTag].filter(Boolean).join(" · ")
        : [rankLabel, `${entry.members}/${GUILD_MEMBER_LIMIT} members`, entry.requestOnly ? "Request Only" : "Open"].filter(Boolean).join(" · ");
      const item = row(list, entry.name, detail);
      if (challenge) {
        const title = item.querySelector("strong")!;
        title.classList.add("guild-opponent-heading");
        const amount = entry.totalPower === undefined ? "—" : formatScore(entry.totalPower);
        const power = element("span", amount, "guild-opponent-power");
        power.setAttribute("aria-label", `Guild power: ${amount}`);
        const icon = element("img", undefined, "power-icon");
        icon.src = "assets/wildstat/icons/Icon_Battle_Candy_v2.webp"; icon.alt = "";
        icon.setAttribute("aria-hidden", "true"); power.append(icon);
        title.replaceChildren(element("span", entry.name), power);
      }
      const preview = element('button', undefined, 'guild-member-profile'); preview.type = 'button';
      preview.setAttribute('aria-label', `View ${entry.name} guild`);
      preview.append(mark(entry.name, "guild-avatar", entry.emblem, entry.rank), item.firstElementChild!);
      preview.addEventListener('click', () => void otherGuild.open(entry.id)); item.prepend(preview);
      if (!challenge) item.append(button(entry.members >= GUILD_MEMBER_LIMIT ? "Full" : g.pendingRequest?.guildId === entry.id ? "Requested" : entry.requestOnly ? "Request to Join" : "Join",
        () => act(entry.requestOnly ? { kind: "admission", action: "request", guildId: entry.id } : { kind: "join", guildId: entry.id }), "secondary",
        !canJoin() || entry.members >= GUILD_MEMBER_LIMIT || Boolean(entry.requestOnly && g.pendingRequest), `join-${entry.id}`));
      else if (canStartBattles()) {
        const ready = g.guild!.members.length > 0 && g.guild!.members.every(member => guildDate(member.eligibleAt).getTime() <= now());
        const disabled = !ready || !g.guild!.attacksRemaining || !entry.members || entry.challengedToday;
        item.append(button(entry.challengedToday ? "Challenged" : !entry.members ? "Not ready" : "Challenge", () => ask(
          `Challenge ${entry.name}?`, `All ${g.guild!.members.length} of your members will fight their ${entry.members} members with current saved builds. Uses 1 of your guild’s ${g.guild!.attacksRemaining} remaining attacks today.`, "Start battle", { kind: "challenge", opponentGuildId: entry.id }), "secondary", disabled, `challenge-${entry.id}`));
      }
    }
    if (page !== "0" || g.nextPage) {
      const pagination = element("div", undefined, "guild-pagination");
      pagination.append(button("First page", () => { page = "0"; void load(); }, "quiet", page === "0"),
        button("Next page", () => { page = g.nextPage!; void load(); }, "quiet", !g.nextPage)); parent.append(pagination);
    }
  }
  function renderMember(parent: HTMLElement, member: Member, office?: "president" | "vice" | "captain" | "steward") {
    const g = snapshot!, own = g.guild!;
    const self = member.identity === g.identity;
    const officeLabel = office === "president" ? "President" : office === "vice" ? "Vice President" : office === "captain" ? "Captain" : office === "steward" ? "Steward" : "";
    const detail = office ? [officeLabel, self ? "You" : ""].filter(Boolean).join(" · ") : guildMemberPresence(member, now());
    const item = row(parent, member.name, detail);
    if (office) item.classList.add("guild-officer", `guild-officer--${office}`);
    else item.querySelector(".guild-row-copy > span")?.classList.add(member.online ? "guild-presence--online" : "guild-presence--offline");
    const portrait = element("span", undefined, "guild-avatar");
    portrait.setAttribute("aria-hidden", "true");
    applyProfileIcon(portrait, member.profileIcon ?? 0, member.identity);
    const profile = element("button", undefined, "guild-member-profile");
    profile.type = "button";
    profile.setAttribute("aria-label", `View ${member.name}'s profile`);
    profile.dataset.focusKey = `profile-${member.identity}`;
    renderGuildMemberName(item.querySelector<HTMLElement>("strong")!, member);
    profile.append(portrait, item.firstElementChild!);
    if (!office) {
      const chevron = element("span", "", "guild-profile-chevron");
      chevron.setAttribute("aria-hidden", "true"); profile.append(chevron);
    }
    profile.addEventListener("click", () => options.onOpenPlayer?.(member.identity, member.name));
    item.append(profile);
    if (isLeader() && !self) {
      const control = button("···", () => { managedMember = managedMember === member.identity ? null : member.identity; render(); }, "icon", false, `manage-${member.identity}`);
      control.setAttribute("aria-label", `Manage ${member.name}`); control.setAttribute("aria-expanded", String(managedMember === member.identity)); item.append(control);
      if (managedMember === member.identity) {
        const menu = element("div", undefined, "guild-member-actions");
        const isVp = member.identity === own.vicePresident;
        const isCaptain = member.identity === own.captain;
        const isSteward = member.identity === own.steward;
        menu.append(
          button(isVp ? "Remove Vice President" : "Make Vice President", () => ask(
            isVp ? `Remove ${member.name} as Vice President?` : `Make ${member.name} Vice President?`,
            isVp ? "They will remain a member." : "Can start battles, manage requests, and upgrade the Guild Hall. Replaces your current Vice President.",
            isVp ? "Remove role" : "Appoint", { kind: "vicePresident", identity: member.identity, enabled: !isVp }), "quiet"),
          button(isCaptain ? "Remove Captain" : "Make Captain", () => ask(
            isCaptain ? `Remove ${member.name} as Captain?` : `Make ${member.name} Captain?`,
            isCaptain ? "They will remain a member." : "Can start guild battles and pick the Weekly Bonus. Replaces your current Captain.",
            isCaptain ? "Remove role" : "Appoint", { kind: "officer", identity: member.identity, role: "captain", enabled: !isCaptain }), "quiet"),
          button(isSteward ? "Remove Steward" : "Make Steward", () => ask(
            isSteward ? `Remove ${member.name} as Steward?` : `Make ${member.name} Steward?`,
            isSteward ? "They will remain a member." : "Can manage join requests and upgrade the Guild Hall. Replaces your current Steward.",
            isSteward ? "Remove role" : "Appoint", { kind: "officer", identity: member.identity, role: "steward", enabled: !isSteward }), "quiet"),
          button("Make President", () => ask(`Make ${member.name} President?`, "You will become a member.", "Make President", { kind: "transfer", identity: member.identity }), "quiet"),
          button("Remove member", () => ask(`Remove ${member.name}?`, "They will be removed from your guild.", "Remove member", { kind: "kick", identity: member.identity }), "danger"));
        parent.append(menu);
      }
    }
  }
  function renderMembers(body: HTMLElement) {
    const own = snapshot!.guild!;
    const leadership = element("section", undefined, "guild-leadership");
    leadership.setAttribute("aria-label", "Guild leadership");
    const offices = element("div", undefined, "guild-offices");
    const president = own.members.find(member => member.identity === own.leader);
    const vice = own.members.find(member => member.identity === own.vicePresident);
    const captain = own.members.find(member => member.identity === own.captain);
    const steward = own.members.find(member => member.identity === own.steward);
    if (president) renderMember(offices, president, "president");
    for (const [role, title, holder] of [
      ["vice", "Vice President", vice],
      ["captain", "Captain", captain],
      ["steward", "Steward", steward],
    ] as const) {
      if (holder) renderMember(offices, holder, role);
      else {
        const vacancy = element("div", undefined, "guild-office-vacancy");
        const vacancyCopy = element("div", undefined, "guild-row-copy");
        vacancyCopy.append(element("strong", title), element("span", "Vacant"));
        vacancy.append(element("span", "+", "guild-office-placeholder"), vacancyCopy);
        offices.append(vacancy);
      }
    }
    leadership.append(offices); body.append(leadership);
    const officeHolders = new Set([president, vice, captain, steward].filter(Boolean));
    const members = own.members.filter(member => !officeHolders.has(member)).sort((a, b) => a.name.localeCompare(b.name));
    heading(body, "Members", `${own.members.length}/${GUILD_MEMBER_LIMIT}`);
    const roster = element("div", undefined, "guild-list guild-roster"); body.append(roster);
    members.forEach(member => renderMember(roster, member));
  }
  function renderGuild(body: HTMLElement) {
    const g = snapshot!;
    if (!g.guild) {
      const intro = element("div", undefined, "guild-intro");
      intro.append(element("h3", "Find your Guild"));
      body.append(intro);
      renderCreate(body);
      if (g.pendingRequest) {
        const pending = row(body, g.pendingRequest.name, "Join request pending");
        pending.append(button("Cancel request", () => act({ kind: "admission", action: "cancel" }), "quiet"));
      }
      heading(body, "Guilds"); renderDirectory(body);
      return;
    }
    const own = g.guild;
    const identity = element("div", undefined, "guild-identity guild-preview-identity");
    const copy = element("div");
    copy.append(element("h3", own.name));
    if (own.rank) {
      const rankMeta = element("div", undefined, "guild-rank-line");
      rankMeta.append(
        element("span", guildRankById(own.rank).label, `guild-rank-tag guild-rank-tag--${own.rank}`),
        element("span", `${own.rating ?? 1000} · ${guildSizeGroupLabel(own.sizeGroup ?? "small")}`),
      );
      if (own.rallyActive) rankMeta.append(element("span", "Rally +10%", "guild-rally-tag"));
      copy.append(rankMeta);
    }
    const metaExtras: string[] = [];
    if (own.trophies && own.trophies.totalBattles > 0) {
      metaExtras.push(`Best: ${own.trophies.bestRankLabel} · ${own.trophies.totalWins}W–${own.trophies.totalBattles - own.trophies.totalWins}L`);
    }
    if (own.weeklyBonus?.activeLabel) {
      metaExtras.push(`Bonus: ${own.weeklyBonus.activeLabel}`);
    }
    if (metaExtras.length) copy.append(element("p", metaExtras.join(" · "), "guild-trophy-line"));
    const badge = element("div", undefined, "guild-badge-edit");
    badge.append(mark(own.name, "guild-mark", own.emblem, own.rank));
    if (canEditBadge()) {
      const pencil = button("✎", () => { choosingEmblem = !choosingEmblem; render(); }, "icon", false, "edit-badge");
      pencil.classList.add("guild-badge-pencil"); pencil.setAttribute("aria-label", "Change guild badge");
      pencil.setAttribute("aria-expanded", String(choosingEmblem)); badge.append(pencil);
    }
    identity.append(badge, copy); body.append(identity);
    if (choosingEmblem && canEditBadge()) {
      const picker = element("div", undefined, "guild-badge-picker");
      picker.setAttribute("aria-label", "Choose guild badge");
      const activeEmblem = guildEmblemFor(own.name, own.emblem);
      GUILD_EMBLEMS.forEach((name, emblem) => {
        const choice = button("", () => { choosingEmblem = false; act({ kind: "emblem", emblem }); }, "icon", false, `badge-${emblem}`);
        choice.setAttribute("aria-label", `${name} badge`); choice.setAttribute("aria-pressed", String(activeEmblem === emblem));
        choice.append(mark(name, "guild-avatar", emblem)); picker.append(choice);
      }); body.append(picker);
    }
    const power = element("div", undefined, "guild-total-power");
    const amount = own.totalPower === undefined ? "—" : formatScore(own.totalPower);
    power.setAttribute("aria-label", `Guild power: ${amount}`);
    const icon = element("img", undefined, "power-icon");
    icon.src = "assets/wildstat/icons/Icon_Battle_Candy_v2.webp";
    icon.alt = ""; icon.setAttribute("aria-hidden", "true");
    power.append(element("span", "Power:"), element("span", amount, "power-value"), icon);
    body.append(power);
    if (g.weeklyReward?.ready) {
      const weekly = g.weeklyReward;
      const claimBar = element("div", undefined, "guild-row guild-weekly-row is-ready");
      const claimCopy = element("div", undefined, "guild-row-copy");
      claimCopy.append(
        element("strong", `${weekly.rankLabel} Weekly Reward · +${weekly.seals} Seals`),
        element("span", "Last week's battle payout is ready."),
      );
      claimBar.append(claimCopy, button("Claim", () => act({ kind: "claimWeekly" }), "primary", false, "claim-weekly-home"));
      body.append(claimBar);
    }
    if (options.openHall) {
      const hall = button("Guild Hall", () => { close(); options.openHall?.(); }, "primary", false, "guild-hall");
      hall.classList.add("guild-hall-button"); body.append(hall);
    }
    renderMembers(body);
    const settings = element("details", undefined, "guild-disclosure"); settings.append(element("summary", "Guild options"));
    if (canManageAdmissions()) {
      const modes = element("div", undefined, "guild-admission-options"); modes.setAttribute("aria-label", "Guild admission");
      for (const [label, action] of [["Open", "open"], ["Request Only", "requestOnly"]] as const) {
        const choice = button(label, () => act({ kind: "admission", action }), "secondary");
        choice.setAttribute("aria-pressed", String(Boolean(own.requestOnly) === (action === "requestOnly"))); modes.append(choice);
      }
      settings.append(element("p", "Who can join"), modes);
    }
    settings.append(button("Leave guild", () => ask("Leave this guild?", isLeader() ? own.members.length > 1 ? own.vicePresident ? "The Vice President becomes President." : "The longest-serving member becomes President." : "Leaving will disband the guild." : "You can join another guild immediately.", "Leave guild", { kind: "leave" }), "danger")); body.append(settings);
  }
  function renderRankings(body: HTMLElement) {
    const g = snapshot!;
    heading(body, "Top guilds", `This week · Resets ${guildDate(g.nextWeekAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}`);
    if (!g.standings.length) { empty(body, "A new week. An open field.", "Complete a guild battle to earn your place here."); return; }
    const list = element("ol", undefined, "guild-ranking");
    g.standings.forEach((entry, index) => {
      const own = entry.id === g.guild?.id;
      const item = element("li", undefined, own ? "guild-ranking-own" : "");
      item.append(element("span", String(index + 1).padStart(2, "0"), `guild-rank${index < 3 ? " guild-rank--top" : ""}`), mark(entry.name, "guild-avatar", entry.emblem, entry.rank));
      const copy = element("div", undefined, "guild-row-copy");
      const rankSummary = entry.rank ? `${guildRankById(entry.rank).label} ${entry.rating ?? 1000} · ` : "";
      copy.append(element("strong", entry.name), element("span", `${rankSummary}${entry.wins} wins · ${entry.members} members${own ? " · Your guild" : ""}`));
      const score = element("div", undefined, "guild-score"); score.append(element("strong", formatGuildCount(entry.score)), element("span", "pts"));
      const preview = element('button', undefined, 'guild-member-profile'); preview.type = 'button';
      preview.setAttribute('aria-label', `View ${entry.name} guild`);
      preview.append(item.lastElementChild!, copy);
      preview.addEventListener('click', () => { if (own) { switchSection('guild'); } else void otherGuild.open(entry.id); });
      item.append(preview, score); list.append(item);
    }); body.append(list);
  }
  function tick() {
    if (!root.hidden && session !== options.sessionKey()) close();
  }
  function render() {
    const wasReplay = Boolean(replay);
    try { replay?.dispose(); } finally { replay = undefined; }
    try { crossingView?.dispose(); } finally { crossingView = undefined; }
    dialog.classList.toggle("guild-window--replay", Boolean(activeReplay));
    root.classList.toggle("guild-overlay--replay", Boolean(activeReplay));
    const active = doc.activeElement as HTMLElement | null;
    const focusKey = active?.dataset?.focusKey;
    const wasInside = dialog.contains(active);
    const scroll = dialog.querySelector(".guild-content")?.scrollTop ?? 0;
    dialog.replaceChildren();
    if (crossingOpen) {
      crossingView = createGuildCrossingView(dialog, {
        doc,
        api: options.api,
        applyPortrait: applyProfileIcon,
        now,
        onBack: (didChange) => {
          crossingOpen = false;
          if (didChange) void load();
          else render();
        },
      });
      return;
    }
    if (isWholeGuildBattle(activeReplay?.result)) {
      const battle = activeReplay!;
      replay = createGuildBattleReplay(dialog, battle.result as import("../../shared/guild-combat").GuildBattleResult, [battle.attacker, battle.defender], options.replayAssets, backFromReplay, options.lowPerformanceMode, snapshot?.identity);
      dialog.querySelector("h3")!.id = "guildTitle";
      return;
    }
    const header = element("header", undefined, "guild-header");
    const h2 = element("h2", undefined, "window-banner"); h2.id = "guildTitle";
    h2.append(element("span", "Guilds")); dialog.append(h2);
    const refresh = button("↻", () => void load(), "icon", false, "refresh");
    refresh.setAttribute("aria-label", "Refresh"); refresh.title = "Refresh";
    header.append(refresh);
    const nav = element("nav", undefined, "guild-tabs"); nav.setAttribute("aria-label", "Guild sections");
    for (const [key, label] of [["guild", snapshot?.guild ? "My Guild" : "Find Guild"], ["battles", "Battles"], ["shop", "Shop"], ["rankings", "Rankings"], ["quests", "Quests"]] as const) {
      const tab = button(label, () => switchSection(key), "tab", false, `tab-${key}`); tab.setAttribute("aria-current", key === section ? "page" : "false"); nav.append(tab);
    }
    dialog.append(nav);
    const body = element("div", undefined, "guild-content"); body.setAttribute("aria-busy", String(busy));
    if (error || notice) { const status = element("p", error || notice, error ? "guild-status guild-status--error" : "guild-status"); status.setAttribute("role", error ? "alert" : "status"); body.append(status); }
    if (confirmation) {
      const prompt = empty(body, confirmation.title, confirmation.detail); prompt.className = "guild-confirm";
      const selected = confirmation;
      const controls = element("div", undefined, "guild-actions");
      controls.append(button("Cancel", () => { confirmation = null; render(); }, "secondary"), button(selected.label, () => act(selected.action), "primary")); prompt.append(controls);
    } else if (!snapshot) {
      const loading = element("div", undefined, "guild-loading"); loading.setAttribute("role", "status");
      loading.append(element("span", busy ? "Loading guilds…" : "Your guilds will appear here.")); body.append(loading);
    } else if (section === "guild") renderGuild(body);
    else if (section === "battles") renderGuildBattles(body, {
      tools, snapshot, state: battles, busy, now, act, render,
      canStartBattles: canStartBattles(),
      showReplay: report => { activeReplay = report; replayFromChat = false; render(); },
      findGuild: () => switchSection("guild"),
      renderOpponents: parent => renderDirectory(parent, true),
    });
    else if (section === "shop") renderGuildShop(body, {
      doc,
      snapshot,
      busy,
      onClaimWeekly: () => act({ kind: "claimWeekly" }),
      onBuyItem: itemId => act({ kind: "buyShop", itemId }),
      onFindGuild: () => switchSection("guild"),
    });
    else if (section === "quests") renderGuildQuests(body, {
      tools, snapshot, busy, now, ask, standing: options.questStanding?.(),
      enterCrossing: id => {
        if (options.enterCrossing) { close(); options.enterCrossing(id); }
        else { crossingOpen = true; render(); }
      },
    });
    else renderRankings(body);
    body.append(header);
    dialog.append(body);
    body.scrollTop = scroll;
    const footer = element("footer", undefined, "window-back-footer");
    const back = button("Back", backFromWindow); back.className = "window-back-button"; back.disabled = false;
    footer.append(back); dialog.append(footer);
    if (wasInside && !root.hidden) {
      const restored = [...dialog.querySelectorAll<HTMLElement>("[data-focus-key]")].find(node => node.dataset.focusKey === focusKey && !(node as HTMLButtonElement).disabled);
      (restored ?? dialog).focus();
    }
    if (wasReplay && !activeReplay && !root.hidden) {
      // Nudge the compositor to repaint immediately after detaching a fullscreen WebGPU replay canvas.
      const view = doc.defaultView;
      if (view?.requestAnimationFrame) {
        root.style.opacity = "0.999";
        view.requestAnimationFrame(() => { root.style.opacity = ""; });
      }
    }
  }
  function close() {
    otherGuild.close();
    if (root.hidden) return;
    replay?.dispose(); replay = undefined; activeReplay = null;
    crossingView?.dispose(); crossingView = undefined; crossingOpen = false;
    serial++; root.hidden = true; busy = false; options.api()?.cancel(); clearInterval(timer); timer = undefined;
    confirmation = null; doc.getElementById("guildBtn")?.setAttribute("aria-expanded", "false");
    syncGuildOverlayOpen(doc);
    options.onClose(); previousFocus?.focus();
  }
  function open(next: Section = "guild") {
    if (!root.hidden) close();
    previousFocus = doc.activeElement as HTMLElement | null; options.beforeOpen();
    section = next; battles.view = null; crossingOpen = false; session = options.sessionKey(); page = "0"; busy = false; snapshot = null;
    error = ""; notice = ""; creating = false; choosingEmblem = false; draftName = ""; managedMember = null;
    root.hidden = false; doc.getElementById("guildBtn")?.setAttribute("aria-expanded", "true");
    syncGuildOverlayOpen(doc);
    render(); dialog.focus(); void load();
    // Session safety only: snapshots are fetched on opening, refresh or action.
    timer = setInterval(() => { if (session !== options.sessionKey()) close(); }, 1000);
  }
  function onKey(event: KeyboardEvent) {
    if (root.hidden || doc.querySelector("#playerProfile:not([hidden])")) return;
    event.stopImmediatePropagation();
    if (event.key === "Escape") { event.preventDefault(); if (crossingOpen) crossingView?.back(); else if (activeReplay) backFromReplay(); else backFromWindow(); return; }
    if (event.key !== "Tab") return;
    const focusable = [...dialog.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), summary")]
      .filter(node => !node.closest("details:not([open])") || node.tagName === "SUMMARY");
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (!first) { event.preventDefault(); dialog.focus(); }
    else if (event.shiftKey && (doc.activeElement === first || doc.activeElement === dialog)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (doc.activeElement === last || doc.activeElement === dialog)) { event.preventDefault(); first.focus(); }
  }
  function backFromReplay() {
    activeReplay = null;
    if (replayFromChat) close(); else render();
  }
  const openChatReplay = async (event: Event) => {
    const reportKey = (event as CustomEvent<{ reportKey?: unknown }>).detail?.reportKey;
    if (typeof reportKey !== "string" || !/^\d+:\d+$/.test(reportKey)) return;
    if (!root.hidden) close();
    previousFocus = doc.activeElement as HTMLElement | null; options.beforeOpen();
    session = options.sessionKey(); root.hidden = false; snapshot = null; activeReplay = null;
    syncGuildOverlayOpen(doc);
    replayFromChat = true; error = ""; notice = ""; busy = true; render();
    const id = ++serial;
    timer = setInterval(() => { if (session !== options.sessionKey()) close(); }, 1000);
    try {
      const report = await options.api()?.loadReplay(reportKey);
      if (!current(id)) return;
      if (!report || !isWholeGuildBattle(report.result)) throw new Error("This replay is no longer available.");
      activeReplay = report;
    } catch (cause) { if (current(id)) error = cause instanceof Error ? cause.message : "Replay unavailable."; }
    finally { if (current(id)) { busy = false; render(); dialog.focus(); } }
  };
  doc.defaultView?.addEventListener("wildwood:open-guild-replay", openChatReplay);
  const guildClick = () => root.hidden ? open() : close();
  doc.addEventListener("keydown", onKey, true);
  root.addEventListener("click", event => { if (event.target === root) close(); });
  doc.getElementById("guildBtn")?.addEventListener("click", guildClick);
  return { open, close, tick, isOpen: () => !root.hidden, openGuildPreview: (id: string) => void otherGuild.open(id), dispose() {
    otherGuild.dispose();
    doc.defaultView?.removeEventListener("wildwood:open-guild-replay", openChatReplay);
    close(); root.remove(); doc.removeEventListener("keydown", onKey, true);
    doc.getElementById("guildBtn")?.removeEventListener("click", guildClick);
  } };
}
