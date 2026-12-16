import { setAttr, setHidden } from "./dom-write";

// These point to the same controls as Settings, including their saved choices and side effects.
const quickSettings = [
  ["Quests", "questTrackerToggle"],
  ["Research", "hudTimer-research"],
  ["Upgrades", "hudTimer-slotOne", "hudTimer-slotTwo", "hudTimer-slotThree"],
  ["Stats", "statTrackerToggle"],
  ["DPS", "dpsBreakdownToggle"],
  ["Zoom", "cameraZoomToggle"],
  ["Guilds", "pinGuildToggle"],
  ["Rank", "pinRankToggle"],
  ["Chat lines", "pinChatToggle"],
  ["Cutscenes", "portalCutscenesToggle"],
] as const;

export function installQuickSettings(controls: HTMLElement) {
  const doc = controls.ownerDocument;
  const refresh = quickSettings.map(([label, ...ids]) => {
    const pin = doc.createElement("button");
    pin.type = "button";
    pin.textContent = label;
    pin.dataset.setting = ids[0];
    controls.append(pin);
    // Settings for the timers and trackers mount after the shell.
    const sources = () => ids.map(id => doc.getElementById(id) as HTMLButtonElement | null)
      .filter((control): control is HTMLButtonElement => Boolean(control && !control.disabled));
    const on = (control: HTMLButtonElement) => control.getAttribute("aria-pressed") === "true";
    const sync = () => {
      const buttons = sources();
      setHidden(pin, !buttons.length);
      setAttr(pin, "aria-pressed", buttons.every(on) ? "true" : buttons.some(on) ? "mixed" : "false");
    };
    pin.addEventListener("click", event => {
      event.stopPropagation();
      const buttons = sources();
      const show = !buttons.every(on);
      for (const button of buttons) if (on(button) !== show) button.click();
      sync();
    });
    return sync;
  });
  return () => { for (const sync of refresh) sync(); };
}
