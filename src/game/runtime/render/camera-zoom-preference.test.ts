import { afterEach, expect, it } from "vitest";
import { resetCameraZoomPreference } from "./camera-zoom-preference";

// The levels on screen are checked by the town scene (tools/visual-check); what is remembered stays here.
afterEach(resetCameraZoomPreference);

it("starts at 100% when nothing is saved, not at the 50% end", async () => {
  const store = new Map<string, string>();
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } } as Storage;
  try {
    const { vi } = await import("vitest");
    vi.resetModules();
    const fresh = await import("./camera-zoom-preference");
    expect(fresh.cameraZoomPreference()).toBe(1);
  } finally { globalThis.localStorage = previous; }
});

it("keeps a zoom saved before the wider range, and remembers the new one as a percentage", async () => {
  const store = new Map<string, string>();
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } } as Storage;
  try {
    const { vi } = await import("vitest");
    // A stored step 12 on the 70%-130% range means 130%.
    store.set("wildstat.cameraZoomStep", "12");
    vi.resetModules();
    const old = await import("./camera-zoom-preference");
    expect(old.cameraZoomPreference()).toBe(1.3);
    old.stepCameraZoom(1);
    expect(store.get("wildstat.cameraZoomPercent")).toBe("135");
    vi.resetModules();
    expect((await import("./camera-zoom-preference")).cameraZoomPreference()).toBe(1.35);
  } finally { globalThis.localStorage = previous; }
});

it("scales zoom continuously from 50% to 175% and clamps the buttons to the same ends", async () => {
  const mod = await import("./camera-zoom-preference");
  mod.resetCameraZoomPreference();
  expect(mod.cameraZoomPreference()).toBe(1);
  mod.scaleCameraZoom(1.018);
  expect(mod.cameraZoomPreference()).toBeCloseTo(1.018, 3);
  mod.scaleCameraZoom(10);
  expect(mod.cameraZoomPreference()).toBe(1.75);
  expect(mod.CAMERA_ZOOM_LEVELS.at(-1)).toBe(1.75);
  expect(mod.canZoomCamera(1)).toBe(false);
  expect(mod.stepCameraZoom(-1)).toBe(1.7);
  mod.scaleCameraZoom(0.1);
  expect(mod.cameraZoomPreference()).toBe(0.5);
  expect(mod.canZoomCamera(-1)).toBe(false);
  mod.resetCameraZoomPreference();
});
