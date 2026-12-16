import { parseHTML } from "linkedom";
import { afterEach, expect, it, vi } from "vitest";
import { mountMinimap } from "./world-minimap";

afterEach(() => vi.unstubAllGlobals());

it("keeps the map inside its frame through rotation, safe-area shifts and a hidden HUD", () => {
  const { document } = parseHTML("<html><body><button></button></body></html>");
  const button = document.querySelector("button")!;
  const canvas = document.createElement("canvas");
  const measure = vi.spyOn(button, "getBoundingClientRect");
  let resize!: (width: number, height: number) => void;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) {
      resize = (width, height) => callback([{ contentRect: { width, height } } as ResizeObserverEntry], this as ResizeObserver);
    }
    observe(target: Element) { expect(target).toBe(button); }
    unobserve() {}
    disconnect() {}
  });
  const edge = mountMinimap(button, canvas);
  resize(115.5, 115.5);
  expect(edge()).toBe(115.5);
  resize(0, 0);
  expect(edge()).toBe(115.5);
  resize(83.75, 83.75);
  button.style.right = "44px";
  expect(edge()).toBe(83.75);
  expect(button.querySelector(":scope > .minimap-surface")).toBe(canvas);
  expect(canvas.getAttribute("aria-hidden")).toBe("true");
  expect(measure).not.toHaveBeenCalled();
});
