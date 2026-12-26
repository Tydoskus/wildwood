import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { launchUpdate } from "../../src/app/launch-update";
import { nativeUpdates, signalNativeBootReady } from "../../src/app/native-updates";
import { OTA_RUNTIME, OTA_SAVE_FORMAT } from "../../shared/ota-update";
import { installNativeUpdates } from "./ota-updates";

const bridge = vi.hoisted(() => ({
  ready: vi.fn(async () => ({ currentBundleId: null, previousBundleId: null, rollback: false })),
  getCurrentBundle: async () => ({ bundleId: null }),
  getBlockedBundles: async () => ({ bundleIds: [] }), getBundles: async () => ({ bundleIds: [] }),
  addListener: vi.fn(async (_name: string, _listener: (e: { bundleId: string; downloadedBytes: number; totalBytes: number }) => void) => {}),
  downloadBundle: vi.fn(async () => {}), setNextBundle: vi.fn(async () => {}), reload: vi.fn(async () => {}),
}));
vi.mock("@capawesome/capacitor-live-update", () => ({ LiveUpdate: bridge }));
vi.mock("@capacitor/app", () => ({ App: { getInfo: async () => ({ build: "743" }), addListener: vi.fn() } }));
vi.mock("./ota-signature", () => ({ verifyOtaEnvelope: (envelope: { payload: unknown }) => envelope.payload }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) });
  const payload = { schema: 1, channel: "production", platform: "android", sequence: 1,
    runtime: OTA_RUNTIME, saveFormat: OTA_SAVE_FORMAT, minBuild: 743, maxBuild: 743,
    bundle: { id: "test", url: "https://example.com/test.zip", checksum: "a".repeat(64), signature: "a".repeat(128) } };
  vi.stubGlobal("fetch", async () => ({ ok: true, text: async () => JSON.stringify({ payload }) }));
});

afterEach(() => {
  launchUpdate()?.finish();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("reports native bytes and restarts exactly once into the staged production bundle before sign-in", async () => {
  installNativeUpdates("android");
  const gate = launchUpdate()!;
  const states = vi.fn();
  gate.subscribe(states);
  bridge.downloadBundle.mockImplementationOnce(async () => {
    bridge.addListener.mock.calls[0][1]({ bundleId: "test", downloadedBytes: 7, totalBytes: 10 });
    expect(bridge.setNextBundle).not.toHaveBeenCalled();
    expect(bridge.reload).not.toHaveBeenCalled();
  });
  signalNativeBootReady();
  signalNativeBootReady();
  await vi.advanceTimersByTimeAsync(1);
  expect(bridge.ready).toHaveBeenCalledOnce();
  expect(states).toHaveBeenCalledWith({ phase: "downloading", percent: 70 });
  expect(states).toHaveBeenLastCalledWith({ phase: "installing", percent: 100 });
  expect(bridge.setNextBundle).toHaveBeenCalledWith({ bundleId: "test" });
  expect(bridge.reload).toHaveBeenCalledOnce();
  expect(gate.active()).toBe(true);
  // A stuck WebView reload must still let the installed app open.
  await vi.advanceTimersByTimeAsync(5100);
  expect(gate.active()).toBe(false);
});

it("opens the installed game after a stall and leaves any late bundle for a manual restart", async () => {
  let finish!: () => void;
  bridge.downloadBundle.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  installNativeUpdates("android");
  const gate = launchUpdate()!;
  signalNativeBootReady();
  await vi.advanceTimersByTimeAsync(15_100);
  expect(gate.active()).toBe(false);
  finish();
  await vi.advanceTimersByTimeAsync(1);
  expect(nativeUpdates()?.snapshot().pending).toBe("test");
  expect(bridge.reload).not.toHaveBeenCalled();
});

it("releases the account screen on download failure and leaves iOS ungated", async () => {
  bridge.downloadBundle.mockRejectedValueOnce(new Error("offline"));
  installNativeUpdates("android");
  signalNativeBootReady();
  await vi.advanceTimersByTimeAsync(1);
  expect(launchUpdate()).toBeUndefined();
  expect(bridge.reload).not.toHaveBeenCalled();
  expect(bridge.setNextBundle).not.toHaveBeenCalled();
  installNativeUpdates("ios");
  expect(launchUpdate()).toBeUndefined();
});
