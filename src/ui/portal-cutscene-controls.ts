import { gameConfirm } from "./confirm-dialog";
import { chatOrFullscreenOpen, screenIsBusy } from "./gameplay-windows";

export function portalCutsceneBlocked(overlay: HTMLElement) {
  const doc = overlay.ownerDocument;
  // Only scan dialogs on entry. During playback the cutscene owns the screen.
  return overlay.hidden ? screenIsBusy(doc) : chatOrFullscreenOpen(doc);
}

export function installPortalSkip(button: HTMLButtonElement, skip: () => boolean, disable: () => void) {
  button.addEventListener("click", async event => {
    event.stopPropagation();
    if (!skip()) return;
    if (await gameConfirm({
      message: "Skip all future portal cutscenes?",
      cancelLabel: "Just this one",
      confirmLabel: "Skip all",
    })) disable();
  });
}
