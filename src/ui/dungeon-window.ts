import { DUNGEON_LOOK, DUNGEON_LOOT, DUNGEON_NAME } from "../../shared/dungeon";
import { dungeonDayEndsAtMs, kingWinPays, relicMultiplier, repeatsLeft, type DungeonRepeats } from "../../shared/dungeon-depth";
import { itemDefinition } from "../../shared/items";
import { enteredKingRank, KING_MAX_RANK, KING_ROOTS, KING_TRICKS, kingRootsShare, nextKingRank } from "../../shared/king-ranks";
import { formatRemaining } from "./format-remaining";
import { bindNonModalEscape, closeNonModalDialog, mountNonModalSheet, openNonModalDialog } from "./non-modal-sheet";
import { soulMultiplierText } from "./soul-level-hud";

/** `relic`: the level someone has from the cave's first version. `endless`: repeats pay Starshards. */
export type DungeonWindowState = { record: { rank: number } & DungeonRepeats; relic: number; endless: boolean };
const rootsText = (rank: number) => rank > 0 ? `+${Math.round(kingRootsShare(rank) * 100)}%` : "None";

/** The cave's door: which of the King's ranks to fight, what beating it gives, and the roots learned so far. */
export function createDungeonWindow(deps: {
  state: () => DungeonWindowState;
  /** The server's clock: repeats start over at midnight UTC. */
  nowMs: () => number;
  enter: (rank: number) => Promise<boolean>;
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
        <button type="button" class="guild-button" data-step="-1" aria-label="Lower Rank">−</button>
        <div aria-live="polite"><strong data-rank></strong><span data-trick></span></div>
        <button type="button" class="guild-button" data-step="1" aria-label="Higher Rank">+</button>
      </section>
      <section>
        <h3>Boss Loot</h3>
        <div class="soul-goals">
          <div class="soul-pair" data-roots-row><span>King's Roots</span><strong>+1 Rank</strong></div>
          <div class="soul-pair" data-shard-row><span>Starshards</span><strong data-shards></strong></div>
          <div class="soul-pair" data-repeat-row><span>Starshard Repeats Today</span><strong data-repeats></strong></div>
          <div class="soul-pair"><span>Refining Ore</span><strong>${DUNGEON_LOOT.ore}</strong></div>
          <div class="soul-pair"><span>${look} Look</span><strong>1 in ${DUNGEON_LOOT.lookOneIn}</strong></div>
        </div>
      </section>
      <section class="soul-boost">
        <div class="soul-pair"><h3 data-level></h3><span data-mastered></span></div>
        <div class="soul-step"><div>Now<strong data-current></strong></div>
          <span aria-hidden="true" data-more>→</span><div data-more>Next Rank<strong data-next></strong></div>
        </div>
        <p>The King's roots fight for you everywhere. Every ${KING_ROOTS.every} seconds they strike up to ${KING_ROOTS.targets} enemies near your target, adding this much of your damage to each. Your rank stays after prestige.</p>
        <p>He is always sized to you, so each rank is trickier but takes no longer.</p>
        <div class="soul-pair" data-relic-row><span>Your Relic</span><strong data-relic></strong></div>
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
  let rank = 0, pending = false, error = "";
  const put = (selector: string, value: string) => {
    const node = find(selector);
    if (node.textContent !== value) node.textContent = value;
  };

  function render() {
    const { record, relic, endless } = deps.state();
    rank = enteredKingRank(record.rank, rank);
    const now = deps.nowMs(), left = repeatsLeft(record, now), pays = kingWinPays(rank, record.rank, endless, left), mastered = record.rank >= KING_MAX_RANK;
    put("[data-rank]", `King Rank ${rank}`);
    put("[data-trick]", pays.newRank ? `New · ${KING_TRICKS[rank - 1]}` : KING_TRICKS[rank - 1]);
    shallower.disabled = rank <= 1;
    deeper.disabled = rank >= nextKingRank(record.rank);
    find("[data-roots-row]").hidden = !pays.newRank;
    find("[data-shard-row]").hidden = !pays.newRank && !pays.repeat;
    put("[data-shards]", String(pays.starshards));
    find("[data-repeat-row]").hidden = !pays.repeat;
    put("[data-repeats]", left ? `${left} Left` : `None · Resets in ${formatRemaining(dungeonDayEndsAtMs(now) - now)}`);
    put("[data-level]", record.rank ? `King's Roots Rank ${record.rank}` : "King's Roots");
    put("[data-mastered]", mastered ? "Mastered" : "");
    put("[data-current]", rootsText(record.rank));
    put("[data-next]", rootsText(record.rank + 1));
    for (const part of dialog.querySelectorAll<HTMLElement>("[data-more]")) part.hidden = mastered;
    find(".soul-step").style.gridTemplateColumns = mastered ? "1fr" : "";
    find("[data-relic-row]").hidden = relic <= 0;
    put("[data-relic]", `${soulMultiplierText(relicMultiplier(relic))} Stats`);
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
    if (pending) return;
    error = message;
    if (!message) rank = 0;
    render();
    deps.clearInput?.();
    openNonModalDialog(dialog);
    find(".soul-body").scrollTop = 0;
    enter.focus({ preventScroll: true });
  }
  for (const button of [shallower, deeper]) button.addEventListener("click", () => { rank += Number(button.dataset.step); render(); });
  enter.addEventListener("click", async () => {
    if (pending) return;
    pending = true;
    const picked = rank;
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
