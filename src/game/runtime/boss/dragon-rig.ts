import motion from "./dragon-motion.json";
import { clamp } from "../../math";

const DEGREES = Math.PI / 180;
const BODY = 1, HEAD = 2, WING = 3;

// Spline2D world transforms baked at 25 Hz, Y down. Interpolate between samples at display rate.
// Watch: two wing angles, shoulder Y and head X/Y/angle. Hit and brace are offsets.
function sample(clip: typeof motion.watch, seconds: number, result: number[]) {
  const t = clamp(seconds / clip.duration, 0, 1) * (clip.samples.length - 1);
  const first = Math.min(Math.floor(t), clip.samples.length - 2);
  const a = clip.samples[first], b = clip.samples[first + 1];
  for (let i = 0; i < a.length; i++) result[i] = a[i] + (b[i] - a[i]) * (t - first);
}

/** The shoulder carries the wings and neck. The feet stay anchored through each beat. */
export function createDragonRig(ctx: CanvasRenderingContext2D, drawPose: (frame: number) => void) {
  const pose: number[] = [], offset: number[] = [];

  function joint(frame: number, x: number, y: number, angle: number, dx: number, dy: number, mirror = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle * DEGREES);
    if (mirror) ctx.scale(-1, 1);
    ctx.translate(dx, dy);
    drawPose(frame);
    ctx.restore();
  }

  return function drawRig(time: number, recoilAge: number, braceAge: number | null) {
    sample(motion.watch, time % motion.watch.duration, pose);
    if (braceAge !== null) sample(motion.brace, braceAge, offset);
    else if (recoilAge < motion.hit.duration) sample(motion.hit, recoilAge, offset);
    else offset.fill(0);
    const [left, right, shoulder, x, y, tilt] = pose;
    const [flare = 0, lift = 0, turn = 0] = offset;
    joint(WING, -25, shoulder - 25, left - flare, 63, -34, true);
    joint(WING, 25, shoulder - 25, right + flare, 63, -34);
    ctx.save();
    ctx.translate(0, 10);
    drawPose(BODY);
    ctx.restore();
    joint(HEAD, x, y + lift, tilt + turn, 0, -23);
  };
}
