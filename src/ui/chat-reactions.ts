import { CHAT_REACTIONS, chatReactionCounts, type ChatReaction, type ChatReactionState } from "../../shared/chat-reactions";
import type { ChatMessageActionTarget } from "./chat-message-actions";

export type ChatReactionRenderOptions = {
  active?: ReadonlySet<ChatReaction>;
  onToggle?: (reaction: ChatReaction) => void;
};

export function createChatReactionCache(deps: {
  getOwner: () => string;
  load: (channel: "public" | "social", id: bigint) => Promise<ChatReactionState>;
  set: (channel: "public" | "social", id: bigint, reaction: ChatReaction, active: boolean) => Promise<void>;
  onChange: () => void;
  onError: (message: string) => void;
}) {
  const overrides = new Map<string, { source: string | undefined; value: string }>();
  const local = new Map<string, Set<ChatReaction>>();
  const busy = new Set<string>();
  let revision = 0;

  function applyState(channelName: "public" | "social", id: bigint, sourceJson: string | undefined, state: ChatReactionState) {
    const key = `${channelName}:${id}`;
    local.set(key, new Set(state.selected));
    if (local.size > 500) local.delete(local.keys().next().value!);
    overrides.set(key, { source: sourceJson, value: JSON.stringify(state.counts) });
    if (overrides.size > 500) overrides.delete(overrides.keys().next().value!);
    revision++;
  }

  async function toggleQuick(target: ChatMessageActionTarget, reaction: ChatReaction) {
    const owner = deps.getOwner();
    if (!owner) return;
    const channelName = target.channel ?? "public";
    const key = `${channelName}:${target.id}`;
    const busyKey = `${key}:${reaction}`;
    if (busy.has(busyKey)) return;
    busy.add(busyKey);
    try {
      let currentSelected = local.get(key);
      let baseJson = overrides.get(key)?.value ?? target.reactionCountsJson;
      if (!currentSelected) {
        const initial = await deps.load(channelName, target.id);
        if (owner !== deps.getOwner()) return;
        applyState(channelName, target.id, target.reactionCountsJson, initial);
        currentSelected = local.get(key)!;
        baseJson = JSON.stringify(initial.counts);
      }
      const nextActive = !currentSelected.has(reaction);
      const nextSelected = new Set(currentSelected);
      if (nextActive) nextSelected.add(reaction);
      else nextSelected.delete(reaction);
      const nextCounts = { ...chatReactionCounts(baseJson) };
      const updated = (nextCounts[reaction] ?? 0) + (nextActive ? 1 : -1);
      if (updated > 0) nextCounts[reaction] = updated;
      else delete nextCounts[reaction];
      local.set(key, nextSelected);
      overrides.set(key, { source: target.reactionCountsJson, value: JSON.stringify(nextCounts) });
      revision++;
      deps.onChange();
      await deps.set(channelName, target.id, reaction, nextActive);
      const state = await deps.load(channelName, target.id);
      if (owner !== deps.getOwner()) return;
      applyState(channelName, target.id, target.reactionCountsJson, state);
      deps.onChange();
    } catch (error) {
      overrides.delete(key);
      local.delete(key);
      revision++;
      deps.onChange();
      deps.onError(error instanceof Error ? error.message : "Could not update reaction.");
    } finally {
      busy.delete(busyKey);
    }
  }

  return {
    overrides,
    local,
    revision: () => revision,
    applyState,
    toggleQuick,
    clear() { overrides.clear(); local.clear(); busy.clear(); },
  };
}

export function appendChatReactions(bubble: HTMLElement, countsJson: string | undefined, options?: ChatReactionRenderOptions) {
  const counts = chatReactionCounts(countsJson);
  const visible = Object.keys(counts).flatMap(id => CHAT_REACTIONS.filter(reaction => reaction.id === id));
  if (!visible.length) return;
  bubble.classList.add("has-reactions");
  const reactions = document.createElement("span");
  reactions.className = "chat-bubble-reactions";
  for (const { id, emoji, image, label } of visible) {
    const count = counts[id]!;
    const active = Boolean(options?.active?.has(id));
    const item = document.createElement(options?.onToggle ? "button" : "span");
    item.className = active ? "chat-bubble-reaction is-active" : "chat-bubble-reaction";
    item.dataset.reaction = id;
    item.setAttribute("aria-label", `${label}: ${count}`);
    if (options?.onToggle) {
      const btn = item as HTMLButtonElement;
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(active));
      btn.addEventListener("click", event => {
        event.stopPropagation();
        options.onToggle?.(id);
      });
    }
    const icon = document.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    if (image) {
      const art = document.createElement("img"); art.src = image; art.alt = ""; art.draggable = false; icon.append(art);
    } else icon.textContent = emoji;
    item.append(icon);
    const countLabel = document.createElement("span"); countLabel.className = "chat-reaction-count";
    countLabel.textContent = count > 99 ? "99+" : String(count); countLabel.setAttribute("aria-hidden", "true"); item.append(countLabel);
    reactions.append(item);
  }
  bubble.append(reactions);
}
