import { vectorSheetAtlas } from "./neon-sentry.mjs";

/** The Rootbound Hollow's foes (scripts/art/build-dungeon-foes.mjs): `frame` and `base` as drawn there, `top` the art's
 * highest point, `width` the body's and `feet` how far below its own point it stands. */
const SHEETS = {
  rootling: { frame: 128, base: 108, top: 32, scale: .9, width: 58, feet: 34 },
  barkback: { frame: 128, base: 110, top: 24, scale: 1.12, width: 88, feet: 42 },
  sporecap: { frame: 128, base: 108, top: 30, scale: 1, width: 80, feet: 36 },
  king: { frame: 248, base: 202, top: 62, scale: 1.3, width: 176, feet: 62 },
};

function atlas(role) {
  const { frame, base, top } = SHEETS[role];
  const clip = (row, loop, frameDurationMs) => ({ loop, frameDurationMs, durationMs: frameDurationMs * 8,
    frames: Array.from({ length: 8 }, (_, index) => ({ page: 0, x: index * frame, y: row * frame, w: frame, h: frame })) });
  return vectorSheetAtlas({
    frameWidth: frame, frameHeight: frame, anchorX: frame / 2, anchorY: base, bounds: { top, bottom: base, left: 0, right: frame },
    pages: [{ src: `assets/wildstat/enemies/rootbound/${role}.webp`, width: frame * 8, height: frame * 3 }],
    animations: { idle: clip(0, true, 150), walk: clip(1, true, 90), attack: clip(2, false, 100) },
  });
}

function dungeonSprite(role) {
  const sheet = atlas(role), { width, feet } = SHEETS[role], scale = SHEETS[role].scale / 2, height = (sheet.bounds.bottom - sheet.bounds.top) * scale;
  return { family: "rootbound", size: width, height, visualOffsetY: 7, layers: [], animation: {
    ...sheet, sourceFacingX: 1, x: -sheet.anchorX * scale, y: feet - sheet.bounds.bottom * scale,
    w: sheet.frameWidth * scale, h: sheet.frameHeight * scale, top: feet - height, bottom: feet } };
}
export const DUNGEON_SPRITE_LAYOUTS = {
  Rootling: dungeonSprite("rootling"), Barkback: dungeonSprite("barkback"), Sporecap: dungeonSprite("sporecap"), "Rootbound King": dungeonSprite("king"),
};
