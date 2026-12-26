import type { EnemyState, EnemyShot, Projectile } from "./types";
import type { ProjectileStore } from "./projectile-store";
import { bossForMap, clearBossAttack, type BossStates, type BossHazards } from "./boss/boss-registry";

function coast(shots: readonly (Projectile | EnemyShot)[], seconds: number) {
  for (const shot of shots) {
    const travel = Math.min(seconds, Math.max(0, shot.life));
    shot.x += shot.vx * travel;
    shot.y += shot.vy * travel;
    shot.life -= seconds;
    // A shot waiting for the player's invulnerability to expire is already at impact.
    if (shot.vx === 0 && shot.vy === 0) shot.life = 0;
  }
}

/** Only presentation advances here. No collision tests, target selection, new attacks or rewards. */
export function drawDownCombat(world: {
  enemies: EnemyState[]; projectileStore: ProjectileStore; bosses: BossStates; bossHazards: BossHazards;
}, mapId: string, dt: number, elapsed: number) {
  const store = world.projectileStore;
  coast(store.projectiles, dt);
  coast(store.enemyShots, dt);
  store.compactPlayerProjectiles();
  store.compactEnemyShots();

  // Wait until the lethal simulation step has unwound before cancelling its hazards.
  const kind = bossForMap(mapId)?.kind;
  if (kind) {
    const boss = world.bosses[kind];
    if (elapsed === 0) {
      clearBossAttack(kind, boss);
      world.bossHazards[kind].length = 0;
      boss.spriteAttackElapsed = undefined;
      boss.attackClock = 3;
    }
    boss.hurt = Math.max(0, boss.hurt - dt);
    boss.hpLossFlashTimer = Math.max(0, boss.hpLossFlashTimer - dt);
  }
  for (const enemy of world.enemies) {
    if (enemy.dead || enemy.remoteCombatGhost || enemy.dungeonFoe !== undefined || enemy.trainingDummy) continue;
    enemy.hurt = Math.max(0, enemy.hurt - dt);
    enemy.hpLossFlashTimer = Math.max(0, (enemy.hpLossFlashTimer ?? 0) - dt);
    if (!enemy.engaged && !enemy.leashing && !enemy.wandering && !enemy.vx && !enemy.vy
      && enemy.x === enemy.homeX && enemy.y === enemy.homeY) continue;
    enemy.engaged = enemy.wandering = false;
    enemy.aggroTargetId = null;
    enemy.combatTargetX = enemy.combatTargetY = enemy.attackAnimationElapsed = undefined;
    const dx = enemy.homeX - enemy.x, dy = enemy.homeY - enemy.y;
    const distance = Math.hypot(dx, dy);
    // Even a long chase ends before the respawn countdown expires.
    const speed = Math.max(100, enemy.speed, distance / Math.max(.01, 2.75 - elapsed));
    enemy.leashing = distance > speed * dt;
    if (!enemy.leashing) {
      enemy.x = enemy.homeX;
      enemy.y = enemy.homeY;
      enemy.vx = enemy.vy = 0;
      continue;
    }
    enemy.vx = dx / distance * speed;
    enemy.vy = dy / distance * speed;
    if (Math.abs(dx) > .1) enemy.facingX = dx < 0 ? -1 : 1;
    enemy.x += enemy.vx * dt;
    enemy.y += enemy.vy * dt;
  }
}
