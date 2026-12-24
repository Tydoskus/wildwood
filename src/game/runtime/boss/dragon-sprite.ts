import { DRAGON_ART_TOP, DRAGON_CONE_WINDUP, DRAGON_SPRITE_GROUND_OFFSET, DRAGON_SPRITE_Y_OFFSET } from "../../constants";
import type { BossCone, BossRainStrike, DragonBossState } from "../types";
import { BOSS_ART } from "./boss-art";
import { bossFrameCrop, drawBossSheetFrame } from "./boss-frame-crop";
import type { BossSheetArt } from "./boss-registry";
import { createDragonImpacts, drawDragonAttacks, drawDragonBreath, drawDragonCharge, drawDragonRoar, drawDragonFall } from "./dragon-fire";
import { createDragonRig } from "./dragon-rig";

const ART = BOSS_ART.DRAGON;
const WATCH = 0, BRACE = 4;
// Front through back in 45-degree steps. The other side is mirrored.
const CHARGE = [6, 12, 13, 14, 15];
const BREATH = [7, 16, 17, 18, 19];
const RECOIL = 10, COLLAPSE = 11;
const HIT_RESET_SECONDS = .8;
const FADE_START_SECONDS = .45, FADE_SECONDS = 1.5;

/** The jaws on the painted poses, relative to the boss anchor in world units. */
const JAWS: Partial<Record<number, readonly [number, number]>> = {
  5: [-2, -37], 6: [-2, -46], 7: [0, 9], 9: [-2, -102],
  12: [34, -75], 13: [60, -85], 14: [63, -91], 15: [0, -113],
  16: [55, -3], 17: [89, -17], 18: [86, -32], 19: [0, -80],
};

/** Sample the actual attack clocks, including when a frame was skipped or a rain strike already landed. */
export function dragonFrame(cone: BossCone | null, rain: readonly BossRainStrike[]) {
  if (cone) {
    const direction = Math.round(Math.acos(Math.sin(cone.angle)) * 4 / Math.PI);
    if (cone.windup > 0) {
      const elapsed = DRAGON_CONE_WINDUP - cone.windup;
      if (elapsed < .2) return BRACE;
      if (elapsed < .28) return 5;
      return CHARGE[Math.min(direction, Math.floor((elapsed - .28) / .065))];
    }
    // The fire leaves the jaws in one blast. The Dragon settles while the wave travels on.
    const elapsed = cone.duration - cone.timer;
    if (elapsed < .4) return BREATH[direction];
    if (elapsed < .8) return CHARGE[Math.max(0, direction - Math.floor((elapsed - .4) / .08))];
    if (elapsed < .91) return 5;
  } else if (rain.length) {
    const elapsed = rain[0].maxTimer - rain[0].timer;
    if (elapsed < .19) return BRACE;
    if (elapsed < .29) return 8;
    if (elapsed < .81) return 9;
    if (elapsed < 1) return 8;
  }
  return WATCH;
}

type Shadow = (x: number, y: number, width: number, alpha: number) => void;

/** Presentation state belongs to one renderer. Neither a hit reaction nor the fall delays combat or the portal. */
export function createDragonRenderer(ctx: CanvasRenderingContext2D, sheet: BossSheetArt, shadow: Shadow) {
  let encounter: bigint | null | undefined;
  let lastSeen = -Infinity, lastHit = -Infinity, lastHp = 0;
  const rig = createDragonRig(ctx, drawPose);
  const impacts = createDragonImpacts();

  function drawPose(frame: number) {
    const canvas = sheet.canvas;
    drawBossSheetFrame(ctx, canvas, {
      bossId: ART.id, frame, columns: ART.frames, cellWidth: canvas.width / ART.frames, cellHeight: canvas.height / ART.rows,
      drawWidth: ART.drawWidth, drawHeight: ART.drawHeight,
    });
  }

  function drawBody(state: DragonBossState, rain: readonly BossRainStrike[], time: number, x: number, y: number) {
    if (!sheet.ready()) return null;
    const cone = state.cone;
    if (encounter !== state.encounter || time < lastSeen || time - lastSeen > HIT_RESET_SECONDS) {
      encounter = state.encounter;
      lastHit = -Infinity;
    } else if (state.hp < lastHp && !cone && !rain.length && time - lastHit > .4) {
      lastHit = time;
    }
    lastHp = state.hp;
    lastSeen = time;
    const frame = dragonFrame(cone, rain);
    const casting = rain.length ? rain[0].maxTimer - rain[0].timer : 0;
    const visualY = y + DRAGON_SPRITE_Y_OFFSET;
    shadow(x, visualY + DRAGON_SPRITE_GROUND_OFFSET, ART.shadowWidth, .24);
    ctx.save();
    ctx.translate(x, visualY);
    if (frame === WATCH || frame === BRACE) {
      const braceAge = cone ? DRAGON_CONE_WINDUP - cone.windup : casting;
      rig(time, time - lastHit, frame === BRACE ? braceAge : null);
    } else {
      if (cone && Math.cos(cone.angle) < 0) ctx.scale(-1, 1);
      // Pull back before the blast, spring forward, then absorb the recoil. Keep the jet locked to the moving jaw.
      const elapsed = cone ? cone.duration - cone.timer : 0;
      const thrust = !cone ? 0 : cone.windup > 0 ? -8 * (1 - cone.windup / DRAGON_CONE_WINDUP)
        : elapsed < .4 ? 13 * Math.sin(elapsed * Math.PI / .4) * (1 - elapsed / .4) : 0;
      const dx = cone ? thrust * Math.abs(Math.cos(cone.angle)) : 0;
      const dy = cone ? thrust * Math.sin(cone.angle) : -8 * Math.sin((casting - .19) * Math.PI / .81);
      const mouth = JAWS[frame];
      const jaws = mouth && [mouth[0] + dx, mouth[1] + dy] as const;
      // When facing away, the neck and wings occlude the start of the jet.
      if (cone && jaws && frame === 19) drawDragonBreath(ctx, cone, state.r, jaws);
      ctx.save();
      ctx.translate(dx, dy);
      drawPose(frame);
      ctx.restore();
      if (jaws && frame === 9) drawDragonRoar(ctx, casting, jaws);
      else if (jaws && cone && cone.windup > 0) drawDragonCharge(ctx, cone.windup, jaws);
      else if (jaws && cone && frame !== 19) drawDragonBreath(ctx, cone, state.r, jaws);
    }
    ctx.restore();
    return visualY + DRAGON_ART_TOP + (bossFrameCrop(ART.id, frame).statusOffsetY ?? 0);
  }

  function drawGround(state: DragonBossState, rain: readonly BossRainStrike[], time: number, x: number, y: number) {
    impacts(ctx, state, rain, time, x, y);
    if (!state.dead) {
      drawDragonAttacks(ctx, state, rain, x, y);
      return;
    }
    // Bodies leave the depth queue at death. Only show a fall for a Dragon actually seen alive.
    const age = time - lastSeen;
    if (encounter !== state.encounter || age < 0 || age >= FADE_START_SECONDS + FADE_SECONDS || !sheet.ready()) return;
    const fade = Math.max(0, (age - FADE_START_SECONDS) / FADE_SECONDS);
    const opacity = 1 - fade * fade * (3 - 2 * fade);
    const visualY = y + DRAGON_SPRITE_Y_OFFSET;
    shadow(x, visualY + DRAGON_SPRITE_GROUND_OFFSET, ART.shadowWidth, .24 * opacity);
    ctx.save();
    ctx.translate(x, visualY);
    ctx.globalAlpha *= opacity;
    drawPose(age < .12 ? RECOIL : age < .21 ? BRACE : COLLAPSE);
    if (age >= .21) drawDragonFall(ctx, age - .21);
    ctx.restore();
  }

  return { drawBody, drawGround };
}
