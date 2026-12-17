import { expect, it, vi } from "vitest";
import { parseHTML } from "linkedom";
import { createPrestigeChallengePanel, installPrestigeTabs } from "./prestige-challenge-panel";

it("shows Reflect Only's rule and reward, and confirms starting or abandoning it", async () => {
  const { document } = parseHTML("<html><body><div id='panel'></div></body></html>");
  const container = document.getElementById("panel") as unknown as HTMLElement;
  let state = { active: false, completed: 2 };
  const start = vi.fn(async () => { state = { ...state, active: true }; return { ok: true }; });
  const abandon = vi.fn(async () => { state = { ...state, active: false }; return { ok: true }; });
  const confirm = vi.fn(async (_request: { message: string }) => true);
  const panel = createPrestigeChallengePanel({ container, state: () => state, locked: () => null, start, abandon, confirm });
  expect(container.textContent).toContain("Reflect Only");
  expect(container.textContent).toContain("Only hits you throw back with the Reflect perk");
  expect(container.querySelector(".prestige-challenge-goal strong")!.textContent).toBe("Clear Endless 27");
  expect(container.textContent).toContain("Starting saves your run");
  expect(container.textContent).toContain("Map 25 boss → Endless 26 → Endless 27 → Endless 28");
  expect(container.textContent).toContain("+0.5 attacks/sec");
  expect(container.textContent).toContain("+1 Reflect Rank Cap");
  expect(container.textContent).toContain("Won so far: +1 attacks/sec and +2 Reflect Rank Cap, for good");
  expect(container.querySelectorAll(".prestige-challenge-pips li.is-done")).toHaveLength(2);
  const button = container.querySelector("button")!;
  button.click(); await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
  panel.render(); expect(button.textContent).toBe("Drop out");
  expect(container.textContent).toContain("Challenge 3 of 4 · in progress");
  expect(container.textContent).toContain("Drop out any time: this run is kept");
  expect(container.textContent).not.toContain("Starting saves your run");
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  button.click(); await vi.waitFor(() => expect(abandon).toHaveBeenCalledOnce());
  expect(state.completed).toBe(2);
  expect(confirm.mock.calls[0][0].message).toContain("saved and restored");
  state = { active: false, completed: 4 }; panel.render();
  expect(button.disabled).toBe(true);
  expect(container.textContent).toContain("Won: +2 attacks/sec and +4 Reflect Rank Cap, for good");
});

it("names why the challenge is locked and keeps its button off", () => {
  const { document } = parseHTML("<html><body><div id='panel'></div></body></html>");
  const container = document.getElementById("panel") as unknown as HTMLElement;
  createPrestigeChallengePanel({ container, state: () => ({ active: false, completed: 0 }), locked: () => "Prestige once to unlock",
    start: vi.fn(), abandon: vi.fn() });
  expect(container.textContent).toContain("Prestige once to unlock");
  expect(container.querySelector("button")!.disabled).toBe(true);
});

it("switches between the Perks and Challenge tabs", () => {
  const { document } = parseHTML(`<html><body>
    <button id="a" class="prestige-tab is-active" aria-controls="pa"></button><button id="b" class="prestige-tab" aria-controls="pb"></button>
    <div id="pa"></div><div id="pb" hidden></div></body></html>`);
  installPrestigeTabs(document as unknown as Document);
  (document.getElementById("b") as unknown as HTMLButtonElement).click();
  expect(document.getElementById("pa")!.hidden).toBe(true);
  expect(document.getElementById("pb")!.hidden).toBe(false);
  expect(document.getElementById("b")!.getAttribute("aria-selected")).toBe("true");
});

it("offers to drop back in to a parked challenge run", async () => {
  const { document } = parseHTML("<html><body><div id='panel'></div></body></html>");
  const container = document.getElementById("panel") as unknown as HTMLElement;
  const start = vi.fn(async () => ({ ok: true }));
  const confirm = vi.fn(async (_request: { message: string; confirmLabel?: string }) => true);
  createPrestigeChallengePanel({ container, state: () => ({ active: false, completed: 1, parked: true }), locked: () => null,
    start, abandon: vi.fn(), confirm });
  const button = container.querySelector("button")!;
  expect(button.textContent).toBe("Drop back in");
  expect(container.textContent).toContain("Challenge 2 of 4 · dropped out");
  expect(container.textContent).toContain("Your challenge run is kept where you left it");
  button.click();
  await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(confirm.mock.calls[0][0]).toMatchObject({ confirmLabel: "Drop back in" });
});

it("leaves the panel's nodes alone when it is rendered every frame with nothing changed", () => {
  const { document } = parseHTML("<html><body><div id='panel'></div></body></html>");
  const container = document.getElementById("panel") as unknown as HTMLElement;
  let state = { active: false, completed: 1 };
  const panel = createPrestigeChallengePanel({ container, state: () => state, locked: () => null,
    start: async () => ({ ok: true }), abandon: async () => ({ ok: true }) });
  const term = container.querySelector(".prestige-challenge-terms li");
  panel.render(); panel.render();
  expect(container.querySelector(".prestige-challenge-terms li")).toBe(term);
  state = { active: true, completed: 1 }; panel.render();
  expect(container.querySelector(".prestige-challenge-terms li")).not.toBe(term);
  expect(container.textContent).toContain("Challenge 2 of 4 · in progress");
});
