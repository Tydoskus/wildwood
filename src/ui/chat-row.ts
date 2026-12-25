import type { ChatAnnouncementKind } from "../../shared/chat-announcement";
import { MODERATED_CHAT_MESSAGE } from "../../shared/chat-message";
import { PLAYER_GENDER_UNSET, normalizePlayerGender, type PlayerGender } from "../../shared/player-gender";
import { normalizeProfileIcon } from "../../shared/profile-icons";
import type { ChatReaction } from "../../shared/chat-reactions";
import { markChatAnnouncement } from "./chat-announcement-line";
import type { ChatChannel } from "./chat-channels";
import { canReactToMessage, type ChatMessageActionTarget } from "./chat-message-actions";
import { duelReplayIsInteractive, formatChatReplyPreview, formatChatStamp, shouldShowGlobalChatMessage } from "./chat-presentation";
import { appendChatReactions } from "./chat-reactions";
import { chatTimestampsEnabled } from "./chat-timestamp-setting";
import { appendPlayerIdentity } from "./player-identity";

export const CHAT_GROUP_WINDOW_MS = 180_000;

export type ChatMessage = {
  reactionCountsJson?: string;
  guildReplayKey?: string;
  id: bigint;
  sender: string;
  senderName: string;
  message: string;
  replayId: bigint;
  powerLevel: number;
  senderGender: PlayerGender;
  moderated: boolean;
  replyToMessageId: bigint;
  replyToSenderName: string;
  replyToMessage: string;
  sentAtMs: number;
  pending?: boolean;
};

export type ChatRowCoop = {
  isGuest?: (identity: string) => boolean;
  profileIcon?: (identity: string) => number;
  playerGender?: (identity: string) => PlayerGender;
  nameColor?: (identity: string) => number;
  chatAnnouncement?: (messageId: bigint) => ChatAnnouncementKind | null;
};

export function canGroupChatMessages(
  previous: ChatMessage | undefined,
  current: ChatMessage,
  previousAnnouncement: ChatAnnouncementKind | null,
  currentAnnouncement: ChatAnnouncementKind | null,
): boolean {
  if (!previous) return false;
  if (!previous.sender || previous.sender !== current.sender) return false;
  if (previousAnnouncement || currentAnnouncement) return false;
  if (current.replyToMessageId > 0n) return false;
  if (previous.replayId > 0n || current.replayId > 0n) return false;
  if (previous.guildReplayKey || current.guildReplayKey) return false;
  const delta = current.sentAtMs - previous.sentAtMs;
  return delta >= 0 && delta <= CHAT_GROUP_WINDOW_MS;
}

export type PresentedChatMessage = {
  announcement: ChatAnnouncementKind | null;
  displayedGender: PlayerGender;
  guest: boolean;
  iconIndex: number;
  nameColor: number;
  reactionChannel: "public" | "social";
  reactionCountsJson: string | undefined;
  activeReactions: ReadonlySet<ChatReaction> | undefined;
  grouped: boolean;
  rowKey: string;
  signature: string;
};

export function presentChatMessage(params: {
  coop: ChatRowCoop | null;
  identity: string;
  channel: ChatChannel;
  conversationKey: string;
  large: boolean;
  message: ChatMessage;
  grouped: boolean;
  namePrefix: string;
  reactionOverrides: ReadonlyMap<string, { source: string | undefined; value: string }>;
  localReactions: ReadonlyMap<string, ReadonlySet<ChatReaction>>;
}): PresentedChatMessage {
  const { coop, identity, channel, conversationKey, large, message, grouped, namePrefix, reactionOverrides, localReactions } = params;
  const cachedGender = normalizePlayerGender(coop?.playerGender?.(message.sender));
  const displayedGender = cachedGender !== PLAYER_GENDER_UNSET ? cachedGender : message.senderGender;
  const guest = !!coop?.isGuest?.(message.sender);
  const iconIndex = normalizeProfileIcon(coop?.profileIcon?.(message.sender) ?? 0);
  const nameColor = coop?.nameColor?.(message.sender) ?? 0;
  const reactionChannel: "public" | "social" = channel === "public" ? "public" : "social";
  const reactionKey = `${reactionChannel}:${message.id}`;
  const reactionOverride = reactionOverrides.get(reactionKey);
  const reactionCountsJson = reactionOverride?.source === message.reactionCountsJson ? reactionOverride?.value : message.reactionCountsJson;
  const activeReactions = localReactions.get(reactionKey);
  const activeKey = activeReactions && activeReactions.size ? [...activeReactions].sort().join(",") : "";
  const rowKey = `${identity}:${conversationKey}:${large}:${message.id}`;
  // Only the world channel's messages can be announcements; the mark is the server's, never the text.
  const announcement = channel === "public" && !message.pending ? coop?.chatAnnouncement?.(message.id) ?? null : null;
  const signature = JSON.stringify([announcement,
    message.sender, message.senderName, message.message, String(message.replayId), message.guildReplayKey,
    message.powerLevel, displayedGender, message.moderated, Boolean(message.pending), Boolean(large && grouped),
    String(message.replyToMessageId), message.replyToSenderName, message.replyToMessage, message.sentAtMs,
    guest, iconIndex, nameColor, namePrefix,
    large ? reactionCountsJson : "", large ? activeKey : "", large && chatTimestampsEnabled(),
  ]);
  return { announcement, displayedGender, guest, iconIndex, nameColor, reactionChannel, reactionCountsJson, activeReactions, grouped, rowKey, signature };
}

export function createChatRowElement(params: {
  message: ChatMessage;
  presented: PresentedChatMessage;
  channel: ChatChannel;
  large: boolean;
  localIdentity: string;
  isMuted: boolean;
  applyAvatarFrame: (node: HTMLElement, identity: string) => void;
  applyProfileIcon: (node: HTMLElement, iconIndex: number, identity: string) => void;
  onExpand: () => void;
  onOpenPlayer?: (identity: string, displayName: string) => void;
  onOpenActions: (target: ChatMessageActionTarget) => void;
  onToggleReaction: (target: ChatMessageActionTarget, reaction: ChatReaction) => void;
  applyGuildCrests: (node: HTMLElement, reportKey: string) => void;
}): HTMLDivElement {
  const {
    message, presented, channel, large, localIdentity, isMuted,
    applyAvatarFrame, applyProfileIcon, onExpand, onOpenPlayer, onOpenActions, onToggleReaction, applyGuildCrests,
  } = params;
  const { announcement, displayedGender, guest, iconIndex, nameColor, reactionChannel, reactionCountsJson, activeReactions, grouped } = presented;
  const displayName = message.senderName || (message.replayId > 0n ? "DUEL" : "PLAYER");
  const displayIdentity = message.sender;
  const openPlayer = (event: Event) => {
    event.stopPropagation();
    if (!large) {
      event.preventDefault();
      onExpand();
      return;
    }
    onOpenPlayer?.(displayIdentity, displayName);
  };
  const icon = document.createElement("span");
  icon.className = "chat-profile-icon";
  if (large && !grouped) applyAvatarFrame(icon, displayIdentity);
  icon.setAttribute("role", "button");
  icon.setAttribute("tabindex", large && !grouped ? "0" : "-1");
  icon.setAttribute("aria-label", `View ${displayName}'s profile`);
  if (grouped && large) icon.setAttribute("aria-hidden", "true");
  icon.addEventListener("click", openPlayer);
  icon.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openPlayer(event);
  });
  if (!large || !grouped) applyProfileIcon(icon, iconIndex, displayIdentity);

  const line = document.createElement("div");
  line.className = "chat-line";
  if (large && grouped) line.classList.add("is-grouped");
  if (message.pending) line.classList.add("is-pending");
  line.dataset.messageId = String(message.id);

  const guildReplayKey = channel === "public" ? message.guildReplayKey : undefined;
  const shownMessage = message.moderated ? MODERATED_CHAT_MESSAGE : message.message;
  const text = document.createElement("span");
  text.className = "chat-text";
  text.classList.toggle("is-moderated", message.moderated);
  if (message.replyToMessageId > 0n && message.replyToSenderName && message.replyToMessage) {
    const replyPreview = document.createElement("span");
    replyPreview.className = "chat-reply-preview";
    replyPreview.textContent = formatChatReplyPreview(message.replyToSenderName, message.replyToMessage);
    text.appendChild(replyPreview);
  }
  const messageBody = document.createElement("span");
  messageBody.className = "chat-message-body";
  // The words in their own span: crests draw into it once their badges arrive, and the expanded view's
  // replay button, appended to the body, must not change the text they check against.
  const messageWords = document.createElement("span");
  messageWords.textContent = shownMessage;
  messageBody.append(messageWords);
  if (guildReplayKey && !message.moderated) applyGuildCrests(messageWords, guildReplayKey);
  if (!large && message.replyToMessageId > 0n) {
    const replyPrefix = document.createElement("span");
    replyPrefix.className = "chat-reply-prefix";
    replyPrefix.textContent = "reply: ";
    messageBody.prepend(replyPrefix);
  }
  text.appendChild(messageBody);

  // Leave room for the event label beside the player's name on phones.
  const displayedPower = announcement === "server-boost" || announcement === "world-boss" ? undefined : message.powerLevel;
  const name = document.createElement("span");
  name.className = "chat-name";
  appendPlayerIdentity(name, {
    identity: displayIdentity, name: displayName, power: displayedPower, gender: displayedGender, guest, nameColor,
    prestige: large ? undefined : 0,
  }, { chat: true });
  if (announcement) markChatAnnouncement(line, name, announcement);

  const actionTarget: ChatMessageActionTarget = {
    channel: reactionChannel,
    reactionCountsJson: message.reactionCountsJson,
    moderated: message.moderated,
    id: message.id,
    sender: message.sender,
    senderName: displayName,
    message: shownMessage,
    sentAtMs: message.sentAtMs,
    replayId: message.replayId,
    guildReplayKey,
    replyToMessageId: message.replyToMessageId,
  };
  const openMessageActions = (event: Event) => {
    event.stopPropagation();
    if (message.pending) return;
    onOpenActions(actionTarget);
  };

  const content = document.createElement("div");
  content.className = "chat-message-content";
  content.append(name, text);
  if (large && !grouped && chatTimestampsEnabled() && Number.isFinite(message.sentAtMs)) {
    const time = document.createElement("time");
    time.className = "chat-time";
    time.dateTime = new Date(message.sentAtMs).toISOString();
    time.textContent = formatChatStamp(new Date(message.sentAtMs));
    name.after(time);
    content.classList.add("has-time");
  }
  line.append(icon, content);

  if (large && !message.pending) {
    if (!message.moderated) {
      const interactiveReactions = canReactToMessage(actionTarget, localIdentity, isMuted);
      appendChatReactions(text, reactionCountsJson, {
        active: activeReactions,
        onToggle: interactiveReactions ? reaction => onToggleReaction(actionTarget, reaction) : undefined,
      });
      if (text.classList.contains("has-reactions")) line.classList.add("has-reactions");
    }
    text.classList.add("is-actionable");
    text.setAttribute("role", "button");
    text.setAttribute("tabindex", "0");
    text.setAttribute("aria-label", `Message from ${displayName}. Open actions.`);
    text.addEventListener("click", openMessageActions);
    text.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openMessageActions(event);
    });
  }
  if (!message.pending && (duelReplayIsInteractive(message.replayId, large) || (guildReplayKey && large))) {
    line.classList.add("has-replay");
    line.setAttribute("role", "button");
    line.setAttribute("tabindex", "0");
    const replayLabel = guildReplayKey ? "Open guild battle replay actions" : "Open duel replay actions";
    line.setAttribute("aria-label", replayLabel);
    line.addEventListener("click", openMessageActions);
    line.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openMessageActions(event);
    });
    const replay = document.createElement("button");
    replay.className = "chat-replay";
    replay.type = "button";
    replay.title = replayLabel;
    replay.setAttribute("aria-label", replayLabel);
    const replayIcon = document.createElement("span");
    replayIcon.className = "chat-replay-icon";
    replayIcon.setAttribute("aria-hidden", "true");
    replay.appendChild(replayIcon);
    replay.addEventListener("click", openMessageActions);
    messageBody.append(" ", replay);
  }
  return line;
}

export function maxChatMessageId(rows: readonly ChatMessage[]): bigint {
  let maxId = 0n;
  for (const row of rows) if (row.id > maxId) maxId = row.id;
  return maxId;
}

export function countUnreadAfterId(params: {
  rows: readonly ChatMessage[];
  seenId: bigint | null;
  localIdentity: string;
  channel: ChatChannel;
  isBlocked?: (identity: string) => boolean;
}): number {
  const { rows, seenId, localIdentity, channel, isBlocked } = params;
  if (seenId === null) return 0;
  let count = 0;
  for (const row of rows) {
    if (row.id <= seenId) continue;
    if (localIdentity && row.sender === localIdentity) continue;
    if (isBlocked?.(row.sender)) continue;
    if (channel === "public" && !shouldShowGlobalChatMessage(row.senderName)) continue;
    count++;
  }
  return count;
}

export function inferLocalChatSender(
  sources: readonly ChatMessage[],
  identity: string,
  playerGender?: (identity: string) => PlayerGender,
) {
  const ownRow = [...sources].reverse().find(row => row.sender === identity && row.senderName);
  const profileInput = document.getElementById("profileNameInput") as HTMLInputElement | null;
  const senderName = ownRow?.senderName || profileInput?.value?.trim() || "You";
  const powerLevel = ownRow?.powerLevel ?? 0;
  const senderGender = normalizePlayerGender(playerGender?.(identity) ?? ownRow?.senderGender ?? PLAYER_GENDER_UNSET);
  return { senderName, powerLevel, senderGender };
}
