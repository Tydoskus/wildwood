import { installKeepScreenOnSettings } from "./keep-screen-on-settings";
import {
  DEDICATED_GPU_KEY,
  nextWorldRendererSetting,
  worldRendererSetting,
  worldRendererSettingLabel,
  writeWorldRendererSetting,
  type WorldRendererSetting,
} from "../game/runtime/render/gpu-power-preference";
import { setLightStaffEffects } from "../game/staff-look";
import { installFeedbackSettings } from "./feedback-settings";
import type { MapMusicController } from "../game/runtime/audio";
import type { AccountAudioRemote } from "../coop/services/account-audio-settings";
import { createAccountAudioSync } from "./account-audio-sync";
import { requiredElement } from "../game/runtime/dom";
import { playerDps } from "../game/runtime/dps-meter";
import { installDpsBreakdown } from "./dps-breakdown";
import { formatCompactNumber } from "../../shared/compact-number";
import { defaultHighResolutionCanvas, setHighResolutionCanvas } from "../game/runtime/render/render-budget";
import {
  accountButtonAction,
  renderAccountStatus,
  renderBooleanSetting,
  renderChoiceSetting,
  renderConnectionStatus,
  renderFullscreenSetting,
  renderLatencyStatus,
  renderVolume,
  setText,
} from "./settings";

const DPS_DISPLAY_KEY = "wildstat-dps-display-v1";

type AccountState = { signedIn: boolean; notice: string; hasAccountToken?: boolean };

type AppShellDependencies = {
  mapMusic: MapMusicController;
  storageKeys: {
    attackRange: string;
    fps: string;
    lowPerformance: string;
    latency: string;
    musicVolume: string;
    sfxVolume: string;
    audioUnsynced: string;
  };
  /** The account's copy of the volumes, when a coop connection exists. */
  accountAudio?: AccountAudioRemote | null;
  connected: () => boolean;
  latencyMs: () => number | null | undefined;
  accountState: () => AccountState | undefined;
  signIn: () => void;
  signOut: () => void;
  canPlayMusic: () => boolean;
  onLowPerformanceChanged: () => void;
  /** The Dedicated GPU setting changed: the GPU world is made again on the card it asks for. */
  onGpuChanged?: () => void;
  /** Legacy callback when WebGL Drawing changed; prefer onRendererModeChanged. */
  onWebGLChanged?: (on: boolean) => void;
  /** The explicit Graphics Renderer setting changed: "auto" (WebGPU -> WebGL -> Canvas 2D), "webgl", or "canvas". */
  onRendererModeChanged?: (mode: WorldRendererSetting) => void;
  showMessage: (message: string, color: string) => void;
};

/** Settings, audio lifecycle, fullscreen, and shell account/connection status. */
/** How much taller than one row the wallets and toggles under the player card have wrapped, for what stacks below them. */
function watchSecondaryRow() {
  const row = document.querySelector<HTMLElement>(".hud-secondary-controls");
  if (!row || typeof ResizeObserver === "undefined") return;
  // The compact name can wrap. Move the rest of the HUD only when the card actually changes size.
  const card = document.querySelector<HTMLElement>(".player-hud-card");
  if (card) new ResizeObserver(() => {
    if (card.offsetHeight) document.body.style.setProperty("--compact-card-height", `${card.offsetHeight}px`);
  }).observe(card);
  new ResizeObserver(() => {
    const line = Math.max(0, ...[...row.children].map(child => (child as HTMLElement).offsetHeight));
    const height = row.offsetHeight;
    document.body.style.setProperty("--hud-secondary-wrap", `${Math.max(0, height - line)}px`);
    // Compact has no permanent row. Only reserve space for active food, arrows or a pin.
    document.body.style.setProperty("--hud-secondary-space", `${height ? height + 6 : 0}px`);
  }).observe(row);
}

export function createAppShellController(dependencies: AppShellDependencies) {
  let feedbackStorage: Storage | undefined;
  try { feedbackStorage = window.localStorage; } catch {}
  const feedback = installFeedbackSettings(document, feedbackStorage, () => {
    window.dispatchEvent(new Event("wildstat:toolbar-haptic"));
  });
  installKeepScreenOnSettings(document, window, feedbackStorage, dependencies.showMessage);
  const attackRangeToggle = requiredElement<HTMLButtonElement>("attackRangeToggle");
  const baseStatRewardsToggle = requiredElement<HTMLButtonElement>("baseStatRewardsToggle");
  const remoteGhostsToggle = requiredElement<HTMLButtonElement>("remoteGhostsToggle");
  const cameraZoomToggle = requiredElement<HTMLButtonElement>("cameraZoomToggle");
  const highResolutionToggle = requiredElement<HTMLButtonElement>("highResolutionToggle");
  const lowPerformanceToggle = requiredElement<HTMLButtonElement>("lowPerformanceToggle");
  const idleThrottleToggle = requiredElement<HTMLButtonElement>("idleThrottleToggle");
  const dedicatedGpuToggle = requiredElement<HTMLButtonElement>("dedicatedGpuToggle");
  const webglWorldToggle = requiredElement<HTMLButtonElement>("webglWorldToggle");
  const fpsToggle = requiredElement<HTMLButtonElement>("fpsToggle");
  const fpsStatus = requiredElement("fpsStatus");
  watchSecondaryRow();
  const gameFpsStatus = requiredElement("gameFpsStatus");
  const latencyToggle = requiredElement<HTMLButtonElement>("latencyToggle");
  const latencyStatus = requiredElement("latencyStatus");
  const dpsToggle = requiredElement<HTMLButtonElement>("dpsToggle");
  const dpsStatus = requiredElement("dpsStatus");
  const musicVolumeInput = requiredElement<HTMLInputElement>("musicVolume");
  const musicVolumeValue = requiredElement("musicVolumeValue");
  const sfxVolumeInput = requiredElement<HTMLInputElement>("sfxVolume");
  const sfxVolumeValue = requiredElement("sfxVolumeValue");
  const signInMuteButton = requiredElement<HTMLButtonElement>("signInMuteButton");
  const fullscreenToggle = requiredElement<HTMLButtonElement>("fullscreenToggle");
  const connectionStatus = requiredElement("connectionStatus");
  const accountButton = requiredElement("accountButton");
  const accountStatus = requiredElement("accountStatus");

  let attackRangeVisible = readBoolean(dependencies.storageKeys.attackRange, true);
  let showBaseStatRewards = readBoolean("wildstat-show-base-stat-rewards-v1", false);
  let remoteGhostsEnabled = readBoolean("wildstat-show-remote-ghosts-v1", true);
  let cameraZoomVisible = readBoolean("wildstat-show-camera-zoom-v1", true);
  // On by default on desktop (3x DPR cap); off on phones/tablets (2x cap) to prevent mobile GPU memory pressure.
  let highResolution = readBoolean("wildstat-high-resolution-v1", defaultHighResolutionCanvas());
  setHighResolutionCanvas(highResolution);
  let lowPerformanceMode = readBoolean(dependencies.storageKeys.lowPerformance, false);
  setLightStaffEffects(lowPerformanceMode);
  // On by default: an idle game drops to 30 fps to save battery.
  let idleThrottle = readBoolean("wildstat-idle-throttle-v1", true);
  // Off by default: a dedicated card heats a laptop by being awake.
  let dedicatedGpu = readBoolean(DEDICATED_GPU_KEY, false);
  // Auto by default (WebGPU -> WebGL -> Canvas 2D); players can explicitly lock WebGL or Canvas 2D.
  let rendererMode: WorldRendererSetting = worldRendererSetting();
  let fpsVisible = readBoolean(dependencies.storageKeys.fps, false);
  let latencyVisible = readBoolean(dependencies.storageKeys.latency, false);
  let dpsVisible = readBoolean(DPS_DISPLAY_KEY, false);
  let lastAudibleMusicVolume = dependencies.mapMusic.volume > 0 ? dependencies.mapMusic.volume : .35;

  function renderSignInMuteButton() {
    const muted = dependencies.mapMusic.volume <= 0;
    const label = muted ? "Unmute music" : "Mute music";
    signInMuteButton.setAttribute("aria-pressed", String(muted));
    signInMuteButton.setAttribute("aria-label", label);
    signInMuteButton.title = label;
  }

  function refreshSettings() {
    renderBooleanSetting(attackRangeToggle, attackRangeVisible);
    renderBooleanSetting(baseStatRewardsToggle, showBaseStatRewards);
    renderBooleanSetting(remoteGhostsToggle, remoteGhostsEnabled);
    renderBooleanSetting(cameraZoomToggle, cameraZoomVisible);
    renderBooleanSetting(highResolutionToggle, highResolution);
    // Hides the buttons only; the mouse wheel still zooms.
    document.body.classList.toggle("camera-zoom-hidden", !cameraZoomVisible);
    renderBooleanSetting(lowPerformanceToggle, lowPerformanceMode);
    renderBooleanSetting(idleThrottleToggle, idleThrottle);
    renderBooleanSetting(dedicatedGpuToggle, dedicatedGpu);
    renderChoiceSetting(webglWorldToggle, worldRendererSettingLabel(rendererMode), rendererMode === "canvas");
    renderBooleanSetting(fpsToggle, fpsVisible);
    gameFpsStatus.hidden = !fpsVisible;
    renderBooleanSetting(latencyToggle, latencyVisible);
    renderLatencyStatus(latencyStatus, latencyVisible, dependencies.latencyMs(), dependencies.connected());
    renderBooleanSetting(dpsToggle, dpsVisible);
    dpsStatus.hidden = !dpsVisible;
    fpsStatus.hidden = !fpsVisible && !latencyVisible && !dpsVisible;
    // The quest tracker steps down under it; a class, because a :has() rule restyles on every DOM change.
    document.body.classList.toggle("fps-status-shown", !fpsStatus.hidden);
    dependencies.mapMusic.setVolume(dependencies.mapMusic.volume);
    dependencies.mapMusic.setSfxVolume(dependencies.mapMusic.sfxVolume);
    renderVolume(musicVolumeInput, musicVolumeValue, dependencies.mapMusic.volume);
    renderVolume(sfxVolumeInput, sfxVolumeValue, dependencies.mapMusic.sfxVolume);
    renderSignInMuteButton();
  }

  function refreshStatus() {
    renderConnectionStatus(connectionStatus, dependencies.connected());
    renderAccountStatus(accountButton, accountStatus, dependencies.accountState() || { signedIn: false, notice: "" });
    renderLatencyStatus(latencyStatus, latencyVisible, dependencies.latencyMs(), dependencies.connected());
  }

  function refreshFullscreen() {
    const root = document.documentElement;
    const supported = typeof root.requestFullscreen === "function" || typeof root.webkitRequestFullscreen === "function";
    renderFullscreenSetting(fullscreenToggle, supported, Boolean(document.fullscreenElement || document.webkitFullscreenElement));
  }

  function ensureMusicPlaying() {
    dependencies.mapMusic.ensurePlaying(dependencies.canPlayMusic());
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        await exitFullscreen();
      } else {
        await enterFullscreen();
      }
    } catch {
      dependencies.showMessage("FULLSCREEN UNAVAILABLE", "#ff9b91");
    }
    refreshFullscreen();
  }

  /** A new character starts with the range ring off, unless this device already chose. */
  function useNewPlayerDefaults() {
    try {
      if (localStorage.getItem(dependencies.storageKeys.attackRange) !== null) return;
    } catch {
      return;
    }
    attackRangeVisible = false;
    writeBoolean(dependencies.storageKeys.attackRange, false);
    refreshSettings();
  }

  attackRangeToggle.addEventListener("click", () => {
    attackRangeVisible = !attackRangeVisible;
    writeBoolean(dependencies.storageKeys.attackRange, attackRangeVisible);
    refreshSettings();
  });
  baseStatRewardsToggle.addEventListener("click", () => {
    showBaseStatRewards = !showBaseStatRewards;
    writeBoolean("wildstat-show-base-stat-rewards-v1", showBaseStatRewards);
    refreshSettings();
  });
  remoteGhostsToggle.addEventListener("click", () => {
    remoteGhostsEnabled = !remoteGhostsEnabled;
    writeBoolean("wildstat-show-remote-ghosts-v1", remoteGhostsEnabled);
    refreshSettings();
  });
  highResolutionToggle.addEventListener("click", () => {
    highResolution = !highResolution;
    writeBoolean("wildstat-high-resolution-v1", highResolution);
    setHighResolutionCanvas(highResolution);
    // Every canvas sizes its backing store on resize; this applies the new cap now.
    window.dispatchEvent(new Event("resize"));
    refreshSettings();
  });
  cameraZoomToggle.addEventListener("click", () => {
    cameraZoomVisible = !cameraZoomVisible;
    writeBoolean("wildstat-show-camera-zoom-v1", cameraZoomVisible);
    refreshSettings();
  });
  lowPerformanceToggle.addEventListener("click", () => {
    lowPerformanceMode = !lowPerformanceMode;
    writeBoolean(dependencies.storageKeys.lowPerformance, lowPerformanceMode);
    setLightStaffEffects(lowPerformanceMode);
    dependencies.onLowPerformanceChanged();
    refreshSettings();
  });
  idleThrottleToggle.addEventListener("click", () => {
    idleThrottle = !idleThrottle;
    writeBoolean("wildstat-idle-throttle-v1", idleThrottle);
    refreshSettings();
  });
  webglWorldToggle.addEventListener("click", () => {
    rendererMode = nextWorldRendererSetting(rendererMode);
    writeWorldRendererSetting(rendererMode);
    dependencies.onRendererModeChanged?.(rendererMode);
    dependencies.onWebGLChanged?.(rendererMode !== "canvas");
    refreshSettings();
  });
  dedicatedGpuToggle.addEventListener("click", () => {
    dedicatedGpu = !dedicatedGpu;
    writeBoolean(DEDICATED_GPU_KEY, dedicatedGpu);
    dependencies.onGpuChanged?.();
    refreshSettings();
  });
  fpsToggle.addEventListener("click", () => {
    fpsVisible = !fpsVisible;
    writeBoolean(dependencies.storageKeys.fps, fpsVisible);
    refreshSettings();
  });
  dpsToggle.addEventListener("click", () => {
    dpsVisible = !dpsVisible;
    writeBoolean(DPS_DISPLAY_KEY, dpsVisible);
    refreshSettings();
  });
  setInterval(() => { if (dpsVisible) setText(dpsStatus, `DPS: ${formatCompactNumber(Math.round(playerDps.perSecond()))}`); }, 500);
  installDpsBreakdown({ meter: playerDps, storage: () => feedbackStorage });
  latencyToggle.addEventListener("click", () => {
    latencyVisible = !latencyVisible;
    writeBoolean(dependencies.storageKeys.latency, latencyVisible);
    refreshSettings();
  });
  const applyMusicVolume = () => {
    const volume = Math.min(1, Math.max(0, Number(musicVolumeInput.value) / 100));
    dependencies.mapMusic.setVolume(volume);
    writeString(dependencies.storageKeys.musicVolume, String(volume));
    if (volume > 0) lastAudibleMusicVolume = volume;
    // Do not rewrite the range input through the full settings renderer while
    // iOS is actively dragging its native thumb.
    renderVolume(musicVolumeInput, musicVolumeValue, volume);
    renderSignInMuteButton();
    if (volume > 0) ensureMusicPlaying();
  };
  musicVolumeInput.addEventListener("input", applyMusicVolume);
  musicVolumeInput.addEventListener("change", applyMusicVolume);
  musicVolumeInput.addEventListener("input", () => accountAudio.localEditing("music"));
  musicVolumeInput.addEventListener("change", () => accountAudio.localChanged("music"));
  const applySfxVolume = () => {
    const volume = Math.min(1, Math.max(0, Number(sfxVolumeInput.value) / 100));
    dependencies.mapMusic.setSfxVolume(volume);
    writeString(dependencies.storageKeys.sfxVolume, String(volume));
    // Avoid moving iOS's native range thumb while it is actively dragged.
    renderVolume(sfxVolumeInput, sfxVolumeValue, volume);
  };
  sfxVolumeInput.addEventListener("input", applySfxVolume);
  sfxVolumeInput.addEventListener("change", applySfxVolume);
  sfxVolumeInput.addEventListener("input", () => accountAudio.localEditing("sfx"));
  sfxVolumeInput.addEventListener("change", () => accountAudio.localChanged("sfx"));
  signInMuteButton.addEventListener("click", () => {
    const nextVolume = dependencies.mapMusic.volume > 0 ? 0 : lastAudibleMusicVolume;
    if (dependencies.mapMusic.volume > 0) lastAudibleMusicVolume = dependencies.mapMusic.volume;
    dependencies.mapMusic.setVolume(nextVolume);
    writeString(dependencies.storageKeys.musicVolume, String(nextVolume));
    renderVolume(musicVolumeInput, musicVolumeValue, nextVolume);
    renderSignInMuteButton();
    if (nextVolume > 0) ensureMusicPlaying();
    accountAudio.localChanged("music");
  });
  accountButton.addEventListener("click", () => {
    // A stored account signs out even while disconnected; signing in there reused whoever the browser had.
    if (accountButtonAction(dependencies.accountState()) === "sign-out") dependencies.signOut();
    else dependencies.signIn();
  });
  fullscreenToggle.addEventListener("click", () => { void toggleFullscreen(); });
  document.addEventListener("fullscreenchange", refreshFullscreen);
  document.addEventListener("webkitfullscreenchange", refreshFullscreen);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      dependencies.mapMusic.pause();
      return;
    }
    ensureMusicPlaying();
  });
  window.addEventListener("pagehide", () => dependencies.mapMusic.pause());
  document.addEventListener("pointerdown", (event) => {
    if (event.target instanceof Element && event.target.closest("#signInMuteButton")) return;
    ensureMusicPlaying();
  }, { capture: true });
  // Browsers unlock audio on any user gesture, and a keyboard player may never
  // press the pointer at all: their first WASD press is the gesture. A held
  // movement key repeats about 30 times a second; only the press counts.
  document.addEventListener("keydown", (event) => {
    if (event.repeat) return;
    if (event.target instanceof Element && event.target.closest("#signInMuteButton")) return;
    ensureMusicPlaying();
  }, { capture: true });

  // Declared after the listeners above, which only reach it from user events.
  const accountAudio = createAccountAudioSync({
    remote: dependencies.accountAudio,
    local: () => ({ musicVolume: dependencies.mapMusic.volume, sfxVolume: dependencies.mapMusic.sfxVolume }),
    apply: ({ musicVolume, sfxVolume }) => {
      // Settings only: nothing here reports back as a local change.
      writeString(dependencies.storageKeys.musicVolume, String(musicVolume));
      writeString(dependencies.storageKeys.sfxVolume, String(sfxVolume));
      dependencies.mapMusic.setVolume(musicVolume);
      dependencies.mapMusic.setSfxVolume(sfxVolume);
      if (musicVolume > 0) lastAudibleMusicVolume = musicVolume;
      refreshSettings();
    },
    unsyncedKey: dependencies.storageKeys.audioUnsynced,
  });

  refreshSettings();
  refreshStatus();
  refreshFullscreen();

  return {
    attackRangeVisible: () => attackRangeVisible,
    useNewPlayerDefaults,
    showBaseStatRewards: () => showBaseStatRewards,
    remoteGhostsEnabled: () => remoteGhostsEnabled,
    fpsVisible: () => fpsVisible,
    lowPerformanceMode: () => lowPerformanceMode,
    idleThrottle: () => idleThrottle,
    selfProfileTapEnabled: feedback.selfProfileTapEnabled,
    portalCutscenes: feedback.portalCutscenes,
    refreshFullscreen,
    refreshSettings,
    refreshStatus,
    /** FPS, and the game's own work a frame: the cost a change adds, which FPS hides once it reaches the screen's rate. */
    renderFps: (fps: number, workMs?: number) => {
      if (!fpsVisible) return;
      setText(gameFpsStatus, workMs === undefined ? `FPS: ${fps}` : `FPS: ${fps} · ${workMs.toFixed(1)} ms`);
    },
    ensureMusicPlaying,
  };
}

async function enterFullscreen() {
  const root = document.documentElement;
  if (typeof root.requestFullscreen === "function") {
    try {
      await root.requestFullscreen({ navigationUI: "hide" });
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "TypeError") throw error;
      await root.requestFullscreen();
    }
    return;
  }
  if (typeof root.webkitRequestFullscreen === "function") root.webkitRequestFullscreen();
}

async function exitFullscreen() {
  if (typeof document.exitFullscreen === "function") {
    await document.exitFullscreen();
    return;
  }
  if (typeof document.webkitExitFullscreen === "function") document.webkitExitFullscreen();
}

function readBoolean(key: string, fallback: boolean) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === "true";
  } catch {
    return fallback;
  }
}

function writeBoolean(key: string, value: boolean) {
  writeString(key, String(value));
}

function writeString(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch {}
}
