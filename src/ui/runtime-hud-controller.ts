import { applyAvatarFrame } from "../app/avatar-frames";
import type { AttackCapArg } from "../../shared/stat-rating";
import type { PlayerState, RuntimeDuelReplay, RuntimeDuelState } from "../game/runtime/types";
import { createDuelResultStatRow } from "./duel-result";
import { renderPlayerHud } from "./hud";
import { appendPlayerGenderIcon } from "../game/player-gender-icon";
import {
  createItemDropReveal,
  ITEM_DROP_REVEAL_DURATION_MS,
  type ItemDropRevealDetails,
} from "./item-drop-reveal";
import { createPickupLog } from "./pickup-log";
import type { PlayerGender } from "../../shared/player-gender";
import { setHidden, setText } from "./dom-write";
import { replaceChildrenIfChanged } from "../game/replace-children-if-changed";
import { playPowerJump } from "./power-jump-effect";
import type { PowerJump } from "../game/runtime/power-jump";


const GEM_DROP_ART = "assets/wildstat/gems/gem-icon-v2.webp";
const GEM_FLIGHT_MS = 650;
type RuntimeHudElements = {
  message: HTMLElement;
  pickupLog: HTMLElement;
  pickupNotices: HTMLElement;
  itemDropReveal: HTMLElement;
  hpFill: HTMLElement;
  hpText: HTMLElement;
  playerName: HTMLElement;
  playerPower: HTMLElement;
  coopStatus: HTMLElement;
  minimapPlayers: HTMLElement;
  playerIcon: HTMLElement;
  duelControls: HTMLElement;
  duelStatus: HTMLElement;
  duelCountdown: HTMLElement;
  duelResult: HTMLElement;
  duelResultTitle: HTMLElement;
  duelResultStats: HTMLElement;
  shareDuelBtn: HTMLButtonElement;
  watchDuelReplay: HTMLElement;
};

type RuntimeHudDependencies = {
  elements: RuntimeHudElements;
  player: PlayerState;
  /** The player's attack speed cap (playerAttackCap): Reflect Only's wins and Quick Draw both raise it. */
  attackCap?: () => AttackCapArg;
  activeDuel: () => RuntimeDuelState | null;
  duelOpponentName: (duel: RuntimeDuelState) => string;
  localDisplayName: () => string;
  localIdentity: () => string | undefined;
  isGuest: (identity: string | undefined) => boolean;
  playerGender: (identity: string | undefined) => PlayerGender;
  remotePlayerCount: () => number;
  onlinePlayerCount: () => number | null;
  connected: () => boolean;
  isDeveloper: () => boolean;
  profileIcon: () => number;
  applyProfileIcon: (target: HTMLElement, icon: number, identity?: string) => void;
  playerPower: (player: PlayerState) => number;
  showMapPower?: () => boolean;
  /** A rise in that power an upgrade made, not kills (power-jump.ts); asked once a HUD update. */
  powerJump?: () => PowerJump | null;
  /** A card shield in play (card-combat.ts), shown on the health bar. */
  raidHealth?: () => number | undefined;
  playerShield?: () => { amount: number } | null | undefined;
  setDeveloperAccess: (enabled: boolean) => void;
  applyVitalityResearch: () => void;
  updateTechNotice: () => void;
  tickTechTree: (now: number) => void;
  refreshAppStatus: () => void;
  updateProfileDuelButton: () => void;
  pulseDuel: () => void;
  shareDuel: (replayId: bigint) => Promise<{ ok?: boolean; error?: string } | undefined>;
};

/** Throttled HUD, temporary notifications, and duel status/result presentation. */
export function createRuntimeHudController(dependencies: RuntimeHudDependencies) {
  const { elements } = dependencies;
  let messageClock = 0;
  let nextHudUpdateAt = 0;
  let nextOnlineCountUpdateAt = 0;
  let playerCount = 0;
  const itemDropQueue: ItemDropRevealDetails[] = [];
  let itemDropActive = false;
  let itemDropTimer: number | null = null;
  const pickups = createPickupLog(dependencies);
  // Kept for the whole duel: a rebuilt icon blinks, so each second only changes the number.
  const duelOpponent = document.createElement("span");
  duelOpponent.className = "duel-status-name";
  const duelSeconds = document.createElement("span");

  function showMessage(text: string, color = "#fff", durationSeconds = 1.45) {
    elements.message.textContent = text;
    elements.message.style.color = color;
    elements.message.style.opacity = "1";
    messageClock = durationSeconds;
  }

  function updateMessage(dt: number) {
    if (messageClock <= 0) return;
    messageClock -= dt;
    if (messageClock <= 0) elements.message.style.opacity = "0";
  }

  function showNextItemDrop() {
    if (itemDropActive) return;
    const details = itemDropQueue.shift();
    if (!details) return;
    itemDropActive = true;
    const entry = createItemDropReveal(details);
    elements.itemDropReveal.replaceChildren(entry);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (itemDropTimer !== null) window.clearTimeout(itemDropTimer);
      itemDropTimer = null;
      entry.remove();
      itemDropActive = false;
      details.onFinish?.();
      showNextItemDrop();
    };
    entry.addEventListener("animationend", (event) => {
      if (event.target === entry) finish();
    });
    itemDropTimer = window.setTimeout(finish, ITEM_DROP_REVEAL_DURATION_MS + 150);
  }

  function showItemDrop(details: ItemDropRevealDetails) {
    itemDropQueue.push(details);
    showNextItemDrop();
  }

  // In-world rewards stack with other gains. Keep the receipt for an explicit ad claim.
  function showGemDrop(amount: number, source?: string) {
    if (!source) return pickups.logGain("Gems", amount, "#d999ff");
    showItemDrop({
      artSource: GEM_DROP_ART,
      color: "#7fd7ff",
      name: amount === 1 ? "+1 Gem" : `+${amount} Gems`,
      stats: [source],
      onFinish: () => flyGemToWallet(),
    });
  }

  function flyGemToWallet() {
    let wallet = document.getElementById("hudGemWallet");
    if (wallet?.closest("[hidden]")) {
      const bag = document.getElementById("inventoryBtn");
      wallet = bag && !bag.closest("[hidden]") ? bag : document.getElementById("compactMenuButton");
    }
    const art = elements.itemDropReveal.querySelector<HTMLElement>(".item-drop-art");
    if (!wallet) return;
    const to = wallet.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const from = (art ?? elements.itemDropReveal).getBoundingClientRect();
    const gem = document.createElement("span");
    gem.className = "gem-drop-flight";
    gem.style.backgroundImage = `url(${GEM_DROP_ART})`;
    gem.style.left = `${from.left + from.width / 2}px`;
    gem.style.top = `${from.top + from.height / 2}px`;
    gem.style.setProperty("--gem-flight-x", `${to.left + to.width / 2 - (from.left + from.width / 2)}px`);
    gem.style.setProperty("--gem-flight-y", `${to.top + to.height / 2 - (from.top + from.height / 2)}px`);
    document.body.appendChild(gem);
    const land = () => {
      if (!gem.isConnected) return;
      gem.remove();
      wallet.classList.remove("is-gem-pulse");
      void wallet.offsetWidth;
      wallet.classList.add("is-gem-pulse");
    };
    gem.addEventListener("animationend", land, { once: true });
    window.setTimeout(land, GEM_FLIGHT_MS + 100);
  }

  function clearTransientUi() {
    document.body.classList.remove("is-dueling");
    messageClock = 0;
    elements.message.style.opacity = "0";
    pickups.clear();
    itemDropQueue.length = 0;
    itemDropActive = false;
    if (itemDropTimer !== null) window.clearTimeout(itemDropTimer);
    itemDropTimer = null;
    elements.itemDropReveal.replaceChildren();
  }

  function showDuelResult(replay: RuntimeDuelReplay | null) {
    if (!replay) return;
    const localName = dependencies.localDisplayName() || "PLAYER";
    const selfIsChallenger = replay.challengerName === localName;
    const self = selfIsChallenger
      ? { name: replay.challengerName, gender: replay.challengerGender, attacks: replay.challengerAttacks, damage: replay.challengerDamageDealt, regen: replay.challengerRegened, blocked: replay.challengerBlocked }
      : { name: replay.opponentName, gender: replay.opponentGender, attacks: replay.opponentAttacks, damage: replay.opponentDamageDealt, regen: replay.opponentRegened, blocked: replay.opponentBlocked };
    const other = selfIsChallenger
      ? { name: replay.opponentName, gender: replay.opponentGender, attacks: replay.opponentAttacks, damage: replay.opponentDamageDealt, regen: replay.opponentRegened, blocked: replay.opponentBlocked }
      : { name: replay.challengerName, gender: replay.challengerGender, attacks: replay.challengerAttacks, damage: replay.challengerDamageDealt, regen: replay.challengerRegened, blocked: replay.challengerBlocked };
    const won = replay.winnerName === localName;
    elements.duelResultTitle.textContent = replay.winnerName === "DRAW" ? "Duel Draw" : won ? "You Won" : "You Lost";
    elements.duelResultStats.replaceChildren(
      createDuelResultStatRow("YOU", self),
      createDuelResultStatRow(other.name, other, other.gender),
    );
    elements.duelResult.hidden = false;
    elements.duelResult.dataset.replayId = String(replay.id);
    elements.shareDuelBtn.hidden = false;
    elements.shareDuelBtn.disabled = false;
    elements.shareDuelBtn.removeAttribute("aria-busy");
    elements.shareDuelBtn.textContent = "SHARE TO CHAT";
    elements.watchDuelReplay.hidden = false;
  }

  async function shareDuelResult() {
    const replayId = BigInt(elements.duelResult.dataset.replayId || "0");
    if (replayId <= 0n || elements.shareDuelBtn.disabled) return;
    elements.shareDuelBtn.disabled = true;
    elements.shareDuelBtn.setAttribute("aria-busy", "true");
    elements.shareDuelBtn.textContent = "SHARING…";
    try {
      const result = await dependencies.shareDuel(replayId);
      if (result?.ok) {
        elements.shareDuelBtn.removeAttribute("aria-busy");
        elements.shareDuelBtn.textContent = "SHARED TO CHAT";
        return;
      }
      elements.shareDuelBtn.disabled = false;
      elements.shareDuelBtn.removeAttribute("aria-busy");
      elements.shareDuelBtn.textContent = "SHARE TO CHAT";
      showMessage(result?.error || "SHARE FAILED", "#ff9b91");
    } catch (error) {
      elements.shareDuelBtn.disabled = false;
      elements.shareDuelBtn.removeAttribute("aria-busy");
      elements.shareDuelBtn.textContent = "SHARE TO CHAT";
      showMessage(error instanceof Error ? error.message : "SHARE FAILED", "#ff9b91");
    }
  }

  function showDuelResultUnavailable() {
    elements.duelResultTitle.textContent = "Duel Complete";
    const unavailable = document.createElement("div");
    unavailable.className = "duel-stat-row";
    unavailable.textContent = "RESULT DETAILS UNAVAILABLE";
    elements.duelResultStats.replaceChildren(unavailable);
    elements.duelResult.hidden = false;
    elements.duelResult.dataset.replayId = "0";
    elements.shareDuelBtn.hidden = true;
    elements.watchDuelReplay.hidden = true;
  }

  function updateDuelControls() {
    const duel = dependencies.activeDuel();
    document.body.classList.toggle("is-dueling", Boolean(duel && ["countdown", "active", "finishing"].includes(duel.status)));
    setHidden(elements.duelStatus, false);
    dependencies.updateProfileDuelButton();

    if ((duel?.status === "active" || duel?.status === "finishing") && Date.now() >= duel.endsAtMs) dependencies.pulseDuel();

    if (duel?.status === "countdown") {
      const remaining = Math.max(0, Math.ceil((duel.startsAtMs - Date.now()) / 1000));
      setText(elements.duelStatus, "DUEL STARTING");
      setDuelCountdown(remaining);
      setHidden(elements.duelControls, false);
      return;
    }
    setHidden(elements.duelCountdown, true);
    if (duel?.status === "active") {
      const remaining = Math.max(0, Math.ceil((duel.endsAtMs - Date.now()) / 1000));
      const opponentIsChallenger = duel.opponent === dependencies.localIdentity();
      replaceChildrenIfChanged(duelOpponent, target => {
        target.append(dependencies.duelOpponentName(duel));
        appendPlayerGenderIcon(target, opponentIsChallenger ? duel.challengerGender : duel.opponentGender);
      });
      setText(duelSeconds, ` · ${remaining}s`);
      if (duelOpponent.parentElement !== elements.duelStatus) elements.duelStatus.replaceChildren("DUEL · ", duelOpponent, duelSeconds);
      setHidden(elements.duelControls, false);
      return;
    }
    if (duel?.status === "finishing") {
      setText(elements.duelStatus, "DUEL COMPLETE");
      setHidden(elements.duelControls, false);
      return;
    }
    setHidden(elements.duelControls, true);
  }

  function setDuelCountdown(countdown: number) {
    setText(elements.duelCountdown, String(countdown || ""));
    setHidden(elements.duelCountdown, !countdown);
  }

  /**
   * At most every 100 ms unless forced. In a hidden tab only the parts that move
   * the game on run (vitality, research finishing, a duel's end), not the drawing.
   * True when it drew, so callers can share the gate.
   */
  function updateHud(force = false) {
    const now = performance.now();
    if (!force && now < nextHudUpdateAt) return false;
    nextHudUpdateAt = now + 100;
    dependencies.applyVitalityResearch();
    dependencies.updateTechNotice();
    updateDuelControls();
    if (document.hidden) return false;
    // Global presence belongs to the account connection and remains valid
    // while a portal replaces the regional connection. Full disconnect clears it.
    if (force || now >= nextOnlineCountUpdateAt) {
      nextOnlineCountUpdateAt = now + 2_000;
      const reportedOnline = dependencies.onlinePlayerCount();
      playerCount = Number.isFinite(reportedOnline)
        ? reportedOnline ?? 0
        : dependencies.connected() ? dependencies.remotePlayerCount() + 1 : 0;
    }
    const developer = dependencies.isDeveloper();
    dependencies.applyProfileIcon(elements.playerIcon, dependencies.profileIcon(), dependencies.localIdentity());
    applyAvatarFrame(elements.playerIcon, dependencies.localIdentity());
    dependencies.setDeveloperAccess(developer);
    const identity = dependencies.localIdentity();
    const displayName = dependencies.localDisplayName() || "WANDERER";
    const onMap = dependencies.showMapPower?.() ?? true;
    const raidHealth = dependencies.raidHealth?.();
    renderPlayerHud(
      { hpFill: elements.hpFill, hpText: elements.hpText, playerName: elements.playerName, playerPower: elements.playerPower, coopStatus: elements.coopStatus, minimapPlayers: elements.minimapPlayers },
      raidHealth == null
        ? { hp: dependencies.player.hp, maxHp: dependencies.player.maxHp, soulCombat: dependencies.player.soulCombat, shield: dependencies.playerShield?.()?.amount ?? 0 }
        : { hp: raidHealth, maxHp: 100, shield: 0 },
      displayName,
      playerCount,
      dependencies.playerPower(dependencies.player),
      developer,
      dependencies.playerGender(identity),
      identity,
      dependencies.isGuest(identity),
      onMap,
      document.body.classList.contains("is-dueling"),
    );
    // A duel shows the duel's own stats; its end is no upgrade.
    const jump = dependencies.powerJump?.();
    if (jump && !document.body.classList.contains("is-dueling")) playPowerJump(elements.playerPower, jump, onMap);
    dependencies.refreshAppStatus();
    dependencies.tickTechTree(now);
    return true;
  }

  return {
    clearTransientUi,
    logPickup: pickups.logPickup,
    showProgressCompletion: pickups.showProgressCompletion,
    logGain: pickups.logGain,
    showItemDrop,
    showGemDrop,
    setDuelCountdown,
    showDuelResult,
    shareDuelResult,
    showDuelResultUnavailable,
    showMessage,
    updateDuelControls,
    updateHud,
    updateMessage,
  };
}
