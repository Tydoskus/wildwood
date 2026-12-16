import { renderGuildFormationSandbox, type FormationSandboxState } from "./guild-formation-sandbox";
import { renderGuildWarSetup, type GuildWarDraft } from "./guild-war-setup";
import { isWholeGuildBattle } from "../../shared/guild-combat";
import { DEFAULT_GUILD_FORMATION_SHAPE } from "../../shared/guild-formations";
import type { GuildSnapshot, GuildReport } from "../../shared/guilds";
import type { GuildAction } from "../coop/services/guild-service";
import { guildDate, type GuildPanelElements } from "./guild-panel-elements";

export type GuildBattleState = {
  view: "opponents" | "war" | "formation" | "history" | null;
  draft: GuildWarDraft | null;
  sandbox: FormationSandboxState | null;
};

type BattleOptions = {
  tools: GuildPanelElements;
  snapshot: GuildSnapshot;
  state: GuildBattleState;
  busy: boolean;
  canStartBattles: boolean;
  now: () => number;
  act: (action: GuildAction) => void;
  render: () => void;
  showReplay: (report: GuildReport) => void;
  findGuild: () => void;
  renderOpponents: (body: HTMLElement) => void;
};

function renderReports(body: HTMLElement, options: BattleOptions) {
  const { snapshot: g, busy, act, showReplay } = options;
  const { element, button, heading, empty, row } = options.tools;
  heading(body, "Recent battles");
  if (!g.battles.length) { empty(body, "Your first battle awaits", "Battle reports will appear here after a guild challenge."); return; }
  for (const battle of g.battles) {
    const attacking = battle.attackerId === g.guild?.id;
    const result = battle.result.outcome === "DRAW" ? "Draw" : (battle.result.outcome === "VICTORY") === attacking ? "Victory" : "Defeat";
    const report = element("div", undefined, "guild-report");
    const summary = element("div", undefined, "guild-report-summary");
    const info = element("span", undefined, "guild-row-copy");
    const rewardLine = battle.rewards ? (() => {
      const seals = attacking ? battle.rewards.attackerSeals : battle.rewards.defenderSeals;
      const delta = attacking ? battle.rewards.attackerRatingDelta : battle.rewards.defenderRatingDelta;
      const hall = attacking ? battle.rewards.attackerHallFund : battle.rewards.defenderHallFund;
      const sign = delta >= 0 ? "+" : "";
      return ` · +${seals} Seals · ${sign}${delta} Rating · +${hall} Hall${battle.rewards.upset && attacking ? " · Upset" : ""}`;
    })() : "";
    info.append(element("strong", `vs ${attacking ? battle.defender : battle.attacker}`), element("span", `${attacking ? "Attack" : "Defense"} · ${guildDate(battle.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}${rewardLine}`));
    summary.append(element("span", result, `guild-result guild-result--${result.toLowerCase()}`), info); report.append(summary);
    if (isWholeGuildBattle(battle.result)) {
      summary.append(button("Replay", () => showReplay(battle), "secondary", false, `replay-${battle.id}`));
      // Results stay private until someone posts them; each battle posts once.
      if (battle.shared) summary.append(element("span", "Shared", "guild-report-shared"));
      else {
        const share = button("Share", () => { act({ kind: "shareBattle", battleId: battle.id }); }, "secondary", busy, `share-${battle.id}`);
        share.setAttribute("aria-label", `Share the battle against ${attacking ? battle.defender : battle.attacker} to the Guilds chat`);
        summary.append(share);
      }
    } else if ("rounds" in battle.result) {
      const legacy = element("details", undefined, "guild-disclosure"); legacy.append(element("summary", "Previous battle report"));
      battle.result.rounds.forEach(round => row(legacy, `${round.attacker} vs ${round.defender}`, `${(round.durationMicros / 1_000_000).toFixed(1)}s`));
      report.append(legacy);
    }
    body.append(report);
  }
}
export function renderGuildBattles(body: HTMLElement, options: BattleOptions) {
  const { snapshot, state, busy, act, render, showReplay, canStartBattles, now } = options;
  const { button, empty, element, heading, applyPortrait, doc } = options.tools;
  const own = snapshot.guild;
  if (!own) {
    const message = empty(body, "Guild battles", "Join a guild to battle.");
    message.append(button("Find a guild", options.findGuild, "primary")); return;
  }
  const view = state.view ?? (canStartBattles ? "opponents" : "history");
  const tabs = element("div", undefined, "guild-battle-tabs");
  tabs.setAttribute("role", "group"); tabs.setAttribute("aria-label", "Guild battles");
  for (const [key, label] of [["war", "Setup"], ["formation", "Formation"], ["opponents", "Opponents"], ["history", "History"]] as const) {
    const tab = button(label, () => { state.view = key; render(); }, "quiet", false, `battle-${key}`);
    tab.setAttribute("aria-pressed", String(view === key)); tabs.append(tab);
  }
  body.append(tabs);
  if (view === "war") {
    renderGuildWarSetup(body, {
      doc,
      snapshot,
      busy,
      draft: state.draft,
      applyPortrait,
      onDraftChange: next => { state.draft = next; render(); },
      onSave: draft => act({ kind: "warSetup", ...draft }),
      onDonateSupply: oreId => act({ kind: "donateSupply", oreId }),
      onSelectWeeklyBonus: bonusId => act({ kind: "weeklyBonus", bonusId }),
    });
  } else if (view === "formation") {
    const savedShape = own.formation ?? DEFAULT_GUILD_FORMATION_SHAPE;
    const initialSandbox: FormationSandboxState = state.sandbox ?? {
      myShape: savedShape,
      enemyShape: "line",
      mode: own.members.length >= 4 ? "guild" : "demo",
    };
    state.sandbox = initialSandbox;
    renderGuildFormationSandbox(body, {
      doc,
      snapshot,
      busy,
      canSave: canStartBattles,
      state: initialSandbox,
      applyPortrait,
      onStateChange: next => { state.sandbox = next; },
      onSaveFormation: shape => act({ kind: "formation", shape }),
      onTestBattle: report => showReplay(report),
    });
  } else {
    if (own.skirmish) {
      const sk = own.skirmish;
      const target = snapshot.directory.find(entry => entry.id !== own.id && entry.members > 0);
      const skRow = element("div", undefined, "guild-row guild-skirmish-row");
      const skCopy = element("div", undefined, "guild-row-copy");
      if (sk.usedToday && sk.lastSkirmish) {
        const outcomeWord = sk.lastSkirmish.outcome === "VICTORY" ? "Victory" : sk.lastSkirmish.outcome === "DRAW" ? "Draw" : "Defeat";
        skCopy.append(
          element("strong", `Daily Skirmish (3v3) · ${outcomeWord}`),
          element("span", `vs ${sk.lastSkirmish.opponentName} · +${sk.lastSkirmish.seals} Seals · Guild pts ${sk.guildScoreToday}/${sk.guildScoreCap} today`),
        );
        skRow.append(skCopy, button("Replay", () => {
          try {
            const parsed = JSON.parse(sk.lastSkirmish!.reportJson) as GuildReport;
            if (isWholeGuildBattle(parsed.result)) showReplay(parsed);
          } catch { /* ignore */ }
        }, "secondary", false, "replay-skirmish"));
      } else {
        skCopy.append(
          element("strong", "Daily Skirmish (3v3)"),
          element("span", `+12 Seals win · +5 loss · No Rating change · Guild pts ${sk.guildScoreToday}/${sk.guildScoreCap} today`),
        );
        skRow.append(skCopy, button("Skirmish", () => {
          if (target) act({ kind: "skirmish", opponentGuildId: target.id });
        }, "primary", !target, "daily-skirmish"));
      }
      body.append(skRow);
    }
    if (view === "history") renderReports(body, options);
    else {
      heading(body, "Choose an opponent", `${own.attacksRemaining} attacks left · Matched by Rank & Size · Resets 00:00 UTC`);
      if (own.rallyActive) body.append(element("p", "Rally active: +10% HP & DMG in your next battle.", "guild-callout"));
      if (!canStartBattles) body.append(element("p", "Only the President, Vice President, or Captain can start guild battles.", "guild-callout"));
      else if (!own.attacksRemaining) body.append(element("p", "All attacks used. More at 00:00 UTC.", "guild-callout"));
      else {
        const readyAt = Math.max(...own.members.map(member => guildDate(member.eligibleAt).getTime()));
        if (readyAt > now()) body.append(element("p", `Ready ${new Date(readyAt).toLocaleString()}.`, "guild-callout"));
      }
      options.renderOpponents(body);
    }
  }
  const rules = element("details", undefined, "guild-disclosure"); rules.append(element("summary", "How battles work"),
    element("p", "Every member joins one battle using their chosen Build, Weapon Skills, Active Cards, Arrows, Reflect, and move speed. Weapon matchups: Bows > Staffs > Swords > Bows (±15% DMG); Daggers are neutral. Eliminate the other guild to win; at 60 seconds, remaining team health percentage breaks the tie."),
    element("p", "Your strongest stats this week stay saved if you Prestige. Your guild gets 3 attacks a day, once per opponent: 3 points for a win, 1 for a draw.")); body.append(rules);
}
