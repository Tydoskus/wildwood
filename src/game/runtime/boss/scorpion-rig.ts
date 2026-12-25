import motion from "./scorpion-motion.json";
import rig from "./scorpion-rig.json";
import { BOSS_ART } from "./boss-art";
import { clamp } from "../../math";

export type Point = { x: number; y: number };
type Joint = Point & { a: number; c: number; s: number };
export const unit = (x: number) => clamp(x, 0, 1);
export function smooth(x: number) {
  const u = unit(x);
  return u * u * (3 - 2 * u);
}

const scale = BOSS_ART.SPIDER.drawWidth / 543;
const index = Object.fromEntries(rig.bones.map((bone, i) => [bone.id, i]));
const bones = rig.bones.map(({ x, y, parent, id }) => {
  const origin = parent ? rig.bones[index[parent]] : { x, y };
  return { id, dx: (x - origin.x) * scale, dy: (y - origin.y) * scale, parent };
});

export const SLAM_CONTACT = .74, VENOM_CAST = .8;
export const FALL_SETTLED = 1.17, FALL_DURATION = FALL_SETTLED + 1.55;

/** Transform a painted point (such as the emitter on the sting) to boss-relative world units. */
export function point(joint: Joint, x: number, y: number): Point {
  return { x: joint.x + scale * (joint.c * x - joint.s * y), y: joint.y + scale * (joint.s * x + joint.c * y) };
}

// The first two channels translate the shell. The rest are local joint angles from Spline2D.
function blend(out: Float32Array, clip: typeof motion.watch, seconds: number, amount: number) {
  if (amount <= 0 || seconds < 0) return;
  const f = unit(seconds / clip.duration) * (clip.poses.length - 1);
  const lo = Math.min(Math.floor(f), clip.poses.length - 2);
  const a = clip.poses[lo], b = clip.poses[lo + 1];
  for (let i = 0; i < a.length; i++) out[i] += (a[i] + (b[i] - a[i]) * (f - lo)) * amount;
}

export type ScorpionClocks = {
  t: number; slam: number; venom: number; fall: number;
  age: number; heavy: boolean; direction: number; aim: number;
};

export function createScorpionRig() {
  const angles = new Float32Array(2 + bones.length);
  const joints: Record<string, Joint> = {};
  for (const { id } of bones) joints[id] = { x: 0, y: 0, a: 0, c: 1, s: 0 };

  return function sample({ t, slam, venom, fall, age, heavy, direction, aim }: ScorpionClocks) {
    const active = 1 - smooth(fall / .33);
    const brace = smooth((slam + SLAM_CONTACT) / .56) * smooth((.46 - slam) / .46) * active;
    const acid = smooth((venom + .78) / .66) * smooth((1.15 - venom) / .45) * active;
    const pulse = !acid ? 0 : acid * Math.sin(2 * Math.PI * (venom - .08) / .13) * smooth((venom + .05) / .15);
    const recoil = unit(1 - age / .19) * (heavy ? 1 : .64);
    angles.fill(0);
    blend(angles, motion.watch, t % motion.watch.duration, (1 - .85 * Math.max(brace, acid)) * active);
    if (slam < .75) blend(angles, motion.slam, slam + SLAM_CONTACT, active);
    if (venom < 1.32) blend(angles, motion.venom, venom + VENOM_CAST, active);
    if (age < motion.hit.duration) blend(angles, motion.hit, age, active * (heavy ? 1 : .62) * (1 - .56 * Math.max(brace, acid)));
    angles[0] -= 6 * direction * recoil * active;
    angles[index.shell + 2] -= 1.7 * direction * recoil * active;
    angles[index.club + 2] += acid * (venom < 0 ? 6 : 9) * clamp(aim, -1, 1);
    angles[index.hook + 2] += pulse * 2.4;
    angles[index.sting + 2] += pulse * 4.5;
    if (fall >= 0) blend(angles, motion.fall, fall, 1);

    // Apply rotations down the chain, keeping every plate attached to its parent.
    for (let i = 0; i < bones.length; i++) {
      const { id, parent, dx, dy } = bones[i];
      if (!parent) continue;
      const joint = joints[id], prev = joints[parent];
      joint.x = prev.x + prev.c * dx - prev.s * dy;
      joint.y = prev.y + prev.s * dx + prev.c * dy;
      if (id === "shell") {
        joint.x += angles[0] * scale;
        joint.y += angles[1] * scale;
      }
      joint.a = prev.a + angles[2 + i] * Math.PI / 180;
      joint.c = Math.cos(joint.a);
      joint.s = Math.sin(joint.a);
    }
    return {
      joints, scale, t, age, heavy, fall, brace, acid, slam, venom, pulse, active,
      alpha: 1 - smooth((fall - FALL_SETTLED) / (FALL_DURATION - FALL_SETTLED)),
      tip: point(joints.sting, 20, 79),
      left: point(joints.palmL, 16, 116), right: point(joints.palmR, -24, 116),
      eyes: [point(joints.shell, -34, 31), point(joints.shell, 26, 31)],
    };
  };
}
export type ScorpionPose = ReturnType<ReturnType<typeof createScorpionRig>>;
