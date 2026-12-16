// Gain, minimum gap in ms, pitch variation. Leave headroom for swings, music and voice.
const clips = {
  hit: [.27, 130, .12], impact: [.43, 275, .065], rock: [.24, 145, .1], cast: [.39, 220, .045],
  mine: [.5, 310, .06], chop: [.52, 310, .085], fish: [.44, 450, .05], cook: [.35, 470, .04],
  gem: [.36, 600, .015], equip: [.41, 500, .04], card: [.44, 1800, 0], portal: [.48, 750, .024],
  "step-stone": [.082, 185, .065], "step-grass": [.088, 185, .08], "step-sand": [.081, 185, .075],
  "step-water": [.08, 185, .07], "step-snow": [.062, 185, .075],
  "air-leaves": [.13, 9000, .1], "air-surf": [.14, 9000, .08], "air-fire": [.15, 9000, .09],
  "air-dunes": [.14, 9000, .11], "air-night": [.12, 9000, .075], "air-ice": [.13, 9000, .075],
  "air-cavern": [.15, 9000, .1],
} as const;
type Cue = keyof typeof clips;
export type PlayGameSound = (cue: Cue) => void;
type Output = { context: AudioContext; destination: GainNode };

/** Local actions follow the camera. Map ambience, travel and UI feedback stay at their own levels. */
function playerAction(cue: Cue) {
  return cue.startsWith("step-") || cue === "hit" || cue === "impact" || cue === "cast" || cue === "rock"
    || cue === "mine" || cue === "chop" || cue === "fish" || cue === "cook";
}

export function createGameSounds(
  output: (player: boolean) => Output | null,
  load: (context: AudioContext, path: string) => Promise<AudioBuffer | null>,
) {
  let generation = 0, foot = 0, hit = 0;
  let fadeAir: (() => void) | undefined;
  function leaveMap() {
    generation++;
    fadeAir?.();
    fadeAir = undefined;
  }
  const buffers = new Map<Cue, AudioBuffer>();
  const loading = new Set<Cue>();
  const next = new Map<Cue, number>();
  let active = 0, fighting = 0;

  function start(cue: Cue, buffer: AudioBuffer, { context, destination }: Output) {
    const combat = cue === "hit" || cue === "impact" || cue === "cast" || cue === "rock";
    const step = cue.startsWith("step-");
    const air = cue.startsWith("air-");
    if (context.state !== "running" || active >= 5 || (combat && fighting >= 3)) return;
    if ((step || air) && active >= 3) return;
    const [level, , pitch] = clips[cue];
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitch;
    const volume = level / Math.sqrt(1 + (combat ? fighting : active) * .6);
    if (step) {
      // Soften the heel strike in each take while keeping the surface texture audible.
      const now = context.currentTime;
      gain.gain.setValueAtTime(volume * .3, now);
      gain.gain.linearRampToValueAtTime(volume, now + .075);
    } else gain.gain.value = volume;
    source.connect(gain);
    gain.connect(destination);
    let stopAir: (() => void) | undefined;
    source.onended = () => {
      if (stopAir && fadeAir === stopAir) fadeAir = undefined;
      source.disconnect();
      gain.disconnect();
      active--;
      if (combat) fighting--;
    };
    // Each paired recording has two different takes, 360 ms apart.
    if (step || cue === "hit") {
      const take = step ? foot++ : hit++;
      source.start(0, (take % 2) * .36, .34);
    } else source.start();
    if (air) {
      stopAir = () => {
        gain.gain.setTargetAtTime(0, context.currentTime, .06);
        source.stop(context.currentTime + .3);
      };
      fadeAir = stopAir;
    }
    active++;
    if (combat) fighting++;
  }

  const play: PlayGameSound = cue => {
    const now = performance.now();
    if (now < (next.get(cue) ?? 0) || loading.has(cue) || globalThis.document?.hidden) return;
    const player = playerAction(cue);
    const bus = output(player);
    if (!bus) return;
    next.set(cue, now + clips[cue][1]);
    if (cue === "portal") leaveMap();
    if (cue === "impact") next.set("hit", now + 140);
    const cached = buffers.get(cue);
    if (cached) {
      start(cue, cached, bus);
      return;
    }
    // Never queue a burst behind a first download or replay a late hit.
    const map = generation;
    loading.add(cue);
    void load(bus.context, `assets/wildstat/audio/sfx-${cue}.mp3`).catch(() => null).then(buffer => {
      if (!buffer) {
        next.set(cue, performance.now() + 10000);
        return;
      }
      if (cue.startsWith("air-")) {
        if (map !== generation) return;
        // Keep only one long recording decoded, even after visiting every map.
        for (const key of buffers.keys()) if (key.startsWith("air-")) buffers.delete(key);
      }
      buffers.set(cue, buffer);
      if (cue.startsWith("step-") && (map !== generation || performance.now() - now > 110)) return;
      const deadline = cue.startsWith("air-") ? 2000 : cue === "portal" ? 650 : 350;
      if (performance.now() - now > deadline || globalThis.document?.hidden) return;
      const current = output(player);
      if (current) start(cue, buffer, current);
    }).finally(() => loading.delete(cue));
  };
  return Object.assign(play, { leaveMap });
}
