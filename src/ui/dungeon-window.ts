import { DUNGEON_LOOK, DUNGEON_LOOT, DUNGEON_NAME } from "../../shared/dungeon";
import { dungeonClearPays, dungeonDayEndsAtMs, relicMultiplier, RELIC_PERCENT, repeatsLeft, type DungeonDepths, type DungeonRepeats } from "../../shared/dungeon-depth";
import { itemDefinition } from "../../shared/items";
import { formatRemaining } from "./format-remaining";
import { bindNonModalEscape, closeNonModalDialog, mountNonModalSheet, openNonModalDialog } from "./non-modal-sheet";
import { soulMultiplierText } from "./soul-level-hud";

export type DungeonWindowState = { depths: DungeonDepths; relic: { level: number; deepest: number } & DungeonRepeats };

/** The cave's door once Endless is open: how deep to go in, what the boss there gives, and the relic. */
export function createDungeonWindow(deps: {
  /** Null while no depth is open. */
  state: () => DungeonWindowState | null;
  /** The server's clock: repeats start over at midnight UTC. */
  nowMs: () => number;
  enter: (depth: number) => Promise<boolean>;
  clearInput?: () => void;
}) {
  const dialog = document.createElement("dialog");
  dialog.id = "dungeonDoor";
  dialog.className = "farm-sheet travel-sheet soul-sheet";
  dialog.setAttribute("aria-labelledby", "dungeonDoorTitle");
  const look = (itemDefinition(DUNGEON_LOOK)?.name ?? "").toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase());
  dialog.innerHTML = `<header class="farm-header"><h2 id="dungeonDoorTitle" class="window-banner"><span>${DUNGEON_NAME}</span></h2></header>
    <div class="farm-choices soul-body">
      <section class="dungeon-depth">
        <button type="button" class="guild-button" data-step="-1" aria-label="Shallower">−</button>
        <div aria-live="polite"><strong data-depth></strong><span data-strength></span></div>
        <button type="button" class="guild-button" data-step="1" aria-label="Deeper">+</button>
      </section>
      <section>
        <h3>Boss Loot</h3>
        <div class="soul-goals">
          <div class="soul-pair" data-relic-row><span>Relic</span><strong>+1 Level</strong></div>
          <div class="soul-pair" data-shard-row><span>Starshards</span><strong data-shards></strong></div>
          <div class="soul-pair" data-repeat-row><span>Starshard Repeats Today</span><strong data-repeats></strong></div>
          <div class="soul-pair"><span>Refining Ore</span><strong>${DUNGEON_LOOT.ore}</strong></div>
          <div class="soul-pair"><span>${look} Look</span><strong>1 in ${DUNGEON_LOOT.lookOneIn}</strong></div>
        </div>
      </section>
      <section class="soul-boost">
        <div class="soul-pair"><h3 data-level></h3><span data-deepest></span></div>
        <div class="soul-step"><div>Now<strong data-current></strong></div>
          <span aria-hidden="true">→</span><div>Next Level<strong data-next></strong></div>
        </div>
        <p>Each new depth you clear adds ${RELIC_PERCENT}% to your current damage, HP, armor and regen. Your relic stays after prestige.</p>
      </section>
    </div>
    <footer class="farm-footer"><p class="farm-selection" aria-live="polite" hidden></p>
      <div class="farm-actions"><button type="button" class="window-back-button">Back</button>
        <button type="button" class="farm-start dungeon-enter guild-button guild-button--primary">Enter</button>
      </div>
    </footer>`;
  mountNonModalSheet(dialog);
  const find = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const status = find(".farm-selection"), enter = find<HTMLButtonElement>(".dungeon-enter");
  const shallower = find<HTMLButtonElement>("[data-step='-1']"), deeper = find<HTMLButtonElement>("[data-step='1']");
  let depth = 0, pending = false, error = "";
  const put = (selector: string, value: string) => {
    const node = find(selector);
    if (node.textContent !== value) node.textContent = value;
  };

  function render() {
    const state = deps.state();
    if (!state) { close(); return; }
    const { depths, relic } = state;
    depth = Math.min(depths.next, Math.max(depths.first, depth || depths.next));
    const now = deps.nowMs(), left = repeatsLeft(relic, now), pays = dungeonClearPays(depth, depths.own, relic.deepest, left);
    put("[data-depth]", `Depth ${depth}`);
    put("[data-strength]", pays.newDepth ? `New · As Strong as Map ${depth}` : `As Strong as Map ${depth}`);
    shallower.disabled = depth <= depths.first;
    deeper.disabled = depth >= depths.next;
    find("[data-relic-row]").hidden = !pays.newDepth;
    find("[data-shard-row]").hidden = !pays.newDepth && !pays.repeat;
    put("[data-shards]", String(pays.starshards));
    find("[data-repeat-row]").hidden = !pays.repeat;
    put("[data-repeats]", left ? `${left} Left` : `None · Resets in ${formatRemaining(dungeonDayEndsAtMs(now) - now)}`);
    put("[data-level]", `Relic Level ${relic.level}`);
    put("[data-deepest]", relic.deepest ? `Deepest Clear ${relic.deepest}` : "");
    put("[data-current]", soulMultiplierText(relicMultiplier(relic.level)));
    put("[data-next]", soulMultiplierText(relicMultiplier(relic.level + 1)));
    enter.disabled = pending;
    status.hidden = !error;
    if (status.textContent !== error) status.textContent = error;
  }
  function close() {
    if (!dialog.open) return false;
    closeNonModalDialog(dialog);
    deps.clearInput?.();
    return true;
  }
  function open(message = "") {
    if (pending || !deps.state()) return;
    error = message;
    if (!message) depth = 0;
    render();
    deps.clearInput?.();
    openNonModalDialog(dialog);
    find(".soul-body").scrollTop = 0;
    enter.focus({ preventScroll: true });
  }
  for (const button of [shallower, deeper]) button.addEventListener("click", () => { depth += Number(button.dataset.step); render(); });
  enter.addEventListener("click", async () => {
    if (pending) return;
    pending = true;
    const picked = depth;
    close();
    const arrived = await deps.enter(picked).catch(() => false);
    pending = false;
    if (!arrived) open("Could not enter. Try again.");
  });
  find(".window-back-button").addEventListener("click", close);
  bindNonModalEscape(dialog, close);
  dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
  return { open: () => open(), close, refresh: () => { if (dialog.open) render(); } };
}
