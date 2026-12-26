import { createChatGuildRequests } from "./chat-guild-requests";
import { createGuildRequestDot } from "./guild-request-dot";
import type { ChatAnnouncementKind } from "../../shared/chat-announcement";
import { CHAT_CLOSED_EVENT } from "./town-teleport-button";
import type { GuildApi } from "../coop/services/guild-service";
import { createChatViewport } from "./chat-viewport";
import { createChatScrollIdle } from "./chat-scroll-idle";
import { applyAvatarFrame } from "../app/avatar-frames";
import { applyProfileIcon } from "../app/profile-icons";
import { type ChatReaction, type ChatReactionState, type ChatRole } from "../../shared/chat-reactions";
import { createChatReactionCache } from "./chat-reactions";
import { playerNamePrefix, playerNameTagsRevision } from "../app/player-name-tags";
import {
  chatMessageDisplayTtlMs,
  shouldShowGlobalChatMessage,
} from "./chat-presentation";
import { onChatTimestampsChange } from "./chat-timestamp-setting";
import { type PlayerGender } from "../../shared/player-gender";
import { type ChatReportReason } from "../../shared/chat-report";
import {
  createChatMessageActionsController,
  type ChatMessageActionElements,
  type ChatMessageActionTarget,
} from "./chat-message-actions";
import {
  canGroupChatMessages,
  countUnreadAfterId,
  createChatRowElement,
  inferLocalChatSender,
  maxChatMessageId,
  presentChatMessage,
  type ChatMessage,
} from "./chat-row";

import { createChatUnreadTracker, formatChatUnreadCount, type ChatUnreadCounts } from "./chat-unread";
import { createChatHistory, type ChatHistoryPage } from "./chat-history";
import { conversationsWithInvites, createChatInviteCards, unreadWithInvites, type ChatGuildInvite } from "./chat-guild-invites";
import { createChatChannelPicker, type ChatChannel, type ChatConversation } from "./chat-channels";
import type { PlayerDirectoryEntry } from "../../shared/player-search";
import type { OnlinePlayer } from "../../shared/online-players";
import { createChatPlayersOnline } from "./chat-players-online";
import { bindChatInput } from "./chat-input-size";
import { createQuickChat, QUICK_CHAT_EVENT } from "./chat-quick-send";
import { createChatMuteDisplay } from "./chat-mute";
import { createChatGuildCrests } from "./chat-guild-crests";
import type { ChatMuteRecord } from "../../shared/chat-mute";
import { chatListFingerprint, createChatInputMemo, sameChatRows, setChatAttribute, setChatHidden, setChatText } from "./chat-refresh-cache";

const CHAT_ENABLED_KEY = "wildwood-chat-enabled-v1";
const CHAT_COOLDOWN_MS = 3_000;
const HISTORY_PREFETCH_ROWS = 20;

export function focusChatReplyInput(input: Pick<HTMLTextAreaElement, "focus" | "setSelectionRange" | "value">) {
  // Native focus scrolling is required here: revealing the reply preview moves
  // the textarea down just before the mobile keyboard opens.
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

type CoopClient = {
  guild?: GuildApi;
  /** Join requests waiting on the guild, for its President and Vice President. */
  guildJoinRequests?: () => number;
  loadChatMessageReactions?: (channel: string, id: bigint) => Promise<ChatReactionState>;
  loadChatRole?: () => Promise<ChatRole>;
  restoreChatMessage?: (channel: string, id: bigint) => Promise<void>;
  setChatMessageReaction?: (channel: string, id: bigint, reaction: ChatReaction, active: boolean) => Promise<void>;
  social?: {
    historyRevision?: () => number;
    loadChatHistory?: (channel: "guild" | "dm", peer: string, beforeId: bigint) => Promise<ChatHistoryPage<ChatMessage>>;
    revision: () => number;
    guildMessages: () => ChatMessage[];
    privateMessages: (username: string) => ChatMessage[];
    privateConversations: () => ChatConversation[];
    currentGuild: () => { id: string | bigint; name: string } | null;
    guildInvitations?: () => ChatGuildInvite[];
    answerGuildInvite?: (invitationId: string, accept: boolean) => Promise<{ ok: boolean; error?: string }>;
    loadSocial: () => Promise<unknown>;
    loadPlayerDirectory?: () => Promise<PlayerDirectoryEntry[]>;
    loadOnlinePlayers?: () => Promise<OnlinePlayer[]>;
    sendGuildMessage: (message: string, replyId?: bigint) => Promise<{ ok: boolean; error?: string }>;
    sendPrivateMessage: (username: string, message: string, replyId?: bigint) => Promise<{ ok: boolean; error?: string }>;
    reportMessage: (id: bigint, reason: ChatReportReason) => Promise<{ ok: boolean; error?: string }>;
  };
  localIdentity?: () => string;
  onlinePlayerCount?: () => number | null;
  isGuest?: (identity: string) => boolean;
  /** Whether chat may open: a 13+ age has been given (legal-consent-service.ts). Missing reads as yes. */
  ageVerified?: () => boolean;
  verifyAge?: (age: number) => Promise<{ ok?: boolean; error?: string; blocked?: boolean }>;
  profileIcon?: (identity: string) => number;
  playerGender?: (identity: string) => PlayerGender;
  nameColor?: (identity: string) => number;
  chatRevision?: () => number;
  chatHistoryRevision?: () => number;
  isPlayerBlocked?: (identity: string) => boolean;
  chatMessages?: () => ChatMessage[];
  loadChatHistory?: (beforeId: bigint) => Promise<ChatHistoryPage<ChatMessage>>;
  sendChatMessage?: (message: string, replyToMessageId?: bigint) => Promise<{ ok: boolean; error?: string }>;
  reportChatMessage?: (messageId: bigint, reason: ChatReportReason) => Promise<{ ok: boolean; error?: string }>;
  chatMute?: () => ChatMuteRecord | null;
  /** The announcement a public message is (chat-announcement-service.ts), or null for a player's own words. */
  chatAnnouncement?: (messageId: bigint) => ChatAnnouncementKind | null;
  chatAnnouncementRevision?: () => number;
};

type ChatElements = {
  toggle: HTMLButtonElement;
  panel: HTMLElement;
  header: HTMLElement;
  sizeToggle: HTMLButtonElement;
  messages: HTMLElement;
  form: HTMLFormElement;
  input: HTMLTextAreaElement;
  replyComposer: HTMLElement;
  replyComposerName: HTMLElement;
  replyComposerPreview: HTMLElement;
  replyCancelButton: HTMLButtonElement;
  backButton: HTMLButtonElement;
  sendButton: HTMLButtonElement;
  messageActions: ChatMessageActionElements;
};

type ChatOptions = {
  elements: ChatElements;
  getCoop: () => CoopClient | null;
  showMessage: (text: string, color?: string) => void;
  onOpenReplay?: (replayId: bigint) => void;
  onOpenPlayer?: (identity: string, displayName: string) => void;
  /** The name of a map a player is on, for Players Online. */
  mapName?: (mapId: string) => string;
  onLayoutChange?: () => void;
  /** Opening chat before the age is given asks it instead (chat-age-gate.ts). */
  onAgeCheck?: () => void;
};

export function createChatController({ elements, getCoop, showMessage, onOpenReplay, onOpenPlayer, mapName, onLayoutChange, onAgeCheck }: ChatOptions) {
  const ageOk = () => getCoop()?.ageVerified?.() ?? true;
  // Until then the mini chat shows this one line in place of messages.
  const ageLine = document.createElement("div");
  ageLine.className = "chat-line chat-age-line";
  ageLine.textContent = "Verify your age to use chat. Tap here.";
  let enabled = true;
  let large = false;
  const quick = createQuickChat(elements, () => updateChatCooldown());
  let interactionUntil = 0;
  let pendingRevision = 0;
  let nextPendingId = -1_000n;
  const pendingMessages: Array<{ conversationKey: string; message: ChatMessage }> = [];
  const reactions = createChatReactionCache({
    getOwner: () => getCoop()?.localIdentity?.() ?? "",
    load: (channelName, id) => {
      const coop = getCoop();
      if (!coop?.loadChatMessageReactions) throw new Error("Reconnect to react.");
      return coop.loadChatMessageReactions(channelName, id);
    },
    set: (channelName, id, reaction, active) => {
      const coop = getCoop();
      if (!coop?.setChatMessageReaction) throw new Error("Reconnect to react.");
      return coop.setChatMessageReaction(channelName, id, reaction, active);
    },
    onChange: () => refresh(),
    onError: message => showMessage(message, "#ff9b91"),
  });
  let renderedRevision = "", metadataRevision = "";
  let renderedRows = new Map<string, { signature: string; element: HTMLDivElement }>();
  // What the last full render drew, so a refresh can prove nothing changed
  // before it touches layout.
  let renderedViewKey = "", renderedSource: readonly ChatMessage[] = [], renderedMessages: readonly ChatMessage[] = [];
  let unreadInputs = "", unreadCounts: ChatUnreadCounts | null = null;
  const pickerInputs = createChatInputMemo();
  let channel: ChatChannel = "public";
  let privatePeer = "";
  let privatePeerIdentity = "";
  let sessionIdentity = getCoop()?.localIdentity?.() ?? "";
  let guildContext = String(getCoop()?.social?.currentGuild()?.id ?? "");
  let submissionGeneration = 0;
  let submitting = false;
  let scrolledUpSeenId: bigint | null = null;
  const unread = createChatUnreadTracker();
  const unreadBadge = document.createElement("span");
  unreadBadge.id = "chatUnreadBadge";
  unreadBadge.hidden = true;
  unreadBadge.setAttribute("role", "status");
  const privateDot = document.createElement("span");
  privateDot.className = "chat-private-dot";
  privateDot.hidden = true;
  privateDot.setAttribute("aria-hidden", "true");
  const drafts = new Map<string, string>();
  const history = createChatHistory<ChatMessage>();
  const scrollIdle = createChatScrollIdle();
  const historySpinner = document.createElement("span");
  historySpinner.className = "chat-history-spinner";
  historySpinner.hidden = true;
  historySpinner.setAttribute("role", "status");
  historySpinner.setAttribute("aria-label", "Loading older messages");
  const historyRow = document.createElement("div");
  historyRow.className = "chat-history-row";
  const historyRowHeight = 48;
  historyRow.style.height = `${historyRowHeight}px`;
  historyRow.append(historySpinner);
  const historyRowId = -1n; // Real message IDs are positive.
  const latestButton = document.createElement("button");
  latestButton.id = "chatLatestBtn";
  latestButton.type = "button";
  latestButton.textContent = "↓";
  latestButton.setAttribute("aria-label", "Jump to latest messages");
  latestButton.hidden = true;
  let lastScrollTop = 0, atLatest = true, viewportRevision = 0, scrollFrame = false;
  const viewport = createChatViewport();
  const topSpacer = document.createElement("div"), bottomSpacer = document.createElement("div");
  for (const spacer of [topSpacer, bottomSpacer]) { spacer.className = "chat-viewport-spacer"; spacer.setAttribute("aria-hidden", "true"); }
  let viewportContext = "";
  let settlingViewport = false;
  let originalTarget: bigint | null = null;
  function setSpacers(space: { top: number; bottom: number }) {
    const top = `${Math.max(0, space.top)}px`, bottom = `${space.bottom}px`;
    // At the history boundary an estimate correction can extend above zero.
    // A temporary negative margin keeps the visible row still until idle.
    const margin = `${Math.min(0, space.top)}px`;
    if (topSpacer.style.height !== top) topSpacer.style.height = top;
    if (topSpacer.style.marginTop !== margin) topSpacer.style.marginTop = margin;
    if (bottomSpacer.style.height !== bottom) bottomSpacer.style.height = bottom;
  }
  function refreshLatestButton() {
    const distance = elements.messages.scrollHeight - elements.messages.clientHeight - elements.messages.scrollTop;
    const hidden = !large || !enabled || (channel === "private" && !privatePeer) || (distance <= 80 && !history.state().detached);
    setChatHidden(latestButton, hidden);
    if (latestButton.disabled !== history.state().loading) latestButton.disabled = history.state().loading;
    if (hidden) {
      if (atLatest && !history.state().frozen && !history.state().detached) scrolledUpSeenId = null;
      latestButton.classList.remove("has-unread");
      setChatText(latestButton, "↓");
      setChatAttribute(latestButton, "aria-label", "Jump to latest messages");
      return;
    }
    const live = currentMessages();
    if (scrolledUpSeenId === null) scrolledUpSeenId = maxChatMessageId(live);
    const unreadBelow = countUnreadAfterId({ rows: live, seenId: scrolledUpSeenId, localIdentity: sessionIdentity, channel, isBlocked: id => Boolean(getCoop()?.isPlayerBlocked?.(id)) });
    latestButton.classList.toggle("has-unread", unreadBelow > 0);
    setChatText(latestButton, unreadBelow > 0 ? `↓ ${unreadBelow > 99 ? "99+" : unreadBelow} new` : "↓");
    setChatAttribute(latestButton, "aria-label", unreadBelow > 0 ? `Jump to ${unreadBelow} new messages` : "Jump to latest messages");
  }
  const playersOnline = createChatPlayersOnline({
    document: elements.panel.ownerDocument, load: () => getCoop()?.social?.loadOnlinePlayers?.(),
    mapName: mapId => mapName?.(mapId) ?? "", nameColor: identity => getCoop()?.nameColor?.(identity),
    localIdentity: () => getCoop()?.localIdentity?.() ?? "", openPlayer: onOpenPlayer,
    paintPortrait: (portrait, icon, identity) => { applyAvatarFrame(portrait, identity); applyProfileIcon(portrait, icon, identity); },
    changed: () => { messageActions.close(false); renderedRevision = ""; refresh(); },
  });
  const channelPicker = createChatChannelPicker((nextChannel, username, identity) => {
    playersOnline.close();
    scrollIdle.reset();
    scrolledUpSeenId = null;
    drafts.set(conversationKey(), elements.input.value);
    channel = nextChannel;
    privatePeer = username;
    const social = getCoop()?.social;
    privatePeerIdentity = identity
      ?? social?.privateConversations().find(person => person.name.toLowerCase() === username.toLowerCase())?.identity ?? "";
    elements.input.value = drafts.get(conversationKey()) ?? "";
    messageActions.close(false);
    setPendingReply(null);
    renderedRevision = "";
    refresh();
    if (large && channel !== "public") void loadHistory(true);
    if (channel !== "public") void getCoop()?.social?.loadSocial().then(refresh)
      .catch(error => showMessage(error instanceof Error ? error.message : "COULD NOT REFRESH SOCIAL CONTACTS", "#ff9b91"));
  }, onOpenPlayer, { loadPlayers: () => getCoop()?.social?.loadPlayerDirectory?.(), localIdentity: () => getCoop()?.localIdentity?.() ?? "" });
  const inviteCards = createChatInviteCards(document, async (invite, accept) => {
    const result = await getCoop()?.social?.answerGuildInvite?.(invite.id, accept);
    if (result && !result.ok) showMessage(result.error || "Could Not Answer the Invite", "#ff9b91");
    else if (accept) showMessage(`Joined ${invite.guildName}`, "#ffffff");
    renderedRevision = ""; refresh();
  });
  channelPicker.root.append(inviteCards.root);

  const guildRequests = createChatGuildRequests({ document: elements.panel.ownerDocument, api: () => getCoop()?.guild,
    openPlayer: onOpenPlayer, changed: () => { messageActions.close(false); renderedRevision = ""; refresh(); },
  });
  const requestDot = createGuildRequestDot([
    { find: () => document.getElementById("guildBtn"), className: "guild-request-dot" },
    { find: () => document.getElementById("chatSizeToggle"), className: "guild-request-dot" },
    { find: () => channelPicker.buttonFor("guild"), className: "guild-request-dot" },
    { find: () => guildRequests.requestsTab, className: "guild-request-dot" },
  ]);
  let requestsWaiting = 0;

  function conversationKey() { return `${channel}:${channel === "private" ? privatePeerIdentity || privatePeer.toLowerCase() : channel === "guild" ? guildContext : ""}`; }
  function currentMessages() {
    const coop = getCoop();
    return (channel === "public" ? coop?.chatMessages?.() : channel === "guild" ? coop?.social?.guildMessages()
      : privatePeer ? coop?.social?.privateMessages(privatePeerIdentity || privatePeer) : []) ?? [];
  }
  async function loadHistory(latest = false) {
    if (!large || !enabled || (channel === "private" && !privatePeer)) return;
    const coop = getCoop(), key = conversationKey(), identity = coop?.localIdentity?.();
    if (channel === "guild" && !coop?.social?.currentGuild()) return;
    const fetch = channel === "public" ? coop?.loadChatHistory : coop?.social?.loadChatHistory
      ? (beforeId: bigint) => coop.social!.loadChatHistory!(channel === "guild" ? "guild" : "dm", privatePeerIdentity || privatePeer, beforeId) : undefined;
    if (!fetch) return;
    try {
      // Messages show as soon as they arrive; their portraits fill in when their sheets load.
      const pending = history.load(fetch, currentMessages(), latest);
      refresh();
      const changed = await pending;
      if (changed && key === conversationKey() && identity === getCoop()?.localIdentity?.()) {
        refresh();
        if (latest) elements.messages.scrollTop = elements.messages.scrollHeight;
      }
    } catch (error) {
      if (key === conversationKey() && identity === getCoop()?.localIdentity?.()) showMessage(error instanceof Error ? error.message : "COULD NOT LOAD HISTORY · TRY AGAIN", "#ff9b91");
    } finally { refresh(); }
  }
  async function goToOriginal(id: bigint) {
    if (id <= 0n || !large) return;
    const coop = getCoop(), key = conversationKey(), identity = coop?.localIdentity?.();
    const current = () => large && key === conversationKey() && identity === getCoop()?.localIdentity?.();
    const findLine = () => elements.messages.querySelector<HTMLElement>(`[data-message-id="${id}"]`);
    try {
      if (!history.messages(currentMessages()).some(row => row.id === id)) {
        const selectedChannel = channel, peer = privatePeerIdentity || privatePeer;
        const fetch = selectedChannel === "public" ? coop?.loadChatHistory : coop?.social?.loadChatHistory
          ? (before: bigint) => coop.social!.loadChatHistory!(selectedChannel === "guild" ? "guild" : "dm", peer, before) : undefined;
        if (!fetch) throw new Error("Reconnect to load the original message.");
        const pending = history.seek(fetch, id);
        refresh();
        const found = await pending;
        if (!current()) return;
        refresh();
        if (!found) throw new Error("Original message is no longer available.");
      }
      if (!current()) return;
      history.freeze(currentMessages());
      originalTarget = id;
      viewportRevision++; refresh();
      const line = findLine();
      if (!line) throw new Error("Original message is no longer available.");
      history.freeze(currentMessages());
      const bounds = line.getBoundingClientRect(), viewport = elements.messages.getBoundingClientRect();
      elements.messages.scrollTop += bounds.top - viewport.top - (elements.messages.clientHeight - bounds.height) / 2;
      line.classList.add("is-original-message");
      window.setTimeout(() => line.classList.remove("is-original-message"), 2_000);
      line.querySelector<HTMLElement>(".chat-text")?.focus({ preventScroll: true });
      lastScrollTop = elements.messages.scrollTop || 0;
      refreshLatestButton();
    } catch (error) {
      if (current()) showMessage(error instanceof Error ? error.message : "Could not load the original message.", "#ff9b91");
    }
  }
  let nextExpiryAt = 0;
  let chatCooldownUntil = 0;
  let chatCooldownTimer: number | null = null;
  let layoutRecoveryTimer: number | null = null;
  let pendingReply: ChatMessageActionTarget | null = null;
  const muteDisplay = createChatMuteDisplay({
    input: elements.input,
    sendButton: elements.sendButton,
    record: () => getCoop()?.chatMute?.() ?? null,
    visible: () => (large || quick.active()) && enabled && document.visibilityState !== "hidden",
    onTick: () => updateChatCooldown(),
    showMessage,
  });
  const guildCrests = createChatGuildCrests(() => getCoop()?.guild?.battleBadges);
  const messageActions = createChatMessageActionsController({
    elements: elements.messageActions,
    isMuted: () => muteDisplay.isMuted(),
    loadRole: async () => getCoop()?.loadChatRole?.() ?? { moderatorHeart: null, canModerate: false },
    restoreMessage: async target => {
      const coop = getCoop();
      if (!coop?.restoreChatMessage) throw new Error("Reconnect to restore.");
      await coop.restoreChatMessage(target.channel ?? "public", target.id);
    },
    loadReactions: async target => {
      const coop = getCoop();
      if (!coop?.loadChatMessageReactions) throw new Error("Reconnect to react.");
      const targetChannel = target.channel ?? "public";
      const state = await coop.loadChatMessageReactions(targetChannel, target.id);
      reactions.applyState(targetChannel, target.id, target.reactionCountsJson, state);
      refresh();
      return state;
    },
    setReaction: async (target, reaction, active) => {
      const coop = getCoop(), owner = coop?.localIdentity?.();
      if (!coop?.setChatMessageReaction || !coop.loadChatMessageReactions) throw new Error("Reconnect to react.");
      const targetChannel = target.channel ?? "public";
      await coop.setChatMessageReaction(targetChannel, target.id, reaction, active);
      const state = await coop.loadChatMessageReactions(targetChannel, target.id);
      if (owner !== getCoop()?.localIdentity?.()) throw new Error("Session changed.");
      reactions.applyState(targetChannel, target.id, target.reactionCountsJson, state);
      refresh();
      return state;
    },
    getLocalIdentity: () => getCoop()?.localIdentity?.() ?? "",
    onWatchReplay: (replayId) => onOpenReplay?.(replayId),
    onWatchGuildReplay: (reportKey) => window.dispatchEvent(new CustomEvent("wildwood:open-guild-replay", { detail: { reportKey } })),
    onOriginal: (target) => { void goToOriginal(target.replyToMessageId ?? 0n); },
    onDirectMessage: (target) => { openPrivate(target.senderName, target.sender); focusChatReplyInput(elements.input); },
    onReply: (target) => setPendingReply(target, true),
    reportMessage: async (messageId, reason) => {
      const coop = getCoop();
      const report = channel === "public" ? coop?.reportChatMessage : coop?.social?.reportMessage;
      if (!report) return { ok: false, error: "NOT CONNECTED" };
      return report(messageId, reason);
    },
    showMessage,
  });

  try { enabled = localStorage.getItem(CHAT_ENABLED_KEY) !== "false"; } catch {}

  function setPendingReply(target: ChatMessageActionTarget | null, focusInput = false) {
    pendingReply = target;
    elements.replyComposer.hidden = target === null;
    if (target) {
      elements.replyComposerName.textContent = `Replying to ${target.senderName}`;
      elements.replyComposerPreview.textContent = target.message.replace(/\s+/g, " ");
    } else {
      elements.replyComposerName.textContent = "";
      elements.replyComposerPreview.textContent = "";
    }
    if (focusInput) {
      focusChatReplyInput(elements.input);
    }
  }

  function updateVisibility() {
    elements.toggle.textContent = enabled ? "ON" : "OFF";
    elements.toggle.setAttribute("aria-pressed", String(enabled));
    elements.toggle.classList.toggle("is-off", !enabled);
    elements.panel.hidden = !enabled;
    if (!enabled) {
      quick.close();
      messageActions.close(false);
      setPendingReply(null);
    }
    try { localStorage.setItem(CHAT_ENABLED_KEY, String(enabled)); } catch {}
    requestAnimationFrame(() => onLayoutChange?.());
  }

  function updateHeight() {
    elements.panel.classList.toggle("is-large", large);
    elements.panel.closest("#hud")?.classList.toggle("chat-large", large);
    elements.sizeToggle.setAttribute("aria-expanded", String(large));
    elements.sizeToggle.setAttribute("aria-label", large ? "Minimize chat" : "Expand chat");
    elements.backButton.hidden = !large;
    // Minimized chat renders only its two latest messages. Rebuild when the
    // presentation changes so there is no hidden scroll position to preserve.
    renderedRevision = "";
    refresh();
    if (!large) {
      elements.input.style.height = "28px";
      elements.messages.scrollTop = elements.messages.scrollHeight;
    }
    requestAnimationFrame(() => onLayoutChange?.());
    if (large) requestAnimationFrame(() => { elements.messages.scrollTop = elements.messages.scrollHeight; });
  }

  function setLarge(nextLarge: boolean) {
    if (nextLarge && !large && !ageOk()) { onAgeCheck?.(); return; }
    quick.close();
    const closingComposer = large && !nextLarge;
    if (closingComposer) elements.input.blur();
    large = nextLarge;
    if (!large) {
      scrollIdle.reset();
      messageActions.close(false);
      setPendingReply(null);
    }
    updateHeight();
    if (large && channel !== "public") void loadHistory(true);
    if (closingComposer) {
      window.dispatchEvent(new window.Event(CHAT_CLOSED_EVENT));
      if (layoutRecoveryTimer !== null) window.clearTimeout(layoutRecoveryTimer);
      requestAnimationFrame(() => requestAnimationFrame(() => onLayoutChange?.()));
      layoutRecoveryTimer = window.setTimeout(() => {
        layoutRecoveryTimer = null;
        onLayoutChange?.();
      }, 400);
    }
  }

  function toggleLarge() {
    setLarge(!large);
  }

  function updateChatCooldown() {
    if (muteDisplay.apply()) {
      if (chatCooldownTimer !== null) window.clearTimeout(chatCooldownTimer);
      chatCooldownTimer = null;
      return;
    }
    const remaining = Math.max(0, chatCooldownUntil - Date.now());
    const active = remaining > 0;
    elements.sendButton.disabled = active || submitting;
    elements.sendButton.textContent = active ? `WAIT ${Math.ceil(remaining / 1000)}S` : "SEND";
    if (chatCooldownTimer !== null) window.clearTimeout(chatCooldownTimer);
    chatCooldownTimer = active ? window.setTimeout(updateChatCooldown, Math.min(remaining, 250)) : null;
  }

  function startChatCooldown() {
    chatCooldownUntil = Date.now() + CHAT_COOLDOWN_MS;
    updateChatCooldown();
  }

  // Turning timestamps on or off redraws every row.
  onChatTimestampsChange(() => { renderedRevision = ""; refresh(); });

  function refresh() {
    const coop = getCoop();
    const identity = coop?.localIdentity?.() ?? "";
    if (identity !== sessionIdentity) {
      quick.close();
      sessionIdentity = identity;
      reactions.clear();
      pendingMessages.length = 0;
      pendingRevision++;
      scrolledUpSeenId = null;
      unread.reset();
      unreadInputs = "";
      submissionGeneration++;
      submitting = false;
      elements.input.value = "";
      drafts.clear();
      channelPicker.select("public", "");
      drafts.clear();
      updateChatCooldown();
      return;
    }
    if (muteDisplay.stale()) updateChatCooldown();
    const nextGuildContext = String(coop?.social?.currentGuild()?.id ?? "");
    if (nextGuildContext !== guildContext) {
      unread.resetGuild();
      unreadInputs = "";
      drafts.delete(`guild:${guildContext}`);
      guildContext = nextGuildContext;
      if (channel === "guild") {
        quick.close();
        elements.input.value = "";
        setPendingReply(null);
        messageActions.close(false);
      }
    }
    if (pendingReply && coop?.isPlayerBlocked?.(pendingReply.sender)) setPendingReply(null);

    guildRequests.refresh(identity, guildContext, enabled && large && channel === "guild");
    const waiting = coop?.guildJoinRequests?.() ?? 0;
    requestDot.render(waiting);
    if (waiting !== requestsWaiting) { requestsWaiting = waiting; if (guildRequests.isSelected()) guildRequests.reload(); }
    playersOnline.refresh(coop?.onlinePlayerCount?.() ?? null, enabled && large);
    elements.panel.classList.toggle("is-players-online", playersOnline.isOpen());
    elements.panel.classList.toggle("is-guild-requests", guildRequests.isSelected());
    elements.panel.classList.toggle("is-private-inbox", channel === "private" && !privatePeer);
    const now = Date.now();
    history.select(`${identity}:${conversationKey()}:${coop?.social?.historyRevision?.() ?? 0}:${coop?.chatHistoryRevision?.() ?? 0}:${large}`);
    const historyState = history.state();
    setChatHidden(historySpinner, !large || !enabled || !historyState.loading);

    const readingLatest = enabled && large && !guildRequests.isSelected() && !playersOnline.isOpen() && document.visibilityState !== "hidden"
      && (renderedRevision === "" || (!historyState.frozen && atLatest));
    // The name tags' revision moves when Show Guild Tags is switched, which no chat row does.
    const revision = `${playerNameTagsRevision()}:${viewportRevision}:${Math.floor(now / 60_000)}:${reactions.revision()}:${pendingRevision}:${readingLatest}:${conversationKey()}:${coop?.chatRevision?.() ?? -1}:${coop?.chatAnnouncementRevision?.() ?? -1}:${coop?.social?.revision() ?? -1}:${coop?.localIdentity?.() ?? ""}:${enabled}:${large}:${historyState.revision}`;
    if (revision === renderedRevision && now < nextExpiryAt) return;
    // Scrolling changes only the message window, not conversation metadata.
    const metadata = `${readingLatest}:${conversationKey()}:${coop?.chatRevision?.() ?? -1}:${coop?.social?.revision() ?? -1}:${identity}:${enabled}:${large}`;
    if (metadata !== metadataRevision || renderedRevision === "") {
      metadataRevision = metadata;
      const invites = coop?.social?.guildInvitations?.() ?? [];
      const conversations = conversationsWithInvites(coop?.social?.privateConversations() ?? [], invites);
      inviteCards.show(channel === "private" && privatePeerIdentity ? invites.filter(invite => invite.inviterIdentity === privatePeerIdentity) : []);
      if (privatePeer && !privatePeerIdentity) {
        privatePeerIdentity = conversations
          .find(person => person.name.toLowerCase() === privatePeer.toLowerCase())?.identity ?? "";
      }
      const readConversation = readingLatest ? channel === "public" ? "world" : channel === "guild" ? "guild"
        : privatePeer ? `private:${privatePeerIdentity || privatePeer}` : null : null;
      const guildRows = coop?.social?.guildMessages() ?? [], worldRows = coop?.chatMessages?.() ?? [];
      const privateRows = conversations.map(person => [person.identity, coop?.social?.privateMessages(person.identity) ?? []] as const);
      // Counting walks every live row of every channel, yet most revisions
      // here are profile, portrait or hub rows that cannot move a count. Only
      // a new or removed row, the channel being read, or a block can.
      const unreadKey = [identity, readConversation, coop?.chatHistoryRevision?.() ?? 0, chatListFingerprint(guildRows), chatListFingerprint(worldRows),
        ...privateRows.map(([person, rows]) => `${person}=${chatListFingerprint(rows)}`)].join("|");
      if (unreadKey !== unreadInputs || !unreadCounts) {
        unreadInputs = unreadKey;
        const eligibleUnread = (rows: ChatMessage[]) => rows.filter(message => !coop?.isPlayerBlocked?.(message.sender));
        // A duel result is a record of a fight the player just saw, with its replay: it does not ask to be read.
        const privateUnread = (rows: ChatMessage[]) => eligibleUnread(rows).filter(message => !(message.replayId > 0n));
        const guildTtlMs = chatMessageDisplayTtlMs("guild");
        unreadCounts = unread.refresh(identity, eligibleUnread(guildRows).filter(message => now - message.sentAtMs < guildTtlMs),
          new Map(privateRows.filter(([person]) => !coop?.isPlayerBlocked?.(person)).map(([person, rows]) => [person, privateUnread(rows)])),
          readConversation,
          eligibleUnread(worldRows).filter(message => shouldShowGlobalChatMessage(message.senderName)));
      }
      const counts = unreadWithInvites(unreadCounts, invites, readConversation);
      const unreadTotal = counts.world + counts.guild + counts.private;
      setChatText(unreadBadge, formatChatUnreadCount(unreadTotal));
      setChatHidden(unreadBadge, large || unreadTotal === 0);
      setChatHidden(privateDot, large || !counts.private);
      setChatAttribute(unreadBadge, "aria-label", `${unreadTotal} unread messages` + (counts.private ? `, ${counts.private} private` : ""));
      const guildName = coop?.social?.currentGuild()?.name ?? "";
      if (pickerInputs.changed([counts, conversations, guildName]) || renderedRevision === "") {
        channelPicker.refresh(conversations, guildName, counts);
      }
    }
    const channelTtlMs = chatMessageDisplayTtlMs(channel);
    const channelMessages = history.messages(currentMessages());
    const liveFiltered = (channelMessages ?? []).filter((message) =>
      now - message.sentAtMs < channelTtlMs && !coop?.isPlayerBlocked?.(message.sender)
      && (channel !== "public" || shouldShowGlobalChatMessage(message.senderName))
    );
    const activeConvKey = conversationKey();
    const optimistic = historyState.detached ? [] : pendingMessages
      .filter(entry => entry.conversationKey === activeConvKey)
      .map(entry => entry.message)
      .filter(pending => !liveFiltered.some(live => live.sender === pending.sender && live.message === pending.message && Math.abs(live.sentAtMs - pending.sentAtMs) < 15_000));
    const allMessages = optimistic.length ? [...liveFiltered, ...optimistic] : liveFiltered;
    const expiresAt = Number.isFinite(channelTtlMs) && liveFiltered.length > 0 ? liveFiltered[0].sentAtMs + channelTtlMs : Number.POSITIVE_INFINITY;
    const groupedFlags = allMessages.map((message, index) => {
      if (!large || index === 0) return false;
      const prev = allMessages[index - 1];
      const prevAnn = channel === "public" && !prev.pending ? coop?.chatAnnouncement?.(prev.id) ?? null : null;
      const curAnn = channel === "public" && !message.pending ? coop?.chatAnnouncement?.(message.id) ?? null : null;
      return canGroupChatMessages(prev, message, prevAnn, curAnn);
    });
    const groupedIndex = new Map<bigint, boolean>();
    for (let i = 0; i < allMessages.length; i++) groupedIndex.set(allMessages[i].id, groupedFlags[i]);
    // Profile, portrait, hub, other-channel and minute ticks all land here
    // without changing a drawn row. Prove that from data alone: reading scroll
    // metrics forces a page layout, and typing keeps the page dirty.
    const viewKey = `${viewportRevision}:${readingLatest}:${activeConvKey}:${identity}:${enabled}:${large}:${historyState.revision}:${pendingRevision}:${ageOk()}`;
    if (renderedRevision !== "" && originalTarget === null && viewKey === renderedViewKey && sameChatRows(renderedSource, allMessages)
      && renderedMessages.every(message => {
        const row = presentChatMessage({
          coop, identity, channel, conversationKey: activeConvKey, large, message,
          grouped: groupedIndex.get(message.id) ?? false, namePrefix: playerNamePrefix(message.sender),
          reactionOverrides: reactions.overrides, localReactions: reactions.local,
        });
        return renderedRows.get(row.rowKey)?.signature === row.signature;
      })) {
      renderedRevision = revision;
      nextExpiryAt = expiresAt;
      refreshLatestButton();
      return;
    }
    const context = `${identity}:${conversationKey()}:${large}`;
    if (context !== viewportContext) { viewportContext = context; viewport.reset(); }
    const previousScrollTop = elements.messages.scrollTop || 0;
    // Measurement compensation may put older rows above scrollTop=0. Once
    // native scrolling reaches that edge, restore their reachable coordinates.
    const revealHistoryBoundary = large && previousScrollTop <= 0 && viewport.shifted();
    const virtualAnchor = viewport.anchor(previousScrollTop);
    const previousScrollHeight = elements.messages.scrollHeight || 0;
    const distanceFromBottom = previousScrollHeight - (elements.messages.clientHeight || 0) - previousScrollTop;
    const followNewestMessage = originalTarget === null && (!large || renderedRevision === "" || (!historyState.frozen && distanceFromBottom <= 16));
    // Preserve the actual on-screen row, not just accumulated estimated heights.
    // Fractional text layout and late portrait/reaction changes can otherwise
    // make the virtual anchor disagree with what the player is reading.
    const viewportBounds = large && !followNewestMessage && originalTarget === null
      ? elements.messages.getBoundingClientRect() : null;
    const visibleAnchor = viewportBounds && [...renderedRows.values()].map(row => ({
      element: row.element, bounds: row.element.getBoundingClientRect(),
    })).find(row => row.bounds.height > 0 && row.bounds.bottom > viewportBounds.top && row.bounds.top < viewportBounds.bottom);
    // Do not rely on scrolling hidden rows in compact mode. Its DOM contains
    // exactly the newest two rows in the same oldest-to-newest order as the
    // expanded view.
    const holding = large && !revealHistoryBoundary && scrollIdle.active() && !followNewestMessage && originalTarget === null;
    if (!holding) viewport.settle();
    // Reserve a real row at the history boundary before a request starts.
    // Showing the spinner therefore changes neither layout nor momentum.
    const hasHistoryRow = large && (historyState.hasMore || historyState.loading);
    const historyRowCount = hasHistoryRow ? 1 : 0;
    const targetAnchor = originalTarget !== null ? { id: originalTarget, offset: 0 }
      : visibleAnchor ? { id: BigInt(visibleAnchor.element.dataset.messageId!), offset: viewportBounds!.top - visibleAnchor.bounds.top }
        : virtualAnchor;
    originalTarget = null;
    // Mid-swipe, an older page landing above goes past the top instead of
    // moving scrollTop, which would stop the swipe; it settles once idle.
    const heldTop = holding ? viewport.restore(targetAnchor, previousScrollTop) : 0;
    const viewportRows = allMessages.map((row, index) => ({
      id: row.id,
      estimatedHeight: groupedFlags[index] ? 44 : 96,
    }));
    viewport.select(hasHistoryRow ? [{ id: historyRowId, estimatedHeight: historyRowHeight }, ...viewportRows] : viewportRows, elements.messages.clientWidth || 0);
    if (holding) viewport.preserve(targetAnchor, heldTop);
    const windowTop = viewport.restore(targetAnchor, previousScrollTop);
    const windowRange = viewport.window(windowTop, elements.messages.clientHeight || 600, followNewestMessage);
    const messages = large ? allMessages.slice(Math.max(0, windowRange.start - historyRowCount), Math.max(0, windowRange.end - historyRowCount)) : allMessages.slice(-2);
    const showHistoryRow = hasHistoryRow && windowRange.start === 0;
    if (large) setSpacers(windowRange);
    renderedRevision = revision;
    nextExpiryAt = expiresAt;
    renderedViewKey = viewKey; renderedSource = allMessages; renderedMessages = messages;
    // Social refreshes and incoming messages must not detach unchanged image
    // elements: recreating them makes gender/power icons flash while repainting.
    const nextRows = new Map<string, { signature: string; element: HTMLDivElement }>();
    const newlyRendered = new Set<bigint>();
    const muted = muteDisplay.isMuted();
    for (const message of messages) {
      const presented = presentChatMessage({
        coop, identity, channel, conversationKey: activeConvKey, large, message,
        grouped: groupedIndex.get(message.id) ?? false, namePrefix: playerNamePrefix(message.sender),
        reactionOverrides: reactions.overrides, localReactions: reactions.local,
      });
      const previous = renderedRows.get(presented.rowKey);
      if (previous?.signature === presented.signature) { nextRows.set(presented.rowKey, previous); continue; }
      newlyRendered.add(message.id);
      const line = createChatRowElement({
        message,
        presented,
        channel,
        large,
        localIdentity: identity,
        isMuted: muted,
        applyAvatarFrame,
        applyProfileIcon,
        onExpand: () => setLarge(true),
        onOpenPlayer,
        onOpenActions: target => messageActions.open(target),
        onToggleReaction: (target, reaction) => { void reactions.toggleQuick(target, reaction); },
        applyGuildCrests: (node, reportKey) => guildCrests(node, reportKey),
      });
      nextRows.set(presented.rowKey, { signature: presented.signature, element: line });
    }
    const ordered = !large && !ageOk() ? [ageLine] : large ? [topSpacer, ...(showHistoryRow ? [historyRow] : []), ...[...nextRows.values()].map(row => row.element), bottomSpacer] : [...nextRows.values()].map(row => row.element);
    const retained = new Set(ordered);
    for (const child of [...elements.messages.children]) {
      if (!retained.has(child as HTMLDivElement)) child.remove();
    }
    let cursor = elements.messages.firstElementChild;
    for (const element of ordered) {
      if (element !== cursor) elements.messages.insertBefore(element, cursor);
      cursor = element.nextElementSibling;
    }
    // Keep only displayed rows, including when switching channels or accounts.
    renderedRows = nextRows;
    if (large) {
      const toMeasure: { id: bigint; height: number }[] = [];
      if (hasHistoryRow && !viewport.hasMeasured(historyRowId)) toMeasure.push({ id: historyRowId, height: historyRowHeight });
      for (const message of messages) {
        if (!newlyRendered.has(message.id) && viewport.hasMeasured(message.id)) continue;
        const element = nextRows.get(`${identity}:${activeConvKey}:${large}:${message.id}`)?.element;
        const height = element?.getBoundingClientRect().height || element?.offsetHeight || 0;
        if (height > 0) toMeasure.push({ id: message.id, height });
      }
      if (toMeasure.length) setSpacers(viewport.measure(toMeasure));
    }
    if (large && !followNewestMessage && scrollIdle.active() && !revealHistoryBoundary) {
      setSpacers(viewport.preserve(targetAnchor, windowTop));
      if (viewport.shifted() && !settlingViewport) {
        settlingViewport = true;
        void scrollIdle.wait().then(() => {
          settlingViewport = false;
          if (large && enabled && viewport.shifted()) { viewportRevision++; refresh(); }
        });
      }
    }
    // Restore only when the anchor actually moved. Even assigning the current
    // scrollTop can interfere with native momentum scrolling on mobile.
    const scrollHeight = elements.messages.scrollHeight || 0;
    const heightChange = scrollHeight - previousScrollHeight;
    const retainedAnchor = visibleAnchor && nextRows.get(`${identity}:${conversationKey()}:${large}:${visibleAnchor.element.dataset.messageId}`)?.element;
    const desiredTop = followNewestMessage
      ? Math.max(0, scrollHeight - (elements.messages.clientHeight || 0))
      : retainedAnchor ? Math.max(0, elements.messages.scrollTop + retainedAnchor.getBoundingClientRect().top - visibleAnchor!.bounds.top)
      : Math.max(0, large ? viewport.restore(targetAnchor, previousScrollTop + Math.min(0, heightChange)) : previousScrollTop + Math.min(0, heightChange));
    if (Math.abs((elements.messages.scrollTop || 0) - desiredTop) > .5) elements.messages.scrollTop = desiredTop;
    lastScrollTop = elements.messages.scrollTop || 0;
    atLatest = followNewestMessage || (elements.messages.scrollHeight || 0) - (elements.messages.clientHeight || 0) - lastScrollTop <= 16;
    refreshLatestButton();
  }

  function init() {
    messageActions.init();
    // Capture scrolling from messages and the conversation list, including
    // momentum after the finger lifts. No layout reads or per-event timers.
    // Scrolling and typing both keep the game behind chat at 60fps instead of
    // its idle 30fps, so typing feels as smooth as scrolling.
    const noteInteraction = () => {
      if ((large || quick.active()) && enabled) interactionUntil = performance.now() + 2_000;
    };
    for (const event of ["scroll", "wheel", "touchmove", "pointerdown", "keydown", "input"]) {
      elements.panel.addEventListener(event, noteInteraction, { capture: true, passive: true });
    }
    channelPicker.root.insertBefore(guildRequests.tabs, channelPicker.root.querySelector(".chat-channel-status"));
    channelPicker.addToNavigation(playersOnline.button);
    elements.panel.insertBefore(playersOnline.root, elements.messages);
    elements.panel.insertBefore(guildRequests.root, elements.messages);
    elements.panel.insertBefore(channelPicker.root, elements.messages);
    elements.panel.insertBefore(channelPicker.conversations, elements.messages);
    elements.form.append(latestButton);
    elements.panel.append(unreadBadge, privateDot);
    document.addEventListener("visibilitychange", refresh);
    latestButton.addEventListener("click", () => {
      scrolledUpSeenId = null;
      if (history.state().frozen || history.state().detached) void loadHistory(true);
      else {
        elements.messages.scrollTop = elements.messages.scrollHeight;
        atLatest = true;
        refreshLatestButton();
      }
    });
    elements.messages.addEventListener("scroll", () => {
      scrollIdle.activity();
      if (scrollFrame || !large || !enabled || (channel === "private" && !privatePeer)) return;
      scrollFrame = true;
      requestAnimationFrame(() => {
        scrollFrame = false;
        if (!large || !enabled || (channel === "private" && !privatePeer)) return;
        if (!elements.panel.classList.contains("is-scrolling")) {
          elements.panel.classList.add("is-scrolling");
          void scrollIdle.wait().then(() => elements.panel.classList.remove("is-scrolling"));
        }
        const top = elements.messages.scrollTop;
        const scrollingUp = top < lastScrollTop;
        lastScrollTop = top;
        const distance = elements.messages.scrollHeight - elements.messages.clientHeight - top;
        atLatest = distance <= 16;
        if (!atLatest) {
          if (scrolledUpSeenId === null) scrolledUpSeenId = maxChatMessageId(currentMessages());
          history.freeze(currentMessages());
        } else if (!history.state().detached) {
          scrolledUpSeenId = null;
        }
        refreshLatestButton();
        if (viewport.needsRender(top, elements.messages.clientHeight || 600) || (top <= 0 && viewport.shifted())) { viewportRevision++; refresh(); }
        // Fetch the older page well before the top, so a swipe up never meets the end.
        const historyNow = history.state();
        if (scrollingUp && historyNow.hasMore && !historyNow.loading && viewport.rowsAbove(top) < HISTORY_PREFETCH_ROWS) void loadHistory();
        else if (atLatest && history.state().frozen && !history.state().detached && !history.state().loading) void loadHistory(true);
        else if (atLatest) refresh();
      });
    }, { passive: true });
    elements.messages.addEventListener("touchstart", () => scrollIdle.touchStart(), { passive: true });
    for (const event of ["touchend", "touchcancel"]) {
      elements.messages.addEventListener(event, () => scrollIdle.touchEnd(), { passive: true });
    }
    elements.messages.addEventListener("wheel", () => scrollIdle.activity(), { passive: true });
    // A phone finishes laying out a rotation after "resize" fires, so rows can be
    // measured mid-turn and keep the wrong heights (squished together). Measure
    // again once the rotation settles.
    let settleTimer = 0;
    const relayout = () => {
      if (!large) return;
      viewportRevision++; refresh();
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => { if (large) { viewportRevision++; refresh(); } }, 400);
    };
    window.addEventListener("resize", relayout);
    window.addEventListener("orientationchange", relayout);
    window.visualViewport?.addEventListener("resize", relayout);
    elements.toggle.addEventListener("click", () => {
      enabled = !enabled;
      updateVisibility();
    });
    elements.header.addEventListener("pointerup", (event) => {
      if (event.target instanceof Element && event.target.closest("button")) return;
      toggleLarge();
    });
    elements.panel.addEventListener("click", (event) => {
      if (large || elements.form.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setLarge(true);
    }, { capture: true });
    elements.panel.addEventListener(QUICK_CHAT_EVENT, () => {
      if (large || !enabled) return;
      if (!ageOk() || (channel === "private" && !privatePeer)) return setLarge(true);
      quick.open(channel === "private" ? privatePeer : channel === "guild" ? "Guild" : "World");
    });
    elements.sizeToggle.addEventListener("click", toggleLarge);
    elements.backButton.addEventListener("click", (event) => {
      event.stopPropagation();
      if (quick.active()) quick.close();
      else if (playersOnline.isOpen()) playersOnline.close();
      else if (channel === "private" && privatePeer) channelPicker.select("private", "");
      else setLarge(false);
    });
    elements.form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const message = elements.input.value.trim();
      if (!message) {
        if (quick.active()) {
          elements.input.value = "";
          quick.close();
        }
        return;
      }
      if (!enabled || !ageOk() || submitting || muteDisplay.isMuted()) return;
      if (Date.now() < chatCooldownUntil) {
        showMessage(`CHAT READY IN ${Math.ceil((chatCooldownUntil - Date.now()) / 1000)}S`, "#ffdb84");
        return;
      }
      const bugCommand = channel === "public" ? /^\/bug(?:\s|$)/i.exec(message) : null;
      if (bugCommand && !message.slice(bugCommand[0].length).trim()) {
        showMessage("USE /BUG FOLLOWED BY A DESCRIPTION", "#ff9b91");
        return;
      }
      const coop = getCoop();
      if (channel === "private" && !privatePeer) {
        showMessage("CHOOSE A PLAYER TO MESSAGE", "#ff9b91");
        return;
      }
      if (channel === "guild" && !coop?.social?.currentGuild()) {
        showMessage("JOIN A GUILD TO CHAT WITH MEMBERS", "#ff9b91");
        return;
      }
      const quickSession = quick.session();
      const sentConversation = conversationKey();
      const sentIdentity = sessionIdentity;
      const generation = ++submissionGeneration;
      const replyTarget = pendingReply;
      const replyId = replyTarget?.id ?? 0n;
      const sentChannel = channel;
      const sentPeer = privatePeerIdentity || privatePeer;
      submitting = true;
      muteDisplay.expectStrike();
      // Optimistically clear input & show a local pending row immediately so sending feels instant.
      let optimisticEntry: { conversationKey: string; message: ChatMessage } | null = null;
      if (drafts.get(sentConversation)?.trim() === message) drafts.delete(sentConversation);
      elements.input.value = "";
      elements.input.style.height = "28px";
      setPendingReply(null);
      if (!bugCommand && sentIdentity) {
        const sender = inferLocalChatSender([...currentMessages(), ...(coop?.chatMessages?.() ?? []), ...(coop?.social?.guildMessages() ?? [])], sentIdentity, coop?.playerGender);
        optimisticEntry = {
          conversationKey: sentConversation,
          message: {
            id: nextPendingId--,
            sender: sentIdentity,
            senderName: sender.senderName,
            message,
            replayId: 0n,
            powerLevel: sender.powerLevel,
            senderGender: sender.senderGender,
            moderated: false,
            replyToMessageId: replyId,
            replyToSenderName: replyTarget?.senderName ?? "",
            replyToMessage: replyTarget?.message ?? "",
            sentAtMs: Date.now(),
            pending: true,
          },
        };
        pendingMessages.push(optimisticEntry);
        pendingRevision++;
        atLatest = true;
        scrolledUpSeenId = null;
      }
      startChatCooldown();
      refresh();
      let result: { ok: boolean; error?: string } | undefined;
      try {
        result = sentChannel === "public" ? await coop?.sendChatMessage?.(message, replyId)
          : sentChannel === "guild" ? await coop?.social?.sendGuildMessage(message, replyId)
          : await coop?.social?.sendPrivateMessage(sentPeer, message, replyId);
      } catch {
        result = { ok: false, error: "MESSAGE FAILED" };
      } finally {
        if (optimisticEntry) {
          const index = pendingMessages.indexOf(optimisticEntry);
          if (index >= 0) { pendingMessages.splice(index, 1); pendingRevision++; }
        }
        if (generation === submissionGeneration) {
          submitting = false;
          updateChatCooldown();
        }
      }
      if (generation !== submissionGeneration || sentIdentity !== (getCoop()?.localIdentity?.() ?? "")) return;
      if (!result?.ok) {
        chatCooldownUntil = 0;
        updateChatCooldown();
        if (conversationKey() === sentConversation && !elements.input.value.trim()) {
          elements.input.value = message;
          if (replyTarget) setPendingReply(replyTarget);
        }
        refresh();
        showMessage(result?.error || "MESSAGE FAILED", "#ff9b91");
        return;
      }
      if (quickSession && quickSession === quick.session() && !elements.input.value) quick.close();
      refresh();
      if (bugCommand) showMessage("BUG REPORT SENT", "#c9f5c2");
    });
    elements.replyCancelButton.addEventListener("click", () => setPendingReply(null, true));
    bindChatInput(elements.input, elements.form);
    updateVisibility();
    updateHeight();
    updateChatCooldown();
    refresh();
  }

  function openPrivate(username: string, identity?: string) {
    if (!username.trim()) return;
    enabled = true;
    updateVisibility();
    channelPicker.select("private", username, identity);
    setLarge(true);
  }

  return {
    init,
    refresh,
    openPrivate,
    minimize: () => { if (large) setLarge(false); else quick.close(); },
    open: () => setLarge(true),
    isMaximized: () => large,
    isInteracting: () => (large || quick.active()) && enabled && performance.now() < interactionUntil,
  };
}
