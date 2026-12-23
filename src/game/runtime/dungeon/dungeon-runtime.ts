import { gatheredText, STARSHARD_COLOR } from "../town/mining-runtime";
import {
  DUNGEON_ARRIVAL, DUNGEON_BOSS_INDEX, DUNGEON_DOOR, DUNGEON_DOOR_MAP_ID, DUNGEON_FOES, DUNGEON_MAP_PREFIX, DUNGEON_NAME, DUNGEON_ROOT_GATE,
  DUNGEON_SPAWNS, dungeonMapIdFor, isDungeonMap, keepInCave, type DungeonAttack, type DungeonAttackKind, type DungeonFoeKind, type Point,
} from "../../../../shared/dungeon";
import { attackAt, kingEnraged, kingRank } from "../../../../shared/king-ranks";
import { attackHits, dungeonGateOpen, type DungeonFoeState } from "../../../../shared/dungeon-simulation";
import { REFINE_ORES, type OreId } from "../../../../shared/refine";
import type { DungeonView } from "../../../coop/services/dungeon-service";
import { ENEMY_TYPES, type EnemyDefinition } from "../../enemies";
import type { MapId } from "../../world";
import type { MapPortal } from "../map-controller";
import type { EnemyState, PlayerState } from "../types";

export type DungeonSource = {
  localIdentity?: () => string | undefined;
  dungeon?: (mapId: string | null) => DungeonView;
  hitDungeonFoes?: (hits: { index: number; damage: number }[]) => Promise<boolean>;
  resumeDungeon?: () => Promise<boolean>;
};

/** An attack on its way, marked on the floor, and for a moment after it lands. */
export type DungeonMark = {
  index: number; kind: DungeonAttackKind; attack: DungeonAttack; rank: number; foe: Point; aim: Point; enraged: boolean; damage: number;
  /** Seconds since it was marked. */
  time: number; landed: boolean;
};

type Foe = {
  index: number; enemy: EnemyState; row: DungeonView["foes"][number];
  from: Point; to: Point; moveTime: number; moveFor: number;
  /** Damage dealt here that the server's health does not show yet: waiting to go, and sent. */
  waiting: number; sent: number;
  /** The attack last marked, so one row change marks it once. */
  marked: string;
};

/** Seconds a landed mark takes to fade, and the roots to fall away. */
export const MARK_FADE = .28;
export const GATE_FALL = .7;
const REPORT_SECONDS = .4;
/** A row comes every fifth of a second; a foe takes a little longer over each stretch, so it never stops between two. */
const STEP_SECONDS = .24;
const LEAP_SECONDS = .13;
/** No step from the server for this long: ask for the cave's clock again. */
const BANNER_SECONDS = 1.7;
const STALLED_SECONDS = 2;
/** The way out that opens in the boss's room, and how clear of it the player must be before it does. */
const BOSS_ROOM_EXIT = Object.freeze({ x: 1_200, y: 700, width: 132, height: 132, depth: 700 });
const EXIT_CLEAR = 130;

/** The cave door's portal: its rock mouth stands on the door, as wide as the art's. */
const DOOR_PORTAL = Object.freeze({ x: DUNGEON_DOOR.x, y: DUNGEON_DOOR.y, width: 236, height: 150, depth: DUNGEON_DOOR.y });

/** A stand-in for the enemy table: the cave's foes have their own names, art and numbers. */
function foeDefinition(kind: DungeonFoeKind, row: DungeonView["foes"][number]): EnemyDefinition {
  return { ...ENEMY_TYPES.Spitter, r: DUNGEON_FOES[kind].radius, hp: row.maxHp, damage: row.damage, elite: kind === "Barkback" || Boolean(DUNGEON_FOES[kind].boss),
    attackSpeed: 1, reward: { type: row.rewardType as EnemyDefinition["reward"]["type"], amount: row.rewardAmount } };
}

/**
 * The Rootbound Hollow on screen: its door outside the Town, its walls, and the foes the server runs, drawn and fought as
 * any map's enemies. The server moves them and pays for them; whether an attack hit this player is settled here.
 */
export function createDungeonRuntime(deps: {
  source: () => DungeonSource | null | undefined;
  player: PlayerState;
  enemies: EnemyState[];
  mapConfig: Record<MapId, { secondaryPortal?: MapPortal; cavePortal?: MapPortal }>;
  currentMapId: () => MapId;
  damagePlayer: (amount: number, source: EnemyState) => boolean;
  /** Everything a kill gives but its stats, which the server pays. */
  foeDefeated: (enemy: EnemyState) => void;
  showMessage: (text: string, color?: string) => void;
  logPickup: (text: string, color: string, value?: number) => void;
  /** The King was beaten at this rank for the first time. */
  rootsUp: (rank: number) => void;
  spawnBurst: (x: number, y: number, color: string, count?: number, speed?: number) => void;
  stopAutoFarm: () => void;
  invalidateDepthOrder: () => void;
}) {
  const { player, enemies } = deps;
  const cave = deps.mapConfig[`${DUNGEON_MAP_PREFIX}${"0".repeat(16)}` as MapId];
  const foes = new Map<number, Foe>();
  let marks: DungeonMark[] = [];
  let inside: string | null = null;
  let reportIn = 0, stalled = 0, steppedAt = 0n;
  /** Seconds since the roots began to fall; null while they stand. */
  let gate: number | null = null;
  let bossSeenAlive = false, looted = false, rank = 1;
  /** The roots' new rank, shown once the clear's own banner has gone. */
  let rootsShown: { rank: number; in: number } | null = null;

  function reset() {
    for (const foe of foes.values()) remove(foe.enemy);
    foes.clear();
    marks = [];
    reportIn = stalled = 0; steppedAt = 0n;
    gate = null; bossSeenAlive = looted = false;
    cave.secondaryPortal = undefined;
  }

  function remove(enemy: EnemyState) {
    const at = enemies.indexOf(enemy);
    if (at < 0) return;
    enemies.splice(at, 1);
    deps.invalidateDepthOrder();
  }

  function add(row: DungeonView["foes"][number]): Foe {
    const { kind } = DUNGEON_SPAWNS[row.index], definition = foeDefinition(kind, row), boss = row.index === DUNGEON_BOSS_INDEX;
    const enemy: EnemyState = {
      type: "Spitter", definition, art: kind, dungeonFoe: row.index, displayName: kind, generatedBoss: boss, spriteScale: 1,
      siteId: -1 - row.index, campName: kind, x: row.x, y: row.y, homeX: row.x, homeY: row.y, vx: 0, vy: 0, r: definition.r,
      hp: row.hp, maxHp: row.maxHp, speed: 0, damage: row.damage, reward: definition.reward, aggroRadius: 0, leashRange: 0,
      engaged: false, leashing: false, aggroTargetId: null, aggroStartedAtTick: 0, facingX: row.x > player.x ? -1 : 1, wandering: false,
      wanderTargetX: row.x, wanderTargetY: row.y, wanderWait: 0, attackClock: 0, moveSpeedRecovery: 0, hurt: 0, dead: false,
      phase: row.index * .37, idleUpdateElapsed: 0, combatTargetX: undefined, combatTargetY: undefined, attackAnimationElapsed: undefined,
      hpLossFlashFrom: undefined, hpLossFlashTimer: undefined, cardStatus: undefined,
    };
    enemies.push(enemy);
    deps.invalidateDepthOrder();
    const at = { x: row.x, y: row.y };
    const foe: Foe = { index: row.index, enemy, row, from: at, to: at, moveTime: 1, moveFor: 1, waiting: 0, sent: 0, marked: "" };
    foes.set(row.index, foe);
    return foe;
  }

  const shownHp = (foe: Foe) => Math.max(0, foe.row.hp - foe.waiting - foe.sent);

  /** Takes on what the server last said about one foe. */
  function follow(foe: Foe, row: DungeonView["foes"][number]) {
    const { enemy, row: before } = foe;
    if (row === before) return;
    foe.row = row;
    if (row.x !== before.x || row.y !== before.y) {
      foe.from = { x: enemy.x, y: enemy.y };
      foe.to = { x: row.x, y: row.y };
      foe.moveTime = 0;
      foe.moveFor = before.state === "wind" ? LEAP_SECONDS : STEP_SECONDS;
    }
    if (row.state === "return") foe.waiting = 0;
    // A foe grows with a player who got stronger after walking in.
    enemy.maxHp = row.maxHp;
    enemy.damage = row.damage;
    enemy.hp = shownHp(foe);
    const attack = `${row.attackCount}:${row.attack}`;
    if (row.state !== "wind") foe.marked = "";
    else if (row.attack && foe.marked !== attack) {
      foe.marked = attack;
      const kind = row.attack as DungeonAttackKind;
      marks.push({ index: foe.index, kind, attack: attackAt(kind, rank), rank, foe: { x: row.x, y: row.y }, aim: { x: row.aimX, y: row.aimY },
        enraged: foe.index === DUNGEON_BOSS_INDEX && kingEnraged(row, rank), damage: row.damage, time: 0, landed: false });
    }
    if (row.state !== "wind" && row.state !== "rest") marks = marks.filter(mark => mark.index !== foe.index || mark.landed);
  }

  function defeat(foe: Foe) {
    foes.delete(foe.index);
    marks = marks.filter(mark => mark.index !== foe.index || mark.landed);
    deps.foeDefeated(foe.enemy);
    remove(foe.enemy);
  }

  function readRows(view: DungeonView) {
    for (const row of view.foes) {
      const foe = foes.get(row.index);
      if (row.state === "dead") { if (foe) defeat(foe); continue; }
      if (row.index === DUNGEON_BOSS_INDEX) bossSeenAlive = true;
      if (!foe) add(row);
      else {
        // A map load empties the enemy list under them.
        if (!enemies.includes(foe.enemy)) enemies.push(foe.enemy);
        follow(foe, row);
      }
    }
  }

  function stepFoe(foe: Foe, dt: number) {
    const { enemy, row } = foe;
    foe.moveTime += dt;
    const along = Math.min(1, foe.moveTime / foe.moveFor);
    enemy.x = foe.from.x + (foe.to.x - foe.from.x) * along;
    enemy.y = foe.from.y + (foe.to.y - foe.from.y) * along;
    enemy.hurt = Math.max(0, enemy.hurt - dt);
    if (enemy.hpLossFlashTimer) enemy.hpLossFlashTimer = Math.max(0, enemy.hpLossFlashTimer - dt);
    const mark = marks.find(other => other.index === foe.index && !other.landed) ?? marks.find(other => other.index === foe.index);
    // Its sheet gathers for three quarters of the clip and lets go in the last one (scripts/art/build-dungeon-foes.mjs).
    enemy.attackAnimationElapsed = !mark ? undefined
      : mark.landed ? .6 + .19 * Math.min(1, (mark.time - mark.attack.windup) / MARK_FADE)
        : .59 * Math.min(1, mark.time / mark.attack.windup);
    const looksAt = mark ? mark.aim.x : row.state === "asleep" ? enemy.x : player.x;
    if (Math.abs(looksAt - enemy.x) > 6) enemy.facingX = looksAt < enemy.x ? -1 : 1;
  }

  function stepMarks(dt: number) {
    if (!marks.length) return;
    for (const mark of marks) {
      mark.time += dt;
      const { attack } = mark;
      if (mark.landed || mark.time < attack.windup) continue;
      mark.landed = true;
      const foe = foes.get(mark.index);
      const at = attack.own ? mark.foe : mark.aim;
      if (attack.shape === "circle") deps.spawnBurst(at.x, at.y + 24, mark.kind === "spore" ? "#c76bd6" : "#8b6a52", mark.kind === "crush" ? 30 : 16, 190);
      if (foe && player.hp > 0 && attackHits(mark.kind, mark.foe, mark.aim, mark.enraged, player, player.r, mark.rank)) deps.damagePlayer(mark.damage * attack.power, foe.enemy);
    }
    marks = marks.filter(mark => mark.time < mark.attack.windup + MARK_FADE);
  }

  function report(dt: number) {
    reportIn -= dt;
    const due = [...foes.values()].filter(foe => foe.waiting > 0);
    if (!due.length || reportIn > 0 && !due.some(foe => shownHp(foe) <= 0)) return;
    const hits = due.map(foe => ({ index: foe.index, damage: foe.waiting }));
    for (const foe of due) { foe.sent += foe.waiting; foe.waiting = 0; }
    reportIn = REPORT_SECONDS;
    void Promise.resolve(deps.source()?.hitDungeonFoes?.(hits)).catch(() => {}).finally(() => {
      due.forEach((foe, i) => { foe.sent = Math.max(0, foe.sent - hits[i].damage); foe.enemy.hp = shownHp(foe); });
    });
  }

  /** The door stands outside the Town once the player is known: each has a cave of their own. */
  function updateDoor() {
    const town = deps.mapConfig[DUNGEON_DOOR_MAP_ID], identity = deps.source()?.localIdentity?.();
    const destination = identity ? dungeonMapIdFor(identity) : null;
    if (!destination) town.cavePortal = undefined;
    else if (town.cavePortal?.destination !== destination) town.cavePortal = { ...DOOR_PORTAL, destination, label: DUNGEON_NAME };
  }

  function updateGate(view: DungeonView, dt: number) {
    if (!view.foes.length || !dungeonGateOpen(view.foes as readonly { index: number; state: DungeonFoeState }[])) { gate = null; return; }
    if (gate === null) {
      // Already gone for someone who comes back to a cave they had half cleared.
      gate = steppedAt && Math.hypot(player.x - DUNGEON_ARRIVAL.x, player.y - DUNGEON_ARRIVAL.y) > 200 ? 0 : GATE_FALL;
      if (gate === 0) {
        deps.showMessage("The Roots Fall Away");
        for (const dx of [-90, 0, 90]) deps.spawnBurst(DUNGEON_ROOT_GATE.x + dx, DUNGEON_ROOT_GATE.y + 20, "#a9713f", 14, 170);
      }
    }
    gate = Math.min(GATE_FALL, gate + dt);
  }

  function updateLoot(view: DungeonView) {
    if (view.loot && bossSeenAlive && !looted) {
      looted = true;
      deps.showMessage(`King Rank ${rank} Beaten`);
      if (view.loot.ore > 0) deps.logPickup(`+${view.loot.ore} ${REFINE_ORES[view.loot.oreId as OreId]?.name ?? "Ore"}`, "#d9a066");
      if (view.loot.starshards > 0) deps.logPickup(gatheredText("starshard", view.loot.starshards), STARSHARD_COLOR);
      if (view.loot.relicLevel > 0) rootsShown = { rank: view.loot.relicLevel, in: BANNER_SECONDS };
    }
    if (view.cleared && !cave.secondaryPortal && Math.hypot(player.x - BOSS_ROOM_EXIT.x, player.y - BOSS_ROOM_EXIT.y) > EXIT_CLEAR) {
      cave.secondaryPortal = { ...BOSS_ROOM_EXIT, destination: DUNGEON_DOOR_MAP_ID };
      deps.invalidateDepthOrder();
    }
  }

  return {
    update(dt: number) {
      if (rootsShown && (rootsShown.in -= dt) <= 0) { deps.rootsUp(rootsShown.rank); rootsShown = null; }
      const mapId = deps.currentMapId();
      // Set from inside too: someone who loads the game in the cave comes out by it.
      updateDoor();
      if (!isDungeonMap(mapId)) {
        if (inside) { inside = null; deps.source()?.dungeon?.(null); reset(); }
        return;
      }
      if (inside !== mapId) { reset(); inside = mapId; deps.stopAutoFarm(); }
      const view = deps.source()?.dungeon?.(mapId);
      if (!view) return;
      rank = kingRank(view.rank);
      if (view.steppedAt !== steppedAt) { steppedAt = view.steppedAt; stalled = 0; }
      else if ((stalled += dt) > STALLED_SECONDS) { stalled = 0; void Promise.resolve(deps.source()?.resumeDungeon?.()).catch(() => {}); }
      updateGate(view, dt);
      const kept = keepInCave(player.x, player.y, player.r, gate !== null);
      player.x = kept.x; player.y = kept.y;
      readRows(view);
      stepMarks(dt);
      for (const foe of foes.values()) stepFoe(foe, dt);
      report(dt);
      updateLoot(view);
    },
    /** A weapon's hit on one of the cave's foes; false for any other enemy. */
    hit(enemy: EnemyState, damage: number) {
      const foe = enemy.dungeonFoe === undefined ? undefined : foes.get(enemy.dungeonFoe);
      if (!foe || foe.enemy !== enemy) return enemy.dungeonFoe !== undefined;
      if (!(damage > 0) || foe.row.state === "return") return true;
      enemy.hpLossFlashFrom = enemy.hp;
      enemy.hpLossFlashTimer = .35;
      foe.waiting += damage;
      enemy.hp = shownHp(foe);
      return true;
    },
    inside: () => inside !== null,
    /** The King's rank in the cave they are in; 0 outside it. */
    rank: () => inside ? rank : 0,
    /** What the floor shows: the marks, and how far the roots have fallen (0 standing, 1 gone). */
    scene: () => inside ? { marks, gateFallen: gate === null ? 0 : gate / GATE_FALL } : null,
  };
}

export type DungeonRuntime = ReturnType<typeof createDungeonRuntime>;
