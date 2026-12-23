import { setDisabled, setHidden, setText } from "./dom-write";
/** A manual lookup avoids subscribing to every player's map or movement. */
export function createPlayerTravelControl(parent: HTMLElement, dependencies: {
  allowed: () => boolean;
  travel: (query: string) => Promise<void>;
  showMessage: (message: string, color: string) => void;
}) {
  const form = document.createElement("form");
  form.className = "dev-control-row";
  form.innerHTML = `<label for="devPlayerTravelName">Teleport to Player</label>
    <input id="devPlayerTravelName" class="is-wide" type="text" maxlength="80" placeholder="Username or account ID" autocomplete="off" required>
    <button class="secondary-button" type="submit">Teleport</button>`;
  const input = form.querySelector("input")!;
  const button = form.querySelector("button")!;
  let pending = false;
  const render = () => {
    setHidden(form, !dependencies.allowed());
    setDisabled(input, pending || form.hidden);
    setDisabled(button, pending || form.hidden);
    setText(button, pending ? "Teleporting…" : "Teleport");
  };
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const query = input.value.trim();
    if (pending || !query || !dependencies.allowed()) return;
    pending = true; render();
    try { await dependencies.travel(query); }
    catch (error) { dependencies.showMessage(error instanceof Error ? error.message : "Teleport failed. Try again.", "#ff9b91"); }
    finally { pending = false; render(); }
  });
  parent.prepend(form); render();
  return { render, element: form };
}
