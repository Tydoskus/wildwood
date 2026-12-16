import { afterEach, expect, it, vi } from "vitest";
import { createChatUnreadTracker } from "./chat-unread";

afterEach(() => vi.unstubAllGlobals());

function device() {
  const storage = new Map<string, string>();
  const setItem = vi.fn((key: string, value: string) => storage.set(key, value));
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem });
  return setItem;
}

const dm = (id: bigint, sentAtMs: number, sender = "Moss") => ({ id, sentAtMs, sender });

it("keeps unread private chats across restarts and counts messages received while away exactly once", () => {
  const write = device();
  const first = createChatUnreadTracker(100);
  const history = dm(1n, 80), live = dm(2n, 130), away = dm(3n, 180);
  const peers = new Map([["Moss", [history]]]);
  expect(first.refresh("Ann", [], peers, null).private).toBe(0);
  peers.set("Moss", [history, live]);
  expect(first.refresh("Ann", [], peers, null).private).toBe(1);

  const next = createChatUnreadTracker(300);
  expect(next.refresh("Ann", [], new Map(), null).private).toBe(0);
  peers.set("Moss", [live, away]);
  peers.set("River", [dm(4n, 250, "River")]);
  expect(next.refresh("Ann", [], peers, "world").private).toBe(3);
  write.mockClear();
  expect(next.refresh("Ann", [], peers, null).private).toBe(3);
  expect(write).not.toHaveBeenCalled();
  expect(next.refresh("Ann", [], peers, "private:Moss").conversations).toEqual(new Map([["River", 1]]));
  const reload = createChatUnreadTracker(500);
  expect(reload.refresh("Ann", [], peers, null).private).toBe(1);
  expect(reload.refresh("Ann", [], peers, "private:River").private).toBe(0);
  expect(createChatUnreadTracker(600).refresh("Ann", [], peers, null).private).toBe(0);
});

it("separates characters and ignores outgoing messages, including when the device clock runs ahead", () => {
  device();
  const tracker = createChatUnreadTracker(1000);
  const peers = new Map([["Moss", [dm(1n, 100)]]]);
  tracker.refresh("Ann", [], peers, null);
  peers.set("Moss", [dm(2n, 200, "Ann"), dm(3n, 210)]);
  expect(tracker.refresh("Ann", [], peers, null).private).toBe(1);
  tracker.reset(1100);
  expect(tracker.refresh("River", [], peers, null).private).toBe(0);
  tracker.reset(1200);
  expect(tracker.refresh("Ann", [], peers, null).private).toBe(1);
});
