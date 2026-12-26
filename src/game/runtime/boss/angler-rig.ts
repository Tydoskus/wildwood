import { clamp } from "../../math";
import { TIDEWYRM_SURGE_WINDUP } from "../../constants";
import type { TidewyrmBossState, TidewyrmWhirlpool } from "../types";
import motion from "./angler-motion.json";
import { bones, sprites, regions } from "./angler-rig.json";

export const ANGLER_SCALE = .32;
export const ANGLER_FADE = 1.55;
export const ANGLER_FALL = motion.fall.duration;
export function ease(value: number) {
  const x = clamp(value, 0, 1);
  return x * x * (3 - 2 * x);
}
const at = Object.fromEntries(bones.map(({ id }, i) => [id, i]));
const chain = bones.map(({ parent, x, y }) => {
  const p = parent ? bones[at[parent]] : { x, y };
  return { parent: parent ? at[parent] : 0, dx: x - p.x, dy: y - p.y };
});
export const parts = sprites.map(s => ({ ...s, index: at[s.id], rect: regions[s.name as keyof typeof regions] }));

// The first three Spline2D channels are head travel and jaw opening. Each remaining channel is a local angle.
function sample(out: Float32Array, clip: typeof motion.watch, t: number, weight: number) {
  if (weight <= 0 || t < 0) return;
  const f = Math.min(1, t / clip.duration) * (clip.poses.length - 1);
  const i = Math.min(Math.floor(f), clip.poses.length - 2);
  const a = clip.poses[i], b = clip.poses[i + 1];
  for (let j = 0; j < out.length; j++) out[j] += weight * (a[j] + (b[j] - a[j]) * (f - i));
}

export function createAnglerRig(boss: TidewyrmBossState, pools: TidewyrmWhirlpool[]) {
  const pose = new Float32Array(3 + bones.length);
  const joints = bones.map(() => ({ x: 0, y: 0, angle: 0, c: 1, s: 0 }));
  let alive = false, encounter = boss.encounter, hp = boss.hp, lastTime = -Infinity;
  let deathAt = -Infinity, hitAt = -Infinity, summonAt = -Infinity, strength = 0;
  return (t: number) => {
    const reset = encounter !== boss.encounter || t < lastTime || (alive && t - lastTime > .8) || (!boss.dead && !alive);
    if (reset) {
      alive = false;
      encounter = boss.encounter;
      hp = boss.hp;
      deathAt = hitAt = summonAt = -Infinity;
    }
    if (alive && boss.dead) deathAt = t;
    if (hp > boss.hp && t - hitAt > .09) {
      hitAt = t;
      strength = clamp((hp - boss.hp) / boss.maxHp * 12, .38, 1);
    }
    lastTime = t;
    alive = !boss.dead;
    hp = boss.hp;
    const fall = alive ? -1 : t - deathAt;
    if (fall >= ANGLER_FALL + ANGLER_FADE) return null;
    const surge = boss.surge;
    const wave = surge ? TIDEWYRM_SURGE_WINDUP + (surge.windup > 0 ? -surge.windup : surge.duration - surge.timer) : -1;
    if (pools.length) summonAt = t - (pools[0].maxTimer - pools[0].timer);
    else if (boss.spriteAttackElapsed === undefined || surge) summonAt = -Infinity;
    const summon = t - summonAt;
    const age = t - hitAt;
    const active = 1 - ease(fall / .28);
    const charge = active * (wave >= 0 ? ease(wave / TIDEWYRM_SURGE_WINDUP) * ease((1.37 - wave) / .55)
      : ease(summon / .65) * ease((2.15 - summon) / .3));
    pose.fill(0);
    sample(pose, motion.watch, t % motion.watch.duration, active * (1 - .85 * charge));
    if (wave >= 0) sample(pose, motion.surge, wave, active);
    if (summon < motion.summon.duration) sample(pose, motion.summon, summon, active);
    if (age < motion.hit.duration) sample(pose, motion.hit, age, active * strength * (1 - .6 * charge));
    if (fall >= 0) sample(pose, motion.fall, fall, 1);
    for (let i = 1; i < joints.length; i++) {
      const { parent, dx, dy } = chain[i];
      const joint = joints[i], p = joints[parent];
      const y = dy + (i === at.jaw ? pose[2] : 0);
      joint.x = p.x + ANGLER_SCALE * (p.c * dx - p.s * y + (i === at.head ? pose[0] : 0));
      joint.y = p.y + ANGLER_SCALE * (p.s * dx + p.c * y + (i === at.head ? pose[1] : 0));
      joint.angle = p.angle + pose[3 + i] * Math.PI / 180;
      joint.c = Math.cos(joint.angle);
      joint.s = Math.sin(joint.angle);
    }
    const lamp = joints[at.lamp];
    return { joints, t, fall, charge, active, age, strength, reset,
      lampX: lamp.x - lamp.s * 40, lampY: lamp.y + lamp.c * 40,
      alpha: 1 - ease((fall - ANGLER_FALL) / ANGLER_FADE) };
  };
}

export type AnglerPose = NonNullable<ReturnType<ReturnType<typeof createAnglerRig>>>;
