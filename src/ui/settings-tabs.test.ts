import { expect, it, onTestFinished, vi } from "vitest";
import { parseHTML } from "linkedom";
import { installSettingsTabs } from "./settings-tabs";

it("shows matching tabs during search, respects hidden rows and restores the selected tab", () => {
  const { document, window } = parseHTML(`<html><body><section id="settingsPanel">
    <div class="setting-row">Music hints<button id="chatToggle">ON</button></div>
    <div class="setting-row">Music volume<input id="musicVolume"></div>
    <div class="setting-row" id="developerSettingsRow" hidden>Music diagnostics</div>
    <div class="window-back-footer"></div>
  </section></body></html>`);
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  onTestFinished(() => { vi.unstubAllGlobals(); });
  installSettingsTabs(document as unknown as Document);
  const input = document.querySelector(".settings-search input") as HTMLInputElement;
  const visible = () => [...document.querySelectorAll(".settings-tab-panel:not([hidden])")].map(panel => panel.id);
  const search = (query: string) => {
    input.value = query;
    input.dispatchEvent(new window.Event("input"));
  };
  expect(visible()).toEqual(["settings-game-panel"]);
  search("music");
  expect(visible()).toEqual(["settings-game-panel", "settings-audio-panel"]);
  expect(document.getElementById("developerSettingsRow")!.hidden).toBe(true);
  document.getElementById("settings-audio-tab")!.click();
  expect(visible()).toEqual(["settings-game-panel", "settings-audio-panel"]);
  search("diagnostics only");
  expect(visible()).toEqual([]);
  expect(document.querySelector(".settings-search-empty")!.hasAttribute("hidden")).toBe(false);
  search("");
  expect(visible()).toEqual(["settings-audio-panel"]);
});

it("groups existing controls without nesting, preserving state and handlers and leaving Tutorial last", () => {
  const { document } = parseHTML(`<html><body><section id="settingsPanel">
    <h2 id="settingsTitle">Settings</h2>
    <div class="setting-row"><span>Attack Range</span><button id="attackRangeToggle" aria-pressed="false">OFF</button></div>
    <div class="setting-row"><span>Chat</span><button id="chatToggle">ON</button></div>
    <div class="setting-row"><span>FPS</span><button id="fpsToggle">ON</button></div>
    <div class="setting-row"><button id="statTrackerToggle">ON</button></div>
    <div class="window-back-footer"><button>Back</button></div>
    </section></body></html>`);
  const toggle = document.getElementById("attackRangeToggle")!;
  const click = vi.fn();
  toggle.addEventListener("click", click);
  installSettingsTabs(document as unknown as Document);
  const panel = document.getElementById("settings-game-panel")!;
  const groups = [...panel.querySelectorAll("details")];
  expect(groups).toHaveLength(4);
  expect(groups.map(group => group.querySelector("summary > span")!.textContent))
    .toEqual(["Display & HUD", "Players & Social", "Device & Performance", "Game Tips"]);
  expect(panel.querySelector("details details")).toBeNull();
  expect(groups.every(group => !group.hasAttribute("open"))).toBe(true);
  expect(groups[0].querySelector("#attackRangeToggle")).toBe(toggle);
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  toggle.click();
  expect(click).toHaveBeenCalledOnce();
  expect(groups[1].querySelector("#chatToggle")).not.toBeNull();
  expect(groups[2].querySelector("#fpsToggle")).not.toBeNull();
  expect(panel.lastElementChild!.querySelector("#replayTutorialBtn")).not.toBeNull();
});
