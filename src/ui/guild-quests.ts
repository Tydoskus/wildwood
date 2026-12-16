import { formatPercentMultiplier } from "./number-format";
import { GUILD_MEMBER_LIMIT, type GuildSnapshot } from "../../shared/guilds";
import type { GuildAction } from "../coop/services/guild-service";
import type { GuildQuestStanding } from "./quest-board-controller";
import { GUILD_QUEST_BONUS_PER_POINT, GUILD_QUEST_COLLECT_LIMIT, SOLO_QUEST_BONUS_PER_QUEST, WEEKLY_QUEST_COUNT, questDay } from "../../shared/weekly-quests";
import { formatGuildCount, type GuildPanelElements } from "./guild-panel-elements";

type QuestOptions = {
  tools: GuildPanelElements;
  snapshot: GuildSnapshot;
  busy: boolean;
  standing?: GuildQuestStanding;
  enterCrossing: (id: string) => void;
  now: () => number;
  ask: (title: string, detail: string, label: string, action: GuildAction) => void;
};

function hint(tools: GuildPanelElements, parent: HTMLElement, text: string) {
  parent.append(tools.element("p", text, "guild-quest-hint"));
}

/** Weekly quest points: what this guild has this week, what it pays, and how every guild stands. */
export function renderGuildQuests(body: HTMLElement, options: QuestOptions) {
  const { tools, snapshot, busy, standing } = options;
  const { element, button, heading, empty } = tools;
  const own = snapshot?.guild;
  if (own) {
    const c = own.crossing;
    const card = element("section", undefined, "guild-crossing-card");
    const top = element("div", undefined, "guild-crossing-card-top");
    const copy = element("div", undefined, "guild-row-copy");
    const stepLabel = c ? (c.completed ? `Cleared · +${c.pointsAwarded} pts` : `Step ${Math.min(c.revealed, c.steps)} / ${c.steps} · +${c.pointsAwarded} / ${c.maxPoints} pts`) : "Weekly 50/50 Glass Bridge · +50 Bonus pts";
    const subLabel = c
      ? (c.completed ? `${c.winnerName ?? "Your guild"} crossed the Victory Portal! Active now.`
        : `${c.remainingToday} of ${c.dailyLimit} ${c.dailyLimit === 1 ? "try" : "tries"} left today · +2 pts/step, +20 clear${c.fallsCount ? ` · 💀 ${c.fallsCount} fallen` : ""}`)
      : "Team up with your guild across 16 glass pairs — points & bonus apply right away.";
    copy.append(element("strong", "Glass Crossing"), element("span", stepLabel, "guild-crossing-card-step"), element("small", subLabel, "guild-crossing-card-sub"));
    const enter = button(c?.completed ? "View Bridge" : "Enter Crossing", () => options.enterCrossing(own.id), c?.completed ? "secondary" : "primary", busy, "open-crossing");
    top.append(copy, enter);
    card.append(top);
    if (c) {
      const track = element("div", undefined, "guild-crossing-track");
      const fill = element("span", undefined, "guild-crossing-fill");
      fill.style.width = `${Math.round((c.completed ? 1 : c.revealed / Math.max(1, c.steps)) * 100)}%`;
      track.append(fill);
      card.append(track);
    }
    body.append(card);
  }
  if (standing?.solo) heading(body, "Your quest bonus", `Each weekly quest you finish on your own is +${Math.round(SOLO_QUEST_BONUS_PER_QUEST * 100)}% stat gains next week.`);
  else heading(body, "Quest points", `Each weekly quest a member finishes is a point. Next week, the whole guild gets +${GUILD_QUEST_BONUS_PER_POINT * 100}% stat gains per point.`);
  if (standing?.guild) {
    const week = element("div", undefined, "guild-quest-week");
    week.append(element("strong", `${formatGuildCount(standing.guild.points)} point${standing.guild.points === 1 ? "" : "s"} this week`),
      element("span", `Guild bonus now: ${standing.guild.bonusNow} stat gains`), element("span", `Next week: ${standing.guild.bonusNext}`));
    body.append(week);
  } else if (standing?.solo) {
    // Guildless: their own week, what it pays, and what a guild would add.
    const week = element("div", undefined, "guild-quest-week");
    week.append(element("strong", `${standing.solo.quests}/${WEEKLY_QUEST_COUNT} quests on your own this week`),
      element("span", `Your bonus now: ${standing.solo.bonusNow} stat gains`), element("span", `Next week: ${standing.solo.bonusNext} (up to ${standing.solo.bonusMax})`));
    body.append(week);
    hint(tools, body, `In a guild, every member's quests add up: +${GUILD_QUEST_BONUS_PER_POINT * 100}% per point, up to ${formatPercentMultiplier(Math.round(GUILD_MEMBER_LIMIT * WEEKLY_QUEST_COUNT * GUILD_QUEST_BONUS_PER_POINT * 100))} a week. You get a guild's bonus from the first Monday you're in it.`);
  } else empty(body, "No guild yet", "Join or found a guild, and every weekly quest you finish becomes a point for it.");
  renderQuestMembers(body, options);
  heading(body, "Guild ranking", "Every guild's quest points this week.");
  if (!standing?.ranking.length) { empty(body, "No points yet this week", "Finish weekly quests on the Quest Board in the Town Inn to put a guild here."); return; }
  const list = element("ol", undefined, "guild-ranking");
  for (const entry of standing.ranking) {
    const item = element("li", undefined, entry.mine ? "guild-ranking-own" : "");
    const copy = element("div", undefined, "guild-row-copy");
    copy.append(element("strong", entry.name), element("span", entry.mine ? "Your guild" : ""));
    const score = element("div", undefined, "guild-score"); score.append(element("strong", formatGuildCount(entry.points)), element("span", "pts"));
    item.append(element("span", String(entry.place).padStart(2, "0"), `guild-rank${entry.place <= 3 ? " guild-rank--top" : ""}`), copy, score);
    list.append(item);
  }
  body.append(list);
}
/**
 * Who has done their quests: the week's fifteen as a line of segments, green
 * for done and gold for collected by someone else, and this week's points,
 * most first. Any member whose own fifteen are done can take more from the
 * guild's weekly pool here.
 */
function renderQuestMembers(body: HTMLElement, options: QuestOptions) {
  const { tools, snapshot, busy, now, ask } = options;
  const { element, button, heading, applyPortrait } = tools;
  const own = snapshot?.guild;
  if (!own) return;
  const today = questDay(BigInt(Math.floor(now())) * 1000n);
  const joinedToday = (member: { eligibleAt: string }) => questDay(BigInt(member.eligibleAt)) >= today;
  heading(body, "Members this week", "Each member's fifteen quests and the points they have earned the guild.");
  const self = own.members.find(member => member.identity === snapshot.identity);
  // New members have the guild's bonus from the moment they join, and their quests count for it from then on.
  if (self && joinedToday(self)) hint(tools, body, "Welcome! The guild's bonus is yours now, and your quests count for this guild.");
  // The guild's pool: 300 quests a week, gone only as they are finished. Anyone whose own are done draws extra from it.
  const collect = own.questCollect;
  if (collect && collect.poolSize !== undefined) {
    const pool = element("div", undefined, "guild-quest-pool");
    const copy = element("div", undefined, "guild-row-copy");
    copy.append(element("strong", `Guild pool: ${collect.pool ?? 0} of ${collect.poolSize} quests left`),
      element("span", !collect.ready ? `Finish your own ${WEEKLY_QUEST_COUNT} to take up to ${GUILD_QUEST_COLLECT_LIMIT} at a time from it.`
        : !collect.left ? `Finish some of your ${GUILD_QUEST_COLLECT_LIMIT} to take more.`
        : collect.pool ? `You can take ${Math.min(collect.left, collect.pool)} now, three on your board at a time.`
        : "The pool is used up this week."));
    pool.append(copy);
    const count = Math.min(collect.left, collect.pool ?? 0);
    if (collect.ready && count > 0) {
      const take = button("Collect", () => ask(`Collect ${count} quest${count === 1 ? "" : "s"}?`,
        `They come from the guild's pool and go on your Quest Board, three at a time. The points count as yours.`,
        "Collect", { kind: "collectQuests", identity: snapshot.identity }), "secondary", busy, "collect-pool");
      take.classList.add("guild-quest-collect");
      pool.append(take);
    }
    body.append(pool);
  }
  const members = [...own.members].sort((a, b) => (b.questPoints ?? 0) - (a.questPoints ?? 0) || a.name.localeCompare(b.name));
  const list = element("ol", undefined, "guild-quest-members");
  for (const member of members) {
    const item = element("li", undefined, `guild-quest-member${member.identity === snapshot.identity ? " is-self" : ""}`);
    const portrait = element("span", undefined, "guild-avatar");
    portrait.setAttribute("aria-hidden", "true");
    applyPortrait(portrait, member.profileIcon ?? 0, member.identity);
    const copy = element("div", undefined, "guild-row-copy");
    const done = member.questsDone ?? 0, collected = member.questsCollected ?? 0, total = member.questsTotal ?? WEEKLY_QUEST_COUNT;
    // Marks match points: a done quest is green only when it earned this guild a point. Pool quests count
    // first, since collecting needs their own fifteen done; the rest of the points are their own quests.
    const points = member.questPoints ?? 0;
    const countedPool = Math.min(collected, points), counted = Math.min(done, points - countedPool), uncounted = done - counted;
    const line = element("span", undefined, "guild-quest-line");
    line.setAttribute("role", "img");
    line.setAttribute("aria-label", `${done} of ${total} quests done this week${uncounted ? `, ${uncounted} of them not for this guild` : ""}${collected ? `, and ${collected} from the guild's pool` : ""}`);
    for (let index = 0; index < total; index++) {
      line.append(element("span", undefined, `guild-quest-step${index < counted ? " is-done" : index < done ? " is-elsewhere" : ""}`));
    }
    for (let index = 0; index < countedPool; index++) line.append(element("span", undefined, "guild-quest-step is-taken"));
    copy.append(element("strong", member.name), line);
    if (uncounted) {
      copy.append(element("span", `${uncounted} not counted for this guild`, "guild-quest-note"));
    }
    const score = element("div", undefined, "guild-score");
    score.append(element("strong", formatGuildCount(member.questPoints ?? 0)), element("span", "pts"));
    item.append(portrait, copy, score);
    list.append(item);
  }
  // Glass Crossing bonus points appear on their own row so the member breakdown adds up cleanly.
  const crossingPts = own.crossing?.pointsAwarded ?? 0;
  if (crossingPts > 0) {
    const item = element("li", undefined, "guild-quest-member guild-quest-crossing");
    const copy = element("div", undefined, "guild-row-copy");
    copy.append(element("strong", "Glass Crossing"), element("span", own.crossing?.completed ? "Weekly bridge cleared · bonus points credited above the 300-quest pool for next week." : "Weekly bridge progress (+2/step, +20 clear) · credited right away for next week's bonus."));
    const score = element("div", undefined, "guild-score");
    score.append(element("strong", formatGuildCount(crossingPts)), element("span", "pts"));
    item.append(copy, score);
    list.append(item);
  }
  // Points the guild earned that no current member's row shows: members who have left, and quests
  // from before members' counts began. Shown so the column adds up to the guild's total.
  const shown = members.reduce((sum, member) => sum + (member.questPoints ?? 0), 0) + crossingPts;
  const earlier = (options.standing?.guild?.points ?? 0) - shown;
  if (earlier > 0) {
    const item = element("li", undefined, "guild-quest-member guild-quest-earlier");
    const copy = element("div", undefined, "guild-row-copy");
    copy.append(element("strong", "Earlier & former members"), element("span", "Points from members who have left, or from before members' counts began."));
    const score = element("div", undefined, "guild-score");
    score.append(element("strong", formatGuildCount(earlier)), element("span", "pts"));
    item.append(copy, score);
    list.append(item);
  }
  body.append(list);
}
