import { beginLaunchUpdate } from '../../src/app/launch-update';
import { verifyOtaEnvelope } from './ota-signature';
import { App } from '@capacitor/app';
import { LiveUpdate } from '@capawesome/capacitor-live-update';
import { applyAtLaunch, clearBootFailure, createOtaController, recordBootFailure } from './ota-controller';
import { OTA_RUNTIME, OTA_SAVE_FORMAT, type SignedOtaManifest } from '../../shared/ota-update';
import { whenAccountRenewalSettled } from '../../src/app/account-renewal-flag';
import { getNativeOtaReloadHooks, type NativeUpdateBridge } from '../../src/app/native-updates';
import publicKey from '../ota/public-key.json';
const RESTARTED_FOR = 'wildstat.ota.restartedFor';
const MANIFEST_TIMEOUT_MS = 15_000;
export function installNativeUpdates(platform: 'ios' | 'android') {
  let bootReady = false, gameStarting = false, recovering = false, restarting = false, bootFailed = false;
  const launchedAt = Date.now();
  const launch = platform === 'android' ? beginLaunchUpdate() : undefined;
  let confirming = false;
  /** Restarts into the downloaded update after draining gameplay saves and any SpacetimeAuth token renewal. */
  async function applyNow(atLaunch = false) {
    if (restarting) return;
    const pending = controller?.snapshot().pending;
    if (!pending) return;
    restarting = true;
    try {
      const hooks = getNativeOtaReloadHooks();
      if (hooks) {
        const ready = await hooks.prepareReload(pending).catch(() => false);
        if (!ready) return;
      }
      // Never reload mid-renewal: that loses the replacement refresh token SpacetimeAuth just issued.
      await whenAccountRenewalSettled();
      // A slow bridge may have handed control to the account shell while we were waiting.
      if (atLaunch && (bootFailed || (launch && !launch.active()) || getNativeOtaReloadHooks()?.isPlaying())) return;
      if (atLaunch) launch?.update({ phase: 'installing', percent: 100 });
      try { localStorage.setItem(RESTARTED_FOR, pending); } catch { /* Still restart. */ }
      await LiveUpdate.reload();
      return true;
    } finally {
      restarting = false;
    }
  }
  async function recoverFailedBoot() {
    if (!controller || recovering) return;
    recovering = true;
    try {
      const current = await LiveUpdate.getCurrentBundle();
      if (!current.bundleId) return; // Never reload-loop the installed store app.
      const shouldBlock = recordBootFailure(localStorage, current.bundleId);
      if (shouldBlock) {
        if (!await controller.startupFailed()) return;
        clearBootFailure(localStorage);
      }
      await whenAccountRenewalSettled();
      await LiveUpdate.reload();
    } catch {
      /* Leave the existing startup error visible if native recovery fails. */
    } finally {
      recovering = false;
    }
  }
  window.addEventListener('wildstat:game-boot-start', () => { gameStarting = true; });
  window.addEventListener('wildstat:game-boot-ready', () => { gameStarting = false; clearBootFailure(localStorage); });
  window.addEventListener('wildstat:game-boot-failed', () => { bootFailed = true; void recoverFailedBoot(); });
  window.addEventListener('error', event => {
    // Resource requests and auth/network failures are not evidence of bad game code.
    if (gameStarting && event instanceof ErrorEvent && event.error) { bootFailed = true; void recoverFailedBoot(); }
  });
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let controller: ReturnType<typeof createOtaController> | undefined;
  window.addEventListener('wildstat:boot-ready', () => { bootReady = true; void confirmReady(); });
  async function confirmReady() {
    if (!controller || !bootReady || confirming) return;
    confirming = true;
    let reloading = false;
    try {
      await controller.ready();
      await controller.check();
      let restartedFor: string | null = null;
      try { restartedFor = localStorage.getItem(RESTARTED_FOR); } catch { /* Treated as never restarted. */ }
      const playing = Boolean(getNativeOtaReloadHooks()?.isPlaying());
      if ((!launch || launch.active()) && applyAtLaunch(controller.snapshot(), launchedAt, Date.now(), restartedFor, playing)) {
        reloading = Boolean(await applyNow(true));
      }
    } catch { /* Open the installed game. Native rollback protection remains in force. */ }
    finally {
      confirming = false;
      // On success, wait for WebView navigation. The launch timeout also covers a failed reload.
      if (!reloading) launch?.finish();
    }
  }
  if (launch) {
    void LiveUpdate.addListener('downloadBundleProgress', event => controller?.downloadProgress(event))
      .catch(() => { /* Older builds show an indeterminate bar. */ });
  }
  void App.getInfo().then(info => {
    controller = createOtaController({ bridge: LiveUpdate, storage: localStorage, platform, build: Number(info.build),
      runtime: OTA_RUNTIME, saveFormat: OTA_SAVE_FORMAT,
      verify: envelope => verifyOtaEnvelope(envelope, publicKey.pem),
      fetchManifest: async channel => {
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), MANIFEST_TIMEOUT_MS);
        try {
          const response = await fetch(`https://wildstatmmo.com/ota/${channel}-${platform}.json?t=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache' },
            signal: abort.signal,
          });
          if (response.status === 404) return null;
          if (!response.ok) throw new Error('Update check unavailable; game continues.');
          const data = await response.text();
          if (data.length > 20000) throw new Error('Update announcement too large.');
          return JSON.parse(data) as SignedOtaManifest;
        } finally {
          clearTimeout(timer);
        }
      },
      changed: state => {
        if (state.downloading) launch?.update({ phase: 'downloading', percent: state.percent });
        clearTimeout(retryTimer);
        // Only a transient network/download failure arms a timer. Resume
        // handles backgrounded phones. A retry never interrupts gameplay.
        if (!state.busy && state.retryAt) {
          retryTimer = setTimeout(() => {
            if (!document.hidden && !restarting && !recovering && !bootFailed) void controller?.check();
          }, Math.max(0, state.retryAt - Date.now()));
        }
        window.dispatchEvent(new Event('wildstat:ota-changed'));
      },
    });
    (window as unknown as { wildstatUpdates: NativeUpdateBridge }).wildstatUpdates = { ...controller, applyNow: async () => { await applyNow(); } };
    window.dispatchEvent(new Event('wildstat:ota-available'));
    if (bootFailed) void recoverFailedBoot(); else void confirmReady();
    // No polling while playing, and no reload on resume. Only a throttled check.
    void App.addListener('appStateChange', ({ isActive }) => { if (isActive && !confirming && !bootFailed && bootReady) void controller?.ready().then(() => controller?.check()).catch(() => {}); });
  }).catch(() => launch?.finish());
}
