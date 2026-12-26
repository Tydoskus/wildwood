import { afterEach, expect, it, vi } from "vitest";
import { parseHTML } from "linkedom";
import { createFullscreenMovementGate, FULLSCREEN_MOVEMENT_DELAY_MS } from "./fullscreen-movement";

afterEach(() => { vi.useRealTimers(); });

it("keeps figures on the map while full chat pauses movement, respecting the eye preference", async () => {
  vi.useFakeTimers();
  const { document } = parseHTML('<html><body><div id="chatPanel"></div></body></html>');
  const chat = document.getElementById("chatPanel")!;
  const setVisible = vi.fn();
  const gate = createFullscreenMovementGate(setVisible);
  gate.setWanted(true);
  gate.watchWindows(document);
  chat.classList.add("is-large");
  await vi.advanceTimersByTimeAsync(FULLSCREEN_MOVEMENT_DELAY_MS + 1);
  expect(setVisible).toHaveBeenLastCalledWith(false, true);
  chat.classList.remove("is-large");
  await vi.advanceTimersByTimeAsync(0);
  expect(setVisible.mock.calls).toEqual([[true, false], [false, true], [true, false]]);
  gate.setWanted(false);
  chat.classList.add("is-large");
  await vi.advanceTimersByTimeAsync(2000);
  chat.hidden = true;
  await vi.advanceTimersByTimeAsync(0);
  expect(setVisible).toHaveBeenLastCalledWith(false, false);
  gate.dispose();
});
