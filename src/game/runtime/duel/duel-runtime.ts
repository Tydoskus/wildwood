import type { DuelSkillEffects } from "./duel-skill-effects";
import { appendPlayerNameTags } from "../../../app/player-name-tags";
import { createDuelPresentation, type DuelReplayTitle } from "./duel-presentation";
import type { RuntimeDuelReplay, RuntimeDuelState } from "../types";
import { appendPlayerGenderIcon } from "../../player-gender-icon";

export function createDuelRuntime(hooks: {
  skillEffects?: DuelSkillEffects;
  activeDuel: () => RuntimeDuelState | null;
  localIdentity: () => string | undefined;
  localDisplayName: () => string | undefined;
  remotePlayers: () => Array<{ id: string; name: string }>;
  playerDisplayName: (identity: string) => string | undefined;
  pulseDuel: () => void;
  spawnDamageNumber: (x: number, y: number, damage: number, critical?: boolean, damageTaken?: boolean, reflected?: boolean, target?: object | string | number) => void;
  prepareArena: () => Promise<void>;
  loadReplay: (replayId: bigint) => Promise<RuntimeDuelReplay | null | undefined>;
  clearDamageNumbers: () => void;
  showMessage: (text: string, color: string) => void;
  fadeToWorld: (onBlack: () => void) => void;
  isDuelResultHeld: () => boolean;
  now: () => number;
  nowMs: () => number;
  replayTitle: HTMLElement;
  resizeViewport: () => void;
  duelResult: HTMLElement;
  duelReplay: HTMLElement;
  duelCountdown: HTMLElement;
}) {
  function renderReplayTitle(title: DuelReplayTitle) {
    const challenger = document.createElement("span");
    challenger.className = "duel-replay-player-name";
    appendPlayerNameTags(challenger, title.challengerIdentity);
    challenger.append(document.createTextNode(title.challengerName));
    appendPlayerGenderIcon(challenger, title.challengerGender);
    const opponent = document.createElement("span");
    opponent.className = "duel-replay-player-name";
    appendPlayerNameTags(opponent, title.opponentIdentity);
    opponent.append(document.createTextNode(title.opponentName));
    appendPlayerGenderIcon(opponent, title.opponentGender);
    hooks.replayTitle.replaceChildren(challenger, " VS ", opponent);
    if (title.detail) hooks.replayTitle.append(` · ${title.detail}`);
  }

  const presentation = createDuelPresentation({
    activeDuel: hooks.activeDuel,
    localIdentity: hooks.localIdentity,
    localDisplayName: hooks.localDisplayName,
    remotePlayers: hooks.remotePlayers,
    playerDisplayName: hooks.playerDisplayName,
    pulseDuel: hooks.pulseDuel,
    spawnDamageNumber: hooks.spawnDamageNumber, skillEffects: hooks.skillEffects,
    setReplayTitle: renderReplayTitle,
    now: hooks.now,
    nowMs: hooks.nowMs,
  });

  async function openReplay(replayId: bigint) {
    const [replay] = await Promise.all([hooks.loadReplay(replayId), hooks.prepareArena()]);
    if (!replay) {
      hooks.showMessage("REPLAY EXPIRED", "#ff9b91");
      return;
    }
    hooks.clearDamageNumbers();
    presentation.startReplay(replay);
    hooks.duelResult.hidden = true;
    hooks.duelReplay.hidden = false;
    document.body.classList.add("is-replaying");
    hooks.resizeViewport();
  }

  function closeReplay() {
    hooks.duelReplay.hidden = true;
    presentation.clearReplay();
    hooks.duelCountdown.hidden = true;
    document.body.classList.remove("is-replaying");
    hooks.resizeViewport();
  }

  function closeReplayWindow() {
    if (hooks.isDuelResultHeld()) {
      closeReplay();
      hooks.duelResult.hidden = false;
      return;
    }
    hooks.fadeToWorld(closeReplay);
  }

  return { ...presentation, openReplay, closeReplay, closeReplayWindow };
}
