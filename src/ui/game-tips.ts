import { MAX_BASE_ATTACKS_PER_SECOND } from "../../shared/rules";
const GAME_TIPS = [
  "From 1,000 armor onward, every thousandfold increase in armor halves damage taken.",
  `Base attack speed is capped at ${MAX_BASE_ATTACKS_PER_SECOND}/s.`,
  "A crossed-out eye keeps multiplayer off. Turn it on to see other players who also have it on.",
  "After a minute without moving or autofarming, other players disappear until you move. They can still see you.",
  "You can use the Fight button to teleport back to where you were before coming to Town.",
] as const;

/** Available beside the tutorial, with no animation or work on the play screen. */
export function createGameTips(doc: Document) {
  const tips = doc.createElement("details");
  tips.id = "gameTips";
  tips.className = "settings-disclosure";
  tips.innerHTML = '<summary><span>Game Tips</span></summary>';
  for (const text of GAME_TIPS) {
    const line = doc.createElement("p");
    line.textContent = text;
    tips.append(line);
  }
  return tips;
}
