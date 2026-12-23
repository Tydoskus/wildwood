import { CAMPAIGN_MAPS, endlessIndexForStage } from "./campaign-registry";
import { armorDamageReduction } from "./combat";
import { DUNGEON_FOES, type DungeonFoeKind } from "./dungeon";
import { kingBite } from "./king-ranks";
import { defaultBalanceSettings, resolveMapBalance } from "./map-balance";
import type { EnemyDefinition } from "./enemy-definitions";
import { proceduralMapId } from "./procedural-map-core";

/** What a player brings to the cave: their damage a second on one enemy, and what they can take. */
export type FightStrength = { dps: number; bossDamage: number; maxHp: number; armor: number; regen: number };

/** The most of a player's health one plain hit takes, regeneration counted. */
const MOST_BITE = .45;
/** Seconds of regeneration a hit has to outdo, or a fast healer would never be in danger. */
const REGEN_SECONDS = 1.5;
/** Without a weapon's damage (Reflect Only), a foe lasts as if the player threw this much of its hits back each second. */
const REFLECTED_SHARE = .13;

/** A foe sized to the player, so a run takes as long at map 1 as deep in Endless. The King's rank only sharpens his bite. */
export function dungeonFoeSize(kind: DungeonFoeKind, strength: FightStrength, rank: number) {
  const foe = DUNGEON_FOES[kind], maxHp = Math.max(1, strength.maxHp);
  const bite = Math.min(MOST_BITE, (foe.boss ? kingBite(rank) : foe.bite) + REGEN_SECONDS * Math.max(0, strength.regen) / maxHp);
  const damage = bite * maxHp / Math.max(1e-12, 1 - armorDamageReduction(strength.armor));
  const dps = strength.dps > 0 ? strength.dps * (foe.boss ? strength.bossDamage : 1) : damage * REFLECTED_SHARE;
  return { hp: Math.max(1, foe.seconds * dps), damage };
}

/**
 * The stat a foe's kill pays, from the player's furthest map (its Endless map of number `depth` once there is one):
 * as much for its worth as that map's toughest enemy paying the same stat. Its size does not change it.
 */
export function dungeonFoeReward(kind: DungeonFoeKind, mapIndex: number, depth = 0) {
  const map = CAMPAIGN_MAPS[Math.max(0, Math.min(CAMPAIGN_MAPS.length - 1, Math.floor(mapIndex) || 0))];
  const balance = resolveMapBalance(depth > 0 ? proceduralMapId(endlessIndexForStage(depth)) : map.id, defaultBalanceSettings(), 0), foe = DUNGEON_FOES[kind];
  // A campaign map lists its enemies; an Endless map, one row for each kind of camp it may hold.
  const enemies: Pick<EnemyDefinition, "hp" | "damage" | "reward">[] = Object.values(depth > 0 ? balance.lanes : balance.enemies);
  const strongest = enemies.reduce((best, row) => row.hp > best.hp ? row : best);
  const type = kind === "Barkback" || foe.boss ? "health" : "damage";
  const source = enemies.filter(row => row.reward.type === type)
    .reduce((best, row) => row.hp > best.hp ? row : best, strongest.reward.type === type ? strongest : { ...strongest, hp: 0 });
  return {
    rewardType: source.reward.type,
    rewardAmount: foe.boss ? 0 : Math.max(1, Math.round(source.reward.amount * Math.max(1, Math.round(strongest.hp * foe.worth)) / Math.max(1, source.hp))),
  };
}
