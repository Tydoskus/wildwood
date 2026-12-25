import { DRAGON_FIELD } from "../../../../shared/dragon-field";
import { TOWN_FEET_OFFSET } from "../../../../shared/town";
import { clamp } from "../../math";
import type { Camera } from "../render/camera";
import type { DragonBossState } from "../types";
import { createChristmasDragon, DRAGON_SCALE, DRAGON_X, DRAGON_Y } from "./christmas-dragon";
import { drawVenom, drawWarnings, raidWarning } from "./dragon-field-effects";
import { approach, createFlyover, LANDING, TOUCHDOWN } from "./town-dragon-flight";
import { oval } from "./winter-arena";

type Paint = CanvasRenderingContext2D;
export type DragonScene = {
  field: boolean; time: number; round: number; flight: number; death: number; hit: number;
  health: number; target: DragonBossState; sheet: CanvasImageSource;
};

function touchdownSnow(g: Paint, age: number) {
  if (age < 0 || age > 1.15) return;
  const t = age / 1.15;
  g.save();
  g.globalAlpha *= (1 - t) ** 2;
  for (let i = 0; i < 78; i++) {
    const a = i * 2.4, r = 44 + (195 + i % 6 * 22) * Math.sqrt(t);
    const h = Math.max(0, t * (1 - t * (1 + (i % 4) * .11)));
    const size = 1 + (i % 8);
    oval(g, r * Math.cos(a), r * Math.sin(a) * .38 - h * (120 + i % 11 * 17), size * 1.3, size, "#e0f9ffcf");
  }
  g.restore();
}

/** Native world passes. All positions share the frame's interpolated camera. */
export function createDragonRenderer(g: Paint, camera: Camera, scene: () => DragonScene | null,
  shadow: (x: number, y: number, width: number, alpha: number) => void) {
  let dragon: ReturnType<typeof createChristmasDragon> | undefined;
  let flyover: ReturnType<typeof createFlyover> | undefined;
  let attack: ReturnType<typeof raidWarning> | null = null;
  let frame: DragonScene | null = null;
  let x = 0, y = 0, jaw = { x: 0, y: 0 };

  function floor() {
    frame = scene();
    attack = null;
    if (!frame) {
      dragon = undefined;
      flyover = undefined;
      return;
    }
    const position = frame.field ? DRAGON_FIELD.boss : LANDING;
    x = position.x - camera.x;
    y = position.y - camera.y + TOWN_FEET_OFFSET;
    if (!frame.field && (Math.abs(x) > g.canvas.width / camera.zoom + 850 || Math.abs(y) > g.canvas.height / camera.zoom + 850)) {
      frame = null;
      return;
    }
    dragon ??= createChristmasDragon(g, frame.sheet);
    const opacity = frame.death < 0 ? 1 : clamp((4.3 - frame.death) / 3.2, 0, 1);
    const dive = frame.field ? 1 : approach(frame.flight).dive;
    if (dive > 0) shadow(x, y, 150 + dive * 140, opacity * dive * .43);
    if (frame.field && frame.death < 0) {
      attack = raidWarning(frame.time, frame.round);
      g.save();
      g.translate(x, y);
      drawWarnings(g, attack);
      g.restore();
    }
  }

  function depth() {
    if (!frame) return null;
    if (frame.field) return DRAGON_FIELD.boss.y + TOWN_FEET_OFFSET;
    return frame.flight < TOUCHDOWN ? null : LANDING.y + TOWN_FEET_OFFSET;
  }

  function body() {
    if (!frame || !dragon || frame.death > 4.3) return;
    const landing = frame.field ? null : approach(frame.flight);
    const altitude = landing?.altitude ?? 0;
    const dip = landing && landing.impact >= 0 ? .085 * Math.sin(Math.PI * clamp(landing.impact * 3.1, 0, 1)) : 0;
    const scale = frame.field ? 1 : .84 + altitude * .00044;
    g.save();
    g.imageSmoothingEnabled = true;
    g.translate(x, y - altitude);
    g.scale(scale, scale * (1 - dip));
    const base = DRAGON_Y + 93 * DRAGON_SCALE;
    g.translate(-DRAGON_X, -base);
    const mouth = dragon(frame.time, attack?.age ?? -5, frame.death, !!attack, attack?.rain ?? false,
      landing?.brace ?? 0, frame.hit);
    jaw.x = mouth.x - DRAGON_X;
    jaw.y = mouth.y - base;
    g.restore();
  }

  function overhead() {
    if (!frame) return;
    if (!frame.field && frame.flight < TOUCHDOWN && frame.flight >= 2.18) body();
    g.save();
    g.translate(x, y);
    if (frame.field && attack) drawVenom(g, attack, jaw, frame.time);
    if (!frame.field) {
      if (frame.flight < 2.42) {
        flyover ??= createFlyover();
        flyover(g, frame.flight);
      }
      touchdownSnow(g, frame.flight - TOUCHDOWN);
    }
    g.restore();
  }
  return { floor, depth, body, overhead };
}
