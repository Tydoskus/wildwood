import type { ArrowId } from "./arrows";
import type { DuelFighter } from "./duel-combat";

/** Historical reports omit moveSpeed and retain their original timing. */
export const GUILD_MOVE_SPEED = 90;
export type GuildAppearance = { skinTone?: number; headItem?: string; chestItem?: string; feetItem?: string; rightHandItem?: string; leftHandItem?: string };
export type GuildActorState = { x: number; y: number; hp: number; target: number; cooldown: number; attacks: number; hitAt: number };
export type GuildCombatFrame = { time: number; actors: GuildActorState[] };

export const GUILD_FORMATIONS = ["vanguard", "midline", "backline", "flank"] as const;
export type GuildFormation = typeof GUILD_FORMATIONS[number];

export const GUILD_DOCTRINES = ["hold", "focus_backline", "focus_fire", "counter_ranged"] as const;
export type GuildDoctrine = typeof GUILD_DOCTRINES[number];

export const DEFAULT_GUILD_FORMATION: GuildFormation = "midline";
export const DEFAULT_GUILD_DOCTRINE: GuildDoctrine = "hold";

export const GUILD_FORMATION_META: Readonly<Record<GuildFormation, { label: string; short: string; detail: string }>> = {
  vanguard: { label: "Front", short: "Front", detail: "Starts in front." },
  midline: { label: "Middle", short: "Mid", detail: "Starts in the middle." },
  backline: { label: "Back", short: "Back", detail: "Starts in the back." },
  flank: { label: "Side", short: "Side", detail: "Starts wide on the sides." },
};

export const GUILD_DOCTRINE_META: Readonly<Record<GuildDoctrine, { label: string; detail: string }>> = {
  hold: { label: "Nearest", detail: "Attacks front enemies first." },
  focus_backline: { label: "Back Row", detail: "Goes after back-row enemies." },
  focus_fire: { label: "Lowest HP", detail: "Focuses wounded enemies." },
  counter_ranged: { label: "Ranged", detail: "Goes after bows and staffs." },
};

export const isGuildFormation = (value: unknown): value is GuildFormation =>
  typeof value === "string" && (GUILD_FORMATIONS as readonly string[]).includes(value);

export const isGuildDoctrine = (value: unknown): value is GuildDoctrine =>
  typeof value === "string" && (GUILD_DOCTRINES as readonly string[]).includes(value);

/** Compact optional combat skills frozen on a v5 guild fighter (percentages 0..100 or flags; omitted when 0). */
export type GuildFighterSkills = {
  // Bow skills (%)
  arrowStorm?: number;
  ricochet?: number;
  piercingShot?: number;
  // Sword skills (%)
  whirlwind?: number;
  deflect?: number;
  shockwave?: number;
  guard?: number;
  // Staff skills (%)
  meteor?: number;
  chain?: number;
  frostNova?: number;
  // Dagger skills (%)
  backstab?: number;
  poison?: number;
  dodge?: number;
  // Mastery techniques active in team combat
  cleave?: boolean;
  parry?: boolean;
  bloodlust?: boolean;
  manaShield?: boolean;
};

/** Extra v5 tactical loadout frozen per fighter. Kept sparse so 20v20 reports stay compact. */
export type GuildFighterV5Fields = {
  formation?: GuildFormation;
  doctrine?: GuildDoctrine;
  skills?: GuildFighterSkills;
  cards?: readonly string[];
  /** Iaido first-hit factor (> 1 when Iaido card is active). */
  firstHit?: number;
  /** Reflect chance in [0, 1] (Prestige perk + Reflect cards). */
  reflect?: number;
  /** Nocked crafted arrow when fighting with a bow. */
  arrow?: ArrowId;
  /** Averaged crit factor used by Star Arrow / Backstab scaling. */
  critChance?: number;
  critMultiplier?: number;
};

export type GuildFormationCombatVersion = 5 | 6 | 7 | 8 | 9 | 10;
export type GuildCombatVersion = 2 | 3 | 4 | GuildFormationCombatVersion;

export type GuildFighter = GuildFighterV5Fields & {
  /** For matchmaking. Only v8 and v9 reports use the rating to adjust hits. */
  truePower?: number;
  identity: string;
  name: string;
  fighter: DuelFighter;
  appearance?: GuildAppearance;
  range?: number;
  moveSpeed?: number;
  weaponItem?: string;
};

/** Per-fighter post-battle performance metrics derived deterministically from the simulation. */
export type GuildBattleLedgerEntry = {
  index: number;
  side: "attacker" | "defender";
  identity: string;
  name: string;
  weaponItem?: string;
  formation: GuildFormation;
  doctrine: GuildDoctrine;
  damageDealt: number;
  mitigated: number;
  reflected: number;
  healing: number;
  knockouts: number;
  survived: boolean;
  hpRemaining: number;
  maxHp: number;
  mvpScore: number;
  mvp: boolean;
};

export type GuildBattleLedger = {
  entries: GuildBattleLedgerEntry[];
  mvpIndex: number;
  attackerTotals: { damageDealt: number; mitigated: number; reflected: number; healing: number; knockouts: number };
  defenderTotals: { damageDealt: number; mitigated: number; reflected: number; healing: number; knockouts: number };
};

/** Visual combat event emitted during v5 timeline build for the battlefield renderer. */
export type GuildCombatEffectEvent = {
  time: number;
  kind: "whirlwind" | "shockwave" | "deflect" | "reflect" | "arrowStorm" | "ricochet" | "meteor" | "chain" | "frostNova" | "backstab" | "shield" | "heal" | "dodge" | "lastStand";
  actor: number;
  target: number;
  x: number;
  y: number;
  toX?: number;
  toY?: number;
  amount?: number;
};

/** Per-member War Setup summary included in GuildSnapshot.guild.members. */
export type GuildMemberWarSummary = {
  buildSlot: number;
  formation: GuildFormation;
  doctrine: GuildDoctrine;
  snapshotPower: number;
  usingWeeklyPeak: boolean;
  weaponItem?: string;
  snapshotLabel?: string;
  /** Formation tests use the selected build, including a valid weekly peak. */
  preview?: Pick<GuildFighter, "fighter" | "skills" | "moveSpeed" | "range">;
};

/** Caller's War Setup details included in GuildSnapshot.guild.warSetup. */
export type GuildWarSetupView = GuildMemberWarSummary & {
  livePower: number;
  snapshotWeek: number;
  savedBuilds: { slot: number; name: string; weaponItem: string; hasGear: boolean }[];
};
