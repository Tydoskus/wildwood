// Gain, minimum gap in ms, pitch variation. Leave headroom for swings, music and voice.
const clips = {
  hit: [.21, 130, .12], impact: [.43, 275, .065], rock: [.32, 145, .1], cast: [.35, 220, .045],
  mine: [.42, 310, .06], chop: [.43, 310, .085], fish: [.44, 450, .05], cook: [.35, 470, .04],
  gem: [.36, 600, .015], equip: [.41, 500, .04], card: [.52, 1800, 0],
} as const;
type Cue = keyof typeof clips;
export type PlayGameSound = (cue: Cue) => void;
type Output = { context: AudioContext; destination: GainNode };

export function createGameSounds(
  output: () => Output | null,
  load: (context: AudioContext, path: string) => Promise<AudioBuffer | null>,
): PlayGameSound {
  const buffers = new Map<Cue, AudioBuffer>();
  const loading = new Set<Cue>();
  const next = new Map<Cue, number>();
  let active = 0, fighting = 0;

  function start(cue: Cue, buffer: AudioBuffer, { context, destination }: Output) {
    const combat = cue === "hit" || cue === "impact" || cue === "cast" || cue === "rock";
    if (context.state !== "running" || active >= 5 || (combat && fighting >= 3)) return;
    const [level, , pitch] = clips[cue];
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitch;
    gain.gain.value = level / Math.sqrt(1 + (combat ? fighting : active) * .6);
    source.connect(gain);
    gain.connect(destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      active--;
      if (combat) fighting--;
    };
    source.start();
    active++;
    if (combat) fighting++;
  }

  return cue => {
    const now = performance.now();
    if (now < (next.get(cue) ?? 0) || loading.has(cue) || globalThis.document?.hidden) return;
    const bus = output();
    if (!bus) return;
    next.set(cue, now + clips[cue][1]);
    if (cue === "impact") next.set("hit", now + 140);
    const cached = buffers.get(cue);
    if (cached) {
      start(cue, cached, bus);
      return;
    }
    // Never queue a burst behind a first download or replay a late hit.
    loading.add(cue);
    void load(bus.context, `assets/wildstat/audio/sfx-${cue}.mp3`).catch(() => null).then(buffer => {
      if (!buffer) {
        next.set(cue, performance.now() + 10000);
        return;
      }
      buffers.set(cue, buffer);
      if (performance.now() - now > 350 || globalThis.document?.hidden) return;
      const current = output();
      if (current) start(cue, buffer, current);
    }).finally(() => loading.delete(cue));
  };
}
