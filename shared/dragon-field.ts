/** One temporary, shared destination per server. Positions use the normal player anchor. */
export const DRAGON_MAP = "dragon_field";
export const DRAGON_FIELD = {
  width: 1920, height: 1920,
  boss: { x: 960, y: 928, r: 100, ry: 58 },
  arrival: { x: 960, y: 1152 },
  exit: { x: 960, y: 1480, width: 132, height: 132, depth: 1480, destination: "town" },
  radius: 600,
} as const;

type Point = { x: number; y: number };
export type VenomMark =
  | { kind: "pool"; x: number; y: number; radius: number }
  | { kind: "ring"; inner: number; outer: number }
  | { kind: "breath"; angle: number; halfWidth: number; radius: number };

/** The renderer and the server use these exact circles, annuli and sectors. */
export function dragonMarks(round: number, beat: number): VenomMark[] {
  const angle = ((round * 13 + beat * 7) % 24) * Math.PI / 12;
  const marks: VenomMark[] = [];
  if (beat % 3 === 1) {
    for (let i = 0; i < 3; i++) marks.push({
      kind: "breath", angle: angle + i * 2 * Math.PI / 3, halfWidth: .57, radius: DRAGON_FIELD.radius,
    });
  } else if (beat % 3 === 2) {
    for (const [distance, count, radius] of [[153, 6, 82], [323, 7, 100]]) {
      for (let i = 0; i < count; i++) {
        const a = angle + i * Math.PI * 2 / count + (count === 7 ? .52 : 0);
        marks.push({ kind: "pool", x: Math.cos(a) * distance, y: Math.sin(a) * distance, radius });
      }
    }
  } else {
    const close = (round + beat) % 2 === 0;
    marks.push({ kind: "ring", inner: close ? 0 : 165, outer: close ? 230 : DRAGON_FIELD.radius });
  }
  return marks;
}

export function dragonDanger(marks: readonly VenomMark[], player: Point) {
  const x = player.x - DRAGON_FIELD.boss.x, y = player.y - DRAGON_FIELD.boss.y;
  const distance = Math.hypot(x, y);
  return marks.some(mark => {
    if (mark.kind === "pool") return Math.hypot(x - mark.x, y - mark.y) <= mark.radius;
    if (mark.kind === "ring") return distance >= mark.inner && distance <= mark.outer;
    return distance <= mark.radius && x * Math.cos(mark.angle) + y * Math.sin(mark.angle) >= distance * Math.cos(mark.halfWidth);
  });
}

/** Distance a projectile aimed at the center travels before reaching the body.
 * An ellipse's vertical radius is shorter, but the player's range stays circular. */
export function dragonSurfaceDistance(dx: number, dy: number) {
  const { r, ry } = DRAGON_FIELD.boss;
  const ratio = Math.hypot(dx / r, dy / ry);
  return ratio <= 1 ? 0 : Math.hypot(dx, dy) * (1 - 1 / ratio);
}

/** A short allowance covers a moving player while a thrown weapon is in flight. */
export function inDragonReach(point: Point) {
  return Math.hypot(point.x - DRAGON_FIELD.boss.x, point.y - DRAGON_FIELD.boss.y) <= 420;
}

/** Keep the player on the ice and outside the Dragon's body before syncing movement. */
export function resolveDragonCollision(player: Point & { r: number }) {
  const boss = DRAGON_FIELD.boss;
  const dx = player.x - boss.x, dy = player.y - boss.y;
  const distance = Math.hypot(dx, dy);
  const ring = DRAGON_FIELD.radius - player.r;
  const scale = Math.hypot(dx / (boss.r + player.r), dy / (boss.ry + player.r));
  if (distance === 0) player.y += boss.ry + player.r;
  else if (scale < 1 || distance > ring) {
    const factor = scale < 1 ? 1 / scale : ring / distance;
    player.x = boss.x + dx * factor;
    player.y = boss.y + dy * factor;
  }
}
