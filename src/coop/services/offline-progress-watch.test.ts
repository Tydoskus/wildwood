import { expect, it, vi } from "vitest";
import type { DbConnection } from "../../module_bindings";
import { createOfflineProgressService } from "./offline-progress-watch";

function fixture() {
  const table = (rows: unknown[]) => ({ iter: () => rows.values(), onInsert: vi.fn(), onDelete: vi.fn() });
  const row = { grantedAtMicros: 123n, seconds: 3600, kills: 50 };
  const collect = vi.fn();
  const connection = {
    isActive: true,
    db: { myOfflineProgress: table([row]), myOfflineGatherChoice: table([row]), myOfflineFishingChoice: table([]) },
    reducers: { collectOfflineProgressAs: collect },
    subscriptionBuilder: () => ({
      onApplied(fn: () => void) { fn(); return this; },
      onError() { return this; },
      subscribe: vi.fn(),
    }),
  };
  const client = connection as unknown as DbConnection;
  const service = createOfflineProgressService(() => client, vi.fn());
  const reconnect = () => { connection.isActive = true; service.watch(client, () => true); };
  reconnect();
  return { ...service.api, row, collect, reconnect, connection };
}

it("keeps a disconnected or refused choice pending until collection succeeds", async () => {
  const f = fixture();
  f.connection.isActive = false;
  await expect(f.acknowledgeOfflineProgress("mine")).rejects.toThrow(/Reconnect/);
  expect(f.collect).not.toHaveBeenCalled();
  expect(f.pendingOfflineProgress()?.seconds).toBe(3600);
  f.reconnect();
  f.collect.mockRejectedValueOnce(new Error("Bag full"));
  await expect(f.acknowledgeOfflineProgress("mine")).rejects.toThrow("Bag full");
  expect(f.pendingOfflineProgress()?.seconds).toBe(3600);
  await f.acknowledgeOfflineProgress("mine");
  expect(f.collect).toHaveBeenLastCalledWith({ activity: "mine" });
  expect(f.pendingOfflineProgress()).toBeNull();
  f.reconnect();
  expect(f.pendingOfflineProgress()).toBeNull();
});

it("does not dismiss a newer offer when an older collection finishes", async () => {
  const f = fixture();
  let finish!: () => void;
  f.collect.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  const collecting = f.acknowledgeOfflineProgress("fight");
  f.row.grantedAtMicros++;
  f.reconnect();
  finish();
  await collecting;
  expect(f.pendingOfflineProgress()?.grantedAtMicros).toBe("124");
});
