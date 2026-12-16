import { afterEach, expect, it, vi } from "vitest";
import { createGameSounds } from "./game-sounds";

const finishLoads = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function harness() {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const voices: { onended?: () => void; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = [];
  const destination = {} as GainNode;
  const connect = vi.fn();
  const createGain = vi.fn(() => ({
    gain: { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
    connect, disconnect: vi.fn(),
  }));
  const context = {
    state: "running", currentTime: 1, createGain,
    createBufferSource: () => {
      const source = { playbackRate: {}, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: undefined };
      voices.push(source);
      return source;
    },
  } as unknown as AudioContext;
  const output = vi.fn((): { context: AudioContext; destination: GainNode } | null => ({ context, destination }));
  const load = vi.fn(async (): Promise<AudioBuffer | null> => ({} as AudioBuffer));
  return { play: createGameSounds(output, load), output, load, voices, createGain, connect, destination, tick(ms: number) { now += ms; } };
}

afterEach(() => { vi.restoreAllMocks(); });

it("routes player actions through zoom while ambient, travel and UI sounds bypass it", () => {
  const h = harness();
  for (const cue of ["step-stone", "rock", "hit", "impact", "cast", "mine", "chop", "fish", "cook"] as const) {
    h.play(cue);
    expect(h.output).toHaveBeenLastCalledWith(true);
  }
  for (const cue of ["air-leaves", "gem", "card", "equip", "portal"] as const) {
    h.play(cue);
    expect(h.output).toHaveBeenLastCalledWith(false);
  }
});

it("shares a decode across a burst and reuses the buffer through the effects bus", async () => {
  const h = harness();
  for (let i = 0; i < 100; i++) h.play("hit");
  await finishLoads();
  expect(h.voices).toHaveLength(1);
  expect(h.connect).toHaveBeenCalledWith(h.destination);
  h.tick(150);
  h.play("hit");
  expect(h.voices).toHaveLength(2);
  expect(h.load).toHaveBeenCalledTimes(1);
});

it("reserves space for rewards and frees voices when clips end", async () => {
  const h = harness();
  h.play("hit"); h.play("cast"); h.play("rock"); h.play("impact");
  await finishLoads();
  expect(h.voices).toHaveLength(3);
  h.play("card"); h.play("gem"); h.play("equip");
  await finishLoads();
  expect(h.voices).toHaveLength(5);
  h.voices[0].onended!();
  h.tick(500);
  h.play("impact");
  expect(h.voices).toHaveLength(6);
});

it("skips stale hits and checks mute again when a download finishes", async () => {
  const h = harness();
  h.play("hit");
  h.tick(500);
  await finishLoads();
  h.play("gem");
  h.output.mockReturnValue(null);
  await finishLoads();
  h.play("mine");
  expect(h.load).toHaveBeenCalledTimes(2);
  expect(h.voices).toHaveLength(0);
});

it("backs off after a failed clip and retries later", async () => {
  const h = harness();
  h.load.mockResolvedValueOnce(null);
  h.play("fish");
  await finishLoads();
  h.tick(1000);
  h.play("fish");
  expect(h.load).toHaveBeenCalledTimes(1);
  h.tick(10000);
  h.play("fish");
  await finishLoads();
  expect(h.voices).toHaveLength(1);
});

it("alternates two footfalls from a single decode and drops a late first step", async () => {
  const h = harness();
  h.play("step-sand");
  h.tick(140);
  await finishLoads();
  expect(h.voices).toHaveLength(0);
  h.tick(140);
  h.play("step-sand");
  h.tick(280);
  h.play("step-sand");
  expect(h.voices[0].start).toHaveBeenCalledWith(0, 0, .34);
  expect(h.voices[1].start).toHaveBeenCalledWith(0, .36, .34);
  expect(h.load).toHaveBeenCalledTimes(1);
});

it("softens the start of each surface without fading in the portal", async () => {
  const h = harness();
  for (const surface of ["step-grass", "step-stone", "step-water", "step-sand", "step-snow"] as const) {
    h.play(surface);
    await finishLoads();
    const { gain } = h.createGain.mock.results.at(-1)!.value;
    const [volume, end] = gain.linearRampToValueAtTime.mock.calls[0];
    expect(gain.setValueAtTime).toHaveBeenCalledWith(volume * .3, 1);
    expect(volume).toBeGreaterThan(0);
    expect(volume).toBeLessThan(.1);
    expect(end).toBeCloseTo(1.075);
    h.voices.at(-1)!.onended!();
    h.tick(300);
  }
  h.play("portal");
  await finishLoads();
  const { gain } = h.createGain.mock.results.at(-1)!.value;
  expect(gain.linearRampToValueAtTime).not.toHaveBeenCalled();
  expect(gain.value).toBeGreaterThan(0);
});

it("fades the previous map at departure but lets a portal ring through arrival", async () => {
  const h = harness();
  h.play("air-night");
  await finishLoads();
  h.play("portal");
  h.play.leaveMap();
  await finishLoads();
  expect(h.voices[0].stop).toHaveBeenCalledWith(1.3);
  expect(h.voices[1].start).toHaveBeenCalledOnce();
  expect(h.voices[1].stop).not.toHaveBeenCalled();
});

it("discards ambience that finishes loading after travel", async () => {
  const h = harness();
  h.play("air-surf");
  h.play.leaveMap();
  await finishLoads();
  expect(h.voices).toHaveLength(0);
});
