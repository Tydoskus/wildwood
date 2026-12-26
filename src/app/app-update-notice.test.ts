import { afterEach, describe, expect, it, vi } from "vitest";
import { parseHTML } from "linkedom";
import { beginLaunchUpdate, launchUpdate, showLaunchUpdate } from "./launch-update";
import { installAppUpdateNotice } from "./app-update-notice";
import {
  NATIVE_URGENT_CHECK_MIN_MS,
  requestNativeUpdateCheck,
  setNativeOtaReloadHooks,
  getNativeOtaReloadHooks,
  type NativeUpdateBridge,
  type NativeUpdateState,
} from "./native-updates";

const URGENT_CHECK_KEY = Symbol.for("wildstat.native-ota-urgent-check-at");
const originalWindow = globalThis.window;

afterEach(() => {
  launchUpdate()?.finish();
  vi.useRealTimers();
  delete (globalThis as Record<symbol, unknown>)[URGENT_CHECK_KEY];
  setNativeOtaReloadHooks(null);
  if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window;
  else (globalThis as { window?: unknown }).window = originalWindow;
});

function setupDom(state: NativeUpdateState, overrides: Partial<NativeUpdateBridge> = {}) {
  const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
  const bridge: NativeUpdateBridge = {
    check: vi.fn(async () => {}),
    selectChannel: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
    setDeveloperAccess: vi.fn(),
    snapshot: () => state,
    applyNow: vi.fn(async () => {}),
    ...overrides,
  };
  (window as unknown as { wildstatUpdates?: NativeUpdateBridge }).wildstatUpdates = bridge;
  (globalThis as { window?: unknown }).window = window;
  return { window, document: document as unknown as Document, bridge };
}

describe("app update notice and native OTA bridge helpers", () => {
  it("shows launch progress and hands the loader back to sign-in if a download stalls", async () => {
    vi.useFakeTimers();
    const { document } = parseHTML('<html><body><div id="connectionPanel" hidden><p class="loading-heading">CONNECTING</p><div id="loadingFill"></div><p id="loadingDetail"></p></div><div id="accountChoicePanel"></div></body></html>');
    const launch = beginLaunchUpdate();
    const opened = vi.fn();
    const waiting = showLaunchUpdate(launch, document).then(opened);
    expect(document.getElementById("accountChoicePanel")!.hidden).toBe(true);
    expect(document.getElementById("connectionPanel")!.hidden).toBe(false);
    vi.advanceTimersByTime(4200);
    launch.update({ phase: "downloading", percent: 42 });
    expect(document.getElementById("loadingFill")!.style.width).toBe("42%");
    vi.advanceTimersByTime(14_900);
    expect(opened).not.toHaveBeenCalled();
    launch.update({ phase: "downloading", percent: 42 });
    vi.advanceTimersByTime(100);
    await waiting;
    expect(opened).toHaveBeenCalledOnce();
    expect(document.querySelector(".loading-heading")!.textContent).toBe("CONNECTING");
    expect(launch.active()).toBe(false);
    expect(launchUpdate()).toBeUndefined();
  });
  it("releases startup after a bounded offline check or a completed check", async () => {
    vi.useFakeTimers();
    const offline = beginLaunchUpdate();
    vi.advanceTimersByTime(5000);
    await offline.finished;
    expect(offline.active()).toBe(false);
    const next = beginLaunchUpdate();
    next.finish();
    await next.finished;
    expect(next.active()).toBe(false);
  });
  it("hides restart controls until a background download has been staged", () => {
    const state: NativeUpdateState = { channel: "production", current: "Installed app", pending: null, busy: true, developer: false,
      downloading: true, percent: 17, message: "" };
    const { document, window } = setupDom(state);
    installAppUpdateNotice(document);
    const banner = document.getElementById("appUpdateReadyBanner")!;
    expect(banner.textContent).toContain("17%");
    expect(banner.querySelector("button")!.hidden).toBe(true);
    Object.assign(state, { downloading: false, busy: false, pending: "test-ota" });
    window.dispatchEvent(new window.Event("wildstat:ota-changed"));
    expect(banner.querySelector("button")!.hidden).toBe(false);
  });
  it("installs once per document even when called from both startup and game bundles, and guards Restart against double-taps", async () => {
    let finishApply!: () => void;
    const applyNow = vi.fn(() => new Promise<void>(resolve => { finishApply = resolve; }));
    const { document } = setupDom({
      channel: "production",
      current: "Installed app",
      pending: "android-0.920.0-abc",
      message: "Ready.",
      busy: false,
      developer: false,
    }, { applyNow });

    installAppUpdateNotice(document);
    installAppUpdateNotice(document);

    const banners = document.querySelectorAll("#appUpdateReadyBanner");
    expect(banners).toHaveLength(1);
    const restartBtn = banners[0]!.querySelector("button") as HTMLButtonElement;
    restartBtn.click();
    restartBtn.click();
    expect(applyNow).toHaveBeenCalledTimes(1);
    expect(restartBtn.disabled).toBe(true);

    finishApply();
    await Promise.resolve();
    await Promise.resolve();
    expect(restartBtn.disabled).toBe(false);
  });

  it("rate-limits urgent native update checks across callers while allowing non-urgent checks", () => {
    const { bridge } = setupDom({
      channel: "production",
      current: "Installed app",
      pending: null,
      message: "Up to date.",
      busy: false,
      developer: false,
    });

    expect(requestNativeUpdateCheck(false, 1_000)).toBe(true);
    expect(bridge.check).toHaveBeenLastCalledWith(false);

    expect(requestNativeUpdateCheck(true, 100_000)).toBe(true);
    expect(bridge.check).toHaveBeenLastCalledWith(true);
    expect(requestNativeUpdateCheck(true, 100_000 + NATIVE_URGENT_CHECK_MIN_MS - 1)).toBe(false);
    expect(bridge.check).toHaveBeenCalledTimes(2);

    expect(requestNativeUpdateCheck(true, 100_000 + NATIVE_URGENT_CHECK_MIN_MS)).toBe(true);
    expect(bridge.check).toHaveBeenCalledTimes(3);
  });

  it("shares native OTA reload hooks through globalThis across bundles", () => {
    const hooks = { isPlaying: () => true, prepareReload: async () => true };
    setNativeOtaReloadHooks(hooks);
    expect(getNativeOtaReloadHooks()).toBe(hooks);
    setNativeOtaReloadHooks(null);
    expect(getNativeOtaReloadHooks()).toBeUndefined();
  });
});
