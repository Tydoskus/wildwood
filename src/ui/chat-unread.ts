type UnreadMessage = { id: bigint; sender: string; sentAtMs: number };
type Cursor = { latestId: bigint; count: number };
export type ChatUnreadCounts = { world: number; guild: number; private: number; conversations: Map<string, number> };

export function formatChatUnreadCount(count: number) {
  return count > 99 ? "+99" : count > 0 ? String(count) : "";
}

/** The first sync establishes a baseline. Later syncs must also count messages received while away.
 * Store a cursor and count per peer on this device, never message text. */
function privateInbox(identity: string, now: number) {
  const key = `wildstat-private-unread-v1:${identity}`;
  const cursors = new Map<string, Cursor>();
  let since = now, dirty = true;
  if (identity) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (saved && Number.isSafeInteger(saved.since) && saved.since > 0 && Array.isArray(saved.peers)) {
        since = saved.since;
        for (const [peer, id, count] of saved.peers) {
          if (typeof peer === "string" && /^\d{1,20}$/.test(id) && Number.isSafeInteger(count) && count >= 0) {
            cursors.set(peer, { latestId: BigInt(id), count });
          }
        }
        dirty = false;
      }
    } catch { /* Private browsing can disable storage. Keep the in-memory cursors. */ }
  }
  return {
    identity,
    collect(peer: string, rows: UnreadMessage[], reading: boolean) {
      const old = cursors.get(peer);
      let latestId = old?.latestId ?? 0n, count = old?.count ?? 0;
      for (const row of rows) {
        if (row.id <= (old?.latestId ?? 0n)) continue;
        if (row.sender !== identity && (old || row.sentAtMs >= since)) count++;
        if (row.id > latestId) latestId = row.id;
      }
      if (reading) count = 0;
      if (latestId && (latestId !== old?.latestId || count !== old.count)) {
        cursors.set(peer, { latestId, count });
        dirty = true;
      }
      return count;
    },
    save() {
      if (!identity || !dirty) return;
      dirty = false;
      try {
        const peers = [...cursors].map(([peer, { latestId, count }]) => [peer, String(latestId), count]);
        localStorage.setItem(key, JSON.stringify({ since, peers }));
      } catch { /* The live session still works without storage. */ }
    },
  };
}

/** Public and guild history stay quiet on connect. Private conversations keep their own cursors. */
export function createChatUnreadTracker(startedAtMs = Date.now()) {
  let initialized = false;
  let hydrateGuild = false;
  let inbox: ReturnType<typeof privateInbox> | undefined;
  const channels = new Map<string, Cursor>();
  return {
    reset(now = Date.now()) {
      startedAtMs = now;
      initialized = false;
      hydrateGuild = false;
      channels.clear();
    },
    resetGuild() {
      channels.delete("guild");
      hydrateGuild = true;
    },
    refresh(localIdentity: string, guild: UnreadMessage[], conversations: Map<string, UnreadMessage[]>, readConversation: string | null, world: UnreadMessage[] = []): ChatUnreadCounts {
      const collect = (key: string, rows: UnreadMessage[]) => {
        const state = channels.get(key) ?? { latestId: 0n, count: 0 };
        let latestId = state.latestId;
        for (const row of rows) {
          if (initialized && !(key === "guild" && hydrateGuild) && row.id > state.latestId && row.sender !== localIdentity && row.sentAtMs >= startedAtMs) state.count++;
          if (row.id > latestId) latestId = row.id;
        }
        state.latestId = latestId;
        if (readConversation === key) state.count = 0;
        channels.set(key, state);
      };
      collect("world", world);
      collect("guild", guild);
      hydrateGuild = false;
      if (localIdentity !== inbox?.identity) inbox = privateInbox(localIdentity, startedAtMs);
      initialized = true;
      const counts: ChatUnreadCounts = { world: channels.get("world")?.count ?? 0, guild: channels.get("guild")?.count ?? 0, private: 0, conversations: new Map() };
      // Only listed conversations count: one that left the list (an expired duel result, a blocked player)
      // can no longer be opened to clear it. Its cursor is kept, so a reconnect does not count it again.
      for (const [identity, rows] of conversations) {
        const count = inbox.collect(identity, rows, readConversation === `private:${identity}`);
        counts.private += count;
        if (count) counts.conversations.set(identity, count);
      }
      inbox.save();
      return counts;
    },
  };
}
