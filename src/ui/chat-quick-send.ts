export const QUICK_CHAT_EVENT = "wildstat:quick-chat";

export function requestQuickChat(panel: HTMLElement) {
  const view = panel.ownerDocument.defaultView;
  if (view) panel.dispatchEvent(new view.Event(QUICK_CHAT_EVENT));
}

type Composer = {
  panel: HTMLElement;
  form: HTMLFormElement;
  input: HTMLTextAreaElement;
  backButton: HTMLButtonElement;
};

/** The ordinary chat form, opened over the two-line preview without loading history. */
export function createQuickChat({ panel, form, input, backButton }: Composer, sync: () => void) {
  const recipient = document.createElement("strong");
  recipient.className = "chat-quick-recipient";
  recipient.hidden = true;
  form.prepend(recipient);
  let session: object | null = null;

  function position() {
    const view = window.visualViewport;
    // Only lift the field by the keyboard space the browser hasn't already removed.
    const inset = view ? Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)) : 0;
    panel.style.setProperty("--chat-keyboard", `${inset}px`);
  }
  function outside(event: Event) {
    if (!panel.contains(event.target as Node)) close();
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }
  function close() {
    if (!session) return;
    session = null;
    input.blur();
    panel.classList.remove("is-quick");
    recipient.hidden = true;
    backButton.hidden = true;
    panel.style.removeProperty("--chat-keyboard");
    window.visualViewport?.removeEventListener("resize", position);
    window.visualViewport?.removeEventListener("scroll", position);
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", escape, true);
    window.removeEventListener("wildstat:hud-layout", close);
    sync();
  }
  function open(name: string) {
    if (!session) {
      session = {};
      recipient.textContent = name;
      recipient.hidden = false;
      backButton.hidden = false;
      panel.classList.add("is-quick");
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("keydown", escape, true);
      window.addEventListener("wildstat:hud-layout", close);
      window.visualViewport?.addEventListener("resize", position);
      window.visualViewport?.addEventListener("scroll", position);
      position();
      sync();
    }
    if (!input.disabled) input.focus({ preventScroll: true });
  }
  return { open, close, active: () => Boolean(session), session: () => session };
}
