import { endlessIndexForStage, endlessStageNumber } from "../../shared/campaign-registry";
import { setDisabled, setHidden, setText } from "./dom-write";
type EndlessTravelDependencies = {
  allowed: () => boolean;
  travel: (number: number) => Promise<boolean>;
  showMessage: (message: string, color: string) => void;
};

/** Also usable by a local guest with only the server's narrow travel permission. */
export function createEndlessTravelControl(parent: HTMLElement, dependencies: EndlessTravelDependencies) {
  const row = document.createElement("form");
  row.className = "setting-row";
  row.hidden = true;
  const first = endlessStageNumber(1);
  row.innerHTML = `<span>ENDLESS · DEV</span><div class="dev-load-test-actions">
    <input type="number" min="${first}" max="${Number.MAX_SAFE_INTEGER}" step="1" value="${first}" inputmode="numeric" aria-label="Endless map number" required />
    <button class="secondary-button" type="submit">GO</button></div>`;
  const input = row.querySelector("input")!;
  const button = row.querySelector("button")!;
  parent.append(row);
  let pending = false;
  function render() {
    setHidden(row, !dependencies.allowed());
    setDisabled(input, pending || row.hidden);
    setDisabled(button, pending || row.hidden);
    setText(button, pending ? "GOING…" : "GO");
  }
  row.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (pending || !dependencies.allowed()) return;
    const number = Number(input.value);
    if (!Number.isSafeInteger(number) || number < first) {
      dependencies.showMessage(`ENTER A WHOLE MAP NUMBER OF ${first} OR HIGHER`, "#ffbc91");
      return;
    }
    pending = true;
    render();
    try {
      if (!await dependencies.travel(endlessIndexForStage(number))) dependencies.showMessage("TELEPORT UNAVAILABLE · TRY AGAIN", "#ffbc91");
    } catch (error) {
      dependencies.showMessage(error instanceof Error ? error.message : "TELEPORT FAILED · TRY AGAIN", "#ffbc91");
    } finally {
      pending = false;
      render();
    }
  });
  render();
  return { render, element: row };
}
