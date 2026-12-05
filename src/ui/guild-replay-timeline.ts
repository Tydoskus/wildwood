import { buildGuildEntrance } from "../../shared/guild-entrance";
import { isMeleeWeapon } from "../game/weapon-combat";
import { guildAttackDamage, simulateGuildBattleWithLedger, type GuildBattleLedger, type GuildBattleResult, type GuildCombatFrame } from "../../shared/guild-combat";
import type { GuildCombatEffectEvent } from "../../shared/guild-war";

export type GuildReplayShot = { actor: number; target: number; launch: number; impact: number; from: { x: number; y: number }; to: { x: number; y: number } };

export function buildGuildReplayTimeline(battle: GuildBattleResult) {
  const frames: GuildCombatFrame[] = [];
  const damage: { target: number; time: number; amount: number; x: number; y: number }[] = [];
  const effects: GuildCombatEffectEvent[] = [];
  const isV5 = battle.version >= 5;
  const { ledger }: { ledger: GuildBattleLedger } = simulateGuildBattleWithLedger(battle, {
    onFrame: frame => frames.push(frame),
    onHit: isV5 ? hit => damage.push({ target: hit.target, time: hit.time, amount: hit.amount, x: hit.x, y: hit.y }) : undefined,
    onEffect: isV5 ? effect => effects.push(effect) : undefined,
  });
  const fighters = [...battle.attackers, ...battle.defenders];
  const arrivals = battle.version >= 3 ? buildGuildEntrance(battle).arrivals.map(entry => entry.start + entry.travel) : fighters.map(() => 0);
  const deaths = fighters.map(() => Infinity);
  const attacks = fighters.map(() => [] as GuildReplayShot[]);
  function sample(time: number) {
    const bounded = Math.max(0, Math.min(battle.duration, time));
    const index = Math.min(frames.length - 1, Math.floor(bounded * 10 + 1e-8));
    const frame = frames[index], next = frames[Math.min(index + 1, frames.length - 1)];
    const blend = Math.min(1, Math.max(0, bounded * 10 - index));
    return frame.actors.map((actor, i) => ({ ...actor,
      x: actor.x + (next.actors[i].x - actor.x) * blend,
      y: actor.y + (next.actors[i].y - actor.y) * blend,
      moving: actor.hp > 0 && Math.hypot(next.actors[i].x - actor.x, next.actors[i].y - actor.y) > .1,
    }));
  }
  for (let step = 1; step < frames.length; step++) {
    const frame = frames[step], before = frames[step - 1];
    const hits = new Map<number, number>();
    frame.actors.forEach((actor, i) => {
      if (actor.hp <= 0 && deaths[i] === Infinity) deaths[i] = frame.time;
      if (actor.attacks <= before.actors[i].attacks || actor.target < 0) return;
      if (!isV5) {
        const amount = guildAttackDamage(fighters[i].fighter, fighters[actor.target].fighter, frame.time, actor.attacks - before.actors[i].attacks);
        hits.set(actor.target, (hits.get(actor.target) ?? 0) + amount);
      }
      const target = frame.actors[actor.target];
      const appearance = fighters[i].appearance;
      const flight = isMeleeWeapon(fighters[i].weaponItem || appearance?.rightHandItem || appearance?.leftHandItem) ? 0
        : Math.min(.28, Math.max(.12, Math.hypot(target.x - actor.x, target.y - actor.y) / 800));
      const launch = Math.max(arrivals[i], arrivals[actor.target], frame.time - flight), from = sample(launch)[i];
      attacks[i].push({ actor: i, target: actor.target, launch, impact: frame.time,
        from: { x: from.x, y: from.y + 1 }, to: { x: target.x, y: target.y - 3 } });
    });
    if (!isV5) {
      for (const [target, amount] of hits) if (amount > 0) {
        damage.push({ target, amount, time: frame.time, x: frame.actors[target].x, y: frame.actors[target].y });
      }
    }
  }
  const shots = attacks.flat().sort((a, b) => a.launch - b.launch);
  return { version: battle.version, fighters, frames, deaths, attacks, shots, damage, effects, ledger, sample };
}
export type GuildReplayTimeline = ReturnType<typeof buildGuildReplayTimeline>;

/** Binary search keeps seeking/restarting independent of previous playback. */
export function replayEventIndex<T>(events: T[], time: number, timestamp: (event: T) => number) {
  let low = 0, high = events.length;
  while (low < high) { const mid = (low + high) >>> 1; if (timestamp(events[mid]) < time) low = mid + 1; else high = mid; }
  return low;
}
