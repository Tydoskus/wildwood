import { afterEach, expect, it, vi } from "vitest";
import { chatFixture, closeChats, mountChat } from "../../tests/helpers/chat-controller";
import { requestQuickChat } from "./chat-quick-send";
import { bindPlayerNameTags } from "../app/player-name-tags";

afterEach(closeChats);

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

it("only shows prestige in full chat, including after minimizing again", () => {
  bindPlayerNameTags({ prefix: () => "", revision: () => 1, prestigeLevel: () => 106 });
  try {
    const { elements, chat } = setup();
    const badge = () => elements.messages.querySelector(".chat-name .player-prestige-badge");
    expect(elements.messages.querySelector(".chat-name-text")?.textContent).toBeTruthy();
    expect(badge()).toBeNull();
    elements.sizeToggle.click();
    expect(badge()?.textContent).toBe("106");
    chat.minimize();
    expect(badge()).toBeNull();
  } finally {
    bindPlayerNameTags({ prefix: () => "", revision: () => 0, prestigeLevel: () => 0 });
  }
});

it("positions only the quick composer above the keyboard without scrolling the game", () => {
  const { elements, window, chat } = setup();
  const view = { height: 514, offsetTop: 30, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("visualViewport", view);
  vi.stubGlobal("innerHeight", 844);
  const focus = vi.spyOn(elements.input, "focus");
  requestQuickChat(elements.panel);
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  const inset = () => elements.panel.style.getPropertyValue("--chat-keyboard");
  expect(inset()).toBe("300px");
  const resize = view.addEventListener.mock.calls.find(([type]) => type === "resize")![1];
  view.height = window.innerHeight;
  view.offsetTop = 0;
  resize();
  expect(inset()).toBe("0px");
  chat.minimize();
  expect(inset()).toBeFalsy();
  expect(view.removeEventListener).toHaveBeenCalledWith("resize", resize);
});

it("opens full chat from a preview line or icon and uses quick send for the keyboard", async () => {
  const { elements, chat, coop, quick, submit } = setup();
  const send = vi.spyOn(coop, "sendChatMessage");
  const lines = elements.messages.querySelectorAll<HTMLElement>(".chat-message-body");
  expect(lines.length).toBe(2);
  lines[0].click();
  expect(quick()).toBe(false);
  expect(chat.isMaximized()).toBe(true);
  chat.minimize();
  requestQuickChat(elements.panel);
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

it.each(["", "  \n "])("closes an empty quick send (%j) without sending or closing full chat", blank => {
  const { elements, chat, coop, quick, submit } = setup();
  const send = vi.spyOn(coop, "sendChatMessage");
  requestQuickChat(elements.panel);
  elements.input.value = blank;
  submit();
  expect(quick()).toBe(false);
  expect(elements.input.value).toBe("");
  expect(elements.backButton.hidden).toBe(true);
  expect(elements.panel.style.getPropertyValue("--chat-keyboard")).toBeFalsy();
  elements.sizeToggle.click();
  submit();
  expect(chat.isMaximized()).toBe(true);
  expect(send).not.toHaveBeenCalled();
});

it("sends to the active guild and leaves full chat closed", async () => {
  const { elements, chat, coop, quick, submit } = setup();
  const guild = vi.spyOn(coop.social!, "sendGuildMessage");
  const world = vi.spyOn(coop, "sendChatMessage");
  elements.sizeToggle.click();
  elements.panel.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1].click();
  chat.minimize();
  requestQuickChat(elements.panel);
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
  requestQuickChat(elements.panel);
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
  requestQuickChat(elements.panel);
  elements.input.value = "hello";
  elements.backButton.click();
  expect(quick()).toBe(false);
  requestQuickChat(elements.panel);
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
  requestQuickChat(elements.panel);
  expect(quick()).toBe(true);
  chat.minimize();
  elements.messages.click();
  expect(chat.isMaximized()).toBe(true);
  chat.minimize();
  document.documentElement.classList.add("compact-hud");
  coop.ageVerified = () => false;
  requestQuickChat(elements.panel);
  expect(quick()).toBe(false);
  expect(chat.isMaximized()).toBe(false);
});
