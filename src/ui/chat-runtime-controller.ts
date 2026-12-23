import { requiredElement, requiredSelector } from "../game/runtime/dom";
import { createChatController } from "./chat";
import { createChatAgeGate } from "./chat-age-gate";

type ChatOptions = Parameters<typeof createChatController>[0];

export function createChatRuntimeController(options: Pick<ChatOptions, "getCoop" | "showMessage" | "onOpenPlayer" | "mapName"> & {
  openReplay: (replayId: bigint) => void;
  onLayoutChange?: () => void;
}) {
  // Chat asks the age the first time it opens; 13 and older opens it straight after.
  const ageGate = createChatAgeGate({
    verifyAge: async age => options.getCoop()?.verifyAge?.(age),
    onVerified: () => chat.open(),
  });
  const chat = createChatController({
    onAgeCheck: ageGate.open,
    elements: {
      toggle: requiredElement<HTMLButtonElement>("chatToggle"),
      panel: requiredElement("chatPanel"),
      header: requiredSelector("#chatPanel .chat-header"),
      sizeToggle: requiredElement<HTMLButtonElement>("chatSizeToggle"),
      messages: requiredElement("chatMessages"),
      form: requiredElement<HTMLFormElement>("chatForm"),
      input: requiredElement<HTMLTextAreaElement>("chatInput"),
      replyComposer: requiredElement("chatReplyComposer"),
      replyComposerName: requiredElement("chatReplyComposerName"),
      replyComposerPreview: requiredElement("chatReplyComposerPreview"),
      replyCancelButton: requiredElement<HTMLButtonElement>("chatReplyCancelBtn"),
      backButton: requiredElement<HTMLButtonElement>("chatBackBtn"),
      sendButton: requiredElement<HTMLButtonElement>("chatSendBtn"),
      messageActions: {
        layer: requiredElement("chatMessageActions"),
        backdrop: requiredElement<HTMLButtonElement>("chatMessageActionsBackdrop"),
        sheet: requiredElement("chatMessageActionSheet"),
        drag: requiredElement("chatMessageActionDrag"),
        reactions: requiredElement("chatMessageReactions"),
        title: requiredElement("chatMessageActionTitle"),
        preview: requiredElement("chatMessageActionPreview"),
        menu: requiredElement("chatMessageActionMenu"),
        watchReplayButton: requiredElement<HTMLButtonElement>("chatMessageWatchReplayBtn"),
        copyButton: requiredElement<HTMLButtonElement>("chatMessageCopyBtn"),
        originalButton: requiredElement<HTMLButtonElement>("chatMessageOriginalBtn"),
        directMessageButton: requiredElement<HTMLButtonElement>("chatMessageDirectMessageBtn"),
        replyButton: requiredElement<HTMLButtonElement>("chatMessageReplyBtn"),
        reportButton: requiredElement<HTMLButtonElement>("chatMessageReportBtn"),
        reportForm: requiredElement<HTMLFormElement>("chatMessageReportForm"),
        reportReasons: requiredElement("chatMessageReportReasons"),
        reportBackButton: requiredElement<HTMLButtonElement>("chatMessageReportBackBtn"),
        reportSubmitButton: requiredElement<HTMLButtonElement>("chatMessageReportSubmitBtn"),
      },
    },
    getCoop: options.getCoop,
    showMessage: options.showMessage,
    onOpenReplay: options.openReplay,
    onOpenPlayer: options.onOpenPlayer,
    mapName: options.mapName,
    onLayoutChange: options.onLayoutChange,
  });

  // Subscription bursts share one paint; gameplay updates never synchronously
  // rebuild chat while the browser is handling a key or scroll event.
  let refreshQueued = false;
  function requestRefresh() {
    if (refreshQueued) return;
    refreshQueued = true;
    requestAnimationFrame(() => { refreshQueued = false; chat.refresh(); });
  }

  function init() {
    chat.init();
    window.setInterval(() => { if (!document.hidden) requestRefresh(); }, 1_000);
  }

  return {
    init,
    refresh: chat.refresh,
    requestRefresh,
    minimize: chat.minimize,
    openPrivate: chat.openPrivate,
    isMaximized: chat.isMaximized,
    isInteracting: chat.isInteracting,
  };
}
