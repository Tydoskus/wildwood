import {
  DUNGEON_BOSS_INDEX, DUNGEON_FOES, DUNGEON_LEASH, DUNGEON_SPAWNS, DUNGEON_WAKE, keepInCave,
  type DungeonAttackKind, type DungeonFoeKind, type Point,
} from "./dungeon";
import { attackAt, kingAttack, kingEnraged, kingLink } from "./king-ranks";

/** What a foe is doing. `asleep` waits at its spot, `wind` has a marked attack coming, `rest` is open after one. */
export type DungeonFoeState = "asleep" | "chase" | "wind" | "rest" | "return" | "dead";
export type DungeonFoe = {
  index: number; kind: DungeonFoeKind; state: DungeonFoeState;
  x: number; y: number; hp: number; maxHp: number;
  /** Seconds left in `wind` or `rest`, and until it may attack again. */
  timer: number; cooldown: number;
  attack: DungeonAttackKind | ""; aimX: number; aimY: number;
  /** Counts its attacks, so a client knows a new one from the last. */
  attackCount: number;
};
export type DungeonPlayer = Point & { alive: boolean };

/** Most of the pack winding up at once, and the least time between two of its attacks starting. */
const PACK_ATTACKERS = 2;
const PACK_ATTACK_GAP = .45;
/** How far apart bodies keep, in their radii: room for each one's name and health bar. */
const SPACING = 1.9;

export function spawnDungeonFoe(index: number, hp: number): DungeonFoe {
  const { kind, x, y } = DUNGEON_SPAWNS[index];
  return { index, kind, state: "asleep", x, y, hp, maxHp: hp, timer: 0, cooldown: 0, attack: "", aimX: 0, aimY: 0, attackCount: 0 };
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const isBoss = (foe: DungeonFoe) => foe.index === DUNGEON_BOSS_INDEX;
/** The roots to the boss are gone once the whole pack is dead. */
export const dungeonGateOpen = (foes: readonly Pick<DungeonFoe, "index" | "state">[]) =>
  foes.length > 0 && foes.every(foe => foe.index === DUNGEON_BOSS_INDEX || foe.state === "dead");
/** Round the boss, an eighth of a turn apart; the second burst fills the first one's gaps. */
const STAR = [0, 1, 2, 3, 4, 5, 6, 7].map(turn => turn * Math.PI / 4);
const STAR_TURNED = STAR.map(turn => turn + Math.PI / 8);

/** The strips a lane attack covers: one, the boss's fan, or his burst all round. */
export function attackLanes(kind: DungeonAttackKind, foe: Point, aim: Point, enraged: boolean, rank: number): { x1: number; y1: number; x2: number; y2: number }[] {
  const { length } = attackAt(kind, rank), towards = Math.atan2(aim.y - foe.y, aim.x - foe.x);
  const spread = kind === "star" ? STAR : kind === "starTurned" ? STAR_TURNED : kind !== "roots" ? [0]
    : enraged || rank >= 7 ? [-.84, -.42, 0, .42, .84] : [-.46, 0, .46];
  return spread.map(turn => ({ x1: foe.x, y1: foe.y, x2: foe.x + Math.cos(towards + turn) * length, y2: foe.y + Math.sin(towards + turn) * length }));
}

/** Whether an attack from `foe` landing at `aim` hits a body of radius `r` at `at`. */
export function attackHits(kind: DungeonAttackKind, foe: Point, aim: Point, enraged: boolean, at: Point, r: number, rank: number) {
  const attack = attackAt(kind, rank);
  if (attack.shape === "circle") return distance(attack.own ? foe : aim, at) <= attack.size + r * .5;
  return attackLanes(kind, foe, aim, enraged, rank).some(lane => {
    const dx = lane.x2 - lane.x1, dy = lane.y2 - lane.y1;
    const along = Math.max(0, Math.min(1, ((at.x - lane.x1) * dx + (at.y - lane.y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(at.x - lane.x1 - dx * along, at.y - lane.y1 - dy * along) <= attack.size + r * .5;
  });
}

function nearest(foe: Point, players: readonly DungeonPlayer[]) {
  let best: DungeonPlayer | null = null;
  for (const player of players) if (player.alive && (!best || distance(foe, player) < distance(foe, best))) best = player;
  return best;
}

function walk(foe: DungeonFoe, to: Point, seconds: number, speed: number, open: boolean) {
  const far = distance(foe, to);
  if (far < 1) return;
  const step = Math.min(far, speed * seconds);
  const next = keepInCave(foe.x + (to.x - foe.x) / far * step, foe.y + (to.y - foe.y) / far * step, DUNGEON_FOES[foe.kind].radius, open);
  foe.x = next.x; foe.y = next.y;
}

function nextAttack(foe: DungeonFoe, rank: number): DungeonAttackKind {
  if (foe.kind === "Rootling") return "lunge";
  if (foe.kind === "Barkback") return "slam";
  if (foe.kind === "Sporecap") return "spore";
  return kingAttack(foe.attackCount, rank, kingEnraged(foe, rank));
}

/** Runs the cave's foes for `seconds`, the boss at his `rank`. Each is changed in place; the caller keeps those that moved on. */
export function stepDungeon(foes: DungeonFoe[], players: readonly DungeonPlayer[], seconds: number, rank: number) {
  const open = dungeonGateOpen(foes);
  const pack = foes.filter(foe => !isBoss(foe) && foe.state !== "dead"), boss = foes.find(isBoss);
  const groups: { foes: DungeonFoe[]; wake: number; leash: number }[] = [{ foes: pack, wake: DUNGEON_WAKE.pack, leash: DUNGEON_LEASH.pack }];
  if (boss && boss.state !== "dead" && open) groups.push({ foes: [boss], wake: DUNGEON_WAKE.boss, leash: DUNGEON_LEASH.boss });
  for (const group of groups) {
    if (!group.foes.length) continue;
    const home = (foe: DungeonFoe): Point => DUNGEON_SPAWNS[foe.index];
    const awake = group.foes.some(foe => foe.state !== "asleep" && foe.state !== "return");
    const reached = players.some(player => player.alive && group.foes.some(foe =>
      distance(player, home(foe)) <= (awake ? group.leash : group.wake) || !awake && foe.hp < foe.maxHp && foe.state === "asleep"));
    if (!reached) {
      for (const foe of group.foes) {
        if (foe.state === "asleep") continue;
        foe.state = "return"; foe.attack = ""; foe.timer = 0;
        walk(foe, home(foe), seconds, DUNGEON_FOES[foe.kind].speed * 2, open);
        foe.hp = foe.maxHp;
        if (distance(foe, home(foe)) < 4) { foe.state = "asleep"; foe.attackCount = 0; foe.cooldown = 0; }
      }
      continue;
    }
    // One wakes, all wake.
    for (const foe of group.foes) if (foe.state === "asleep" || foe.state === "return") { foe.state = "chase"; foe.cooldown = .5 + foe.index * .3; }
    stepGroup(group.foes, players, seconds, open, rank);
  }
}

function stepGroup(foes: DungeonFoe[], players: readonly DungeonPlayer[], seconds: number, open: boolean, rank: number) {
  let winding = foes.filter(foe => foe.state === "wind").length;
  let sinceStart = Infinity;
  for (const foe of foes) if (foe.state === "wind" && foe.attack) sinceStart = Math.min(sinceStart, attackAt(foe.attack, rank).windup - foe.timer);
  for (const foe of foes) {
    const rules = DUNGEON_FOES[foe.kind];
    foe.cooldown = Math.max(0, foe.cooldown - seconds);
    if (foe.state === "wind" || foe.state === "rest") {
      foe.timer -= seconds;
      if (foe.timer > 0) continue;
      const attack = foe.attack ? attackAt(foe.attack, rank) : null;
      if (foe.state === "wind" && attack) {
        if (attack.moves) {
          const reach = attack.shape === "lane" ? Math.min(1, attack.length * .8 / Math.max(1, distance(foe, { x: foe.aimX, y: foe.aimY }))) : 1;
          const landed = keepInCave(foe.x + (foe.aimX - foe.x) * reach, foe.y + (foe.aimY - foe.y) * reach, rules.radius, open);
          foe.x = landed.x; foe.y = landed.y;
        }
        foe.attackCount += 1;
        // Some of the boss's attacks lead straight into the next.
        const link = isBoss(foe) && foe.attack ? kingLink(foe.attack, nextAttack(foe, rank)) : null;
        foe.state = "rest"; foe.timer = link ?? attack.rest;
        foe.cooldown = link === null ? attack.rest + rules.pause : 0;
        continue;
      }
      foe.state = "chase"; foe.attack = "";
    }
    const target = nearest(foe, players);
    if (!target) continue;
    const far = distance(foe, target);
    const mayAttack = foe.cooldown <= 0 && far <= rules.range && (isBoss(foe) || winding < PACK_ATTACKERS && sinceStart >= PACK_ATTACK_GAP);
    if (mayAttack) {
      foe.attack = nextAttack(foe, rank);
      foe.state = "wind"; foe.timer = attackAt(foe.attack, rank).windup;
      foe.aimX = target.x; foe.aimY = target.y;
      if (foe.attack === "crush") { const land = keepInCave(target.x, target.y, rules.radius, open); foe.aimX = land.x; foe.aimY = land.y; }
      winding += 1; sinceStart = 0;
      continue;
    }
    // Close in to its own distance; a Sporecap backs away from anyone nearer.
    if (far > rules.keep + 12) walk(foe, target, seconds, rules.speed, open);
    else if (far < rules.keep * .6 && far > 1 && rules.keep > 200)
      walk(foe, { x: foe.x * 2 - target.x, y: foe.y * 2 - target.y }, seconds, rules.speed * .8, open);
  }
  // Bodies keep apart, so a pack never stacks into one.
  for (let a = 0; a < foes.length; a++) for (let b = a + 1; b < foes.length; b++) {
    const one = foes[a], two = foes[b], apart = (DUNGEON_FOES[one.kind].radius + DUNGEON_FOES[two.kind].radius) * SPACING, far = distance(one, two);
    if (far >= apart) continue;
    const dx = far > .1 ? (one.x - two.x) / far : 1, dy = far > .1 ? (one.y - two.y) / far : 0, push = (apart - far) / 2;
    for (const [foe, way] of [[one, 1], [two, -1]] as const) {
      if (foe.state === "wind") continue;
      const next = keepInCave(foe.x + dx * push * way, foe.y + dy * push * way, DUNGEON_FOES[foe.kind].radius, open);
      foe.x = next.x; foe.y = next.y;
    }
  }
}
