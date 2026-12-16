import { afterEach, describe, expect, it, vi } from "vitest";
import { createScheduledUpdateController } from "./scheduled-update-controller";
import type { ReleaseWindow } from "../../shared/release-window";
function fixture() {
  let now = 1000;
  let release: ReleaseWindow | null = { id: "release-1", version: "0.696", phase: "scheduled", startsAt: 301000, expiresAt: 391000, updatedAt: 1000, reload: true };
  const d = { now: () => now, release: () => release, playing: () => true,
    pause: vi.fn(), save: vi.fn(), drain: vi.fn(async () => true), acknowledge: vi.fn(async () => {}),
    rememberSession: vi.fn(() => true), render: vi.fn(), checkVersion: vi.fn() };
  return { d, controller: createScheduledUpdateController(d), time: (value: number) => { now = value; },
    phase: (phase: ReleaseWindow["phase"]) => { release = { ...release!, phase }; }, clear: () => { release = null; } };
}
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
afterEach(() => vi.useRealTimers());
describe("planned update handoff", () => {
  it("counts down locally without saving or pausing gameplay", () => {
    const f = fixture(); f.controller.tick();
    expect(f.d.render).toHaveBeenLastCalledWith(expect.objectContaining({ blocking: false, urgent: false, countdown: { clock: "5:00", fraction: 1 } }));
    f.time(291000); f.controller.tick();
    expect(f.d.render).toHaveBeenLastCalledWith(expect.objectContaining({ blocking: false, urgent: true, countdown: { clock: "0:10", fraction: 10 / 300 } }));
    expect(f.d.drain).not.toHaveBeenCalled(); expect(f.d.pause).not.toHaveBeenCalled();
    expect(f.controller.canReload()).toBe(false);
  });
  it("stops at the deadline on wake, waits for permission to flush, and resumes after completion", async () => {
    const f = fixture();
    f.controller.tick();
    f.time(304000);
    f.controller.tick();
    expect(f.d.pause).toHaveBeenLastCalledWith(true);
    expect(f.d.drain).not.toHaveBeenCalled();
    f.phase("draining"); f.controller.tick(); await settle();
    expect(f.d.acknowledge).toHaveBeenCalledOnce();
    f.phase("updating"); f.controller.tick();
    expect(f.d.pause).toHaveBeenCalledTimes(1);
    f.phase("complete"); f.controller.tick();
    expect(f.d.pause).toHaveBeenLastCalledWith(false);
  });
  it("pauses before saving and acknowledges only after the save succeeds", async () => {
    const f = fixture(); f.phase("draining");
    let saved!: (value: boolean) => void;
    f.d.drain.mockImplementation(() => new Promise(resolve => { saved = resolve; }));
    f.controller.tick();
    expect(f.d.pause).toHaveBeenCalledWith(true); expect(f.d.acknowledge).not.toHaveBeenCalled();
    saved(true); await settle();
    expect(f.d.acknowledge).toHaveBeenCalledExactlyOnceWith("release-1");
    f.controller.tick(); await settle(); expect(f.d.drain).toHaveBeenCalledOnce();
    f.phase("complete"); f.controller.tick();
    expect(f.d.pause).toHaveBeenLastCalledWith(false); expect(f.d.checkVersion).toHaveBeenCalledOnce();
  });
  it("retries failed saves and never falsely acknowledges", async () => {
    const f = fixture(); f.phase("draining"); f.d.drain.mockResolvedValueOnce(false);
    f.controller.tick(); await settle(); expect(f.d.acknowledge).not.toHaveBeenCalled();
    f.time(4000); f.controller.tick(); await settle(); expect(f.d.acknowledge).toHaveBeenCalledOnce();
  });
  it.each(["cancelled", "expired"])("releases gameplay on %s, including a late save reply", async kind => {
    const f = fixture(); f.phase("draining"); let saved!: (value: boolean) => void;
    f.d.drain.mockImplementation(() => new Promise(resolve => { saved = resolve; }));
    f.controller.tick();
    if (kind === "expired") f.time(400000); else f.phase("cancelled");
    f.controller.tick(); saved(true); await settle();
    expect(f.d.pause).toHaveBeenLastCalledWith(false); expect(f.d.acknowledge).not.toHaveBeenCalled();
    expect(f.controller.canReload()).toBe(true);
  });
  it("waits for saves and a recorded session before allowing a normal reload", async () => {
    const f = fixture(); f.clear();
    f.d.drain.mockResolvedValueOnce(false);
    expect(await f.controller.prepareReload("0.696")).toBe(false);
    expect(f.d.rememberSession).not.toHaveBeenCalled();
    expect(await f.controller.prepareReload("0.696")).toBe(true);
    expect(f.d.rememberSession).toHaveBeenCalledWith("0.696");
  });
  it("times out a stalled save without trapping the player or reloading", async () => {
    vi.useFakeTimers(); const f = fixture(); f.clear(); f.d.drain.mockReturnValue(new Promise(() => {}));
    const result = f.controller.prepareReload("0.696");
    await vi.advanceTimersByTimeAsync(10001);
    expect(await result).toBe(false); expect(f.d.pause).toHaveBeenLastCalledWith(false);
  });
});

it("puts a blocking update on the connection screen and keeps the countdown a small notice", async () => {
  const { parseHTML } = await import("linkedom");
  const { createScheduledUpdateView } = await import("./scheduled-update-controller");
  const { document } = parseHTML("<html><body></body></html>");
  let screen = "";
  const render = createScheduledUpdateView({ setScheduledUpdate: text => { screen = text; } }, document as unknown as Document);
  const notice = () => document.querySelector(".scheduled-update")!;
  render({ text: "Saving progress…", blocking: true, urgent: false });
  expect(screen).not.toBe("");
  expect(notice().hasAttribute("hidden")).toBe(true);
  render({ text: "Update in 2:00", blocking: false, urgent: false });
  expect(screen).toBe("");
  expect(notice().hasAttribute("hidden")).toBe(false);
});
describe("a client update announced after the tab loaded", () => {
  const announced = (version: string, phase: ReleaseWindow["phase"]): ReleaseWindow =>
    ({ id: `client-${version}-1000`, version, phase, startsAt: 1000, expiresAt: 91000, updatedAt: 1000, reload: true });
  function tab(version: string) {
    let release: ReleaseWindow | null = announced("0.908.2", "updating");
    const d = { now: () => 2000, release: () => release, playing: () => true, version,
      pause: vi.fn(), save: vi.fn(), drain: vi.fn(async () => true), acknowledge: vi.fn(async () => {}),
      rememberSession: vi.fn(() => true), render: vi.fn(), checkVersion: vi.fn() };
    return { d, controller: createScheduledUpdateController(d), finish: () => { release = announced("0.908.2", "complete"); } };
  }
  it("sends an older tab to check for the new build", () => {
    const f = tab("0.908.0");
    f.controller.tick(); f.finish(); f.controller.tick();
    expect(f.d.checkVersion).toHaveBeenCalledOnce();
  });
  it("leaves a tab already on that build playing", () => {
    const f = tab("0.908.2");
    f.controller.tick(); f.finish(); f.controller.tick();
    expect(f.d.pause).not.toHaveBeenCalled();
    expect(f.d.checkVersion).not.toHaveBeenCalled();
    expect(f.controller.canReload()).toBe(true);
  });
});
