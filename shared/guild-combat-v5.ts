import { CARD_DODGE_CAP, CARD_EFFECT_DEFAULTS, CARD_GUARD_CAP, cardChance, cardTotals, cardValue, type CardTotals } from "./card-effects";
import { ARROW_STORM_ARROWS, ARROW_STORM_DAMAGE_SHARE, ARROW_STORM_RADIUS, PIERCING_SHOT_MAX_EXTRA_TARGETS, RICOCHET_DAMAGE_SHARE, RICOCHET_MAX_BOUNCES, RICOCHET_RADIUS } from "./bow-skills";
import { damageAfterArmor } from "./combat";
import { BACKSTAB_CRIT_CHANCE, BACKSTAB_CRIT_DAMAGE, DAGGER_POISON_SECONDS, DAGGER_POISON_SHARE } from "./dagger-skills";
import { duelHitMultiplier } from "./duel-combat";
import { FIRE_ARROW_BURN, PIERCING_ARROW_EXTRA_TARGETS, STAR_ARROW_CRIT_DAMAGE, STEEL_ARROW_DAMAGE } from "./arrows";
import { itemDefinition } from "./items";
import { weaponTriangleMultiplier } from "./weapon-triangle";
import { legacyGuildHitFactor } from "./true-power";
import { marbleBagHit } from "./marble-bag";
import { BLOODLUST_HEAL_SHARE, CLEAVE_DAMAGE_SHARE, MANA_SHIELD_ABOVE, MANA_SHIELD_REDUCTION, PARRY_RETURN_BONUS } from "./mastery-techniques";
import { DUEL_REFLECT_SHARE } from "./prestige-perks";
import { regularEnemySeededUnit } from "./regular-enemy-simulation";
import { CHAIN_DAMAGE_SHARE, CHAIN_MAX_JUMPS, CHAIN_RANGE, FROST_NOVA_RADIUS, FROST_NOVA_SECONDS, FROST_NOVA_SLOW, METEOR_DAMAGE_SHARE, METEOR_MAX_TARGETS, METEOR_RADIUS, STAFF_SPLASH_MAX_TARGETS, STAFF_SPLASH_RADIUS, isStaff } from "./staff-skills";
import { SHOCKWAVE_DAMAGE_SHARE, SHOCKWAVE_MAX_TARGETS, SHOCKWAVE_RANGE, WHIRLWIND_DAMAGE_SHARE, WHIRLWIND_MAX_TARGETS, WHIRLWIND_TICKS, whirlwindRadius } from "./sword-skills";
import {
  DEFAULT_GUILD_FORMATION_SHAPE, guildFighterRole, guildShapePositions, guildShapePositionsV7,
  type GuildFormationShape,
} from "./guild-formations";
import {
  DEFAULT_GUILD_DOCTRINE, DEFAULT_GUILD_FORMATION, GUILD_MOVE_SPEED,
  type GuildActorState, type GuildBattleLedger, type GuildBattleLedgerEntry, type GuildCombatEffectEvent,
  type GuildCombatFrame, type GuildDoctrine, type GuildFighter, type GuildFormation, type GuildFormationCombatVersion,
} from "./guild-war";

const STEP = .1;
const LIMIT = 60;
const STAFF_SECONDARY_SPLASH_SHARE = .5;
const METEOR_SECONDARY_SHARE = 1;
const WHIRLWIND_SECONDARY_SHARE = WHIRLWIND_DAMAGE_SHARE * 2;
const BACKSTAB_FLANK_BONUS = 1.5;
/** Fixed battlefield move speeds for Combat v7 (spacious arena) so armies clash at a crisp, readable pace. */
const GUILD_V7_BASE_SPEED = 145;
const GUILD_V7_FLANK_SPEED = 175;

type DotState = { dps: number; until: number; source: number };
type ActorRuntime = {
  cards: CardTotals;
  shield: number;
  maxShield: number;
  lastHitAt: number;
  lastStandUsed: boolean;
  stunUntil: number;
  slow: { share: number; until: number };
  weaken: { share: number; until: number };
  dots: { burn?: DotState; poison?: DotState };
  reflectDraws: number;
  damageDealt: number;
  mitigated: number;
  reflected: number;
  healing: number;
  knockouts: number;
  lastDamager: number;
};

export type GuildV5TickHooks = {
  onFrame?: (frame: GuildCombatFrame) => void;
  onHit?: (hit: { time: number; actor: number; target: number; amount: number; x: number; y: number }) => void;
  onEffect?: (effect: GuildCombatEffectEvent) => void;
};

const isRanged = (weapon: string | undefined) => itemDefinition(weapon)?.weapon?.mode === "RANGED";
const formationOf = (fighter: GuildFighter): GuildFormation => fighter.formation ?? DEFAULT_GUILD_FORMATION;
const doctrineOf = (fighter: GuildFighter): GuildDoctrine => fighter.doctrine ?? DEFAULT_GUILD_DOCTRINE;
const formationDepth = (formation: GuildFormation) => formation === "vanguard" ? 0 : formation === "flank" ? 1 : formation === "midline" ? 2 : 3;

/** Deterministic, symmetric formation layout. Teams with default midline only match classic column placement. */
export function guildFormationPositions(team: readonly GuildFighter[], side: 0 | 1): { x: number; y: number }[] {
  const usesCustom = team.some(member => member.formation && member.formation !== "midline");
  if (!usesCustom) {
    const rows = Math.min(5, team.length);
    const cols = Math.ceil(team.length / rows);
    return team.map((member, i) => {
      const row = i % rows, column = Math.floor(i / rows);
      const staggerY = member.moveSpeed === undefined ? 0 : (column - (cols - 1) / 2) * 104 / cols;
      return {
        x: side ? 730 + column * 52 : 270 - column * 52,
        y: 320 + (row - (rows - 1) / 2) * 86 + staggerY,
      };
    });
  }
  const positions = new Array<{ x: number; y: number }>(team.length);
  const buckets: Record<GuildFormation, number[]> = { vanguard: [], midline: [], backline: [], flank: [] };
  team.forEach((member, i) => buckets[formationOf(member)].push(i));
  const placeColumn = (indices: number[], baseX: number, colStep: number, rowStep: number) => {
    const rows = Math.min(5, Math.max(1, indices.length));
    const cols = Math.ceil(indices.length / rows);
    indices.forEach((memberIndex, k) => {
      const row = k % rows, col = Math.floor(k / rows);
      const staggerY = (col - (cols - 1) / 2) * 28;
      positions[memberIndex] = {
        x: side ? 1000 - (baseX - col * colStep) : baseX - col * colStep,
        y: 320 + (row - (rows - 1) / 2) * rowStep + staggerY,
      };
    });
  };
  placeColumn(buckets.vanguard, 325, 42, 76);
  placeColumn(buckets.midline, 270, 46, 82);
  placeColumn(buckets.backline, 195, 46, 82);
  // Flankers start wide on alternating top/bottom wings to sprint around frontlines.
  const flankY = [92, 548, 148, 492, 204, 436];
  buckets.flank.forEach((memberIndex, k) => {
    const lane = k % flankY.length;
    const col = Math.floor(k / flankY.length);
    positions[memberIndex] = {
      x: side ? 1000 - (305 - col * 46) : 305 - col * 46,
      y: flankY[lane],
    };
  });
  return positions;
}

export type GuildV5Options = {
  version?: GuildFormationCombatVersion;
  attackerFormation?: GuildFormationShape;
  defenderFormation?: GuildFormationShape;
};

export function initialGuildCombatV5(
  attackers: GuildFighter[],
  defenders: GuildFighter[],
  options?: GuildV5Options,
): GuildCombatFrame {
  const ver = options?.version ?? 5;
  const attShape = options?.attackerFormation ?? DEFAULT_GUILD_FORMATION_SHAPE;
  const defShape = options?.defenderFormation ?? DEFAULT_GUILD_FORMATION_SHAPE;
  const left = ver >= 7
    ? guildShapePositionsV7(attackers, 0, attShape)
    : ver >= 6
      ? guildShapePositions(attackers, 0, attShape)
      : guildFormationPositions(attackers, 0);
  const right = ver >= 7
    ? guildShapePositionsV7(defenders, 1, defShape)
    : ver >= 6
      ? guildShapePositions(defenders, 1, defShape)
      : guildFormationPositions(defenders, 1);
  const actors: GuildActorState[] = [
    ...attackers.map((member, i) => ({ x: left[i].x, y: left[i].y, hp: member.fighter.maxHp, target: -1, cooldown: member.fighter.attackRate, attacks: 0, hitAt: -10 })),
    ...defenders.map((member, i) => ({ x: right[i].x, y: right[i].y, hp: member.fighter.maxHp, target: -1, cooldown: member.fighter.attackRate, attacks: 0, hitAt: -10 })),
  ];
  return { time: 0, actors };
}

function makeRuntime(fighters: readonly GuildFighter[]): ActorRuntime[] {
  return fighters.map(member => {
    const cards = member.cards?.length ? cardTotals(member.cards) : cardTotals([]);
    const maxShield = Math.max(0, cardValue(cards, "shield")) / 100 * member.fighter.maxHp;
    return {
      cards, shield: maxShield, maxShield, lastHitAt: -Infinity, lastStandUsed: false,
      stunUntil: -Infinity, slow: { share: 0, until: -Infinity }, weaken: { share: 0, until: -Infinity },
      dots: {}, reflectDraws: 0, damageDealt: 0, mitigated: 0, reflected: 0, healing: 0, knockouts: 0, lastDamager: -1,
    };
  });
}

/** Symmetric seed using local team index so mirrored rosters roll identically and renames cannot alter fights. */
function seedRoll(localActor: number, localTarget: number, attack: number, salt: string) {
  return regularEnemySeededUnit("guild-v5", String(localActor), String(localTarget), attack, salt);
}

function battleSeedHash(fighters: readonly GuildFighter[]) {
  let seed = 2166136261;
  for (const member of fighters) {
    const tag = `${Math.round(member.fighter.maxHp)}:${Math.round(member.fighter.damage)}:${Math.round(member.range ?? 72)}:${formationOf(member)}:${doctrineOf(member)}`;
    for (let k = 0; k < tag.length; k++) seed = Math.imul(seed ^ tag.charCodeAt(k), 16777619) >>> 0;
  }
  return seed;
}

function selectTargetV5(
  i: number, split: number, fighters: readonly GuildFighter[], previous: readonly GuildActorState[],
  assigned: Uint8Array, active: (index: number) => boolean, time: number,
): number {
  const from = i < split ? split : 0, to = i < split ? previous.length : split;
  const doctrine = doctrineOf(fighters[i]);
  const localI = i < split ? i : i - split;
  let best = -1, bestScore = Infinity;
  for (let j = from; j < to; j++) {
    const cand = previous[j];
    if (cand.hp <= 0 || !active(j)) continue;
    const localJ = j - from;
    let seed = Math.imul(localI + 1, 73856093) ^ Math.imul(localJ + 1, 19349663) ^ Math.imul(Math.round(time * 10), 83492791);
    seed = Math.imul(seed ^ seed >>> 16, 2246822507);
    const jitter = ((seed ^ seed >>> 13) >>> 0) / 4294967296;
    const candForm = formationOf(fighters[j]);
    const candRanged = isRanged(fighters[j].weaponItem);
    let score = assigned[j] + jitter;
    if (doctrine === "hold") {
      score = formationDepth(candForm) * .45 + assigned[j] + jitter;
    } else if (doctrine === "focus_backline") {
      const priority = candForm === "backline" ? -3 : candRanged ? -1.5 : candForm === "vanguard" ? 2 : 0;
      score = priority + assigned[j] * .6 + jitter;
    } else if (doctrine === "focus_fire") {
      const hpFrac = cand.hp / Math.max(1, fighters[j].fighter.maxHp);
      score = hpFrac * 4 + assigned[j] * .15 + jitter * .25;
    } else if (doctrine === "counter_ranged") {
      score = (candRanged ? -4 : 0) + formationDepth(candForm) * -.3 + assigned[j] * .5 + jitter;
    }
    if (score < bestScore - 1e-8) { bestScore = score; best = j; }
  }
  return best;
}

function enemiesInRadius(
  centerX: number, centerY: number, radius: number, exclude: number, from: number, to: number,
  previous: readonly GuildActorState[], active: (index: number) => boolean, maxCount: number,
): number[] {
  const found: { index: number; dist: number }[] = [];
  for (let j = from; j < to; j++) {
    if (j === exclude || previous[j].hp <= 0 || !active(j)) continue;
    const dist = Math.hypot(previous[j].x - centerX, previous[j].y - centerY);
    if (dist <= radius) found.push({ index: j, dist });
  }
  found.sort((a, b) => a.dist - b.dist || (a.index - from) - (b.index - from));
  return found.slice(0, maxCount).map(entry => entry.index);
}

function enemiesInLine(
  originX: number, originY: number, dirX: number, dirY: number, maxRange: number, halfWidth: number,
  exclude: number, from: number, to: number, previous: readonly GuildActorState[],
  active: (index: number) => boolean, maxCount: number,
): number[] {
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-6) return [];
  const ux = dirX / len, uy = dirY / len;
  const found: { index: number; along: number }[] = [];
  for (let j = from; j < to; j++) {
    if (j === exclude || previous[j].hp <= 0 || !active(j)) continue;
    const rx = previous[j].x - originX, ry = previous[j].y - originY;
    const along = rx * ux + ry * uy;
    if (along <= 0 || along > maxRange) continue;
    const perp = Math.abs(rx * -uy + ry * ux);
    if (perp <= halfWidth) found.push({ index: j, along });
  }
  found.sort((a, b) => a.along - b.along || (a.index - from) - (b.index - from));
  return found.slice(0, maxCount).map(entry => entry.index);
}

function applyDot(target: ActorRuntime, kind: "burn" | "poison", dps: number, seconds: number, now: number, source: number) {
  const current = target.dots[kind];
  const activeDps = current && current.until > now ? current.dps : 0;
  target.dots[kind] = {
    dps: Math.max(dps, activeDps),
    until: Math.max(now + seconds, current?.until ?? now),
    source: dps >= activeDps ? source : current!.source,
  };
}

function applySlow(target: ActorRuntime, share: number, seconds: number, now: number) {
  const currentShare = now < target.slow.until ? target.slow.share : 0;
  target.slow = { share: Math.max(currentShare, Math.min(.9, share)), until: Math.max(target.slow.until, now + seconds) };
}

function applyWeaken(target: ActorRuntime, share: number, seconds: number, now: number) {
  const currentShare = now < target.weaken.until ? target.weaken.share : 0;
  target.weaken = { share: Math.max(currentShare, Math.min(.75, share)), until: Math.max(target.weaken.until, now + seconds) };
}

/** Distance-aware, role-smart target selection for Combat v6/v7: eliminates cross-map jogging and keeps ranged firing from formation. */
function selectTargetV6(
  i: number, split: number, fighters: readonly GuildFighter[], previous: readonly GuildActorState[],
  assigned: Uint8Array, active: (index: number) => boolean, time: number, crowdWeight = 55,
): number {
  const from = i < split ? split : 0, to = i < split ? previous.length : split;
  const self = previous[i];
  const member = fighters[i];
  const selfRole = guildFighterRole(member);
  const selfRanged = isRanged(member.weaponItem);
  const reach = member.range ?? 72;
  const doctrine = doctrineOf(member);
  const localI = i < split ? i : i - split;
  let best = -1, bestScore = Infinity;
  for (let j = from; j < to; j++) {
    const cand = previous[j];
    if (cand.hp <= 0 || !active(j)) continue;
    const localJ = j - from;
    const dist = Math.hypot(cand.x - self.x, cand.y - self.y);
    let seed = Math.imul(localI + 1, 73856093) ^ Math.imul(localJ + 1, 19349663) ^ Math.imul(Math.round(time * 10), 83492791);
    seed = Math.imul(seed ^ seed >>> 16, 2246822507);
    const jitter = ((seed ^ seed >>> 13) >>> 0) / 4294967296;
    const candRole = guildFighterRole(fighters[j]);
    const candRanged = isRanged(fighters[j].weaponItem);

    // Euclidean distance is the primary driver; crowding distributes engagements cleanly across the line.
    let score = dist + assigned[j] * crowdWeight + jitter * 6;
    // Ranged units strongly prefer targets already within firing range so they hold formation instead of walking into melee.
    if (selfRanged && dist <= reach + 12) score -= 220;
    // Natural flankers (daggers / flank override) curve around for exposed backlines.
    if (selfRole === "flank" && (candRole === "back" || candRanged)) score -= 140;

    if (doctrine === "hold") {
      if (candRole === "front") score -= 40;
    } else if (doctrine === "focus_backline") {
      if (candRole === "back" || candRanged) score -= 180;
    } else if (doctrine === "focus_fire") {
      const hpFrac = cand.hp / Math.max(1, fighters[j].fighter.maxHp);
      score -= (1 - hpFrac) * 180;
    } else if (doctrine === "counter_ranged") {
      if (candRanged) score -= 170;
    }
    if (score < bestScore - 1e-8) { bestScore = score; best = j; }
  }
  return best;
}

/** Runs the full deterministic v5/v6 guild battle, returning both the combat result and the per-fighter ledger. */
export function simulateGuildBattleV5(
  attackers: GuildFighter[], defenders: GuildFighter[], arrivals: readonly number[] | undefined, hooks?: GuildV5TickHooks, options?: GuildV5Options,
) {
  const version = options?.version ?? 5;
  const isV6 = version >= 6;
  const isV7 = version >= 7;
  const attackerFormation = options?.attackerFormation ?? DEFAULT_GUILD_FORMATION_SHAPE;
  const defenderFormation = options?.defenderFormation ?? DEFAULT_GUILD_FORMATION_SHAPE;
  const fighters = [...attackers, ...defenders];
  const split = attackers.length;
  const runtime = makeRuntime(fighters);
  // Apply Guard before crediting hits, healing from them, or showing a damage number.
  function afterGuard(target: number, amount: number) {
    const guard = fighters[target].skills?.guard;
    if (version < 10 || !guard) return amount;
    const blocked = amount * guard / 100;
    runtime[target].mitigated += blocked;
    return amount - blocked;
  }
  const seedHash = String(battleSeedHash(fighters));
  let frame = initialGuildCombatV5(attackers, defenders, options);
  hooks?.onFrame?.(frame);

  const livingCount = (actors: GuildActorState[], from: number, to: number) => actors.slice(from, to).filter(a => a.hp > 0).length;

  while (frame.time < LIMIT && livingCount(frame.actors, 0, split) > 0 && livingCount(frame.actors, split, fighters.length) > 0) {
    const previous = frame;
    const time = Math.round((previous.time + STEP) * 10) / 10;
    const actors = previous.actors.map(actor => ({ ...actor }));
    const active = (index: number) => !arrivals || previous.time >= arrivals[index];
    const newWave = Boolean(arrivals?.some(at => previous.time >= at && previous.time - STEP < at));

    const damageDelta = new Float64Array(actors.length);
    const healDelta = new Float64Array(actors.length);
    const lastSource = new Int32Array(actors.length).fill(-1);
    const hitPopups = new Map<number, { amount: number; actor: number }>();
    const addPopup = (target: number, actor: number, amount: number) => {
      if (amount <= 0) return;
      const cur = hitPopups.get(target);
      hitPopups.set(target, { amount: (cur?.amount ?? 0) + amount, actor: cur?.actor ?? actor });
    };

    const assigned = new Uint8Array(actors.length);
    if (!newWave) {
      for (let i = 0; i < previous.actors.length; i++) {
        const a = previous.actors[i];
        if (a.hp > 0 && active(i) && a.target >= 0 && previous.actors[a.target].hp > 0 && active(a.target)) assigned[a.target]++;
      }
    }

    // 1. Passive regeneration and active DoTs (burn/poison) tick simultaneously.
    for (let i = 0; i < actors.length; i++) {
      if (previous.actors[i].hp <= 0 || !active(i)) continue;
      const stats = fighters[i].fighter, rt = runtime[i];
      const regen = Math.min(Math.max(0, stats.maxHp - previous.actors[i].hp), Math.max(0, stats.regen) * STEP);
      if (regen > 0) { healDelta[i] += regen; rt.healing += regen; }
      for (const kind of ["burn", "poison"] as const) {
        const dot = rt.dots[kind];
        if (!dot) continue;
        const span = Math.max(0, Math.min(time, dot.until) - previous.time);
        const dealt = afterGuard(i, dot.dps * span);
        if (dealt > 0) {
          damageDelta[i] += dealt;
          lastSource[i] = dot.source;
          if (dot.source >= 0) runtime[dot.source].damageDealt += dealt;
          addPopup(i, dot.source, dealt);
        }
        if (dot.until <= time) delete rt.dots[kind];
      }
    }

    // Helper: resolve one damaging strike (primary or AoE/skill hit) from attacker `i` onto defender `j`.
    const applyStrike = (
      i: number, j: number, baseDamage: number, attackNum: number,
      opts: { rangedAttack: boolean; ignoreArmor?: boolean; primary: boolean; canDeflect?: boolean; canReflect?: boolean; salt?: string },
    ) => {
      if (baseDamage <= 0 || previous.actors[j].hp <= 0 || !active(j)) return 0;
      const def = fighters[j], defRt = runtime[j], atk = fighters[i], atkRt = runtime[i];
      const power = (version === 8 || version === 9) && atk.truePower !== undefined && def.truePower !== undefined
        ? legacyGuildHitFactor(atk.truePower, def.truePower, version) : 1;
      const rawDamage = baseDamage * weaponTriangleMultiplier(atk.weaponItem, def.weaponItem) * power;
      const localI = i < split ? i : i - split;
      const localJ = j < split ? j : j - split;

      // Deflect (Sword skill vs incoming ranged projectile).
      if (opts.canDeflect && opts.rangedAttack && (def.skills?.deflect ?? 0) > 0) {
        const deflectChance = Math.min(100, def.skills!.deflect!) / 100;
        if (seedRoll(localJ, localI, attackNum, `deflect:${opts.salt ?? ""}`) < deflectChance) {
          defRt.mitigated += rawDamage;
          const returnMult = def.skills?.parry ? 1 + PARRY_RETURN_BONUS : 1;
          const returnedRaw = Math.min(rawDamage * returnMult, def.fighter.maxHp);
          const returned = afterGuard(i, damageAfterArmor(returnedRaw, atk.fighter.armor));
          damageDelta[i] += returned;
          lastSource[i] = j;
          defRt.reflected += returned;
          defRt.damageDealt += returned;
          addPopup(i, j, returned);
          hooks?.onEffect?.({ time, kind: "deflect", actor: j, target: i, x: previous.actors[j].x, y: previous.actors[j].y, toX: previous.actors[i].x, toY: previous.actors[i].y, amount: returned });
          return 0;
        }
      }

      // Dodge (Dagger skill + active Dodge cards, capped cleanly).
      const daggerDodge = Math.max(0, Math.min(50, def.skills?.dodge ?? 0));
      const cardDodge = cardChance(defRt.cards, "dodge");
      const totalDodge = Math.min(CARD_DODGE_CAP + daggerDodge * .6, daggerDodge + cardDodge);
      if (totalDodge > 0 && seedRoll(localJ, localI, attackNum, `dodge:${opts.salt ?? ""}`) * 100 < totalDodge) {
        defRt.mitigated += rawDamage;
        if (opts.primary) hooks?.onEffect?.({ time, kind: "dodge", actor: j, target: i, x: previous.actors[j].x, y: previous.actors[j].y });
        return 0;
      }

      // Armor mitigation.
      const armor = opts.ignoreArmor ? 0 : def.fighter.armor;
      const afterArmor = damageAfterArmor(rawDamage, armor);
      defRt.mitigated += Math.max(0, rawDamage - afterArmor);

      // Mana Shield (Sorcery mastery: -5% damage while above 50% HP).
      let left = afterGuard(j, afterArmor);
      if (def.skills?.manaShield && previous.actors[j].hp > def.fighter.maxHp * MANA_SHIELD_ABOVE) {
        const reduced = left * MANA_SHIELD_REDUCTION;
        left -= reduced;
        defRt.mitigated += reduced;
      }

      // Melee / Ranged Guard cards (max 60%).
      const guard = Math.min(CARD_GUARD_CAP, Math.max(0, cardValue(defRt.cards, opts.rangedAttack ? "rangedGuard" : "meleeGuard")));
      if (guard > 0) {
        const guarded = left * (guard / 100);
        left -= guarded;
        defRt.mitigated += guarded;
      }

      // Recharging Card Shield.
      if (defRt.maxShield > 0) {
        if (time - defRt.lastHitAt >= defRt.cards.timing.shield) defRt.shield = defRt.maxShield;
        defRt.lastHitAt = time;
        const soaked = Math.min(defRt.shield, left);
        if (soaked > 0) {
          defRt.shield -= soaked;
          left -= soaked;
          defRt.healing += soaked;
          if (opts.primary) hooks?.onEffect?.({ time, kind: "shield", actor: j, target: j, x: previous.actors[j].x, y: previous.actors[j].y, amount: soaked });
        }
      } else {
        defRt.lastHitAt = time;
      }

      if (left > 0) {
        damageDelta[j] += left;
        lastSource[j] = i;
        atkRt.damageDealt += left;
        addPopup(j, i, left);
      }

      // Lifesteal & Bloodlust on primary landed strike.
      if (opts.primary && left > 0) {
        const steal = Math.max(0, cardValue(atkRt.cards, "lifesteal"));
        if (steal > 0) {
          const gain = left * (steal / 100);
          healDelta[i] += gain;
          atkRt.healing += gain;
        }
        if (atk.skills?.bloodlust) {
          const gain = atk.fighter.maxHp * BLOODLUST_HEAL_SHARE;
          healDelta[i] += gain;
          atkRt.healing += gain;
        }
      }

      // Web card slows attacker on hit.
      if (opts.primary && left > 0) {
        const web = Math.max(0, cardValue(defRt.cards, "web"));
        if (web > 0) applySlow(atkRt, web / 100, defRt.cards.timing.web, time);
      }

      // Reflect (Prestige perk + Reflect card, marble-bag deterministic).
      if (opts.canReflect && left > 0 && (def.reflect ?? 0) > 0) {
        const chance = Math.max(0, Math.min(1, def.reflect!));
        const draw = defRt.reflectDraws++;
        const reflected = marbleBagHit(chance, draw, (bag, slot) => regularEnemySeededUnit("guild-v5-reflect", seedHash, String(localJ), bag, slot));
        if (reflected) {
          const thrown = afterGuard(i, Math.min(rawDamage * DUEL_REFLECT_SHARE, def.fighter.maxHp));
          damageDelta[i] += thrown;
          lastSource[i] = j;
          defRt.reflected += thrown;
          defRt.damageDealt += thrown;
          addPopup(i, j, thrown);
          hooks?.onEffect?.({ time, kind: "reflect", actor: j, target: i, x: previous.actors[j].x, y: previous.actors[j].y, toX: previous.actors[i].x, toY: previous.actors[i].y, amount: thrown });
        }
      }

      return left;
    };

    // Snapshot tick-start status effects so side 0 never slows/weakens/stuns side 1 before side 1 acts this tick.
    const tickStatus = runtime.map(rt => ({
      stunUntil: rt.stunUntil,
      slowShare: time < rt.slow.until ? rt.slow.share : 0,
      weakenShare: time < rt.weaken.until ? rt.weaken.share : 0,
    }));

    // 2. Target selection, movement, attacks, weapon skills, crafted arrows & active card procs.
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i], before = previous.actors[i], member = fighters[i], stats = member.fighter, rt = runtime[i];
      if (before.hp <= 0 || !active(i)) continue;
      const from = i < split ? split : 0, to = i < split ? actors.length : split;

      // Focus Fire can switch onto a critically wounded target if its current target is healthy.
      const focusSwitch = doctrineOf(member) === "focus_fire" && actor.target >= from && actor.target < to
        && previous.actors[actor.target].hp / Math.max(1, fighters[actor.target].fighter.maxHp) > .65;
      // In v6, melee fighters jogging toward a far target intercept a much closer enemy stepping into their path.
      const currentTargetDist = actor.target >= from && actor.target < to && previous.actors[actor.target].hp > 0
        ? Math.hypot(previous.actors[actor.target].x - before.x, previous.actors[actor.target].y - before.y)
        : Infinity;
      const meleeIntercept = isV6 && !isRanged(member.weaponItem) && currentTargetDist > (member.range ?? 72) + 45;
      if (newWave || actor.target < from || actor.target >= to || previous.actors[actor.target].hp <= 0 || !active(actor.target) || focusSwitch || meleeIntercept) {
        const chosen = isV6
          ? selectTargetV6(i, split, fighters, previous.actors, assigned, active, time, isV7 ? 110 : 55)
          : selectTargetV5(i, split, fighters, previous.actors, assigned, active, time);
        if (meleeIntercept && !focusSwitch && actor.target >= from && actor.target < to && previous.actors[actor.target].hp > 0 && active(actor.target)) {
          if (chosen >= 0 && chosen !== actor.target) {
            const chosenDist = Math.hypot(previous.actors[chosen].x - before.x, previous.actors[chosen].y - before.y);
            if (chosenDist <= (isV7 ? 150 : 95) && chosenDist < currentTargetDist - 40) actor.target = chosen;
          }
        } else if (!focusSwitch || (chosen >= 0 && previous.actors[chosen].hp / Math.max(1, fighters[chosen].fighter.maxHp) < .35)) {
          actor.target = chosen;
        }
      }
      if (actor.target < 0) continue;
      if (newWave || actor.target !== before.target) assigned[actor.target]++;

      // Stunned actors cannot move or swing.
      if (time < tickStatus[i].stunUntil) {
        actor.cooldown = Math.max(0, actor.cooldown - STEP * .25);
        continue;
      }

      const slowFactor = Math.max(.1, 1 - tickStatus[i].slowShare);
      const target = previous.actors[actor.target];
      const dx = target.x - before.x, dy = target.y - before.y, distance = Math.hypot(dx, dy);
      const reach = member.range ?? 72;
      let moved = false;
      const moveSpeed = isV7
        ? (guildFighterRole(member) === "flank" ? GUILD_V7_FLANK_SPEED : GUILD_V7_BASE_SPEED)
        : (member.moveSpeed ?? GUILD_MOVE_SPEED);
      if (distance > reach) {
        const step = Math.min(distance - reach, moveSpeed * slowFactor * STEP);
        if (step > 1e-6) {
          actor.x += dx / distance * step;
          actor.y += dy / distance * step;
          moved = true;
        }
      }

      actor.cooldown -= STEP * slowFactor;
      if (distance <= reach + .01 && actor.cooldown <= 1e-9) {
        const count = 1 + Math.floor(Math.max(0, -actor.cooldown - 1e-9) / stats.attackRate);
        const targetMember = fighters[actor.target];
        const targetRt = runtime[actor.target];
        const rangedAttack = isRanged(member.weaponItem);
        const localI = i < split ? i : i - split;
        const localTarget = actor.target < split ? actor.target : actor.target - split;

        for (let swing = 0; swing < count; swing++) {
          const attackNum = actor.attacks + swing + 1;
          let raw = stats.damage * duelHitMultiplier(time, 1);

          // Attacker active card multipliers (execute, opener, berserk, rangedSlayer, steady, iaido).
          let cardBonus = 0;
          if (target.hp < targetMember.fighter.maxHp * CARD_EFFECT_DEFAULTS.execute.below) cardBonus += cardValue(rt.cards, "execute");
          if (target.hp >= targetMember.fighter.maxHp * .999) cardBonus += cardValue(rt.cards, "opener");
          if (before.hp < stats.maxHp * CARD_EFFECT_DEFAULTS.berserk.below) cardBonus += cardValue(rt.cards, "berserk");
          if (isRanged(targetMember.weaponItem)) cardBonus += cardValue(rt.cards, "rangedSlayer");
          if (!moved) cardBonus += cardValue(rt.cards, "steady");
          raw *= 1 + Math.max(0, cardBonus) / 100;
          if (attackNum === 1 && (member.firstHit ?? 1) > 1) raw *= member.firstHit!;
          if (tickStatus[i].weakenShare > 0) raw *= 1 - tickStatus[i].weakenShare;

          // Crafted arrow offense scaling (bows only).
          const arrow = member.arrow;
          if (arrow === "steel_arrow") raw *= STEEL_ARROW_DAMAGE;
          else if (arrow === "star_arrow") {
            const cc = Math.max(0, Math.min(1, member.critChance ?? .15));
            const cm = Math.max(1.5, member.critMultiplier ?? 2);
            const starBoost = (1 + cc * (cm * STAR_ARROW_CRIT_DAMAGE - 1)) / (1 + cc * (cm - 1));
            raw *= starBoost;
          }

          // Dagger Backstab proc (extra lethal from Flank or against Backline/Ranged targets).
          const backstabPct = member.skills?.backstab ?? 0;
          if (backstabPct > 0 && seedRoll(localI, localTarget, attackNum, "backstab") * 100 < backstabPct) {
            const flanking = formationOf(member) === "flank" || formationOf(targetMember) === "backline" || isRanged(targetMember.weaponItem);
            const bonus = (BACKSTAB_CRIT_CHANCE + BACKSTAB_CRIT_DAMAGE) * (flanking ? BACKSTAB_FLANK_BONUS : 1);
            raw *= 1 + bonus;
            hooks?.onEffect?.({ time, kind: "backstab", actor: i, target: actor.target, x: target.x, y: target.y });
          }

          const piercingProc = (member.skills?.piercingShot ?? 0) > 0
            && seedRoll(localI, localTarget, attackNum, "piercingShot") * 100 < member.skills!.piercingShot!;

          const landed = applyStrike(i, actor.target, raw, attackNum, {
            rangedAttack, ignoreArmor: piercingProc, primary: true, canDeflect: true, canReflect: true, salt: "main",
          });

          // Crafted arrow secondary effects (Fire burn, Venom poison+weaken, Frost chill, Piercing extra target).
          if (landed > 0 && arrow) {
            if (arrow === "fire_arrow") applyDot(targetRt, "burn", raw * FIRE_ARROW_BURN.share / FIRE_ARROW_BURN.seconds, FIRE_ARROW_BURN.seconds, time, i);
            else if (arrow === "venom_arrow") {
              applyDot(targetRt, "poison", raw * CARD_EFFECT_DEFAULTS.poison.share / CARD_EFFECT_DEFAULTS.poison.seconds, CARD_EFFECT_DEFAULTS.poison.seconds, time, i);
              applyWeaken(targetRt, CARD_EFFECT_DEFAULTS.poison.weaken, CARD_EFFECT_DEFAULTS.poison.seconds, time);
            } else if (arrow === "frost_arrow") {
              applySlow(targetRt, CARD_EFFECT_DEFAULTS.chill.slow, CARD_EFFECT_DEFAULTS.chill.seconds, time);
            } else if (arrow === "piercing_arrow") {
              const extras = enemiesInLine(before.x, before.y, dx, dy, reach + 160, 40, actor.target, from, to, previous.actors, active, PIERCING_ARROW_EXTRA_TARGETS);
              for (const extra of extras) applyStrike(i, extra, raw, attackNum, { rangedAttack: true, primary: false, salt: `parrow:${extra}` });
            }
          }

          // Dagger Poison skill proc.
          if (landed > 0 && (member.skills?.poison ?? 0) > 0 && seedRoll(localI, localTarget, attackNum, "daggerPoison") * 100 < member.skills!.poison!) {
            applyDot(targetRt, "poison", raw * DAGGER_POISON_SHARE / DAGGER_POISON_SECONDS, DAGGER_POISON_SECONDS, time, i);
          }

          // Bow skills: Piercing Shot extra targets, Arrow Storm volley, Ricochet bounces.
          if (piercingProc) {
            const pierced = enemiesInLine(before.x, before.y, dx, dy, reach + 220, 42, actor.target, from, to, previous.actors, active, Math.min(2, PIERCING_SHOT_MAX_EXTRA_TARGETS));
            for (const extra of pierced) applyStrike(i, extra, raw, attackNum, { rangedAttack: true, ignoreArmor: true, primary: false, salt: `pierce:${extra}` });
          }
          if ((member.skills?.arrowStorm ?? 0) > 0 && seedRoll(localI, localTarget, attackNum, "arrowStorm") * 100 < member.skills!.arrowStorm!) {
            const nearby = [actor.target, ...enemiesInRadius(target.x, target.y, ARROW_STORM_RADIUS, actor.target, from, to, previous.actors, active, ARROW_STORM_ARROWS - 1)];
            const perArrow = raw * ARROW_STORM_DAMAGE_SHARE;
            for (let aIdx = 0; aIdx < ARROW_STORM_ARROWS; aIdx++) {
              const victim = nearby[aIdx % nearby.length];
              applyStrike(i, victim, perArrow, attackNum, { rangedAttack: true, primary: false, salt: `storm:${aIdx}` });
            }
            hooks?.onEffect?.({ time, kind: "arrowStorm", actor: i, target: actor.target, x: target.x, y: target.y });
          }
          if ((member.skills?.ricochet ?? 0) > 0 && seedRoll(localI, localTarget, attackNum, "ricochet") * 100 < member.skills!.ricochet!) {
            const bounces = enemiesInRadius(target.x, target.y, RICOCHET_RADIUS, actor.target, from, to, previous.actors, active, RICOCHET_MAX_BOUNCES);
            const bounceTargets = bounces.length ? bounces : [actor.target];
            for (const victim of bounceTargets) {
              applyStrike(i, victim, raw * RICOCHET_DAMAGE_SHARE, attackNum, { rangedAttack: true, ignoreArmor: piercingProc, primary: false, salt: `ricochet:${victim}` });
              hooks?.onEffect?.({ time, kind: "ricochet", actor: i, target: victim, x: target.x, y: target.y, toX: previous.actors[victim].x, toY: previous.actors[victim].y });
            }
          }

          // Sword skills: Whirlwind spin, Shockwave line, Cleave mastery.
          if ((member.skills?.whirlwind ?? 0) > 0 && seedRoll(localI, localTarget, attackNum, "whirlwind") * 100 < member.skills!.whirlwind!) {
            const radius = whirlwindRadius(reach);
            const victims = enemiesInRadius(before.x, before.y, radius, actor.target, from, to, previous.actors, active, WHIRLWIND_MAX_TARGETS - 1);
            applyStrike(i, actor.target, raw * WHIRLWIND_TICKS * WHIRLWIND_DAMAGE_SHARE, attackNum, { rangedAttack: false, primary: false, salt: "ww:main" });
            for (const victim of victims) {
              applyStrike(i, victim, raw * WHIRLWIND_SECONDARY_SHARE, attackNum, { rangedAttack: false, primary: false, salt: `ww:${victim}` });
            }
            hooks?.onEffect?.({ time, kind: "whirlwind", actor: i, target: actor.target, x: before.x, y: before.y });
          }
          if ((member.skills?.shockwave ?? 0) > 0 && seedRoll(localI, localTarget, attackNum, "shockwave") * 100 < member.skills!.shockwave!) {
            const waveVictims = [actor.target, ...enemiesInLine(before.x, before.y, dx, dy, SHOCKWAVE_RANGE, 44, actor.target, from, to, previous.actors, active, SHOCKWAVE_MAX_TARGETS - 1)];
            for (const victim of waveVictims) {
              applyStrike(i, victim, raw * SHOCKWAVE_DAMAGE_SHARE, attackNum, { rangedAttack: false, primary: false, salt: `sw:${victim}` });
            }
            hooks?.onEffect?.({ time, kind: "shockwave", actor: i, target: actor.target, x: before.x, y: before.y, toX: target.x, toY: target.y });
          }
          if (member.skills?.cleave && !rangedAttack) {
            const cleaved = enemiesInRadius(before.x, before.y, reach + 25, actor.target, from, to, previous.actors, active, 1);
            for (const victim of cleaved) applyStrike(i, victim, raw * CLEAVE_DAMAGE_SHARE, attackNum, { rangedAttack: false, primary: false, salt: `cleave:${victim}` });
          }

          // Staff inherent bolt splash + Staff skills (Meteor, Chain, Frost Nova).
          if (isStaff(member.weaponItem)) {
            const splashed = enemiesInRadius(target.x, target.y, STAFF_SPLASH_RADIUS, actor.target, from, to, previous.actors, active, STAFF_SPLASH_MAX_TARGETS - 1);
            for (const victim of splashed) applyStrike(i, victim, raw * STAFF_SECONDARY_SPLASH_SHARE, attackNum, { rangedAttack: true, primary: false, salt: `splash:${victim}` });
          }
          if ((member.skills?.meteor ?? 0) > 0 && seedRoll(localI, localTarget, attackNum, "meteor") * 100 < member.skills!.meteor!) {
            const blasted = enemiesInRadius(target.x, target.y, METEOR_RADIUS, actor.target, from, to, previous.actors, active, METEOR_MAX_TARGETS - 1);
            applyStrike(i, actor.target, raw * METEOR_DAMAGE_SHARE, attackNum, { rangedAttack: true, primary: false, salt: "meteor:main" });
            for (const victim of blasted) applyStrike(i, victim, raw * METEOR_SECONDARY_SHARE, attackNum, { rangedAttack: true, primary: false, salt: `meteor:${victim}` });
            hooks?.onEffect?.({ time, kind: "meteor", actor: i, target: actor.target, x: target.x, y: target.y });
          }
          if ((member.skills?.chain ?? 0) > 0 && seedRoll(localI, localTarget, attackNum, "chain") * 100 < member.skills!.chain!) {
            const jumps = enemiesInRadius(target.x, target.y, CHAIN_RANGE, actor.target, from, to, previous.actors, active, CHAIN_MAX_JUMPS);
            const chainTargets = jumps.length ? jumps : [actor.target];
            let prevX = target.x, prevY = target.y;
            for (const victim of chainTargets) {
              applyStrike(i, victim, raw * CHAIN_DAMAGE_SHARE, attackNum, { rangedAttack: true, primary: false, salt: `chain:${victim}` });
              hooks?.onEffect?.({ time, kind: "chain", actor: i, target: victim, x: prevX, y: prevY, toX: previous.actors[victim].x, toY: previous.actors[victim].y });
              prevX = previous.actors[victim].x; prevY = previous.actors[victim].y;
            }
          }
          if ((member.skills?.frostNova ?? 0) > 0 && seedRoll(localI, localTarget, attackNum, "frostNova") * 100 < member.skills!.frostNova!) {
            const chilled = [actor.target, ...enemiesInRadius(target.x, target.y, FROST_NOVA_RADIUS, actor.target, from, to, previous.actors, active, 8)];
            for (const victim of chilled) applySlow(runtime[victim], FROST_NOVA_SLOW, FROST_NOVA_SECONDS, time);
            hooks?.onEffect?.({ time, kind: "frostNova", actor: i, target: actor.target, x: target.x, y: target.y });
          }

          // Active card offensive procs (burn, poison, chill, stun, weaken, splash, chainLightning).
          if (landed > 0 && rt.cards.procs.length) {
            const defaults = CARD_EFFECT_DEFAULTS;
            rt.cards.procs.forEach((proc, pIdx) => {
              if (seedRoll(localI, localTarget, attackNum, `cproc:${pIdx}`) * 100 >= proc.chance) return;
              if (proc.effect === "burn") {
                const sec = proc.seconds ?? defaults.burn.seconds;
                applyDot(targetRt, "burn", raw * (proc.share ?? defaults.burn.share) / sec, sec, time, i);
              } else if (proc.effect === "poison") {
                applyDot(targetRt, "poison", raw * defaults.poison.share / defaults.poison.seconds, defaults.poison.seconds, time, i);
                applyWeaken(targetRt, defaults.poison.weaken, defaults.poison.seconds, time);
              } else if (proc.effect === "chill") {
                applySlow(targetRt, defaults.chill.slow, defaults.chill.seconds, time);
              } else if (proc.effect === "stun") {
                targetRt.stunUntil = Math.max(targetRt.stunUntil, time + (proc.seconds ?? defaults.stun.seconds));
              } else if (proc.effect === "weaken") {
                applyWeaken(targetRt, defaults.weaken.weaken, defaults.weaken.seconds, time);
              } else if (proc.effect === "splash") {
                const extras = enemiesInRadius(target.x, target.y, 75, actor.target, from, to, previous.actors, active, 3);
                for (const extra of extras) applyStrike(i, extra, raw * (proc.share ?? .3), attackNum, { rangedAttack, primary: false, salt: `csplash:${extra}` });
              } else if (proc.effect === "chainLightning") {
                const jumps = enemiesInRadius(target.x, target.y, CHAIN_RANGE, actor.target, from, to, previous.actors, active, proc.targets ?? defaults.chainLightning.targets);
                for (const extra of jumps) {
                  applyStrike(i, extra, raw * (proc.share ?? defaults.chainLightning.share), attackNum, { rangedAttack, primary: false, salt: `cchain:${extra}` });
                  hooks?.onEffect?.({ time, kind: "chain", actor: i, target: extra, x: target.x, y: target.y, toX: previous.actors[extra].x, toY: previous.actors[extra].y });
                }
              }
            });
          }
        }
        actor.attacks += count;
        actor.hitAt = time;
        actor.cooldown += count * stats.attackRate;
      } else if (distance > reach + .01) {
        actor.cooldown = Math.max(0, actor.cooldown);
      }
    }

    // 3. Simultaneous actor spacing: in v7 keep teammates widely spaced (82px) so fighters never crowd each other,
    // while opposing fighters stop face-to-face at 44px (comfortably inside 72px melee reach).
    const spacing = actors.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < actors.length; i++) for (let j = i + 1; j < actors.length; j++) {
      const a = actors[i], b = actors[j];
      if (a.hp <= 0 || b.hp <= 0 || !active(i) || !active(j)) continue;
      const sameSide = (i < split) === (j < split);
      const minSep = isV7 ? (sameSide ? 82 : 44) : isV6 ? 34 : 28;
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      if (length >= minSep) continue;
      const push = (minSep - length) * .25, nx = length ? dx / length : 0, ny = length ? dy / length : 1;
      spacing[i].x -= nx * push; spacing[i].y -= ny * push;
      spacing[j].x += nx * push; spacing[j].y += ny * push;
    }

    // 4. Commit HP, Last Stand, Panic Heal, and Knockouts simultaneously.
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i], rt = runtime[i], maxHp = fighters[i].fighter.maxHp;
      actor.x += spacing[i].x;
      actor.y += spacing[i].y;
      if (previous.actors[i].hp <= 0) continue;
      const nextHp = Math.min(maxHp, actor.hp + healDelta[i] - damageDelta[i]);
      if (nextHp <= 0) {
        const lastStand = Math.max(0, cardValue(rt.cards, "lastStand"));
        if (lastStand > 0 && !rt.lastStandUsed) {
          rt.lastStandUsed = true;
          const savedHp = maxHp * Math.min(100, lastStand) / 100;
          actor.hp = savedHp;
          rt.healing += savedHp;
          hooks?.onEffect?.({ time, kind: "lastStand", actor: i, target: i, x: actor.x, y: actor.y, amount: savedHp });
        } else {
          actor.hp = 0;
          const killer = lastSource[i] >= 0 ? lastSource[i] : rt.lastDamager;
          if (killer >= 0 && killer !== i) runtime[killer].knockouts++;
        }
      } else {
        actor.hp = nextHp;
        if (lastSource[i] >= 0) rt.lastDamager = lastSource[i];
        // Panic Heal card check after taking damage.
        if (damageDelta[i] > 0) {
          const panic = CARD_EFFECT_DEFAULTS.panicHeal;
          const panicChance = cardChance(rt.cards, "panicHeal");
          const localI = i < split ? i : i - split;
          if (panicChance > 0 && actor.hp < maxHp * panic.below && seedRoll(localI, localI, Math.round(time * 10), "panicHeal") * 100 < panicChance) {
            const heal = Math.min(maxHp - actor.hp, maxHp * panic.heal);
            actor.hp += heal;
            rt.healing += heal;
            hooks?.onEffect?.({ time, kind: "heal", actor: i, target: i, x: actor.x, y: actor.y, amount: heal });
          }
        }
      }
    }

    // Emit consolidated hit popups for the timeline renderer.
    if (hooks?.onHit) {
      for (const [target, info] of hitPopups) {
        hooks.onHit({ time, actor: info.actor, target, amount: info.amount, x: actors[target].x, y: actors[target].y });
      }
    }

    frame = { time, actors };
    hooks?.onFrame?.(frame);
  }

  const attackerSurvivors = livingCount(frame.actors, 0, split);
  const defenderSurvivors = livingCount(frame.actors, split, fighters.length);
  const fraction = (from: number, to: number) =>
    frame.actors.slice(from, to).reduce((sum, actor) => sum + actor.hp, 0)
    / fighters.slice(from, to).reduce((sum, member) => sum + member.fighter.maxHp, 0);
  const difference = fraction(0, split) - fraction(split, fighters.length);
  const outcome: "VICTORY" | "DEFEAT" | "DRAW" = !attackerSurvivors && !defenderSurvivors ? "DRAW"
    : !defenderSurvivors ? "VICTORY" : !attackerSurvivors ? "DEFEAT"
      : Math.abs(difference) < 1e-9 ? "DRAW" : difference > 0 ? "VICTORY" : "DEFEAT";

  // Build deterministic Post-Battle Ledger and MVP selection.
  const avgMaxHp = fighters.reduce((sum, f) => sum + f.fighter.maxHp, 0) / Math.max(1, fighters.length);
  const entries: GuildBattleLedgerEntry[] = fighters.map((member, index) => {
    const rt = runtime[index], side = index < split ? "attacker" : "defender";
    const survived = frame.actors[index].hp > 0;
    const winWeight = (outcome === "VICTORY" && side === "attacker") || (outcome === "DEFEAT" && side === "defender") ? 1.15 : 1;
    const rawScore = rt.damageDealt + rt.reflected * .5 + rt.mitigated * .35 + rt.healing * .6
      + rt.knockouts * avgMaxHp * .35 + (survived ? avgMaxHp * .1 : 0);
    return {
      index, side, identity: member.identity, name: member.name, weaponItem: member.weaponItem,
      formation: formationOf(member), doctrine: doctrineOf(member),
      damageDealt: Math.round(rt.damageDealt), mitigated: Math.round(rt.mitigated),
      reflected: Math.round(rt.reflected), healing: Math.round(rt.healing), knockouts: rt.knockouts,
      survived, hpRemaining: Math.round(frame.actors[index].hp), maxHp: Math.round(member.fighter.maxHp),
      mvpScore: rawScore * winWeight, mvp: false,
    };
  });
  let mvpIndex = 0;
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].mvpScore > entries[mvpIndex].mvpScore + 1e-6) mvpIndex = i;
  }
  if (entries[mvpIndex]) entries[mvpIndex].mvp = true;
  const sumSide = (side: "attacker" | "defender") => entries.filter(e => e.side === side).reduce((acc, e) => ({
    damageDealt: acc.damageDealt + e.damageDealt, mitigated: acc.mitigated + e.mitigated,
    reflected: acc.reflected + e.reflected, healing: acc.healing + e.healing, knockouts: acc.knockouts + e.knockouts,
  }), { damageDealt: 0, mitigated: 0, reflected: 0, healing: 0, knockouts: 0 });

  const ledger: GuildBattleLedger = {
    entries, mvpIndex,
    attackerTotals: sumSide("attacker"), defenderTotals: sumSide("defender"),
  };

  return {
    result: {
      version,
      attackers,
      defenders,
      ...(isV6 ? { attackerFormation, defenderFormation } : {}),
      outcome,
      duration: frame.time,
      attackerSurvivors,
      defenderSurvivors,
    },
    ledger,
  };
}
