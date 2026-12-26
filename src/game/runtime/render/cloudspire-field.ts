import { ATTACK_ANIMATION_SECONDS, ATTACK_WINDUP_SECONDS } from "../../attack-timeline";

// The field is independent of the display's pixel ratio. Store a margin around
// the visible ground so the camera can move without exposing the inflow edges.
export const COLS = 180, ROWS = 240, NOISE_SIZE = 256;
export const MAX_PATHS = 8, HEADER = 16, WORDS = HEADER + MAX_PATHS * 4;
export const WALK_POWER = 1, SHOT_POWER = .5;
type Position = { x: number; y: number };
export type MistActor = Position & {
  moving?: boolean; swordSpinClock?: number; throwClock?: number; facing?: number; combatFacing?: number | null;
};
type Shot = Position & { life?: number; vx?: number; vy?: number };
export type FogScene = {
  player: MistActor;
  melee?: () => boolean;
  camera: Position & { zoom: number };
  enemies: readonly (Position & { dead: boolean; vx: number; vy: number })[];
  projectiles: readonly Shot[];
  enemyShots: readonly Shot[];
  kirin: Position & { r: number; dead: boolean; charge: unknown };
};

let noise: Uint8Array | undefined;
export function windTexture() {
  if (noise) return noise;
  const size = NOISE_SIZE, data = new Uint8Array(size * size * 4);
  const gradients = new Float32Array(4 * 8 * 8 * 2);
  let seed = 481374;
  for (let i = 0; i < gradients.length; i += 2) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const angle = seed / 4294967296 * Math.PI * 2;
    gradients[i] = Math.cos(angle);
    gradients[i + 1] = Math.sin(angle);
  }
  const at = (x: number, y: number, c: number, dx: number, dy: number) => {
    const i = 2 * (c * 64 + (y & 7) * 8 + (x & 7));
    return gradients[i] * dx + gradients[i + 1] * dy;
  };
  const fade = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);
  for (let y = 0; y < size; y++) {
    const v = Math.floor(y * 8 / size), b = y * 8 / size - v, fy = fade(b);
    for (let x = 0; x < size; x++) {
      const u = Math.floor(x * 8 / size), a = x * 8 / size - u, fx = fade(a);
      for (let c = 0; c < 4; c++) {
        const top = at(u, v, c, a, b) * (1 - fx) + at(u + 1, v, c, a - 1, b) * fx;
        const bottom = at(u, v + 1, c, a, b - 1) * (1 - fx) + at(u + 1, v + 1, c, a - 1, b - 1) * fx;
        data[4 * (y * size + x) + c] = Math.max(0, Math.min(255, Math.round(127.5 + 184 * (top + (bottom - top) * fy))));
      }
    }
  }
  return noise = data;
}

// Camera rectangle, current and previous grid rectangles, clock, then swept
// segments. The first segment is always the walker's. All are world positions.
export function createFogMotion() {
  const data = new Float32Array(WORDS);
  let time = -Infinity, px = 0, py = 0;
  const last = new WeakMap<object, { x: number; y: number; t: number }>();
  let count = 0;
  function path(x: number, y: number, tx: number, ty: number) {
    if (count >= MAX_PATHS || tx < data[0] - 74 || tx > data[0] + data[2] + 74 ||
        ty < data[1] - 74 || ty > data[1] + data[3] + 74) return;
    const i = HEADER + count++ * 4;
    data[i] = x; data[i + 1] = y; data[i + 2] = tx; data[i + 3] = ty;
  }
  function trace(subject: Shot, offset: number, t: number, dt: number) {
    if (count >= MAX_PATHS) return;
    const x = subject.x, y = subject.y + offset;
    if (x < data[0] - 74 || x > data[0] + data[2] + 74 || y < data[1] - 74 || y > data[1] + data[3] + 74) return;
    let prev = last.get(subject);
    if (!prev) {
      prev = { x, y, t: -Infinity };
      last.set(subject, prev);
    }
    const continuous = prev.t === time && dt > 0 && (prev.x - x) ** 2 + (prev.y - y) ** 2 < 90 * 90;
    const ax = continuous ? prev.x : x - (subject.vx ?? 0) * dt;
    const ay = continuous ? prev.y : y - (subject.vy ?? 0) * dt;
    prev.x = x; prev.y = y; prev.t = t;
    if (Math.abs(ax - x) + Math.abs(ay - y) > .01) path(ax, ay, x, y);
  }
  function update(scene: FogScene, remotes: readonly MistActor[], width: number, height: number, t: number) {
    const { camera, player, kirin } = scene;
    const w = width / camera.zoom, h = height / camera.zoom;
    const x = player.x, y = player.y + 29;
    const jump = (x - px) ** 2 + (y - py) ** 2 > 150 * 150;
    const reset = t < time || t - time > .4 || jump;
    const dt = reset ? 0 : Math.min(.05, t - time);
    data[0] = camera.x; data[1] = camera.y; data[2] = w; data[3] = h;
    // Reproject by whole cells during a pan. Retain the sub-cell camera
    // remainder for compositing, even on frames between simulation ticks.
    if (!reset && dt < 1 / 65) { data[13] = -1; return data; }
    const sx = Math.max(3, w / (COLS - 24)), sy = Math.max(3, h / (ROWS - 24));
    data.copyWithin(8, 4, 8);
    data[4] = Math.round((camera.x + w * .5) / sx - COLS * .5) * sx;
    data[5] = Math.round((camera.y + h * .5) / sy - ROWS * .5) * sy;
    data[6] = COLS * sx; data[7] = ROWS * sy;
    if (reset) data.copyWithin(8, 4, 8);
    data[12] = t; data[13] = dt;
    count = 0;
    path(reset ? x : px, reset ? y : py, x, y);
    if (!count) { data.fill(0, HEADER, HEADER + 4); count = 1; }
    px = x; py = y;
    // A melee swing sweeps from the weapon toward its target after windup.
    // A ranged attack deposits only its projectile, never a second hand wake.
    const release = ATTACK_ANIMATION_SECONDS - ATTACK_WINDUP_SECONDS;
    const clock = player.throwClock ?? 0;
    if (dt && player.swordSpinClock) {
      const angle = player.swordSpinClock * 12;
      path(x + Math.cos(angle + dt * 12) * 50, player.y + Math.sin(angle + dt * 12) * 50,
        x + Math.cos(angle) * 50, player.y + Math.sin(angle) * 50);
    } else if (dt && clock > 0 && clock < release && scene.melee?.()) {
      const facing = player.combatFacing ?? player.facing ?? 0;
      const ux = Math.cos(facing), uy = Math.sin(facing);
      const reach = 26 + 84 * (1 - clock / release), from = Math.max(26, reach - 84 * dt / release);
      path(x + ux * from, player.y + uy * from, x + ux * reach, player.y + uy * reach);
    }
    // Prioritize attacks over distant movement and bound fragment work in a crowd.
    for (const shot of scene.projectiles) {
      if (count >= MAX_PATHS) break;
      if ((shot.life ?? 1) > 0) trace(shot, 0, t, dt);
    }
    for (const shot of scene.enemyShots) {
      if (count >= MAX_PATHS) break;
      if ((shot.life ?? 1) > 0) trace(shot, 0, t, dt);
    }
    if (!kirin.dead && kirin.charge) trace(kirin, 0, t, dt);
    for (const actor of remotes) {
      if (count >= MAX_PATHS) break;
      if (actor.moving) trace(actor, 29, t, dt);
    }
    for (const enemy of scene.enemies) {
      if (count >= MAX_PATHS) break;
      if (!enemy.dead && (enemy.vx || enemy.vy)) trace(enemy, 0, t, dt);
    }
    data[14] = count;
    data[15] = !reset && (data[HEADER] !== data[HEADER + 2] || data[HEADER + 1] !== data[HEADER + 3]) ? WALK_POWER : 0;
    time = t;
    return data;
  }
  return { update, reset() { time = -Infinity; } };
}
