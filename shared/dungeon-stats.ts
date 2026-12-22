import { CAMPAIGN_MAPS, endlessIndexForStage } from "./campaign-registry";
import { DUNGEON_FOES, type DungeonFoeKind } from "./dungeon";
import { defaultBalanceSettings, resolveMapBalance } from "./map-balance";
import type { EnemyDefinition } from "./enemy-definitions";
import { proceduralMapId } from "./procedural-map-core";

export type DungeonFoeStats = { hp: number; damage: number; rewardType: string; rewardAmount: number };

/**
 * A foe's numbers for a player whose furthest open campaign map is `mapIndex`: that map's strongest enemy (or its
 * boss), scaled by the foe; at a `depth`, the Endless map of that number instead. It pays for its health what that
 * map's toughest enemy paying the same stat does.
 */
export function dungeonFoeStats(kind: DungeonFoeKind, mapIndex: number, depth = 0): DungeonFoeStats {
  const map = CAMPAIGN_MAPS[Math.max(0, Math.min(CAMPAIGN_MAPS.length - 1, Math.floor(mapIndex) || 0))];
  const balance = resolveMapBalance(depth > 0 ? proceduralMapId(endlessIndexForStage(depth)) : map.id, defaultBalanceSettings(), 0), foe = DUNGEON_FOES[kind];
  // A campaign map lists its enemies; an Endless map, one row for each kind of camp it may hold.
  const enemies: Pick<EnemyDefinition, "hp" | "damage" | "reward">[] = Object.values(depth > 0 ? balance.lanes : balance.enemies);
  const strongest = enemies.reduce((best, row) => row.hp > best.hp ? row : best);
  const type = kind === "Barkback" || foe.boss ? "health" : "damage";
  const source = enemies.filter(row => row.reward.type === type)
    .reduce((best, row) => row.hp > best.hp ? row : best, strongest.reward.type === type ? strongest : { ...strongest, hp: 0 });
  const hp = Math.max(1, Math.round((foe.boss ? balance.boss?.hp ?? strongest.hp * 12 : strongest.hp) * foe.health));
  return {
    hp, damage: strongest.damage * foe.damage,
    rewardType: source.reward.type, rewardAmount: foe.boss ? 0 : Math.max(1, Math.round(source.reward.amount * hp / Math.max(1, source.hp))),
  };
}
