const BUSY_BODY_STATES = ".is-cutscene, .is-replaying, .is-onboarding, .is-dueling";
const WINDOW_SELECTOR = '[role="dialog"], [role="alertdialog"], dialog[open]';

function shown(element: Element) {
  if (element.closest("[hidden], dialog:not([open])")) return false;
  const check = (element as HTMLElement).checkVisibility;
  return typeof check === "function" ? check.call(element, { visibilityProperty: true }) : true;
}

/** Unlike a typing indicator, the composer stays open while a draft sits idle. */
export function chatOrFullscreenOpen(root: Document) {
  return root.documentElement.classList.contains("has-fullscreen-window")
    || root.getElementById("compactMenu")?.hidden === false
    || Boolean(root.getElementById("chatPanel")?.matches(".is-quick, .is-large"))
    || Boolean(root.activeElement?.matches('textarea, input:not([type]), input[type="text"], [contenteditable="true"]'));
}

/** Unsolicited popups and portal scenes wait until gameplay has the screen. */
export function screenIsBusy(root: Document, own?: Element) {
  if (root.body.matches(BUSY_BODY_STATES) || chatOrFullscreenOpen(root)) return true;
  const gameOver = root.getElementById("gameOver");
  if (gameOver && shown(gameOver)) return true;
  for (const window of root.querySelectorAll(WINDOW_SELECTOR)) {
    if (own?.contains(window)) continue;
    if (shown(window)) return true;
  }
  return false;
}
