import { monotonicNowMs } from "../../../app/trusted-clock";
import { TIDEWYRM_SURGE_WINDUP } from "../../constants";
import { bossVerticalRadius } from "../../../../shared/boss-hitbox";
import { VERDANT_ROOTS, VERDANT_SPORES, verdantRootHits, verdantSporeHits, verdantSporeSites } from "../../../../shared/verdant-attacks";
import { ION_SWEEP, ION_BURSTS, ionSweepHits, ionBurstHits, ionBurstSites } from "../../../../shared/ion-attacks";
import { NEON_LASER, NEON_EMP, neonLaserHits, neonEmpHits } from "../../../../shared/neon-attacks";
import {
  BOSS_AGGRO_RANGE,
  SPIDER_AGGRO_RANGE,
  BOSS_CONE_HALF_ANGLE,
  BOSS_CONE_RANGE,
  DRAGON_CONE_WINDUP,
  BOSS_RAIN_RANGE,
  FROSTCLAW_AGGRO_RANGE,
  FROSTCLAW_RIFT_HALF_ANGLE,
  FROSTCLAW_RIFT_RANGE,
  FROSTCLAW_ROAR_RANGE,
  GLOOMROOT_AGGRO_RANGE,
  GLOOMROOT_SWEEP_HALF_ANGLE,
  GLOOMROOT_SWEEP_RANGE,
  KOI_SHOGUN_AGGRO_RANGE,
  KOI_SHOGUN_SLASH_HALF_ANGLE,
  KOI_SHOGUN_SLASH_RANGE,
  MAGMALISK_AGGRO_RANGE,
  MAGMALISK_BITE_HALF_ANGLE,
  MAGMALISK_BITE_RANGE,
  MIREMAW_AGGRO_RANGE,
  PRISMSHELL_AGGRO_RANGE, IRONHORN_AGGRO_RANGE, DREADREAPER_AGGRO_RANGE, VOLTWARDEN_AGGRO_RANGE, GRAVEBLOOM_AGGRO_RANGE, AEGIS_PRIME_AGGRO_RANGE,
  CINDERJAW_AGGRO_RANGE, BLOODTHORN_AGGRO_RANGE, ABYSSAL_MAW_AGGRO_RANGE, TEMPEST_REX_AGGRO_RANGE, ASTRAL_CROWN_AGGRO_RANGE,
  SUNSCARAB_AGGRO_RANGE, PLAGUEWING_AGGRO_RANGE, BONEKING_AGGRO_RANGE, JADEFANG_AGGRO_RANGE, VOIDWEAVER_AGGRO_RANGE,
  MIREMAW_TONGUE_HALF_ANGLE,
  PRISMSHELL_SHATTER_HALF_ANGLE, IRONHORN_SHATTER_HALF_ANGLE, DREADREAPER_SHATTER_HALF_ANGLE,
  MIREMAW_TONGUE_RANGE,
  PRISMSHELL_SHATTER_RANGE, IRONHORN_SHATTER_RANGE, DREADREAPER_SHATTER_RANGE,
  TIDEWYRM_AGGRO_RANGE,
  TIDEWYRM_SURGE_HALF_ANGLE,
  TIDEWYRM_SURGE_RANGE,
  TEMPEST_KIRIN_AGGRO_RANGE,
  TEMPEST_KIRIN_CHARGE_HALF_ANGLE,
  TEMPEST_KIRIN_CHARGE_RANGE,
  WORLD,
} from "../../constants";
import {
  bossAbilityTimelineAt,
  bossSeededUnit,
  seededBossHazardPolar,
  type BossAbilityName,
} from "../../../../shared/boss-simulation";
import { BOSS_DAMAGE_PROFILES } from "../../boss-damage";
import { clamp } from "../../math";
import type { PlayerGender } from "../../../../shared/player-gender";
import type { BossCone, FrontierBossKind, PlayerState, SpiderWeb } from "../types";
import { BOSSES, BOSS_KINDS, bossForMap, clearBossAttack, perBoss, type BossHazards, type BossKind, type BossStates } from "./boss-registry";

/** How far past a boss's edge still counts as touching it, as a share of the edge distance. */
const BOSS_CONTACT_SLACK = 1.02;

export const BOSS_HP_LOSS_FLASH_DURATION = .18;
export const SPIDER_WEB_RANGE = 720;
export const BOSS_AREA_KNOCKBACK_DURATION = .32;

/**
 * One hit covers a quarter of the usable attack radius.
 */
export function bossAreaKnockbackDistance(attackRange: number, bossRadius: number) {
  return Math.max(0, (attackRange - bossRadius) / 4);
}

const DRAGON_CONE_DURATION = 1.2;
const DRAGON_CONTACT_DAMAGE_COOLDOWN = .75;
const FROSTCLAW_ROAR_WINDUP = .85;
const FROSTCLAW_ROAR_DURATION = .95;
const FROSTCLAW_RIFT_WINDUP = .7;
const FROSTCLAW_RIFT_DURATION = 1.05;
const MAGMALISK_BITE_WINDUP = .72;
const MAGMALISK_BITE_DURATION = .9;
const GLOOMROOT_SWEEP_WINDUP = .85;
const GLOOMROOT_SWEEP_DURATION = 1;
const TIDEWYRM_SURGE_DURATION = 1.05;
const KOI_SHOGUN_SLASH_WINDUP = .78;
const KOI_SHOGUN_SLASH_DURATION = 1.04;
const TEMPEST_KIRIN_CHARGE_WINDUP = .74;
const TEMPEST_KIRIN_CHARGE_DURATION = 1.02;
const MIREMAW_TONGUE_WINDUP = .68;
const PRISMSHELL_SHATTER_WINDUP = .85;
const IRONHORN_SHATTER_WINDUP = 1.05;
const DREADREAPER_SHATTER_WINDUP = 1.1;
const MIREMAW_TONGUE_DURATION = .58;
const PRISMSHELL_SHATTER_DURATION = .8;
const IRONHORN_SHATTER_DURATION = .8;
const DREADREAPER_SHATTER_DURATION = .8;
const DEATH_PARTICLE_COLOR = "#e53935";
/** How finely danger() steps a pulse's clock forward: a ring moves well under its own width in this long. */
const PULSE_LOOK_STEP = .05;

export type SharedBossState = {
  encounter: bigint;
  hp: number;
  maxHp: number;
  alive: boolean;
};

export type BossResult = {
  encounter: bigint;
  totalDamage: number;
  contributors: Array<{ identity: string; name: string; gender: PlayerGender; damage: number; percentage: number }>;
};

type BossAbilityTarget = { id: string; x: number; y: number };
type AbilityTarget = Pick<BossAbilityTarget, "x" | "y">;
type Burst = readonly [color: string, count: number, speed: number];
type Hazard = { x: number; y: number; r: number; timer: number; maxTimer: number };
type PortalCutscene = { seen: () => boolean; start: () => boolean | void };

/** What the frame loop, collision and map changes call on one world boss. */
export type BossBehaviour = {
  reset: () => void;
  sync: () => void;
  update: (dt: number) => void;
  resolveCollision: () => void;
  /**
   * Seconds until an attack already in play would hit a player standing at
   * (x, y), every shape `pad` wider; Infinity when none will. Read from the
   * same shapes and clocks the attacks land by: what a player sees coming.
   */
  danger: (x: number, y: number, pad?: number) => number;
};

export type BossController = {
  byKind: Record<BossKind, BossBehaviour>;
  /** The boss that lives on `mapId`, or null on a map without a world boss. */
  forMap: (mapId: string) => BossBehaviour | null;
  resetAll: () => void;
  applyBossKnockback: (dt: number) => void;
  onPortalCutsceneFinished: () => void;
};

type StandardKind = Exclude<BossKind, "dragon">;

/** Death effects and gate-reveal behavior for a local campaign boss. */
type BossOutcome = {
  deathBurst: Burst;
  /**
   * A boss already dead when the player arrives still shows that player's
   * gate reveal. Frostclaw only does so while its portal reveal is unseen.
   */
  revealOnArrival: boolean | "beforeCutscene";
  /**
   * The Scorpion predates two details every later boss shares: a heal clears
   * the health-loss flash, and a reset clears `hurt`.
   */
  scorpion?: true;
  /** Bosses drawn from an attack clip advance and reset that clip's clock. */
  spriteClock?: true;
};

const BOSS_OUTCOMES: Record<StandardKind, BossOutcome> = {
  spider: {
    deathBurst: [DEATH_PARTICLE_COLOR, 64, 230], revealOnArrival: false, scorpion: true,
  },
  frostclaw: {
    deathBurst: ["#8eeeff", 76, 260], revealOnArrival: "beforeCutscene",
  },
  magmalisk: {
    deathBurst: ["#ff6b24", 88, 280], revealOnArrival: true,
  },
  gloomroot: {
    deathBurst: ["#43d9e6", 96, 290], revealOnArrival: true,
  },
  tidewyrm: {
    deathBurst: ["#40d9f2", 104, 310], revealOnArrival: true, spriteClock: true,
  },
  koiShogun: {
    deathBurst: ["#f0a044", 112, 320], revealOnArrival: true,
  },
  tempestKirin: {
    deathBurst: ["#9fe9ff", 120, 340], revealOnArrival: true,
  },
  miremaw: {
    deathBurst: ["#71efc1", 120, 340], revealOnArrival: true,
  },
  prismshell: {
    deathBurst: ["#c3a6ff", 120, 340], revealOnArrival: true,
  },
  ironhorn: {
    deathBurst: ["#c3a6ff", 120, 340], revealOnArrival: true, spriteClock: true,
  },
  dreadreaper: {
    deathBurst: ["#c3a6ff", 120, 340], revealOnArrival: true, spriteClock: true,
  },
  voltwarden: {
    deathBurst: ["#c3a6ff", 120, 340], revealOnArrival: true,
  },
  gravebloom: {
    deathBurst: ["#c3a6ff", 120, 340], revealOnArrival: true,
  },
  aegisPrime: {
    deathBurst: ["#c3a6ff", 120, 340], revealOnArrival: true,
  },
  cinderjaw: {
    deathBurst: ["#ff964f", 120, 340], revealOnArrival: true,
  },
  bloodthorn: {
    deathBurst: ["#f05478", 120, 340], revealOnArrival: true,
  },
  abyssalMaw: {
    deathBurst: ["#4be8d8", 120, 340], revealOnArrival: true,
  },
  tempestRex: {
    deathBurst: ["#7eb8ff", 120, 340], revealOnArrival: true,
  },
  astralCrown: {
    deathBurst: ["#e8c46a", 120, 340], revealOnArrival: true,
  },
  sunscarab: { deathBurst: ["#ffc65b", 120, 340], revealOnArrival: true },
  plaguewing: { deathBurst: ["#c2ea56", 120, 340], revealOnArrival: true },
  boneking: { deathBurst: ["#6bf3c5", 120, 340], revealOnArrival: true },
  jadefang: { deathBurst: ["#55e6a2", 120, 340], revealOnArrival: true },
  voidweaver: { deathBurst: ["#c497ff", 120, 340], revealOnArrival: true },
};

/** A ring of hazards seeded from the encounter, dropped around the target. */
type SeededHazards = {
  pattern: BossAbilityName;
  count: number;
  angleJitter: number;
  minimumRadius: number;
  maximumRadius: number;
  centerFirst?: boolean;
  /** The first hazard lands after this many seconds, each later one `timerStep` after it. */
  firstTimer: number;
  timerStep: number;
  /** Hazards stay this far inside the world's edge. */
  margin: number;
  radius: number;
  /** Seconds until the next attack once these are down. */
  attackClock: number;
  next: string;
  /** Leads the sprite's attack clip into the first landing. */
  spriteLead?: number;
};

const DRAGON_RAIN: SeededHazards = {
  pattern: "rain", count: 8, angleJitter: .25, minimumRadius: 24, maximumRadius: BOSS_RAIN_RANGE,
  firstTimer: .8, timerStep: .14, margin: 60, radius: 52, attackClock: 4.8, next: "cone",
};
const SPIDER_VENOM: SeededHazards = {
  pattern: "venom", count: 6, angleJitter: .25, minimumRadius: 15, maximumRadius: 125,
  firstTimer: .9, timerStep: .13, margin: 60, radius: 58, attackClock: 4.2, next: "web",
};
const FROSTCLAW_ICEFALL: SeededHazards = {
  pattern: "icefall", count: 9, angleJitter: .32, minimumRadius: 42, maximumRadius: 185, centerFirst: true,
  firstTimer: .8, timerStep: .13, margin: 70, radius: 66, attackClock: 4.8, next: "rift",
};

type ConeKind = "magmalisk" | "gloomroot" | "tidewyrm" | "koiShogun" | "tempestKirin" | "miremaw" | "prismshell" | "ironhorn" | "dreadreaper";

/**
 * Bosses that alternate a widening cone with a field of ground hazards. The
 * hazards land first; the cone waits for the last of them.
 */
type ConeBoss = {
  aggroRange: number;
  cone: {
    ability: BossAbilityName;
    windup: number;
    duration: number;
    range: number;
    halfAngle: number;
    /** Slack either side of the travelling front that still counts as a hit. */
    reach: number;
    hitBurst: Burst;
    /** Seconds until the next attack once the cone has passed. */
    recover: number;
  };
  hazards: {
    ability: BossAbilityName;
    landBurst: Burst;
    /** Seeded ring, or a hand-placed pattern. */
    pattern: SeededHazards | ((elapsedSeconds: number, patternIndex: number | undefined, target: AbilityTarget) => void);
  };
  /** Drawn from an attack clip whose clock leads into the cone. */
  spriteClock?: true;
};

type SweepKind = "aegisPrime" | "cinderjaw" | "bloodthorn" | "abyssalMaw" | "tempestRex" | "astralCrown" | FrontierBossKind;
type PulseKind = "voltwarden" | "gravebloom" | SweepKind;

/**
 * The expansion bosses alternate a laser with rings that pulse outward; the
 * shared attack art in shared/*-attacks.ts decides what each one hits.
 */
type PulseBoss = {
  aggroRange: number;
  laser: {
    ability: BossAbilityName;
    start: (elapsedSeconds: number, target: AbilityTarget) => void;
    hits: (dx: number, dy: number, angle: number, playerRadius: number) => boolean;
    /** Only the wave's travelling front hits, from `innerRange` out to `range`. */
    front?: { innerRange: number; range: number };
  };
  pulses: {
    ability: BossAbilityName;
    start: (elapsedSeconds: number, attackIndex: number | undefined, target: AbilityTarget) => void;
    hits: (distance: number, previousElapsed: number, elapsed: number, playerRadius: number) => boolean;
    hitColor: string;
  };
};

/**
 * Owns local boss presentation, attacks, collision, and gate reveals.
 * The application entry point supplies DOM and multiplayer boundaries only.
 */
export function createBossController(options: {
  bosses: BossStates;
  hazards: BossHazards;
  player: PlayerState;
  sharedBoss: (kind: BossKind) => SharedBossState | null | undefined;
  bossResult: (kind: BossKind) => BossResult | null | undefined;
  localIdentity: () => string | undefined;
  /** Estimated server clock used to keep boss abilities in one shared phase. */
  serverNowMs?: () => number;
  /** Consensus-time players already known by the client; no extra server state. */
  bossTargets?: () => readonly BossAbilityTarget[];
  running: () => boolean;
  currentMapId: () => string;
  portalCutsceneActive: () => boolean;
  /** The portal reveal a boss's first kill plays, for the bosses that open one. */
  portalCutscenes: Partial<Record<BossKind, PortalCutscene>>;
  spawnBurst: (x: number, y: number, color: string, count: number, speed: number) => void;
  playGameSound?: (cue: "rock" | "cast" | "impact") => void;
  damagePlayer: (amount: number) => boolean;
  /** Lands an attack on the regular enemies inside it, once each; kills pay nothing. */
  damageEnemies?: (attack: object, amount: number, inside: (x: number, y: number, r: number) => boolean) => void;
  /** Pushes map enemies out of a boss's body. */
  collideEnemies?: (boss: { x: number; y: number; r: number; ry?: number; hitboxOffsetY?: number }) => void;
}): BossController {
  const { bosses, hazards, player, localIdentity, running, portalCutsceneActive, spawnBurst, damagePlayer } = options;
  const hitEnemies = options.damageEnemies ?? (() => {});
  const boss = bosses.dragon;
  const bossRain = hazards.dragon;
  const spiderBoss = bosses.spider;
  const spiderVenom = hazards.spider;
  const frostclawBoss = bosses.frostclaw;
  const frostclawIcefalls = hazards.frostclaw;
  const ironhornBoss = bosses.ironhorn;
  const ironhornCrystalBursts = hazards.ironhorn;
  const voltwardenBoss = bosses.voltwarden;
  const voltwardenCrystalBursts = hazards.voltwarden;
  const gravebloomBoss = bosses.gravebloom;
  const gravebloomCrystalBursts = hazards.gravebloom;

  // Which encounter each boss was last seen in, whether it was alive then, and
  // the gate-clear result waiting to be shown, shown already, or held back while a
  // portal reveal plays.
  const encounters = perBoss(() => ({
    observed: null as bigint | null,
    wasAlive: null as boolean | null,
    pendingResult: null as bigint | null,
    shownResult: null as bigint | null,
    queuedResult: null as BossResult | null,
  }));
  const patternIndex = perBoss(() => 0);

  let bossKnockbackAngle = 0;
  let bossKnockbackTimeRemaining = 0;
  let bossKnockbackDistanceRemaining = 0;
  const observedAbilityKeys = new Map<BossKind, string>();
  const activatedAbilityKeys = new Map<BossKind, string>();

  const onMap = (kind: BossKind) => options.currentMapId() === BOSSES[kind].mapId;
  const damageFor = (kind: BossKind, ability: string) => (BOSS_DAMAGE_PROFILES[kind] as Record<string, number>)[ability];

  function resetAbilityTimeline(kind: BossKind) {
    observedAbilityKeys.delete(kind);
    activatedAbilityKeys.delete(kind);
  }

  function syncAbilityTimeline(options: {
    kind: BossKind;
    encounter: bigint | null;
    targetForAttack: (attackIndex: number) => BossAbilityTarget | null;
    clear: () => void;
    start: (ability: BossAbilityName, elapsedSeconds: number, attackIndex: number, target: BossAbilityTarget) => void;
    setAttackClock: (seconds: number) => void;
  }) {
    if (!hasSharedBossClock()) return false;
    const phase = bossAbilityTimelineAt({
      kind: options.kind,
      serverNowMs: sharedServerNowMs(),
    });
    const key = `${options.encounter ?? 0n}:${phase.attackIndex}`;
    if (observedAbilityKeys.get(options.kind) !== key) {
      observedAbilityKeys.set(options.kind, key);
      options.clear();
    }
    options.setAttackClock(Math.max(0, (phase.slotDurationMs - phase.elapsedMs) / 1_000));
    const target = options.targetForAttack(phase.attackIndex);
    if (!target || activatedAbilityKeys.get(options.kind) === key) return true;
    activatedAbilityKeys.set(options.kind, key);
    // Bosses are fought locally and no one needs to see the same beat, so an
    // attack always starts from its full warning. Picking it up partway used
    // to spend the elapsed time first: a cone with no windup left, rain already
    // landing, a hit the moment the boss came into view. One that would not
    // finish before the next slot clears it is skipped instead.
    if (phase.slotDurationMs - phase.elapsedMs < phase.activeDurationMs) return true;
    options.start(phase.ability, 0, phase.attackIndex, target);
    return true;
  }

  function selectAbilityTarget(
    kind: BossKind,
    encounter: bigint | null,
    attackIndex: number,
    bossX: number,
    bossY: number,
    aggroRange: number,
  ) {
    const supplied = options.bossTargets?.() ?? [{
      id: localIdentity() ?? "local-player",
      x: player.x,
      y: player.y,
    }];
    const candidates = new Map<string, BossAbilityTarget>();
    for (const target of supplied) {
      if (!target.id || !Number.isFinite(target.x) || !Number.isFinite(target.y)) continue;
      const dx = target.x - bossX;
      const dy = target.y - bossY;
      if (dx * dx + dy * dy > aggroRange * aggroRange) continue;
      candidates.set(target.id, target);
    }
    const ordered = [...candidates.values()].sort((left, right) => left.id.localeCompare(right.id));
    if (ordered.length === 0) return null;
    const selectedIndex = Math.min(
      ordered.length - 1,
      Math.floor(bossSeededUnit("boss-ability-target", kind, encounter ?? 0n, attackIndex) * ordered.length),
    );
    return ordered[selectedIndex];
  }

  function hasSharedBossClock() {
    return typeof options.serverNowMs === "function";
  }

  function sharedServerNowMs() {
    return options.serverNowMs?.() ?? Date.now();
  }

  // Boss area attacks hit without knocking the player back. Restoring the push
  // is setting the angle, BOSS_AREA_KNOCKBACK_DURATION and
  // bossAreaKnockbackDistance(attackRange, bossRadius) here again.
  function queueBossAreaKnockback(_sourceX: number, _sourceY: number, _attackRange: number, _bossRadius: number) {}

  function clearBossKnockback() {
    bossKnockbackTimeRemaining = 0;
    bossKnockbackDistanceRemaining = 0;
  }

  /** Ends the attack in play and sweeps its hazards off the ground. */
  function clearAttacks(kind: BossKind) {
    clearBossAttack(kind, bosses[kind]);
    hazards[kind].length = 0;
  }

  function resetBoss(kind: BossKind) {
    const state = bosses[kind];
    if (kind !== "dragon" && BOSS_OUTCOMES[kind].spriteClock) state.spriteAttackElapsed = undefined;
    if (kind === "dragon") clearBossKnockback();
    const shared = options.sharedBoss(kind);
    if (shared) {
      state.encounter = shared.encounter;
      state.hp = shared.hp;
      state.maxHp = shared.maxHp;
      state.dead = !shared.alive;
    }
    if (kind === "dragon" || !BOSS_OUTCOMES[kind].scorpion) state.hurt = 0;
    state.hpLossFlashFrom = state.hp;
    state.hpLossFlashTimer = 0;
    state.contactDamageClock = 0;
    state.attackClock = 3;
    state.nextAttack = BOSSES[kind].firstAttack;
    clearAttacks(kind);
    patternIndex[kind] = 0;
    resetAbilityTimeline(kind);
  }

  function showResult(kind: StandardKind, result: BossResult | null | undefined) {
    const encounter = encounters[kind];
    if (!result || encounter.shownResult === result.encounter || (portalCutsceneActive() && encounter.queuedResult?.encounter === result.encounter)) return;
    const localContribution = result.contributors.find((entry) => entry.identity === localIdentity());
    const cutscene = options.portalCutscenes[kind];
    if (localContribution && cutscene && onMap(kind) && !cutscene.seen()) {
      if (cutscene.start() === false) {
        encounter.pendingResult = result.encounter;
        return;
      }
      encounter.pendingResult = null;
      encounter.queuedResult = result;
      return;
    }
    encounter.pendingResult = null;
    encounter.shownResult = result.encounter;
  }

  function killBoss() {
    if (boss.dead) return;
    boss.dead = true;
    boss.cone = null;
    bossRain.length = 0;
    spawnBurst(boss.x, boss.y, DEATH_PARTICLE_COLOR, 64, 230);
  }

  function showDragonResult(result: BossResult | null | undefined) {
    const encounter = encounters.dragon;
    if (!result || encounter.shownResult === result.encounter) return;
    if (portalCutsceneActive() && encounter.queuedResult?.encounter === result.encounter) return;
    if (!running()) {
      encounter.shownResult = result.encounter;
      encounter.pendingResult = null;
      return;
    }
    const localContribution = result.contributors.find((entry) => entry.identity === localIdentity());
    const cutscene = options.portalCutscenes.dragon;
    if (localContribution && cutscene && onMap("dragon") && !cutscene.seen()) {
      if (cutscene.start() === false) return;
      encounter.pendingResult = null;
      encounter.queuedResult = result;
      return;
    }
    encounter.shownResult = result.encounter;
    encounter.pendingResult = null;
  }

  function syncState(kind: StandardKind) {
    const shared = options.sharedBoss(kind);
    if (!shared) return;
    const state = bosses[kind];
    const outcome = BOSS_OUTCOMES[kind];
    const encounter = encounters[kind];
    const initialized = encounter.observed !== null;
    const encounterChanged = initialized && encounter.observed !== shared.encounter;
    const previousHp = state.hp;
    if (!initialized || encounterChanged) {
      encounter.observed = shared.encounter;
      encounter.wasAlive = shared.alive;
      state.dead = !shared.alive;
      state.attackClock = 3;
      state.nextAttack = BOSSES[kind].firstAttack;
      clearAttacks(kind);
      patternIndex[kind] = 0;
      resetAbilityTimeline(kind);
      state.hpLossFlashFrom = shared.hp;
      state.hpLossFlashTimer = 0;
    } else if (encounter.wasAlive && !shared.alive) {
      encounter.wasAlive = false;
      state.dead = true;
      clearAttacks(kind);
      encounter.pendingResult = shared.encounter;
      spawnBurst(state.x, state.y, ...outcome.deathBurst);
    } else if (!encounter.wasAlive && shared.alive) {
      encounter.wasAlive = true;
      state.dead = false;
      state.attackClock = 3;
      state.nextAttack = BOSSES[kind].firstAttack;
      patternIndex[kind] = 0;
      resetAbilityTimeline(kind);
    } else if (shared.alive && shared.hp < previousHp) {
      state.hpLossFlashFrom = state.hpLossFlashTimer > 0
        ? Math.max(state.hpLossFlashFrom, previousHp)
        : previousHp;
      state.hpLossFlashTimer = BOSS_HP_LOSS_FLASH_DURATION;
    } else if (!outcome.scorpion && shared.hp > previousHp) {
      state.hpLossFlashFrom = shared.hp;
      state.hpLossFlashTimer = 0;
    }
    state.encounter = shared.encounter;
    state.maxHp = shared.maxHp;
    state.hp = shared.hp;
    const revealOnArrival = () => outcome.revealOnArrival === "beforeCutscene"
      ? !options.portalCutscenes[kind]?.seen()
      : outcome.revealOnArrival;
    if (!initialized && !shared.alive && onMap(kind) && revealOnArrival()) {
      const result = options.bossResult(kind);
      if (result?.encounter === shared.encounter && result.contributors.some((entry) => entry.identity === localIdentity())) {
        showResult(kind, result);
      }
    }
    if (encounter.pendingResult !== null) {
      const result = options.bossResult(kind);
      if (result?.encounter === encounter.pendingResult) showResult(kind, result);
    }
  }

  function syncDragonState() {
    const shared = options.sharedBoss("dragon");
    if (!shared) return;
    const encounter = encounters.dragon;
    const initialized = encounter.observed !== null;
    const encounterChanged = initialized && encounter.observed !== shared.encounter;
    const previousHp = boss.hp;
    if (!initialized) {
      encounter.observed = shared.encounter;
      encounter.wasAlive = shared.alive;
      boss.dead = !shared.alive;
      if (boss.dead) { boss.cone = null; bossRain.length = 0; }
      patternIndex.dragon = 0;
      resetAbilityTimeline("dragon");
      boss.hpLossFlashFrom = shared.hp;
      boss.hpLossFlashTimer = 0;
    } else if (encounterChanged) {
      encounter.observed = shared.encounter;
      encounter.wasAlive = shared.alive;
      encounter.pendingResult = null;
      boss.attackClock = 3;
      boss.nextAttack = "cone";
      boss.cone = null;
      bossRain.length = 0;
      patternIndex.dragon = 0;
      resetAbilityTimeline("dragon");
      boss.dead = !shared.alive;
      boss.hpLossFlashFrom = shared.hp;
      boss.hpLossFlashTimer = 0;
    } else if (encounter.wasAlive && !shared.alive) {
      encounter.pendingResult = shared.encounter;
      killBoss();
      encounter.wasAlive = false;
    } else if (!encounter.wasAlive && shared.alive) {
      encounter.wasAlive = true;
      boss.dead = false;
      boss.attackClock = 3;
      boss.nextAttack = "cone";
      boss.cone = null;
      bossRain.length = 0;
      patternIndex.dragon = 0;
      resetAbilityTimeline("dragon");
      boss.hpLossFlashFrom = shared.hp;
      boss.hpLossFlashTimer = 0;
    } else if (shared.alive && shared.hp < previousHp) {
      boss.hpLossFlashFrom = boss.hpLossFlashTimer > 0 ? Math.max(boss.hpLossFlashFrom, previousHp) : previousHp;
      boss.hpLossFlashTimer = BOSS_HP_LOSS_FLASH_DURATION;
    } else if (shared.hp > previousHp) {
      boss.hpLossFlashFrom = shared.hp;
      boss.hpLossFlashTimer = 0;
    }
    boss.encounter = shared.encounter;
    boss.maxHp = shared.maxHp;
    boss.hp = shared.hp;
    if (!shared.alive) boss.dead = true;
    if (encounter.pendingResult !== null && encounter.shownResult !== encounter.pendingResult) {
      const result = options.bossResult("dragon");
      if (result?.encounter === encounter.pendingResult) showDragonResult(result);
    }
  }

  /** A cone aimed at the target, its windup and sweep already advanced by `elapsedSeconds`. */
  function coneAttack(
    state: { x: number; y: number },
    windup: number,
    duration: number,
    elapsedSeconds: number,
    target: AbilityTarget,
  ): BossCone {
    const elapsed = Math.max(0, elapsedSeconds);
    return {
      angle: Math.atan2(target.y - state.y, target.x - state.x),
      windup: Math.max(0, windup - elapsed),
      timer: Math.max(0, duration - Math.max(0, elapsed - windup)),
      duration,
      hitPlayer: false,
    };
  }

  /**
   * Whether a point is on a sweep's front this frame: between the radii (give
   * or take `reach`) and, for a cone, within `halfAngle` of its aim.
   */
  function onSweep(x: number, y: number, centre: { x: number; y: number }, minRadius: number, maxRadius: number, reach: number, aim?: { angle: number; halfAngle: number }) {
    const dx = x - centre.x, dy = y - centre.y;
    const distance = Math.hypot(dx, dy) || 1;
    if (distance < minRadius - reach || distance > maxRadius + reach) return false;
    if (!aim) return true;
    const delta = Math.atan2(dy, dx) - aim.angle;
    return Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) <= aim.halfAngle;
  }

  function startSeededHazards(
    kind: BossKind,
    spec: SeededHazards,
    elapsedSeconds = 0,
    deterministicPatternIndex?: number,
    target: AbilityTarget = player,
  ) {
    const state = bosses[kind];
    const ground: Hazard[] = hazards[kind];
    if (spec.spriteLead !== undefined) state.spriteAttackElapsed = Math.max(0, elapsedSeconds) - spec.spriteLead + .5;
    const pattern = deterministicPatternIndex ?? patternIndex[kind];
    for (let index = 0; index < spec.count; index += 1) {
      const { angle, radius } = seededBossHazardPolar({
        kind,
        encounter: state.encounter,
        pattern: spec.pattern,
        patternIndex: pattern,
        hazardIndex: index,
        hazardCount: spec.count,
        angleJitter: spec.angleJitter,
        minimumRadius: spec.minimumRadius,
        maximumRadius: spec.maximumRadius,
        centerFirst: spec.centerFirst,
      });
      const maxTimer = spec.firstTimer + index * spec.timerStep;
      const timer = maxTimer - Math.max(0, elapsedSeconds);
      if (timer <= 0) continue;
      ground.push({
        x: clamp(target.x + Math.cos(angle) * radius, spec.margin, WORLD.w - spec.margin),
        y: clamp(target.y + Math.sin(angle) * radius, spec.margin, WORLD.h - spec.margin),
        r: spec.radius,
        timer,
        maxTimer,
      });
    }
    if (deterministicPatternIndex === undefined) patternIndex[kind] += 1;
    state.attackClock = spec.attackClock;
    (state as { nextAttack: string }).nextAttack = spec.next;
  }

  /** Counts hazards down; each that lands hurts a player standing in it. */
  function landHazards(ground: Hazard[], dt: number, damage: () => number, burst: Burst) {
    for (let index = ground.length - 1; index >= 0; index -= 1) {
      const hazard = ground[index];
      hazard.timer -= dt;
      if (hazard.timer > 0) continue;
      const inside = (x: number, y: number) => (x - hazard.x) ** 2 + (y - hazard.y) ** 2 <= hazard.r * hazard.r;
      if (inside(player.x, player.y)) damagePlayer(damage());
      hitEnemies(hazard, damage(), inside);
      spawnBurst(hazard.x, hazard.y, ...burst);
      ground.splice(index, 1);
    }
  }

  function startBossCone(elapsedSeconds = 0, target: AbilityTarget = player) {
    boss.cone = coneAttack(boss, DRAGON_CONE_WINDUP, DRAGON_CONE_DURATION, elapsedSeconds, target);
    boss.nextAttack = "rain";
  }

  function startBossRain(elapsedSeconds = 0, deterministicPatternIndex?: number, target: AbilityTarget = player) {
    startSeededHazards("dragon", DRAGON_RAIN, elapsedSeconds, deterministicPatternIndex, target);
  }

  function updateBoss(dt: number) {
    boss.hpLossFlashTimer = Math.max(0, boss.hpLossFlashTimer - dt);
    boss.contactDamageClock = Math.max(0, boss.contactDamageClock - dt);
    if (boss.dead) return;
    boss.hurt = Math.max(0, boss.hurt - dt);
    const sharedTimeline = syncAbilityTimeline({
      kind: "dragon",
      encounter: boss.encounter,
      targetForAttack: (attackIndex) => selectAbilityTarget("dragon", boss.encounter, attackIndex, boss.x, boss.y, BOSS_AGGRO_RANGE),
      clear: () => { boss.cone = null; bossRain.length = 0; },
      start: (ability, elapsedSeconds, attackIndex, target) => {
        if (ability === "cone") startBossCone(elapsedSeconds, target);
        else if (ability === "rain") startBossRain(elapsedSeconds, attackIndex, target);
      },
      setAttackClock: (seconds) => { boss.attackClock = seconds; },
    });
    landHazards(bossRain, dt, () => BOSS_DAMAGE_PROFILES.dragon.rain, ["#ff5d32", 22, 170]);
    if (boss.cone) {
      const cone = boss.cone;
      if (cone.windup > 0) { cone.windup -= dt; return; }
      const previousProgress = clamp(1 - cone.timer / cone.duration, 0, 1);
      cone.timer -= dt;
      const progress = clamp(1 - cone.timer / cone.duration, 0, 1);
      const minRadius = boss.r + (BOSS_CONE_RANGE - boss.r) * previousProgress;
      const maxRadius = boss.r + (BOSS_CONE_RANGE - boss.r) * progress;
      const inCone = (x: number, y: number) => onSweep(x, y, boss, minRadius, maxRadius, 34, { angle: cone.angle, halfAngle: BOSS_CONE_HALF_ANGLE });
      hitEnemies(cone, BOSS_DAMAGE_PROFILES.dragon.cone, inCone);
      if (!cone.hitPlayer) {
        if (inCone(player.x, player.y)) {
          cone.hitPlayer = true;
          damagePlayer(BOSS_DAMAGE_PROFILES.dragon.cone);
          queueBossAreaKnockback(boss.x, boss.y, BOSS_CONE_RANGE, boss.r);
          spawnBurst(player.x, player.y, "#ffb14a", 18, 165);
        }
      }
      if (cone.timer <= 0) {
        spawnBurst(boss.x + Math.cos(cone.angle) * BOSS_CONE_RANGE, boss.y + Math.sin(cone.angle) * BOSS_CONE_RANGE, "#ff9b3d", 28, 210);
        boss.cone = null;
        boss.attackClock = 2.8;
      }
      return;
    }
    if (sharedTimeline) return;
    if (boss.attackClock > 0) { boss.attackClock -= dt; return; }
    const dx = player.x - boss.x;
    const dy = player.y - boss.y;
    if (dx * dx + dy * dy > BOSS_AGGRO_RANGE * BOSS_AGGRO_RANGE) return;
    if (boss.nextAttack === "cone") startBossCone(); else startBossRain();
  }

  function startSpiderWeb(elapsedSeconds = 0) {
    options.playGameSound?.("impact");
    spiderBoss.web = {
      timer: Math.max(0, 1.15 - Math.max(0, elapsedSeconds)),
      duration: 1.15,
      hitPlayer: false,
    };
    spiderBoss.nextAttack = "venom";
  }

  function startSpiderVenom(elapsedSeconds = 0, deterministicPatternIndex?: number, target: AbilityTarget = player) {
    options.playGameSound?.("cast");
    startSeededHazards("spider", SPIDER_VENOM, elapsedSeconds, deterministicPatternIndex, target);
  }

  function updateSpiderBoss(dt: number) {
    spiderBoss.hpLossFlashTimer = Math.max(0, spiderBoss.hpLossFlashTimer - dt);
    spiderBoss.contactDamageClock = Math.max(0, spiderBoss.contactDamageClock - dt);
    if (spiderBoss.dead) return;
    const sharedTimeline = syncAbilityTimeline({
      kind: "spider",
      encounter: spiderBoss.encounter,
      targetForAttack: (attackIndex) => selectAbilityTarget("spider", spiderBoss.encounter, attackIndex, spiderBoss.x, spiderBoss.y, SPIDER_AGGRO_RANGE),
      clear: () => { spiderBoss.web = null; spiderVenom.length = 0; },
      start: (ability, elapsedSeconds, attackIndex, target) => {
        if (ability === "web") startSpiderWeb(elapsedSeconds);
        else if (ability === "venom") startSpiderVenom(elapsedSeconds, attackIndex, target);
      },
      setAttackClock: (seconds) => { spiderBoss.attackClock = seconds; },
    });
    const pending = spiderVenom.length;
    landHazards(spiderVenom, dt, () => BOSS_DAMAGE_PROFILES.spider.venom, ["#89e255", 22, 150]);
    if (spiderVenom.length < pending) options.playGameSound?.("rock");
    if (spiderBoss.web) {
      const web = spiderBoss.web;
      const previousProgress = clamp(1 - web.timer / web.duration, 0, 1);
      web.timer -= dt;
      const progress = clamp(1 - web.timer / web.duration, 0, 1);
      const minRadius = spiderBoss.r + (SPIDER_WEB_RANGE - spiderBoss.r) * previousProgress;
      const maxRadius = spiderBoss.r + (SPIDER_WEB_RANGE - spiderBoss.r) * progress;
      const onWeb = (x: number, y: number) => onSweep(x, y, spiderBoss, minRadius, maxRadius, 30);
      hitEnemies(web, BOSS_DAMAGE_PROFILES.spider.web, onWeb);
      if (!web.hitPlayer && onWeb(player.x, player.y)) {
        web.hitPlayer = true;
        damagePlayer(BOSS_DAMAGE_PROFILES.spider.web);
        queueBossAreaKnockback(spiderBoss.x, spiderBoss.y, SPIDER_WEB_RANGE, spiderBoss.r);
      }
      if (web.timer <= 0) { spiderBoss.web = null; spiderBoss.attackClock = 2.5; }
      return;
    }
    if (sharedTimeline) return;
    spiderBoss.attackClock -= dt;
    if (spiderBoss.attackClock > 0) return;
    const dx = player.x - spiderBoss.x;
    const dy = player.y - spiderBoss.y;
    if (dx * dx + dy * dy > SPIDER_AGGRO_RANGE * SPIDER_AGGRO_RANGE) return;
    if (spiderBoss.nextAttack === "web") startSpiderWeb();
    else startSpiderVenom();
  }

  function startFrostclawRoar(elapsedSeconds = 0) {
    const elapsed = Math.max(0, elapsedSeconds);
    frostclawBoss.roar = {
      windup: Math.max(0, FROSTCLAW_ROAR_WINDUP - elapsed),
      timer: Math.max(0, FROSTCLAW_ROAR_DURATION - Math.max(0, elapsed - FROSTCLAW_ROAR_WINDUP)),
      duration: FROSTCLAW_ROAR_DURATION,
      hitPlayer: false,
    };
    frostclawBoss.nextAttack = "icefall";
  }

  function startFrostclawIcefall(elapsedSeconds = 0, deterministicPatternIndex?: number, target: AbilityTarget = player) {
    startSeededHazards("frostclaw", FROSTCLAW_ICEFALL, elapsedSeconds, deterministicPatternIndex, target);
  }

  function startFrostclawRift(elapsedSeconds = 0, target: AbilityTarget = player) {
    frostclawBoss.rift = coneAttack(frostclawBoss, FROSTCLAW_RIFT_WINDUP, FROSTCLAW_RIFT_DURATION, elapsedSeconds, target);
    frostclawBoss.nextAttack = "roar";
  }

  function updateFrostclawBoss(dt: number) {
    frostclawBoss.hpLossFlashTimer = Math.max(0, frostclawBoss.hpLossFlashTimer - dt);
    frostclawBoss.contactDamageClock = Math.max(0, frostclawBoss.contactDamageClock - dt);
    if (frostclawBoss.dead) return;
    frostclawBoss.hurt = Math.max(0, frostclawBoss.hurt - dt);
    const sharedTimeline = syncAbilityTimeline({
      kind: "frostclaw",
      encounter: frostclawBoss.encounter,
      targetForAttack: (attackIndex) => selectAbilityTarget("frostclaw", frostclawBoss.encounter, attackIndex, frostclawBoss.x, frostclawBoss.y, FROSTCLAW_AGGRO_RANGE),
      clear: () => {
        frostclawBoss.roar = null;
        frostclawBoss.rift = null;
        frostclawIcefalls.length = 0;
      },
      start: (ability, elapsedSeconds, attackIndex, target) => {
        if (ability === "roar") startFrostclawRoar(elapsedSeconds);
        else if (ability === "icefall") startFrostclawIcefall(elapsedSeconds, attackIndex, target);
        else if (ability === "rift") startFrostclawRift(elapsedSeconds, target);
      },
      setAttackClock: (seconds) => { frostclawBoss.attackClock = seconds; },
    });

    landHazards(frostclawIcefalls, dt, () => BOSS_DAMAGE_PROFILES.frostclaw.icefall, ["#a9f5ff", 28, 190]);

    if (frostclawBoss.roar) {
      const roar = frostclawBoss.roar;
      if (roar.windup > 0) {
        roar.windup -= dt;
        return;
      }
      const previousProgress = clamp(1 - roar.timer / roar.duration, 0, 1);
      roar.timer -= dt;
      const progress = clamp(1 - roar.timer / roar.duration, 0, 1);
      const minRadius = frostclawBoss.r + (FROSTCLAW_ROAR_RANGE - frostclawBoss.r) * previousProgress;
      const maxRadius = frostclawBoss.r + (FROSTCLAW_ROAR_RANGE - frostclawBoss.r) * progress;
      const inRoar = (x: number, y: number) => onSweep(x, y, frostclawBoss, minRadius, maxRadius, 38);
      hitEnemies(roar, BOSS_DAMAGE_PROFILES.frostclaw.roar, inRoar);
      if (!roar.hitPlayer) {
        if (inRoar(player.x, player.y)) {
          roar.hitPlayer = true;
          damagePlayer(BOSS_DAMAGE_PROFILES.frostclaw.roar);
          queueBossAreaKnockback(frostclawBoss.x, frostclawBoss.y, FROSTCLAW_ROAR_RANGE, frostclawBoss.r);
          spawnBurst(player.x, player.y, "#d8fbff", 24, 210);
        }
      }
      if (roar.timer <= 0) {
        frostclawBoss.roar = null;
        frostclawBoss.attackClock = 2.6;
      }
      return;
    }

    if (frostclawBoss.rift) {
      const rift = frostclawBoss.rift;
      if (rift.windup > 0) {
        rift.windup -= dt;
        return;
      }
      const previousProgress = clamp(1 - rift.timer / rift.duration, 0, 1);
      rift.timer -= dt;
      const progress = clamp(1 - rift.timer / rift.duration, 0, 1);
      const minRadius = frostclawBoss.r + (FROSTCLAW_RIFT_RANGE - frostclawBoss.r) * previousProgress;
      const maxRadius = frostclawBoss.r + (FROSTCLAW_RIFT_RANGE - frostclawBoss.r) * progress;
      // Three prongs, each a little wider for whoever is nearer the boss.
      const inRift = (x: number, y: number) => {
        const dx = x - frostclawBoss.x;
        const dy = y - frostclawBoss.y;
        const distance = Math.hypot(dx, dy) || 1;
        const angle = Math.atan2(dy, dx);
        return distance >= minRadius - 32 && distance <= maxRadius + 32 && [-.28, 0, .28].some((offset) => {
          const angleDelta = Math.atan2(Math.sin(angle - rift.angle - offset), Math.cos(angle - rift.angle - offset));
          return Math.abs(angleDelta) <= FROSTCLAW_RIFT_HALF_ANGLE + 24 / distance;
        });
      };
      hitEnemies(rift, BOSS_DAMAGE_PROFILES.frostclaw.rift, inRift);
      if (!rift.hitPlayer) {
        if (inRift(player.x, player.y)) {
          rift.hitPlayer = true;
          damagePlayer(BOSS_DAMAGE_PROFILES.frostclaw.rift);
          spawnBurst(player.x, player.y, "#71dfff", 26, 220);
        }
      }
      if (rift.timer <= 0) {
        frostclawBoss.rift = null;
        frostclawBoss.attackClock = 2.9;
      }
      return;
    }

    if (sharedTimeline) return;
    frostclawBoss.attackClock -= dt;
    if (frostclawBoss.attackClock > 0) return;
    const dx = player.x - frostclawBoss.x;
    const dy = player.y - frostclawBoss.y;
    if (dx * dx + dy * dy > FROSTCLAW_AGGRO_RANGE * FROSTCLAW_AGGRO_RANGE) return;
    if (frostclawBoss.nextAttack === "roar") startFrostclawRoar();
    else if (frostclawBoss.nextAttack === "icefall") startFrostclawIcefall();
    else startFrostclawRift();
  }

  function startIronhornCrystalBurst(elapsedSeconds = 0, deterministicPatternIndex?: number, target: AbilityTarget = player) {
    ironhornBoss.spriteAttackElapsed = Math.max(0, elapsedSeconds) - 1.05 + .5;
    const pattern = deterministicPatternIndex ?? patternIndex.ironhorn;
    // Two staggered rows of scrap leave alternating escape lanes.
    const angle = Math.atan2(target.y - ironhornBoss.y, target.x - ironhornBoss.x) + (pattern % 2 ? Math.PI / 2 : 0);
    for (let index = 0; index < 6; index += 1) {
      const along = (index % 3 - 1) * 200;
      const across = (index < 3 ? -1 : 1) * 135;
      const maxTimer = 1.05 + Math.floor(index / 3) * .55;
      const timer = maxTimer - Math.max(0, elapsedSeconds);
      if (timer <= 0) continue;
      ironhornCrystalBursts.push({
        x: clamp(target.x + Math.cos(angle) * along - Math.sin(angle) * across, 82, WORLD.w - 82),
        y: clamp(target.y + Math.sin(angle) * along + Math.cos(angle) * across, 82, WORLD.h - 82),
        r: 90,
        timer,
        maxTimer,
      });
    }
    if (deterministicPatternIndex === undefined) patternIndex.ironhorn += 1;
    ironhornBoss.attackClock = 3.1;
    ironhornBoss.nextAttack = "shatter";
  }

  const CONE_BOSSES: Record<ConeKind, ConeBoss> = {
    magmalisk: {
      aggroRange: MAGMALISK_AGGRO_RANGE,
      cone: { ability: "bite", windup: MAGMALISK_BITE_WINDUP, duration: MAGMALISK_BITE_DURATION, range: MAGMALISK_BITE_RANGE, halfAngle: MAGMALISK_BITE_HALF_ANGLE, reach: 38, hitBurst: ["#ffb13b", 28, 230], recover: 2.4 },
      hazards: { ability: "eruption", landBurst: ["#ff7a24", 32, 220], pattern: {
        pattern: "eruption", count: 11, angleJitter: .3, minimumRadius: 48, maximumRadius: 230, centerFirst: true,
        firstTimer: .8, timerStep: .11, margin: 72, radius: 72, attackClock: 3.1, next: "bite",
      } },
    },
    gloomroot: {
      aggroRange: GLOOMROOT_AGGRO_RANGE,
      cone: { ability: "sweep", windup: GLOOMROOT_SWEEP_WINDUP, duration: GLOOMROOT_SWEEP_DURATION, range: GLOOMROOT_SWEEP_RANGE, halfAngle: GLOOMROOT_SWEEP_HALF_ANGLE, reach: 40, hitBurst: ["#8af4f3", 30, 235], recover: 2.5 },
      hazards: { ability: "bloom", landBurst: ["#58e2ee", 34, 225], pattern: {
        pattern: "bloom", count: 12, angleJitter: .28, minimumRadius: 55, maximumRadius: 255, centerFirst: true,
        firstTimer: .9, timerStep: .1, margin: 74, radius: 74, attackClock: 3.2, next: "sweep",
      } },
    },
    tidewyrm: {
      aggroRange: TIDEWYRM_AGGRO_RANGE,
      cone: { ability: "surge", windup: TIDEWYRM_SURGE_WINDUP, duration: TIDEWYRM_SURGE_DURATION, range: TIDEWYRM_SURGE_RANGE, halfAngle: TIDEWYRM_SURGE_HALF_ANGLE, reach: 42, hitBurst: ["#b7f7ff", 32, 250], recover: 2.45 },
      hazards: { ability: "whirlpool", landBurst: ["#5eeaff", 38, 245], pattern: {
        pattern: "whirlpool", count: 11, angleJitter: .25, minimumRadius: 70, maximumRadius: 290, centerFirst: true,
        firstTimer: .85, timerStep: .11, margin: 82, radius: 82, attackClock: 3.15, next: "surge", spriteLead: .85,
      } },
      spriteClock: true,
    },
    koiShogun: {
      aggroRange: KOI_SHOGUN_AGGRO_RANGE,
      cone: { ability: "slash", windup: KOI_SHOGUN_SLASH_WINDUP, duration: KOI_SHOGUN_SLASH_DURATION, range: KOI_SHOGUN_SLASH_RANGE, halfAngle: KOI_SHOGUN_SLASH_HALF_ANGLE, reach: 42, hitBurst: ["#d7fbff", 34, 255], recover: 2.4 },
      hazards: { ability: "whirlpool", landBurst: ["#71e9ff", 40, 250], pattern: {
        pattern: "whirlpool", count: 11, angleJitter: .25, minimumRadius: 70, maximumRadius: 300, centerFirst: true,
        firstTimer: .82, timerStep: .105, margin: 82, radius: 84, attackClock: 3.1, next: "slash",
      } },
    },
    tempestKirin: {
      aggroRange: TEMPEST_KIRIN_AGGRO_RANGE,
      cone: { ability: "charge", windup: TEMPEST_KIRIN_CHARGE_WINDUP, duration: TEMPEST_KIRIN_CHARGE_DURATION, range: TEMPEST_KIRIN_CHARGE_RANGE, halfAngle: TEMPEST_KIRIN_CHARGE_HALF_ANGLE, reach: 42, hitBurst: ["#f3fdff", 38, 280], recover: 2.35 },
      hazards: { ability: "thunder", landBurst: ["#d6f7ff", 44, 270], pattern: {
        pattern: "thunder", count: 12, angleJitter: .22, minimumRadius: 64, maximumRadius: 320, centerFirst: true,
        firstTimer: .72, timerStep: .1, margin: 82, radius: 82, attackClock: 3.1, next: "charge",
      } },
    },
    miremaw: {
      aggroRange: MIREMAW_AGGRO_RANGE,
      cone: { ability: "tongue", windup: MIREMAW_TONGUE_WINDUP, duration: MIREMAW_TONGUE_DURATION, range: MIREMAW_TONGUE_RANGE, halfAngle: MIREMAW_TONGUE_HALF_ANGLE, reach: 42, hitBurst: ["#e1fff2", 38, 280], recover: 2.35 },
      hazards: { ability: "bogBurst", landBurst: ["#a9ffe0", 44, 270], pattern: {
        pattern: "bogBurst", count: 10, angleJitter: .28, minimumRadius: 72, maximumRadius: 340, centerFirst: true,
        firstTimer: .76, timerStep: .11, margin: 82, radius: 96, attackClock: 3.1, next: "tongue",
      } },
    },
    prismshell: {
      aggroRange: PRISMSHELL_AGGRO_RANGE,
      cone: { ability: "shatter", windup: PRISMSHELL_SHATTER_WINDUP, duration: PRISMSHELL_SHATTER_DURATION, range: PRISMSHELL_SHATTER_RANGE, halfAngle: PRISMSHELL_SHATTER_HALF_ANGLE, reach: 42, hitBurst: ["#d5fcff", 38, 280], recover: 2.35 },
      hazards: { ability: "crystalBurst", landBurst: ["#c3a6ff", 44, 270], pattern: {
        pattern: "crystalBurst", count: 8, angleJitter: .12, minimumRadius: 105, maximumRadius: 330, centerFirst: true,
        firstTimer: .95, timerStep: .15, margin: 82, radius: 86, attackClock: 3.1, next: "shatter",
      } },
    },
    ironhorn: {
      aggroRange: IRONHORN_AGGRO_RANGE,
      cone: { ability: "shatter", windup: IRONHORN_SHATTER_WINDUP, duration: IRONHORN_SHATTER_DURATION, range: IRONHORN_SHATTER_RANGE, halfAngle: IRONHORN_SHATTER_HALF_ANGLE, reach: 42, hitBurst: ["#d5fcff", 38, 280], recover: 2.35 },
      hazards: { ability: "crystalBurst", landBurst: ["#c3a6ff", 44, 270], pattern: startIronhornCrystalBurst },
      spriteClock: true,
    },
    dreadreaper: {
      aggroRange: DREADREAPER_AGGRO_RANGE,
      cone: { ability: "shatter", windup: DREADREAPER_SHATTER_WINDUP, duration: DREADREAPER_SHATTER_DURATION, range: DREADREAPER_SHATTER_RANGE, halfAngle: DREADREAPER_SHATTER_HALF_ANGLE, reach: 42, hitBurst: ["#d5fcff", 38, 280], recover: 2.35 },
      hazards: { ability: "crystalBurst", landBurst: ["#c3a6ff", 44, 270], pattern: {
        pattern: "crystalBurst", count: 10, angleJitter: 0, minimumRadius: 240, maximumRadius: 240, centerFirst: false,
        firstTimer: 1.15, timerStep: .07, margin: 82, radius: 68, attackClock: 3.1, next: "shatter", spriteLead: 1.15,
      } },
      spriteClock: true,
    },
  };

  /** The cone a cone boss is playing, held in the attack slot the registry names. */
  const coneSlot = (kind: ConeKind) => BOSSES[kind].attackSlots[0] as string;
  const coneOf = (kind: ConeKind) => (bosses[kind] as unknown as Record<string, BossCone | null>)[coneSlot(kind)];
  const setCone = (kind: ConeKind, cone: BossCone | null) => {
    (bosses[kind] as unknown as Record<string, BossCone | null>)[coneSlot(kind)] = cone;
  };

  function startCone(kind: ConeKind, elapsedSeconds = 0, target: AbilityTarget = player) {
    const rules = CONE_BOSSES[kind];
    const state = bosses[kind];
    if (rules.spriteClock) state.spriteAttackElapsed = Math.max(0, elapsedSeconds) - rules.cone.windup + .5;
    setCone(kind, coneAttack(state, rules.cone.windup, rules.cone.duration, elapsedSeconds, target));
    (state as { nextAttack: string }).nextAttack = rules.hazards.ability;
  }

  function startConeHazards(kind: ConeKind, elapsedSeconds = 0, deterministicPatternIndex?: number, target: AbilityTarget = player) {
    const pattern = CONE_BOSSES[kind].hazards.pattern;
    if (typeof pattern === "function") pattern(elapsedSeconds, deterministicPatternIndex, target);
    else startSeededHazards(kind, pattern, elapsedSeconds, deterministicPatternIndex, target);
  }

  function updateConeBoss(kind: ConeKind, dt: number) {
    const rules = CONE_BOSSES[kind];
    const state = bosses[kind];
    const ground = hazards[kind];
    if (rules.spriteClock && state.spriteAttackElapsed !== undefined) state.spriteAttackElapsed += dt;
    state.hpLossFlashTimer = Math.max(0, state.hpLossFlashTimer - dt);
    state.contactDamageClock = Math.max(0, state.contactDamageClock - dt);
    if (state.dead) return;
    state.hurt = Math.max(0, state.hurt - dt);
    const sharedTimeline = syncAbilityTimeline({
      kind,
      encounter: state.encounter,
      targetForAttack: (attackIndex) => selectAbilityTarget(kind, state.encounter, attackIndex, state.x, state.y, rules.aggroRange),
      clear: () => { setCone(kind, null); ground.length = 0; },
      start: (ability, elapsedSeconds, attackIndex, target) => {
        if (ability === rules.cone.ability) startCone(kind, elapsedSeconds, target);
        else if (ability === rules.hazards.ability) startConeHazards(kind, elapsedSeconds, attackIndex, target);
      },
      setAttackClock: (seconds) => { state.attackClock = seconds; },
    });

    landHazards(ground, dt, () => damageFor(kind, rules.hazards.ability), rules.hazards.landBurst);
    if (ground.length > 0) return;

    const cone = coneOf(kind);
    if (cone) {
      if (cone.windup > 0) {
        cone.windup -= dt;
        return;
      }
      const range = rules.cone.range;
      const previousProgress = clamp(1 - cone.timer / cone.duration, 0, 1);
      cone.timer -= dt;
      const progress = clamp(1 - cone.timer / cone.duration, 0, 1);
      const minRadius = state.r + (range - state.r) * previousProgress;
      const maxRadius = state.r + (range - state.r) * progress;
      const inCone = (x: number, y: number) => onSweep(x, y, state, minRadius, maxRadius, rules.cone.reach, { angle: cone.angle, halfAngle: rules.cone.halfAngle });
      hitEnemies(cone, damageFor(kind, rules.cone.ability), inCone);
      if (!cone.hitPlayer) {
        if (inCone(player.x, player.y)) {
          cone.hitPlayer = true;
          damagePlayer(damageFor(kind, rules.cone.ability));
          queueBossAreaKnockback(state.x, state.y, range, state.r);
          spawnBurst(player.x, player.y, ...rules.cone.hitBurst);
        }
      }
      if (cone.timer <= 0) {
        setCone(kind, null);
        state.attackClock = rules.cone.recover;
      }
      return;
    }

    if (sharedTimeline) return;
    state.attackClock -= dt;
    if (state.attackClock > 0) return;
    const dx = player.x - state.x;
    const dy = player.y - state.y;
    if (dx * dx + dy * dy > rules.aggroRange * rules.aggroRange) return;
    if (state.nextAttack === rules.cone.ability) startCone(kind);
    else startConeHazards(kind);
  }

  function startVoltwardenShatter(elapsedSeconds = 0, target: AbilityTarget = player) {
    voltwardenBoss.shatter = coneAttack(voltwardenBoss, NEON_LASER.windup, NEON_LASER.duration, elapsedSeconds, target);
    voltwardenBoss.nextAttack = "empPulse";
  }
  function startGravebloomShatter(elapsedSeconds = 0, target: AbilityTarget = player) {
    gravebloomBoss.shatter = coneAttack(gravebloomBoss, VERDANT_ROOTS.windup, VERDANT_ROOTS.duration, elapsedSeconds, target);
    gravebloomBoss.nextAttack = "sporeBurst";
  }
  function startVoltwardenCrystalBurst(elapsedSeconds = 0) {
    const duration = NEON_EMP.windup + NEON_EMP.duration;
    for (let index = 0; index < 3; index++) {
      const elapsed = elapsedSeconds - index * NEON_EMP.stagger;
      if (elapsed >= duration) continue;
      voltwardenCrystalBursts.push({ x: voltwardenBoss.x, y: voltwardenBoss.y, r: NEON_EMP.range,
        timer: duration - elapsed, maxTimer: duration, hitPlayer: false });
    }
    voltwardenBoss.attackClock = 3.8;
    voltwardenBoss.nextAttack = "laserGrid";
  }
  function startGravebloomCrystalBurst(elapsedSeconds = 0, patternIndex = 0, target: AbilityTarget = player) {
    const duration = VERDANT_SPORES.windup + VERDANT_SPORES.duration;
    for (const site of verdantSporeSites(target.x, target.y, patternIndex)) {
      const elapsed = elapsedSeconds - site.delay;
      if (elapsed >= duration) continue;
      gravebloomCrystalBursts.push({ x: clamp(site.x, 100, WORLD.w - 100), y: clamp(site.y, 100, WORLD.h - 100), r: VERDANT_SPORES.range,
        timer: duration - elapsed, maxTimer: duration, hitPlayer: false });
    }
    gravebloomBoss.attackClock = 3.8;
    gravebloomBoss.nextAttack = "rootGrasp";
  }
  function startIonStyleSweep(kind: SweepKind, elapsedSeconds = 0, target: AbilityTarget = player) {
    const state = bosses[kind];
    state.shatter = coneAttack(state, ION_SWEEP.windup, ION_SWEEP.duration, elapsedSeconds, target);
    state.nextAttack = "ionVolley";
  }
  function startIonStyleBurst(kind: SweepKind, elapsedSeconds = 0, deterministicPatternIndex: number | undefined = undefined, target: AbilityTarget = player) {
    const state = bosses[kind];
    const list = hazards[kind];
    const pattern = deterministicPatternIndex ?? patternIndex[kind]++;
    const duration = ION_BURSTS.windup + ION_BURSTS.duration;
    for (const site of ionBurstSites(target.x, target.y, pattern, state)) {
      const elapsed = elapsedSeconds - site.delay;
      if (elapsed >= duration) continue;
      list.push({ x: clamp(site.x, 100, WORLD.w - 100), y: clamp(site.y, 100, WORLD.h - 100), r: ION_BURSTS.range,
        timer: duration - elapsed, maxTimer: duration, hitPlayer: false });
    }
    state.attackClock = 3.8;
    state.nextAttack = "shieldSweep";
  }
  const makeIonPulseBoss = (
    kind: SweepKind,
    aggroRange: number,
    hitColor: string,
  ): PulseBoss => ({
    aggroRange,
    laser: { ability: "shieldSweep", start: (e, t) => startIonStyleSweep(kind, e, t), hits: ionSweepHits, front: ION_SWEEP },
    pulses: {
      ability: "ionVolley",
      start: (e, idx, t) => startIonStyleBurst(kind, e, idx === undefined ? undefined : Math.floor(idx / 2), t),
      hits: ionBurstHits,
      hitColor,
    },
  });

  const PULSE_BOSSES: Record<PulseKind, PulseBoss> = {
    voltwarden: {
      aggroRange: VOLTWARDEN_AGGRO_RANGE,
      laser: { ability: "laserGrid", start: startVoltwardenShatter, hits: neonLaserHits },
      pulses: { ability: "empPulse", start: (elapsedSeconds) => startVoltwardenCrystalBurst(elapsedSeconds), hits: neonEmpHits, hitColor: "#ff48dc" },
    },
    gravebloom: {
      aggroRange: GRAVEBLOOM_AGGRO_RANGE,
      laser: { ability: "rootGrasp", start: startGravebloomShatter, hits: verdantRootHits },
      pulses: { ability: "sporeBurst", start: startGravebloomCrystalBurst, hits: verdantSporeHits, hitColor: "#8bf2c3" },
    },
    aegisPrime: makeIonPulseBoss("aegisPrime", AEGIS_PRIME_AGGRO_RANGE, "#8bf2c3"),
    cinderjaw: makeIonPulseBoss("cinderjaw", CINDERJAW_AGGRO_RANGE, "#ff964f"),
    bloodthorn: makeIonPulseBoss("bloodthorn", BLOODTHORN_AGGRO_RANGE, "#f05478"),
    abyssalMaw: makeIonPulseBoss("abyssalMaw", ABYSSAL_MAW_AGGRO_RANGE, "#4be8d8"),
    tempestRex: makeIonPulseBoss("tempestRex", TEMPEST_REX_AGGRO_RANGE, "#7eb8ff"),
    astralCrown: makeIonPulseBoss("astralCrown", ASTRAL_CROWN_AGGRO_RANGE, "#e8c46a"),
    sunscarab: makeIonPulseBoss("sunscarab", SUNSCARAB_AGGRO_RANGE, "#ffc65b"),
    plaguewing: makeIonPulseBoss("plaguewing", PLAGUEWING_AGGRO_RANGE, "#c2ea56"),
    boneking: makeIonPulseBoss("boneking", BONEKING_AGGRO_RANGE, "#6bf3c5"),
    jadefang: makeIonPulseBoss("jadefang", JADEFANG_AGGRO_RANGE, "#55e6a2"),
    voidweaver: makeIonPulseBoss("voidweaver", VOIDWEAVER_AGGRO_RANGE, "#c497ff"),
  };

  function updatePulseBoss(kind: PulseKind, dt: number) {
    const rules = PULSE_BOSSES[kind];
    const state = bosses[kind];
    const pulses: (Hazard & { hitPlayer?: boolean })[] = hazards[kind];
    state.hpLossFlashTimer = Math.max(0, state.hpLossFlashTimer - dt);
    state.contactDamageClock = Math.max(0, state.contactDamageClock - dt);
    if (state.dead) return;
    state.hurt = Math.max(0, state.hurt - dt);
    const sharedTimeline = syncAbilityTimeline({
      kind, encounter: state.encounter,
      targetForAttack: (attackIndex) => selectAbilityTarget(kind, state.encounter, attackIndex, state.x, state.y, rules.aggroRange),
      clear: () => { state.shatter = null; pulses.length = 0; },
      start: (ability, elapsedSeconds, attackIndex, target) => {
        if (ability === rules.laser.ability) rules.laser.start(elapsedSeconds, target);
        else if (ability === rules.pulses.ability) rules.pulses.start(elapsedSeconds, attackIndex, target);
      },
      setAttackClock: seconds => { state.attackClock = seconds; },
    });
    for (let index = pulses.length - 1; index >= 0; index--) {
      const pulse = pulses[index], previous = pulse.maxTimer - pulse.timer;
      pulse.timer -= dt;
      const now = pulse.maxTimer - pulse.timer;
      hitEnemies(pulse, BOSS_DAMAGE_PROFILES[kind].crystalBurst, (x, y, r) => rules.pulses.hits(Math.hypot(x - pulse.x, y - pulse.y), previous, now, r));
      if (!pulse.hitPlayer && rules.pulses.hits(Math.hypot(player.x - pulse.x, player.y - pulse.y), previous, now, player.r)) {
        pulse.hitPlayer = true; damagePlayer(BOSS_DAMAGE_PROFILES[kind].crystalBurst);
        spawnBurst(player.x, player.y, rules.pulses.hitColor, 24, 210);
      }
      if (pulse.timer <= 0) pulses.splice(index, 1);
    }
    const laser = state.shatter;
    if (laser) {
      const activeDt = Math.max(0, dt - Math.max(0, laser.windup));
      laser.windup = Math.max(0, laser.windup - dt);
      if (activeDt > 0) {
        const previousProgress = clamp(1 - laser.timer / laser.duration, 0, 1);
        laser.timer -= activeDt;
        const front = rules.laser.front;
        const progress = clamp(1 - laser.timer / laser.duration, 0, 1);
        const span = front ? front.range - front.innerRange : 0;
        const inLaser = (x: number, y: number, r: number) => (!front || onSweep(x, y, state,
          front.innerRange + span * previousProgress, front.innerRange + span * progress, 42)) && rules.laser.hits(x - state.x, y - state.y, laser.angle, r);
        hitEnemies(laser, BOSS_DAMAGE_PROFILES[kind].shatter, inLaser);
        if (!laser.hitPlayer && inLaser(player.x, player.y, player.r)) {
          laser.hitPlayer = true; damagePlayer(BOSS_DAMAGE_PROFILES[kind].shatter);
          spawnBurst(player.x, player.y, "#56f7ff", 24, 240);
        }
        if (laser.timer <= 0) { state.shatter = null; state.attackClock = 2.8; }
      }
    }
    if (sharedTimeline || state.shatter || pulses.length) return;
    state.attackClock -= dt;
    if (state.attackClock > 0 || Math.hypot(player.x - state.x, player.y - state.y) > rules.aggroRange) return;
    if (state.nextAttack === rules.laser.ability) rules.laser.start(0, player); else rules.pulses.start(0, undefined, player);
  }

  /** Each boss's current round of body contact on enemies: every enemy touching it takes one hit per cooldown. */
  const enemyContactRounds = new WeakMap<object, { token: object; at: number }>();
  function resolveEnemyContact(target: BossStates[BossKind], damage: number, cooldown: number) {
    options.collideEnemies?.(target);
    const at = monotonicNowMs();
    let round = enemyContactRounds.get(target);
    if (!round || at - round.at >= cooldown * 1_000) enemyContactRounds.set(target, round = { token: {}, at });
    const centreY = target.y + (target.hitboxOffsetY ?? 0), vertical = bossVerticalRadius(target.r, target.ry);
    // Pushed to the edge just now, a touching enemy sits right on it.
    hitEnemies(round.token, damage, (x, y, r) => Math.hypot((x - target.x) / (target.r + r), (y - centreY) / (vertical + r)) <= 1.01);
  }

  function resolveCollision(target: BossStates[BossKind], damage: number, cooldown: number) {
    if (target.dead) return;
    // Map enemies collide with the boss's body and take its contact damage, as the player does.
    resolveEnemyContact(target, damage, cooldown);
    const dx = player.x - target.x;
    const centreY = target.y + (target.hitboxOffsetY ?? 0);
    const dy = player.y - centreY;
    const horizontal = target.r + player.r;
    const vertical = bossVerticalRadius(target.r, target.ry) + player.r;
    // Expand the tuned ellipse by the player's radius for body contact.
    // The old circle pushed players away from empty air above short bosses.
    const scaledDistance = Math.hypot(dx / horizontal, dy / vertical);
    // Touching anywhere around the body is contact: the push below leaves the player right on the edge, and
    // rounding put that a hair inside at some angles and outside at others, so Reflect worked at a few spots only.
    if (scaledDistance > BOSS_CONTACT_SLACK) return;
    if (target.contactDamageClock <= 0) { damagePlayer(damage); target.contactDamageClock = cooldown; }
    if (scaledDistance >= 1) return;
    player.x = target.x + (scaledDistance > .001 ? dx / scaledDistance : horizontal);
    player.y = centreY + (scaledDistance > .001 ? dy / scaledDistance : 0);
  }

  function applyBossKnockback(dt: number) {
    if (dt <= 0 || bossKnockbackTimeRemaining <= 0 || bossKnockbackDistanceRemaining <= 0) return;
    const elapsed = Math.min(dt, bossKnockbackTimeRemaining);
    const distance = bossKnockbackDistanceRemaining * elapsed / bossKnockbackTimeRemaining;
    player.x = clamp(player.x + Math.cos(bossKnockbackAngle) * distance, player.r, WORLD.w - player.r);
    player.y = clamp(player.y + Math.sin(bossKnockbackAngle) * distance, player.r, WORLD.h - player.r);
    bossKnockbackTimeRemaining = Math.max(0, bossKnockbackTimeRemaining - elapsed);
    bossKnockbackDistanceRemaining = Math.max(0, bossKnockbackDistanceRemaining - distance);
  }

  /**
   * Seconds until a travelling front (onSweep) reaches a point `distance` from
   * its centre: it runs from `inner` out to `range` once the windup is over,
   * hitting `reach` either side of it. Infinity once it has passed the point,
   * when it never gets that far, or when it has already hit the player.
   */
  function frontEta(sweep: { windup?: number; timer: number; duration: number; hitPlayer: boolean }, distance: number, inner: number, range: number, reach: number) {
    if (sweep.hitPlayer || distance > range + reach) return Infinity;
    const span = Math.max(1e-6, range - inner), progress = clamp(1 - sweep.timer / sweep.duration, 0, 1);
    if (inner + span * progress - reach > distance) return Infinity;
    return Math.max(0, sweep.windup ?? 0) + Math.max(0, (distance - reach - inner) / span - progress) * sweep.duration;
  }

  function danger(kind: BossKind, x: number, y: number, pad = 0) {
    const state = bosses[kind];
    if (state.dead) return Infinity;
    const dx = x - state.x, dy = y - state.y, distance = Math.hypot(dx, dy) || 1, bearing = Math.atan2(dy, dx);
    const aimed = (angle: number, halfAngle: number) => Math.abs(Math.atan2(Math.sin(bearing - angle), Math.cos(bearing - angle))) <= halfAngle + pad / distance;
    const ground: (Hazard & { hitPlayer?: boolean })[] = hazards[kind];
    let soonest = Infinity;
    if (kind in PULSE_BOSSES) {
      const rules = PULSE_BOSSES[kind as PulseKind], radius = player.r + pad;
      // A pulse is a function of its own clock: step that clock forward to the first frame it would hit.
      for (const pulse of ground) {
        if (pulse.hitPlayer) continue;
        const from = pulse.maxTimer - pulse.timer, gap = Math.hypot(x - pulse.x, y - pulse.y);
        for (let at = from; at < pulse.maxTimer; at += PULSE_LOOK_STEP) {
          if (rules.pulses.hits(gap, at, at + PULSE_LOOK_STEP, radius)) { soonest = Math.min(soonest, at - from); break; }
        }
      }
      const laser = bosses[kind as PulseKind].shatter, front = rules.laser.front;
      if (laser && !laser.hitPlayer && rules.laser.hits(dx, dy, laser.angle, radius)) {
        // Without a front it hits its whole shape from the first frame after the windup until it ends.
        soonest = Math.min(soonest, front ? frontEta(laser, distance, front.innerRange, front.range, 42 + pad) : Math.max(0, laser.windup));
      }
      return soonest;
    }
    for (const hazard of ground) if (Math.hypot(x - hazard.x, y - hazard.y) <= hazard.r + pad) soonest = Math.min(soonest, Math.max(0, hazard.timer));
    const sweep = (attack: BossCone | SpiderWeb | null, range: number, reach: number, halfAngle?: number, hold = 0) => {
      if (attack && (halfAngle === undefined || aimed((attack as BossCone).angle, halfAngle))) soonest = Math.min(soonest, hold + frontEta(attack, distance, state.r, range, reach + pad));
    };
    if (kind === "dragon") sweep(boss.cone, BOSS_CONE_RANGE, 34, BOSS_CONE_HALF_ANGLE);
    else if (kind === "spider") sweep(spiderBoss.web, SPIDER_WEB_RANGE, 30);
    else if (kind === "frostclaw") {
      sweep(frostclawBoss.roar, FROSTCLAW_ROAR_RANGE, 38);
      const rift = frostclawBoss.rift;
      if (rift && [-.28, 0, .28].some((offset) => aimed(rift.angle + offset, FROSTCLAW_RIFT_HALF_ANGLE + 24 / distance))) sweep(rift, FROSTCLAW_RIFT_RANGE, 32);
    } else {
      // A cone boss's cone waits for the last of its ground hazards to land.
      const rules = CONE_BOSSES[kind as ConeKind];
      sweep(coneOf(kind as ConeKind), rules.cone.range, rules.cone.reach, rules.cone.halfAngle, Math.max(0, ...ground.map((hazard) => hazard.timer)));
    }
    return soonest;
  }

  const UPDATES: Record<BossKind, (dt: number) => void> = {
    dragon: updateBoss,
    spider: updateSpiderBoss,
    frostclaw: updateFrostclawBoss,
    magmalisk: (dt) => updateConeBoss("magmalisk", dt),
    gloomroot: (dt) => updateConeBoss("gloomroot", dt),
    tidewyrm: (dt) => updateConeBoss("tidewyrm", dt),
    koiShogun: (dt) => updateConeBoss("koiShogun", dt),
    tempestKirin: (dt) => updateConeBoss("tempestKirin", dt),
    miremaw: (dt) => updateConeBoss("miremaw", dt),
    prismshell: (dt) => updateConeBoss("prismshell", dt),
    ironhorn: (dt) => updateConeBoss("ironhorn", dt),
    dreadreaper: (dt) => updateConeBoss("dreadreaper", dt),
    voltwarden: (dt) => updatePulseBoss("voltwarden", dt),
    gravebloom: (dt) => updatePulseBoss("gravebloom", dt),
    aegisPrime: (dt) => updatePulseBoss("aegisPrime", dt),
    cinderjaw: (dt) => updatePulseBoss("cinderjaw", dt),
    bloodthorn: (dt) => updatePulseBoss("bloodthorn", dt),
    abyssalMaw: (dt) => updatePulseBoss("abyssalMaw", dt),
    tempestRex: (dt) => updatePulseBoss("tempestRex", dt),
    astralCrown: (dt) => updatePulseBoss("astralCrown", dt),
    sunscarab: (dt) => updatePulseBoss("sunscarab", dt),
    plaguewing: (dt) => updatePulseBoss("plaguewing", dt),
    boneking: (dt) => updatePulseBoss("boneking", dt),
    jadefang: (dt) => updatePulseBoss("jadefang", dt),
    voidweaver: (dt) => updatePulseBoss("voidweaver", dt),
  };

  const byKind = perBoss((kind): BossBehaviour => ({
    reset: () => resetBoss(kind),
    sync: kind === "dragon" ? syncDragonState : () => syncState(kind as StandardKind),
    update: UPDATES[kind],
    resolveCollision: () => resolveCollision(
      bosses[kind],
      BOSS_DAMAGE_PROFILES[kind].contact,
      kind === "dragon" ? DRAGON_CONTACT_DAMAGE_COOLDOWN : .75,
    ),
    danger: (x, y, pad) => danger(kind, x, y, pad),
  }));

  return {
    byKind,
    forMap: (mapId) => {
      const definition = bossForMap(mapId);
      return definition ? byKind[definition.kind] : null;
    },
    resetAll: () => { for (const kind of BOSS_KINDS) byKind[kind].reset(); },
    applyBossKnockback,
    onPortalCutsceneFinished() {
      // Clear results held while a first kill's portal reveal played, in map order.
      for (const kind of BOSS_KINDS) {
        const result = encounters[kind].queuedResult;
        encounters[kind].queuedResult = null;
        if (!result) continue;
        if (kind === "dragon") showDragonResult(result);
        else showResult(kind, result);
      }
    },
  };
}
