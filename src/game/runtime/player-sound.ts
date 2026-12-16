/** One shared distance mix for footsteps, tools and attacks. Follow the user's zoom,
 * independent of viewport size, pixel ratio and the camera's base framing. */
export function createPlayerSoundBus() {
  let zoom = 1;
  let bus: { context: BaseAudioContext; level: GainNode; tone: BiquadFilterNode } | undefined;

  function apply(initial: boolean) {
    if (!bus) return;
    const { context, level, tone } = bus;
    // Let distant actions fall away. Leave headroom when zoomed in for several simultaneous hits.
    const gain = zoom <= 1 ? zoom ** 1.25 : 1 + (zoom - 1) * .36;
    const cutoff = Math.min(context.sampleRate * .45, 11_000 * zoom * zoom);
    if (initial) {
      level.gain.value = gain;
      tone.frequency.value = cutoff;
    } else {
      level.gain.setTargetAtTime(gain, context.currentTime, .06);
      tone.frequency.setTargetAtTime(cutoff, context.currentTime, .06);
    }
  }

  function setZoom(value: number) {
    if (!Number.isFinite(value)) return;
    const next = Math.max(.5, Math.min(1.5, value));
    if (next === zoom) return;
    zoom = next;
    apply(false);
  }

  function input(context: BaseAudioContext, destination: AudioNode) {
    if (!bus || bus.context !== context) {
      const level = context.createGain();
      const tone = context.createBiquadFilter();
      tone.type = "lowpass";
      tone.Q.value = -3;
      level.connect(tone);
      tone.connect(destination);
      bus = { context, level, tone };
      apply(true);
    }
    return bus.level;
  }
  return { input, setZoom };
}
