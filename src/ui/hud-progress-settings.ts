import { renderBooleanSetting } from "./settings";

export type HudTimerKind = "research" | "slotOne" | "slotTwo" | "slotThree" | "adTimer" | "run";
const SETTINGS: readonly { kind: HudTimerKind; label: string; key: string; shownByDefault?: false }[] = [
  { kind: "research", label: "Tech Timer", key: "wildstat-hud-tech-timer-visible" },
  { kind: "slotOne", label: "Upgrade Queue 1 Timer", key: "wildstat-hud-slot-one-timer-visible" },
  { kind: "slotTwo", label: "Upgrade Queue 2 Timer", key: "wildstat-hud-slot-two-timer-visible" },
  { kind: "slotThree", label: "Upgrade Queue 3 Timer", key: "wildstat-hud-slot-three-timer-visible" },
  // The ad's wait until the next one. Hidden unless asked for; the ad button
  // itself still appears whenever an ad is ready.
  { kind: "adTimer", label: "Ad Timer", key: "wildstat-hud-ad-timer-visible", shownByDefault: false },
  // The prestige run's time and split against the best (prestige-runs-tab.ts). Hidden unless asked for.
  { kind: "run", label: "Run Timer", key: "wildstat-hud-run-timer-visible", shownByDefault: false },
];

/** Each countdown has its own saved visibility switch in Settings. */
export function installHudProgressSettings(panel: HTMLElement, onChange: () => void, storage: Pick<Storage, "getItem" | "setItem"> | null = null) {
  const visible = {} as Record<HudTimerKind, boolean>;
  const anchor = panel.querySelector("#statTrackerToggle")?.closest(".setting-row");
  const document = panel.ownerDocument;
  const load: (() => void)[] = [];
  for (const setting of SETTINGS) {
    // Classic starts with its countdowns on the HUD. Compact keeps them inside
    // Upgrade Tasks until pinned, without changing the player's Classic layout.
    const compactPin = () => setting.shownByDefault !== false && document.documentElement.classList.contains("compact-hud");
    const key = () => compactPin() ? setting.key + "-compact" : setting.key;
    const row = document.createElement("div");
    row.className = "setting-row";
    const label = document.createElement("span");
    label.textContent = setting.label;
    const button = document.createElement("button");
    button.id = "hudTimer-" + setting.kind;
    button.className = "setting-toggle";
    button.type = "button";
    button.setAttribute("aria-label", setting.label.toLowerCase());
    const render = () => renderBooleanSetting(button, visible[setting.kind]);
    const read = () => {
      let stored: string | null = null;
      try { stored = storage?.getItem(key()) ?? null; } catch { /* Use the default. */ }
      visible[setting.kind] = stored === null ? !compactPin() && setting.shownByDefault !== false : stored !== "false";
      render();
    };
    load.push(read);
    button.addEventListener("click", () => {
      visible[setting.kind] = !visible[setting.kind];
      try { storage?.setItem(key(), String(visible[setting.kind])); } catch { /* Keep current session choice. */ }
      render();
      onChange();
    });
    read();
    row.append(label, button);
    if (anchor) anchor.before(row); else panel.append(row);
  }
  document.defaultView?.addEventListener("wildstat:hud-layout", () => {
    for (const read of load) read();
    onChange();
  });
  return { visible: (kind: HudTimerKind) => visible[kind] };
}
