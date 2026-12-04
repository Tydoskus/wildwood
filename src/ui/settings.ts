// Status renders run on the 100ms HUD tick whether or not the settings window is open.
import { setText } from "./dom-write";
export { setText };

export function renderBooleanSetting(button: HTMLElement, enabled: boolean) {
  // Some callers refresh every frame; rewriting the same text still replaces
  // the text node, and the browser lays it out and repaints it again.
  const label = enabled ? "ON" : "OFF";
  if (button.textContent !== label) button.textContent = label;
  if (button.getAttribute("aria-pressed") !== String(enabled)) button.setAttribute("aria-pressed", String(enabled));
  button.classList.toggle("is-off", !enabled);
}

export function renderChoiceSetting(button: HTMLElement, label: string, off = false) {
  if (button.textContent !== label) button.textContent = label;
  button.classList.toggle("is-off", off);
}

export function renderLatencyStatus(
  element: HTMLElement,
  visible: boolean,
  latencyMs: number | null | undefined,
  connected: boolean,
) {
  if (element.hidden !== !visible) element.hidden = !visible;
  if (!visible) return;
  const rounded = typeof latencyMs === "number" && Number.isFinite(latencyMs)
    ? Math.round(latencyMs)
    : null;
  const displayed = connected ? rounded : null;
  const text = displayed !== null ? `PING: ${displayed}MS` : "PING: --";
  setText(element, text);
  const quality = displayed === null
    ? ""
    : displayed <= 80 ? "good" : displayed <= 150 ? "fair" : "poor";
  if (element.dataset.quality !== quality) element.dataset.quality = quality;
}

export function renderVolume(
  input: HTMLInputElement,
  value: HTMLElement,
  volume: number,
) {
  const percent = Math.round(volume * 100);
  input.value = String(percent);
  input.style.setProperty("--volume-percent", `${percent}%`);
  input.setAttribute("aria-valuetext", `${percent}%`);
  value.textContent = `${percent}%`;
}

export function renderFullscreenSetting(
  button: HTMLButtonElement,
  supported: boolean,
  active: boolean,
) {
  button.disabled = !supported;
  button.textContent = supported ? (active ? "Exit" : "Enter") : "N/A";
}

export function renderConnectionStatus(element: HTMLElement, connected: boolean) {
  setText(element, connected ? "Online" : "Offline");
  if (element.classList.contains("is-offline") !== !connected) element.classList.toggle("is-offline", !connected);
}

/** What Settings' Account button does: sign out whenever an account is signed in or stored. */
export function accountButtonAction(account: { signedIn: boolean; hasAccountToken?: boolean } | undefined) {
  return account?.signedIn || account?.hasAccountToken ? "sign-out" : "sign-in";
}

export function renderAccountStatus(
  button: HTMLElement,
  status: HTMLElement,
  account: { signedIn: boolean; notice: string; hasAccountToken?: boolean },
) {
  const accountStored = accountButtonAction(account) === "sign-out";
  // A guest signs in here, any time: an existing account loads; a new one takes the guest save.
  setText(button, accountStored ? "Sign Out" : "Sign In");
  const text = account.notice || (accountStored ? "Signed In · Account Save" : "Guest · Sign In to Load Your Account or Keep This Save");
  setText(status, text);
  const error = /FAILED|WAIT|CHECK|NOT MOVED|STILL OPEN/.test(text);
  if (status.classList.contains("is-signed-in") !== account.signedIn) status.classList.toggle("is-signed-in", account.signedIn);
  if (status.classList.contains("is-error") !== error) status.classList.toggle("is-error", error);
}
