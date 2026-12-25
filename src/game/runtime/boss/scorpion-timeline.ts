import { SPIDER_AGGRO_RANGE } from "../../constants";
import { clamp } from "../../math";
import type { SpiderBossState, SpiderVenomPool } from "../types";
import { createScorpionRig, FALL_DURATION, type Point, type ScorpionPose } from "./scorpion-rig";

export type Flight = Point & {
  pool: SpiderVenomPool; i: number; r: number; from?: Point; land: number | null;
  arc: number; bend: number;
};
type Hit = Point & { time: number; heavy: boolean; a: number };
type Swing = Pick<ScorpionPose, "left" | "right" | "t">;
const FLIGHT_TIME = .8;
export const flightProgress = (q: Flight) => clamp(1 - q.pool.timer / FLIGHT_TIME, 0, 1);

/** One renderer's short-lived tracks. The game owns the timers and removes a pool on the tick it lands. */
export function createScorpionTimeline(boss: SpiderBossState, pools: SpiderVenomPool[], player: Point) {
  const sample = createScorpionRig();
  const strikes: Hit[] = [], flights: Flight[] = [], swings: Swing[] = [];
  let encounter: bigint | null | undefined, lastSeen = -Infinity, lastHp = 0;
  let slamAt = -Infinity, venomAt = -Infinity, deathAt = -Infinity;
  let lastHit = -Infinity, heavy = false, direction = 0, aim = 0;
  let alive = false;

  function reset() {
    strikes.length = flights.length = swings.length = 0;
    encounter = boss.encounter;
    lastHit = slamAt = venomAt = deathAt = -Infinity;
    lastHp = boss.hp;
    alive = false;
  }

  function trackVenom(time: number) {
    for (let i = flights.length - 1; i >= 0; i--) {
      const q = flights[i];
      if (q.land !== null) {
        if (time - q.land > 1.28) flights.splice(i, 1);
      } else if (!pools.includes(q.pool)) {
        // Clearing a cast on death, map change or a new attack is not an impact.
        if (q.pool.timer <= 0) q.land = time;
        else flights.splice(i, 1);
      }
    }
    if (!pools.length) return;
    const first = pools[0];
    venomAt = time - (first.maxTimer - first.timer);
    if (!flights.some(q => q.pool === first)) aim = (player.x - boss.x) / 295;
    for (const pool of pools) {
      if (flights.some(q => q.pool === pool)) continue;
      const i = flights.length;
      flights.push({
        pool, i, x: pool.x - boss.x, y: pool.y - boss.y, r: pool.r, land: null,
        arc: 78 + 24 * Math.sin(5 * i), bend: 31 * Math.cos(4 * i),
      });
    }
  }

  function update(time: number) {
    if (encounter !== boss.encounter || time < lastSeen || time - lastSeen > .8 || (!boss.dead && !alive)) reset();
    const dx = player.x - boss.x, dy = player.y - boss.y;
    if (boss.dead) {
      if (alive) {
        deathAt = time;
        flights.length = swings.length = 0;
      }
      alive = false;
      if (time - deathAt >= FALL_DURATION) return null;
    } else {
      alive = true;
      trackVenom(time);
      if (boss.web) slamAt = time - (boss.web.duration - boss.web.timer);
    }
    if (boss.hp < lastHp && time - lastHit > .065) {
      lastHit = time;
      heavy = lastHp - boss.hp > boss.maxHp * .02;
      direction = clamp(dx / 320, -1, 1);
      const offset = boss.hitboxOffsetY ?? 0, y = dy - offset;
      const d = Math.max(1, Math.hypot(dx / boss.r, y / (boss.ry ?? boss.r)));
      strikes.push({ time, heavy, x: dx / d, y: y / d + offset, a: Math.atan2(y, dx) });
    }
    while (strikes.length && time - strikes[0].time >= .32) strikes.shift();
    lastHp = boss.hp;
    lastSeen = time;
    const charging = !boss.dead && !boss.web && !pools.length && boss.attackClock > 0
      && boss.attackClock < 1 && dx * dx + dy * dy <= SPIDER_AGGRO_RANGE ** 2;
    const slam = charging && boss.nextAttack === "web" ? -boss.attackClock : time - slamAt;
    const venom = charging && boss.nextAttack === "venom" ? -boss.attackClock : time - venomAt;
    const frame = sample({
      t: time, slam, venom, age: time - lastHit, heavy, direction,
      aim: venom < 0 ? dx / 295 : aim, fall: boss.dead ? time - deathAt : -1,
    });
    // Keep the origin at release while the tip moves on to the next shot.
    for (const q of flights) {
      if (!q.from && q.pool.timer <= FLIGHT_TIME && q.land === null) q.from = frame.tip;
    }
    if (Math.abs(slam) < .16 && swings[swings.length - 1]?.t !== time) {
      swings.push({ left: frame.left, right: frame.right, t: time });
    }
    while (swings.length && time - swings[0].t > .113) swings.shift();
    return frame;
  }
  return { update, strikes, flights, swings };
}
export type ScorpionTimeline = ReturnType<typeof createScorpionTimeline>;
