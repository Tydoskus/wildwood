import { ATTACK_ANIMATION_SECONDS, ATTACK_WINDUP_SECONDS } from "../../attack-timeline";

// Bake a seamless field of soft density, two wind channels and long wisps once on first use.
export const FIELD_SIZE = 128;
export const IMPULSES = 14;
export const HEADER = 8;
export const DEEP = [1632, 1160] as const;
export const ROLL = [1080, 506] as const;
export const FINE = [768, 280] as const;
let field: Uint8Array | undefined;
export function cloudField() {
  if (field) return field;
  const pixels = FIELD_SIZE * FIELD_SIZE;
  const data = new Uint8Array(4 * pixels);
  let seed = 749;
  for (let channel = 0; channel < 3; channel++) {
    const density = new Float32Array(pixels);
    const amplitudes = channel === 0 ? [.68, .36, .15, .05, .012] : [.72, .22, .055];
    for (let octave = 0; octave < amplitudes.length; octave++) {
      const n = 4 << octave;
      const grid = new Float32Array(n * n);
      for (let i = 0; i < grid.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        grid[i] = seed / 4294967296 - .5;
      }
      const mask = n - 1;
      for (let y = 0; y < FIELD_SIZE; y++) {
        const fy = y * n / FIELD_SIZE, row = fy | 0, t = fy - row;
        const a = row * n, b = ((row + 1) & mask) * n, v = t * t * (3 - 2 * t);
        for (let x = 0; x < FIELD_SIZE; x++) {
          const fx = x * n / FIELD_SIZE, col = fx | 0, s = fx - col;
          const next = (col + 1) & mask, u = s * s * (3 - 2 * s);
          const top = grid[a + col] * (1 - u) + grid[a + next] * u;
          const bottom = grid[b + col] * (1 - u) + grid[b + next] * u;
          density[y * FIELD_SIZE + x] += (top * (1 - v) + bottom * v) * amplitudes[octave];
        }
      }
    }
    for (let i = 0; i < pixels; i++) data[i * 4 + channel] = Math.max(0, Math.min(255, 128 + density[i] * 255));
  }
  // Each filament has a soft shoulder and a finer strand curling off it. Wrap both axes so
  // the wind can carry a filament across an edge without cutting it off.
  for (let x = 0; x < FIELD_SIZE; x++) {
    const angle = x * (2 * Math.PI / FIELD_SIZE);
    for (let line = 0; line < 7; line++) {
      const phase = angle + line * 2.4;
      const swell = Math.sin(phase * 2 + line * 1.7);
      const centre = line * FIELD_SIZE / 7 + Math.sin(phase) * 8 + swell * 4 + Math.sin(phase * 3 + line) * 1.8;
      const strength = .56 + .41 * Math.sin(phase + line * .6);
      const split = 5 + swell * 1.8;
      for (let y = Math.floor(centre) - 9; y <= centre + 12; y++) {
        const offset = ((y & (FIELD_SIZE - 1)) * FIELD_SIZE + x) * 4 + 3;
        const d = y - centre;
        const soft = Math.max(0, 1 - d * d / 68);
        const edge = Math.max(0, 1 - d * d / 10);
        const curl = Math.max(0, 1 - (d - split) ** 2 / 12);
        const value = strength * (.42 * soft * soft + .58 * edge * edge + .44 * curl * curl);
        data[offset] = Math.min(255, data[offset] + Math.round(value * 255));
      }
    }
  }
  return field = data;
}

// Grid vertices bend the mist around moving objects. Fragment cost stays constant in crowds.
export function fogMesh() {
  const n = 56, side = n + 1;
  const vertices = new Float32Array(side * side * 2);
  const indices = new Uint16Array(n * n * 6);
  let k = 0;
  for (let y = 0; y <= n; y++) {
    for (let x = 0; x <= n; x++) {
      const i = y * side + x;
      vertices[i * 2] = x / n;
      vertices[i * 2 + 1] = y / n;
      if (x === n || y === n) continue;
      indices[k++] = i; indices[k++] = i + side; indices[k++] = i + 1;
      indices[k++] = i + 1; indices[k++] = i + side; indices[k++] = i + side + 1;
    }
  }
  return { vertices, indices };
}

type Position = { x: number; y: number };
export type MistActor = Position & {
  moving?: boolean; throwClock?: number; facing?: number; combatFacing?: number | null; swordSpinClock?: number;
  regularEnemyCombat?: { throwClock: number; targetX: number; targetY: number };
};
export type FogScene = {
  player: MistActor;
  camera: Position & { zoom: number };
  enemies: readonly (Position & { dead: boolean; vx: number; vy: number })[];
  projectiles: readonly (Position & { life?: number })[];
  enemyShots: readonly (Position & { life?: number })[];
  kirin: Position & { r: number; dead: boolean; charge: unknown };
};
const wrapUV = (value: number) => value - Math.floor(value);
export function createFogMotion() {
  const uniforms = new Float32Array(HEADER + IMPULSES * 4);
  const trail = Array.from({ length: 4 }, () => ({ x: 0, y: 0, t: -Infinity }));
  let lastTime = -Infinity, lastX = 0, lastY = 0, cursor = 0;
  let count = HEADER;
  let ox = 0, oy = 0;
  function push(x: number, y: number, r: number, spin: number) {
    x -= ox;
    y -= oy;
    if (count >= uniforms.length || x < -r || x > uniforms[0] + r || y < -r || y > uniforms[1] + r) return;
    uniforms[count++] = x;
    uniforms[count++] = y;
    uniforms[count++] = 1 / r;
    uniforms[count++] = spin;
  }
  // Aim a short disturbance along the strike. Idle players leave the cloud layer intact.
  function strike(actor: MistActor) {
    const attack = actor.regularEnemyCombat;
    const clock = attack?.throwClock ?? actor.throwClock ?? 0;
    const release = ATTACK_ANIMATION_SECONDS - ATTACK_WINDUP_SECONDS;
    if (clock <= 0 || clock >= release) return;
    const progress = 1 - clock / release;
    const facing = attack ? Math.atan2(attack.targetY - actor.y, attack.targetX - actor.x)
      : actor.combatFacing ?? actor.facing ?? 0;
    const reach = 26 + 84 * progress;
    push(actor.x + Math.cos(facing) * reach, actor.y + 14 + Math.sin(facing) * reach,
      76 + progress * 34, .48 * Math.sin(progress * Math.PI));
  }
  function reset() { lastTime = -Infinity; }
  function update(scene: FogScene, remotes: readonly MistActor[], width: number, height: number, t: number) {
    const { camera, player, kirin } = scene;
    ox = camera.x; oy = camera.y;
    uniforms[0] = width / camera.zoom; uniforms[1] = height / camera.zoom;
    // Wrap in double precision to preserve slow motion on long-running mobile sessions.
    uniforms[2] = wrapUV((ox - t * 13) / DEEP[0]);
    uniforms[3] = wrapUV((oy + t * 4) / DEEP[1]);
    uniforms[4] = wrapUV((ox - t * 25) / ROLL[0]);
    uniforms[5] = wrapUV((oy - t * 3) / ROLL[1]);
    uniforms[6] = wrapUV((ox - t * 37) / FINE[0]);
    uniforms[7] = wrapUV((oy + t * 2) / FINE[1]);
    count = HEADER;
    const x = player.x, y = player.y + 24;
    const dist = Math.hypot(x - lastX, y - lastY);
    if (t < lastTime || t - lastTime > .5 || dist > 230) {
      for (const point of trail) point.t = -Infinity;
      lastX = x; lastY = y;
    } else if (dist >= 38) {
      const point = trail[cursor];
      point.x = lastX; point.y = lastY; point.t = t;
      cursor = (cursor + 1) % trail.length;
      lastX = x; lastY = y;
    }
    lastTime = t;
    strike(player);
    if (player.swordSpinClock) push(x, y, 116, -.4 * Math.min(1, player.swordSpinClock * 7));
    // A step stirs the air behind the heel, then drifts downwind. No circle follows the player.
    for (let i = 0; i < trail.length; i++) {
      const point = trail[i], age = t - point.t;
      if (age >= .95 || age <= 0) continue;
      const side = i % 2 ? 1 : -1;
      const fade = Math.min(1, age * 9) * (1 - age / .95) ** 2;
      push(point.x + age * 24, point.y + side * age * 10, 74 + age * 24, side * .18 * fade);
    }
    if (!kirin.dead) push(kirin.x, kirin.y, kirin.r + (kirin.charge ? 122 : 52), kirin.charge ? -.58 : -.18);
    const actors = Math.min(count + 12, uniforms.length);
    for (const remote of remotes) {
      if (count >= actors) break;
      strike(remote);
      if (remote.moving && count < actors) push(remote.x, remote.y + 24, 72, -.14);
    }
    for (const enemy of scene.enemies) {
      if (count >= actors) break;
      if (!enemy.dead && (enemy.vx || enemy.vy)) push(enemy.x, enemy.y, 80, .17);
    }
    for (const shot of scene.projectiles) {
      if (count >= uniforms.length) break;
      push(shot.x, shot.y, 63, -.42 * Math.min(1, Math.max(0, shot.life ?? 1) * 10));
    }
    for (const shot of scene.enemyShots) {
      if (count >= uniforms.length) break;
      push(shot.x, shot.y, 70, .4 * Math.min(1, Math.max(0, shot.life ?? 1) * 10));
    }
    uniforms.fill(0, count);
    return uniforms;
  }
  return { update, reset };
}
