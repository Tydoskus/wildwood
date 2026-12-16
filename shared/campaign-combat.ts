import { CAMPAIGN_MAPS } from "./campaign-registry";
import * as camps from "./enemy-camps";
import { ENEMY_BASE_VALUES } from "./enemy-base-values";
import type { EnemyKind } from "./enemy-definitions";
import designs from "./map-designs.json";
import { isProceduralMap } from "./procedural-map-core";
import { desertBossHealthAt } from "./progression";
import * as rules from "./rules";
// Campaign enemy counts and bosses with no balance lookups, so map-balance can use them.
// enemy-defeats and personal-bosses add the Endless and installed-balance cases.

const CAMPS = new Map(CAMPAIGN_MAPS.map(map => [map.id, camps[map.campsKey as keyof typeof camps]]));
// Keep definition order for seeded quest draws, offline kill rounding and balance snapshots.
// Camp order can differ, especially for layouts published from the map editor.
const enemyOrder = new Map(Object.keys(ENEMY_BASE_VALUES).map((kind, index) => [kind, index]));
const campaignPopulations = new Map<string, ReadonlyMap<EnemyKind, number>>();
export function campaignPopulation(mapId: string): ReadonlyMap<EnemyKind, number> | null {
  const populations = campaignPopulations.get(mapId);
  if (populations) return populations;
  const saved = (designs.maps as Record<string, { status: string; spawnCamps: camps.SpawnCamp[] }>)[mapId];
  const rows = saved?.status === "live" && saved.spawnCamps.length ? saved.spawnCamps : CAMPS.get(mapId);
  if (!rows) return null;
  const counts = new Map<EnemyKind, number>();
  for (const camp of rows) for (let i = 0; i < camp.count; i++) {
    const kind = camp.types[i % camp.types.length];
    if (enemyOrder.has(kind)) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const ordered = new Map([...counts].sort(([a], [b]) => enemyOrder.get(a)! - enemyOrder.get(b)!));
  campaignPopulations.set(mapId, ordered);
  return ordered;
}
export function combatMap(mapId: string) { return CAMPAIGN_MAPS.some(map => map.id === mapId) || isProceduralMap(mapId); }

const BOSSES: Record<string, { kind: string; hp: number }> = Object.fromEntries(CAMPAIGN_MAPS.map((map, index) => [map.id, {
  kind: map.bossKind,
  hp: rules.BOSS_RULES[`${map.bossArt}_MAX_HP`] ?? desertBossHealthAt(Math.max(0, index - 1)),
}]));
/** A campaign map's boss as authored, or null. */
export function campaignBossDefinition(mapId: string) {
  const boss = BOSSES[mapId];
  return boss ? { ...boss, respawnSeconds: rules.BOSS_RESPAWN_SECONDS } : null;
}
export function bossMapForKind(kind: string) { return Object.keys(BOSSES).find(mapId => BOSSES[mapId].kind === kind) ?? ""; }
