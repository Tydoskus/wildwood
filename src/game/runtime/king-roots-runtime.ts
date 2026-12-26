import { KING_ROOTS, kingRootsHit } from "../../../shared/king-ranks";
import { enemiesAround } from "./staff-skill-runtime";
import type { BossTarget, EnemyState, PlayerState } from "./types";

type Target = EnemyState | BossTarget;
export type KingRootsEffects = { spawnKingRoots?: (x: number, y: number, radius: number, warning: number) => void };

/**
 * The Rootbound King's roots, learned by beating him: every KING_ROOTS.every seconds in a fight they burst out under
 * the nearest enemy in reach and strike everything round it. The server counts them in its kill bound (kingRootsReach).
 */
export function createKingRootsRuntime(options: {
  player: PlayerState; enemies: EnemyState[];
  /** The highest King's rank beaten; 0 while the roots are off. */
  rank: () => number;
  armed: () => boolean; dps: () => number; range: () => number;
  activeBoss: () => BossTarget | null; edgeDistance: (target: Target) => number;
  currentMapId: () => string; nowSeconds: () => number; isDueling: () => boolean;
  effects?: KingRootsEffects;
  hit: (target: Target, damage: number, angle: number) => void;
}) {
  let readyAt = 0, lastUpdate = 0, map = options.currentMapId();
  let strike: { x: number; y: number; landAt: number } | null = null;

  /** Too big to come up under: the roots would hide it. */
  const isBig = (target: Target) => target.isBoss || Boolean(target.generatedBoss) || target.r > 45;
  function nearest() {
    let best: Target | null = null, distance = options.range();
    const consider = (target: Target) => {
      const far = options.edgeDistance(target);
      if (far < distance) { best = target; distance = far; }
    };
    const boss = options.activeBoss();
    if (boss && !boss.dead) consider(boss);
    for (const enemy of options.enemies) if (!enemy.dead && !enemy.remoteCombatGhost) consider(enemy);
    return best as Target | null;
  }

  function land({ x, y }: { x: number; y: number }) {
    const damage = kingRootsHit(options.rank(), options.dps());
    if (!(damage > 0)) return;
    const boss = options.activeBoss(), near = (target: Target) => Math.hypot(target.x - x, target.y - y) <= KING_ROOTS.radius + target.r;
    const targets: Target[] = [
      ...(boss && !boss.dead && near(boss) ? [boss] : []),
      ...options.enemies.filter(enemy => enemy.generatedBoss && !enemy.dead && !enemy.remoteCombatGhost && near(enemy)),
      ...enemiesAround(options.enemies, x, y, KING_ROOTS.radius, new Set()),
    ].slice(0, KING_ROOTS.targets);
    for (const target of targets) if (!target.dead) options.hit(target, damage, Math.atan2(target.y - y, target.x - x));
  }

  return {
    update() {
      const now = options.nowSeconds();
      // Respawn resets the game clock. An old absolute cooldown could otherwise last hours.
      if (now < lastUpdate) { strike = null; readyAt = 0; }
      lastUpdate = now;
      if (map !== options.currentMapId()) { map = options.currentMapId(); strike = null; }
      if (options.player.hp <= 0 || options.isDueling() || !options.armed() || options.rank() <= 0) { strike = null; return; }
      if (strike) {
        if (now < strike.landAt) return;
        const at = strike;
        strike = null;
        land(at);
        return;
      }
      if (now < readyAt) return;
      const target = nearest();
      if (!target) return;
      // At a big one's edge, on the side the player stands.
      const dx = options.player.x - target.x, dy = options.player.y - target.y, far = Math.hypot(dx, dy) || 1, out = isBig(target) ? Math.min(far, target.r) : 0;
      strike = { x: target.x + dx / far * out, y: target.y + dy / far * out, landAt: now + KING_ROOTS.warning };
      readyAt = now + KING_ROOTS.every;
      options.effects?.spawnKingRoots?.(strike.x, strike.y, KING_ROOTS.radius, KING_ROOTS.warning);
    },
    clear() { strike = null; },
  };
}
