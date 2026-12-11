/**
 * Shared lifecycle for non-modal Town & world station `<dialog>` sheets.
 * Mounting inside `#hud` (z-index: 6) and opening via `dialog.show()` instead of
 * `showModal()` keeps the bottom toolbar, chat, inventory, confirmations (`#gameConfirm`),
 * item inspection (`#itemInspectionPanel`), and `#offlineProgress` cleanly layered and interactive.
 */
export function mountNonModalSheet(...dialogs: HTMLDialogElement[]) {
  const host = document.getElementById("hud") ?? document.body;
  for (const dialog of dialogs) dialog.classList.add("non-modal-sheet");
  host.append(...dialogs);
}

export function openNonModalDialog(dialog: HTMLDialogElement, options?: { keepOpen?: readonly HTMLDialogElement[] }) {
  if (dialog.open) return;
  const keep = new Set<HTMLDialogElement>([dialog, ...(options?.keepOpen ?? [])]);
  for (const other of document.querySelectorAll<HTMLDialogElement>("dialog.non-modal-sheet")) {
    if (other.open && !keep.has(other)) closeNonModalDialog(other);
  }
  if (typeof dialog.show === "function") dialog.show();
  else {
    dialog.setAttribute("open", "");
    dialog.open = true;
  }
}

export function closeNonModalDialog(dialog: HTMLDialogElement) {
  if (!dialog.open) return;
  if (typeof dialog.close === "function") dialog.close();
  else {
    dialog.removeAttribute("open");
    dialog.open = false;
  }
}

/** Handles Escape on a non-modal `<dialog>` (which does not fire `cancel` natively) without stealing handled keys. */
export function bindNonModalEscape(dialog: HTMLDialogElement, onEscape: () => void) {
  dialog.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    onEscape();
  });
}
