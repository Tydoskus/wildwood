import { afterEach, expect, it, vi } from "vitest";
import { chatFixture, mountChat } from "../../tests/helpers/chat-controller";

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const { coop } = chatFixture();
  const view = mountChat(coop);
  view.document.documentElement.classList.add("compact-hud");
  const { panel, sizeToggle, header, form, sendButton, backButton } = view.elements;
  header.append(sizeToggle);
  form.append(sendButton, backButton);
  const submit = () => form.dispatchEvent(new view.window.Event("submit", { bubbles: true, cancelable: true }));
  return { ...view, coop, submit, quick: () => panel.classList.contains("is-quick") };
}

it("opens a quick send on the preview and full chat on the icon", async () => {
  const { elements, chat, coop, quick, submit } = setup();
  const send = vi.spyOn(coop, "sendChatMessage");
  const lines = elements.messages.querySelectorAll<HTMLElement>(".chat-message-body");
  expect(lines.length).toBe(2);
  lines[0].click();
  expect(quick()).toBe(true);
  expect(chat.isMaximized()).toBe(false);
  elements.input.value = "hello";
  submit();
  await vi.waitFor(() => expect(quick()).toBe(false));
  expect(send).toHaveBeenCalledExactlyOnceWith("hello", 0n);
  expect(chat.isMaximized()).toBe(false);
  elements.sizeToggle.click();
  expect(chat.isMaximized()).toBe(true);
});

it("sends to the active guild and leaves full chat closed", async () => {
  const { elements, chat, coop, quick, submit } = setup();
  const guild = vi.spyOn(coop.social!, "sendGuildMessage");
  const world = vi.spyOn(coop, "sendChatMessage");
  elements.sizeToggle.click();
  elements.panel.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1].click();
  chat.minimize();
  elements.messages.querySelectorAll<HTMLElement>(".chat-message-body")[1].click();
  expect(elements.form.querySelector(".chat-quick-recipient")?.textContent).toBe("Guild");
  expect(quick()).toBe(true);
  elements.input.value = "Ready";
  submit();
  await vi.waitFor(() => expect(quick()).toBe(false));
  expect(guild).toHaveBeenCalledExactlyOnceWith("Ready", 0n);
  expect(world).not.toHaveBeenCalled();
  expect(chat.isMaximized()).toBe(false);
});

it("keeps the draft when switching from quick send to full chat", () => {
  const { elements, chat, quick } = setup();
  elements.messages.click();
  elements.input.value = "Working on it";
  elements.input.click();
  expect(quick()).toBe(true);
  elements.sizeToggle.click();
  expect(chat.isMaximized()).toBe(true);
  expect(quick()).toBe(false);
  expect(elements.input.value).toBe("Working on it");
  expect(elements.backButton.hidden).toBe(false);
});

it("keeps drafts when canceled or rejected and preserves the private recipient", async () => {
  const { elements, chat, coop, quick, submit } = setup();
  const send = vi.spyOn(coop.social!, "sendPrivateMessage").mockResolvedValue({ ok: false, error: "Offline" });
  const peer = coop.social!.privateConversations()[0];
  chat.openPrivate(peer.name, peer.identity);
  chat.minimize();
  elements.messages.click();
  elements.input.value = "hello";
  elements.backButton.click();
  expect(quick()).toBe(false);
  elements.messages.click();
  expect(elements.input.value).toBe("hello");
  submit();
  await vi.waitFor(() => expect(elements.input.value).toBe("hello"));
  expect(send).toHaveBeenCalledExactlyOnceWith(peer.identity, "hello", 0n);
  expect(quick()).toBe(true);
  chat.minimize();
});

it("keeps the normal chat action in classic and requires age verification in compact", () => {
  const { elements, chat, coop, document, quick } = setup();
  document.documentElement.classList.remove("compact-hud");
  elements.messages.click();
  expect(chat.isMaximized()).toBe(true);
  chat.minimize();
  document.documentElement.classList.add("compact-hud");
  coop.ageVerified = () => false;
  elements.messages.click();
  expect(quick()).toBe(false);
  expect(chat.isMaximized()).toBe(false);
});
