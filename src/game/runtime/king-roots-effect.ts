import type { SkillEffect } from "./combat-effects";

/** How long the roots show once they are up. */
export const KING_ROOTS_SECONDS = .5;
const ROOT = "#a9713f", OUTLINE = "#161616", GLOW = "#ffbe75";
/** Each spike's place in the ring and its size, as shares of the radius and the full height. */
const SPIKES: readonly [number, number, number][] = [
  [-.55, -.26, .8], [.5, -.3, .75], [0, -.12, 1], [-.82, .04, .65], [.84, .02, .7], [-.34, .2, .95], [.38, .22, .9], [0, .36, .7],
];

/** One spike of root, its foot at (x, y), leaning away from the middle. */
export function drawRootSpike(ctx: CanvasRenderingContext2D, x: number, y: number, lean: number, tall: number) {
  ctx.beginPath();
  ctx.moveTo(x - 11, y); ctx.lineTo(x + lean, y - tall); ctx.lineTo(x + 11, y);
  ctx.closePath(); ctx.stroke(); ctx.fill();
}

/** The player's own roots: a ring on the ground for the warning, then spikes that burst up and sink back. */
export function drawKingRootsEffect(ctx: CanvasRenderingContext2D, effect: SkillEffect, camera: { x: number; y: number }) {
  const x = effect.x - camera.x, y = effect.y - camera.y + 10, radius = effect.width, warning = effect.warning ?? 0;
  const elapsed = effect.maxLife - effect.life;
  ctx.save();
  if (elapsed < warning) {
    const along = elapsed / warning;
    ctx.globalAlpha = .35 + .4 * along;
    ctx.strokeStyle = GLOW; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(x, y, radius * along, radius * .45 * along, 0, 0, Math.PI * 2); ctx.stroke();
  } else {
    const along = Math.min(1, (elapsed - warning) / KING_ROOTS_SECONDS), up = along < .18 ? along / .18 : 1 - ((along - .18) / .82) ** 2;
    ctx.globalAlpha = Math.min(1, up * 1.6);
    ctx.fillStyle = ROOT; ctx.strokeStyle = OUTLINE; ctx.lineWidth = 4; ctx.lineJoin = "round";
    for (const [across, down, size] of SPIKES) drawRootSpike(ctx, x + across * radius, y + down * radius * .8, across * 16, 58 * size * up);
  }
  ctx.restore();
}
