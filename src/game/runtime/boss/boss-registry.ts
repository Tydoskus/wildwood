import type { BossSimulationKind } from "../../../../shared/boss-simulation";
import {
  DRAGON_RADIUS, DRAGON_VERTICAL_RADIUS, DRAGON_HITBOX_OFFSET_Y,
  SPIDER_RADIUS, SPIDER_VERTICAL_RADIUS, SPIDER_HITBOX_OFFSET_Y,
  FROSTCLAW_RADIUS, FROSTCLAW_VERTICAL_RADIUS, FROSTCLAW_HITBOX_OFFSET_Y,
  MAGMALISK_RADIUS, MAGMALISK_VERTICAL_RADIUS, MAGMALISK_HITBOX_OFFSET_Y,
  GLOOMROOT_RADIUS, GLOOMROOT_VERTICAL_RADIUS, GLOOMROOT_HITBOX_OFFSET_Y,
  TIDEWYRM_RADIUS, TIDEWYRM_VERTICAL_RADIUS, TIDEWYRM_HITBOX_OFFSET_Y,
  KOI_SHOGUN_RADIUS, KOI_SHOGUN_VERTICAL_RADIUS, KOI_SHOGUN_HITBOX_OFFSET_Y,
  TEMPEST_KIRIN_RADIUS, TEMPEST_KIRIN_VERTICAL_RADIUS, TEMPEST_KIRIN_HITBOX_OFFSET_Y,
  MIREMAW_RADIUS, MIREMAW_VERTICAL_RADIUS, MIREMAW_HITBOX_OFFSET_Y,
  PRISMSHELL_RADIUS, PRISMSHELL_VERTICAL_RADIUS, PRISMSHELL_HITBOX_OFFSET_Y,
  IRONHORN_RADIUS, IRONHORN_VERTICAL_RADIUS, IRONHORN_HITBOX_OFFSET_Y,
  DREADREAPER_RADIUS, DREADREAPER_VERTICAL_RADIUS, DREADREAPER_HITBOX_OFFSET_Y,
  VOLTWARDEN_RADIUS, VOLTWARDEN_VERTICAL_RADIUS, VOLTWARDEN_HITBOX_OFFSET_Y,
  GRAVEBLOOM_RADIUS, GRAVEBLOOM_VERTICAL_RADIUS, GRAVEBLOOM_HITBOX_OFFSET_Y,
  AEGIS_PRIME_RADIUS, AEGIS_PRIME_VERTICAL_RADIUS, AEGIS_PRIME_HITBOX_OFFSET_Y,
  CINDERJAW_RADIUS, CINDERJAW_VERTICAL_RADIUS, CINDERJAW_HITBOX_OFFSET_Y,
  BLOODTHORN_RADIUS, BLOODTHORN_VERTICAL_RADIUS, BLOODTHORN_HITBOX_OFFSET_Y,
  ABYSSAL_MAW_RADIUS, ABYSSAL_MAW_VERTICAL_RADIUS, ABYSSAL_MAW_HITBOX_OFFSET_Y,
  TEMPEST_REX_RADIUS, TEMPEST_REX_VERTICAL_RADIUS, TEMPEST_REX_HITBOX_OFFSET_Y,
  ASTRAL_CROWN_RADIUS, ASTRAL_CROWN_VERTICAL_RADIUS, ASTRAL_CROWN_HITBOX_OFFSET_Y,
  SUNSCARAB_RADIUS, SUNSCARAB_VERTICAL_RADIUS, SUNSCARAB_HITBOX_OFFSET_Y,
  PLAGUEWING_RADIUS, PLAGUEWING_VERTICAL_RADIUS, PLAGUEWING_HITBOX_OFFSET_Y,
  BONEKING_RADIUS, BONEKING_VERTICAL_RADIUS, BONEKING_HITBOX_OFFSET_Y,
  JADEFANG_RADIUS, JADEFANG_VERTICAL_RADIUS, JADEFANG_HITBOX_OFFSET_Y,
  VOIDWEAVER_RADIUS, VOIDWEAVER_VERTICAL_RADIUS, VOIDWEAVER_HITBOX_OFFSET_Y,
} from "../../../../shared/boss-hitbox";
import { BOSS_RULES } from "../../../../shared/rules";
import {
  DRAGON_DEPTH_OFFSET, SPIDER_DEPTH_OFFSET, FROSTCLAW_DEPTH_OFFSET, MAGMALISK_DEPTH_OFFSET, GLOOMROOT_DEPTH_OFFSET,
  TIDEWYRM_DEPTH_OFFSET, KOI_SHOGUN_DEPTH_OFFSET, TEMPEST_KIRIN_DEPTH_OFFSET, MIREMAW_DEPTH_OFFSET, PRISMSHELL_DEPTH_OFFSET,
  IRONHORN_DEPTH_OFFSET, DREADREAPER_DEPTH_OFFSET, VOLTWARDEN_DEPTH_OFFSET, GRAVEBLOOM_DEPTH_OFFSET, AEGIS_PRIME_DEPTH_OFFSET,
  CINDERJAW_DEPTH_OFFSET, BLOODTHORN_DEPTH_OFFSET, ABYSSAL_MAW_DEPTH_OFFSET, TEMPEST_REX_DEPTH_OFFSET, ASTRAL_CROWN_DEPTH_OFFSET,
  SUNSCARAB_DEPTH_OFFSET, PLAGUEWING_DEPTH_OFFSET, BONEKING_DEPTH_OFFSET, JADEFANG_DEPTH_OFFSET, VOIDWEAVER_DEPTH_OFFSET,
  WORLD,
} from "../../constants";
import {
  ADVANCED_LAVA_WASTES_MAP_ID, BEGINNER_DESERT_MAP_ID, CLOCKWORK_RUINS_MAP_ID, CLOUDSPIRE_MAP_ID, CRYSTAL_HOLLOWS_MAP_ID,
  DUSKFALL_ORCHARD_MAP_ID, INFERNAL_DEPTHS_MAP_ID, INTERMEDIATE_SNOWLANDS_MAP_ID, ION_CITADEL_MAP_ID, MOONFEN_MAP_ID,
  NEON_BASTION_MAP_ID, SAMURAI_GARDEN_MAP_ID, TUTORIAL_FOREST_MAP_ID, VERDANT_CATACOMBS_MAP_ID, WATER_REACH_MAP_ID,
  EMBER_FOUNDRY_MAP_ID, CRIMSON_KEEP_MAP_ID, SUNKEN_REEF_MAP_ID, STORM_PEAK_MAP_ID, STARFALL_SANCTUM_MAP_ID,
  PYRAMID_VALLEY_MAP_ID, COPPER_CANYON_MAP_ID, MIRROR_GLACIER_MAP_ID, LANTERN_GROVE_MAP_ID, ECLIPSE_VAULT_MAP_ID,
  type MapId,
} from "../../world";
import { BOSS_ART } from "./boss-art";
import { CARAPACE_ANGLER_ATLAS, CARAPACE_ANGLER_USED_PAGES } from "./carapace-angler-sprite";
import { DREADREAPER_ATLAS, DREADREAPER_USED_PAGES } from "./dreadreaper-sprite";
import { AEGIS_PRIME_ART_SOURCE } from "./ion-boss-art";
import {
  CINDERJAW_ART_SOURCE, BLOODTHORN_ART_SOURCE, ABYSSAL_MAW_ART_SOURCE, TEMPEST_REX_ART_SOURCE, ASTRAL_CROWN_ART_SOURCE,
} from "./expansion-boss-art";
import { IRONHORN_ATLAS, IRONHORN_USED_PAGES } from "./ironhorn-sprite";
import type { MapArtAssetGroup } from "../render/map-asset-groups";
import { VOLTWARDEN_ART_SOURCE } from "./neon-boss-art";
import { PRISMSHELL_ATLAS, PRISMSHELL_USED_PAGES } from "./prismshell-sprite";
import { SCORPION_SPRITE } from "./scorpion-sprite";
import { GRAVEBLOOM_ART_SOURCE } from "./verdant-boss-art";
import type {
  AegisPrimeBossState, AegisPrimeCrystalBurst, BossRainStrike, DragonBossState, DreadreaperBossState, DreadreaperCrystalBurst,
  FrostclawBossState, FrostclawIcefall, GloomrootBloom, GloomrootBossState, GravebloomBossState, GravebloomCrystalBurst,
  IronhornBossState, IronhornCrystalBurst, KoiShogunBossState, KoiShogunWhirlpool, MagmaliskBossState, MagmaliskEruption,
  MiremawBogBurst, MiremawBossState, PrismshellBossState, PrismshellCrystalBurst, SpiderBossState, SpiderVenomPool,
  TempestKirinBossState, TempestKirinThunderbolt, TidewyrmBossState, TidewyrmWhirlpool, VoltwardenBossState, VoltwardenCrystalBurst,
  CinderjawBossState, BloodthornBossState, AbyssalMawBossState, TempestRexBossState, AstralCrownBossState,
  FrontierBossKind, FrontierBossState,
} from "../types";

/** The hand-built world bosses, one per campaign map. */
export type BossKind = BossSimulationKind;

/** Every world boss's live state, by kind. */
export type BossStates = {
  dragon: DragonBossState;
  spider: SpiderBossState;
  frostclaw: FrostclawBossState;
  magmalisk: MagmaliskBossState;
  gloomroot: GloomrootBossState;
  tidewyrm: TidewyrmBossState;
  koiShogun: KoiShogunBossState;
  tempestKirin: TempestKirinBossState;
  miremaw: MiremawBossState;
  prismshell: PrismshellBossState;
  ironhorn: IronhornBossState;
  dreadreaper: DreadreaperBossState;
  voltwarden: VoltwardenBossState;
  gravebloom: GravebloomBossState;
  aegisPrime: AegisPrimeBossState;
  cinderjaw: CinderjawBossState;
  bloodthorn: BloodthornBossState;
  abyssalMaw: AbyssalMawBossState;
  tempestRex: TempestRexBossState;
  astralCrown: AstralCrownBossState;
} & { [K in FrontierBossKind]: FrontierBossState<K> };

/** Every world boss's ground hazards (rain, venom, bursts) while they play, by kind. */
export type BossHazards = {
  dragon: BossRainStrike[];
  spider: SpiderVenomPool[];
  frostclaw: FrostclawIcefall[];
  magmalisk: MagmaliskEruption[];
  gloomroot: GloomrootBloom[];
  tidewyrm: TidewyrmWhirlpool[];
  koiShogun: KoiShogunWhirlpool[];
  tempestKirin: TempestKirinThunderbolt[];
  miremaw: MiremawBogBurst[];
  prismshell: PrismshellCrystalBurst[];
  ironhorn: IronhornCrystalBurst[];
  dreadreaper: DreadreaperCrystalBurst[];
  voltwarden: VoltwardenCrystalBurst[];
  gravebloom: GravebloomCrystalBurst[];
  aegisPrime: AegisPrimeCrystalBurst[];
  cinderjaw: AegisPrimeCrystalBurst[];
  bloodthorn: AegisPrimeCrystalBurst[];
  abyssalMaw: AegisPrimeCrystalBurst[];
  tempestRex: AegisPrimeCrystalBurst[];
  astralCrown: AegisPrimeCrystalBurst[];
} & Record<FrontierBossKind, AegisPrimeCrystalBurst[]>;

/** The state fields that hold an attack while it plays (a cone, a web, a roar). */
export type BossAttackSlot<K extends BossKind> = {
  [P in keyof BossStates[K]]-?: P extends "encounter" ? never : null extends BossStates[K][P] ? P : never;
}[keyof BossStates[K]];

/**
 * Where a boss's artwork comes from. A sheet is drawn once into a canvas, with
 * its green backdrop keyed out first when it has one. Its cells are used as
 * shipped (scripts/art/bake-boss-sheets.mjs). An atlas is used as its page images.
 */
export type BossArtSource =
  | { sheet: string; chroma?: { greenThreshold: number; ratio: number } }
  | { pages: readonly string[]; used: readonly number[] };

export type BossDefinitionOf<K extends BossKind> = {
  kind: K;
  mapId: MapId;
  /** Shown on the map guide. */
  name: string;
  /** Its mark on the minimap. */
  minimapColor: string;
  /** Added to the boss's y when it is sorted among trees and players. */
  depthOffset: number;
  /** Where it stands unless the map editor moved it. */
  spawn: { x: number; y: number };
  body: { radius: number; verticalRadius: number; hitboxOffsetY: number };
  /** Read when needed: a map's balance replaces these values once it loads. */
  maxHp: () => number;
  /** The attack it opens with after a reset or a respawn. */
  firstAttack: BossStates[K]["nextAttack"];
  attackSlots: readonly BossAttackSlot<K>[];
  /** The map-asset group that loads its art with the map. */
  assetGroup: MapArtAssetGroup;
  art: BossArtSource;
};

/** Any one world boss's entry. */
export type BossDefinition = { [K in BossKind]: BossDefinitionOf<K> }[BossKind];

const sheet = (file: string) => `assets/wildstat/${file}`;
const atlasPages = (atlas: { pages: readonly { src: string }[] }) => atlas.pages.map((page) => page.src);
const ARENA_CENTRE = { x: 4050, y: 4050 };

/**
 * One entry per world boss. Adding a boss means adding it here, to its
 * behaviour in boss-controller.ts and to its drawing in boss-renderer.ts;
 * the frame loop, the depth queue, the minimap, collision, map changes and
 * asset loading all find it through this table.
 */
export const BOSSES = {
  dragon: {
    kind: "dragon", mapId: TUTORIAL_FOREST_MAP_ID, name: "Dragon", minimapColor: "#ff6b52", depthOffset: DRAGON_DEPTH_OFFSET,
    spawn: { x: WORLD.w - 760, y: WORLD.h - 560 },
    body: { radius: DRAGON_RADIUS, verticalRadius: DRAGON_VERTICAL_RADIUS, hitboxOffsetY: DRAGON_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.DRAGON_MAX_HP,
    firstAttack: "cone", attackSlots: ["cone"],
    assetGroup: "forestBoss", art: { sheet: sheet(BOSS_ART.DRAGON.sheet), chroma: { greenThreshold: 145, ratio: 1.45 } },
  },
  spider: {
    kind: "spider", mapId: BEGINNER_DESERT_MAP_ID, name: "Desert Scorpion", minimapColor: "#e9ac4e", depthOffset: SPIDER_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: SPIDER_RADIUS, verticalRadius: SPIDER_VERTICAL_RADIUS, hitboxOffsetY: SPIDER_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.SPIDER_MAX_HP,
    firstAttack: "web", attackSlots: ["web"],
    assetGroup: "desertBoss", art: { sheet: SCORPION_SPRITE.source },
  },
  frostclaw: {
    kind: "frostclaw", mapId: INTERMEDIATE_SNOWLANDS_MAP_ID, name: "Frostclaw", minimapColor: "#67dcff", depthOffset: FROSTCLAW_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: FROSTCLAW_RADIUS, verticalRadius: FROSTCLAW_VERTICAL_RADIUS, hitboxOffsetY: FROSTCLAW_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.FROSTCLAW_MAX_HP,
    firstAttack: "roar", attackSlots: ["roar", "rift"],
    assetGroup: "snowBoss", art: { sheet: sheet(BOSS_ART.FROSTCLAW.sheet) },
  },
  magmalisk: {
    kind: "magmalisk", mapId: ADVANCED_LAVA_WASTES_MAP_ID, name: "Magmalisk", minimapColor: "#ff752f", depthOffset: MAGMALISK_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: MAGMALISK_RADIUS, verticalRadius: MAGMALISK_VERTICAL_RADIUS, hitboxOffsetY: MAGMALISK_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.MAGMALISK_MAX_HP,
    firstAttack: "bite", attackSlots: ["bite"],
    assetGroup: "lavaBoss", art: { sheet: sheet(BOSS_ART.MAGMALISK.sheet) },
  },
  gloomroot: {
    kind: "gloomroot", mapId: INFERNAL_DEPTHS_MAP_ID, name: "Gloomroot", minimapColor: "#69f0e7", depthOffset: GLOOMROOT_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: GLOOMROOT_RADIUS, verticalRadius: GLOOMROOT_VERTICAL_RADIUS, hitboxOffsetY: GLOOMROOT_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.GLOOMROOT_MAX_HP,
    firstAttack: "sweep", attackSlots: ["sweep"],
    assetGroup: "nightBoss", art: { sheet: sheet(BOSS_ART.GLOOMROOT.sheet) },
  },
  tidewyrm: {
    kind: "tidewyrm", mapId: WATER_REACH_MAP_ID, name: "Tidewyrm", minimapColor: "#55ddf4", depthOffset: TIDEWYRM_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: TIDEWYRM_RADIUS, verticalRadius: TIDEWYRM_VERTICAL_RADIUS, hitboxOffsetY: TIDEWYRM_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.TIDEWYRM_MAX_HP,
    firstAttack: "surge", attackSlots: ["surge"],
    assetGroup: "waterBoss", art: { pages: atlasPages(CARAPACE_ANGLER_ATLAS), used: CARAPACE_ANGLER_USED_PAGES },
  },
  koiShogun: {
    kind: "koiShogun", mapId: SAMURAI_GARDEN_MAP_ID, name: "Koi Shogun", minimapColor: "#e48a35", depthOffset: KOI_SHOGUN_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: KOI_SHOGUN_RADIUS, verticalRadius: KOI_SHOGUN_VERTICAL_RADIUS, hitboxOffsetY: KOI_SHOGUN_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.KOI_SHOGUN_MAX_HP,
    firstAttack: "slash", attackSlots: ["slash"],
    assetGroup: "samuraiBoss", art: { sheet: sheet(BOSS_ART.KOI_SHOGUN.sheet) },
  },
  tempestKirin: {
    kind: "tempestKirin", mapId: CLOUDSPIRE_MAP_ID, name: "Tempest Kirin", minimapColor: "#7fd8ff", depthOffset: TEMPEST_KIRIN_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: TEMPEST_KIRIN_RADIUS, verticalRadius: TEMPEST_KIRIN_VERTICAL_RADIUS, hitboxOffsetY: TEMPEST_KIRIN_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.TEMPEST_KIRIN_MAX_HP,
    firstAttack: "charge", attackSlots: ["charge"],
    assetGroup: "cloudspireBoss", art: { sheet: sheet(BOSS_ART.TEMPEST_KIRIN.sheet) },
  },
  miremaw: {
    kind: "miremaw", mapId: MOONFEN_MAP_ID, name: "Miremaw", minimapColor: "#79efc3", depthOffset: MIREMAW_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: MIREMAW_RADIUS, verticalRadius: MIREMAW_VERTICAL_RADIUS, hitboxOffsetY: MIREMAW_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.MIREMAW_MAX_HP,
    firstAttack: "tongue", attackSlots: ["tongue"],
    assetGroup: "moonfenBoss", art: { sheet: sheet(BOSS_ART.MIREMAW.sheet) },
  },
  prismshell: {
    kind: "prismshell", mapId: CRYSTAL_HOLLOWS_MAP_ID, name: "Prismshell", minimapColor: "#c3a6ff", depthOffset: PRISMSHELL_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: PRISMSHELL_RADIUS, verticalRadius: PRISMSHELL_VERTICAL_RADIUS, hitboxOffsetY: PRISMSHELL_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.PRISMSHELL_MAX_HP,
    firstAttack: "shatter", attackSlots: ["shatter"],
    assetGroup: "crystalHollowsBoss", art: { pages: atlasPages(PRISMSHELL_ATLAS), used: PRISMSHELL_USED_PAGES },
  },
  ironhorn: {
    kind: "ironhorn", mapId: CLOCKWORK_RUINS_MAP_ID, name: "Ironhorn", minimapColor: "#c3a6ff", depthOffset: IRONHORN_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: IRONHORN_RADIUS, verticalRadius: IRONHORN_VERTICAL_RADIUS, hitboxOffsetY: IRONHORN_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.IRONHORN_MAX_HP,
    firstAttack: "shatter", attackSlots: ["shatter"],
    assetGroup: "clockworkRuinsBoss", art: { pages: atlasPages(IRONHORN_ATLAS), used: IRONHORN_USED_PAGES },
  },
  dreadreaper: {
    kind: "dreadreaper", mapId: DUSKFALL_ORCHARD_MAP_ID, name: "Dreadreaper", minimapColor: "#c3a6ff", depthOffset: DREADREAPER_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: DREADREAPER_RADIUS, verticalRadius: DREADREAPER_VERTICAL_RADIUS, hitboxOffsetY: DREADREAPER_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.DREADREAPER_MAX_HP,
    firstAttack: "shatter", attackSlots: ["shatter"],
    assetGroup: "duskfallOrchardBoss", art: { pages: atlasPages(DREADREAPER_ATLAS), used: DREADREAPER_USED_PAGES },
  },
  voltwarden: {
    kind: "voltwarden", mapId: NEON_BASTION_MAP_ID, name: "Voltwarden", minimapColor: "#c3a6ff", depthOffset: VOLTWARDEN_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: VOLTWARDEN_RADIUS, verticalRadius: VOLTWARDEN_VERTICAL_RADIUS, hitboxOffsetY: VOLTWARDEN_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.VOLTWARDEN_MAX_HP,
    firstAttack: "laserGrid", attackSlots: ["shatter"],
    assetGroup: "neonBastionBoss", art: { pages: [VOLTWARDEN_ART_SOURCE], used: [0] },
  },
  gravebloom: {
    kind: "gravebloom", mapId: VERDANT_CATACOMBS_MAP_ID, name: "Gravebloom", minimapColor: "#c3a6ff", depthOffset: GRAVEBLOOM_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: GRAVEBLOOM_RADIUS, verticalRadius: GRAVEBLOOM_VERTICAL_RADIUS, hitboxOffsetY: GRAVEBLOOM_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.GRAVEBLOOM_MAX_HP,
    firstAttack: "rootGrasp", attackSlots: ["shatter"],
    assetGroup: "verdantCatacombsBoss", art: { pages: [GRAVEBLOOM_ART_SOURCE], used: [0] },
  },
  aegisPrime: {
    kind: "aegisPrime", mapId: ION_CITADEL_MAP_ID, name: "Aegis Prime", minimapColor: "#c3a6ff", depthOffset: AEGIS_PRIME_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: AEGIS_PRIME_RADIUS, verticalRadius: AEGIS_PRIME_VERTICAL_RADIUS, hitboxOffsetY: AEGIS_PRIME_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.AEGIS_PRIME_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "ionCitadelBoss", art: { pages: [AEGIS_PRIME_ART_SOURCE], used: [0] },
  },
  cinderjaw: {
    kind: "cinderjaw", mapId: EMBER_FOUNDRY_MAP_ID, name: "Cinderjaw", minimapColor: "#ff964f", depthOffset: CINDERJAW_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: CINDERJAW_RADIUS, verticalRadius: CINDERJAW_VERTICAL_RADIUS, hitboxOffsetY: CINDERJAW_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.CINDERJAW_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "emberFoundryBoss", art: { pages: [CINDERJAW_ART_SOURCE], used: [0] },
  },
  bloodthorn: {
    kind: "bloodthorn", mapId: CRIMSON_KEEP_MAP_ID, name: "Bloodthorn", minimapColor: "#f05478", depthOffset: BLOODTHORN_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: BLOODTHORN_RADIUS, verticalRadius: BLOODTHORN_VERTICAL_RADIUS, hitboxOffsetY: BLOODTHORN_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.BLOODTHORN_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "crimsonKeepBoss", art: { pages: [BLOODTHORN_ART_SOURCE], used: [0] },
  },
  abyssalMaw: {
    kind: "abyssalMaw", mapId: SUNKEN_REEF_MAP_ID, name: "Abyssal Maw", minimapColor: "#4be8d8", depthOffset: ABYSSAL_MAW_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: ABYSSAL_MAW_RADIUS, verticalRadius: ABYSSAL_MAW_VERTICAL_RADIUS, hitboxOffsetY: ABYSSAL_MAW_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.ABYSSAL_MAW_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "sunkenReefBoss", art: { pages: [ABYSSAL_MAW_ART_SOURCE], used: [0] },
  },
  tempestRex: {
    kind: "tempestRex", mapId: STORM_PEAK_MAP_ID, name: "Tempest Rex", minimapColor: "#7eb8ff", depthOffset: TEMPEST_REX_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: TEMPEST_REX_RADIUS, verticalRadius: TEMPEST_REX_VERTICAL_RADIUS, hitboxOffsetY: TEMPEST_REX_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.TEMPEST_REX_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "stormPeakBoss", art: { pages: [TEMPEST_REX_ART_SOURCE], used: [0] },
  },
  astralCrown: {
    kind: "astralCrown", mapId: STARFALL_SANCTUM_MAP_ID, name: "Astral Crown", minimapColor: "#e8c46a", depthOffset: ASTRAL_CROWN_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: ASTRAL_CROWN_RADIUS, verticalRadius: ASTRAL_CROWN_VERTICAL_RADIUS, hitboxOffsetY: ASTRAL_CROWN_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.ASTRAL_CROWN_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "starfallSanctumBoss", art: { pages: [ASTRAL_CROWN_ART_SOURCE], used: [0] },
  },
  sunscarab: {
    kind: "sunscarab", mapId: PYRAMID_VALLEY_MAP_ID, name: BOSS_ART.SUNSCARAB.name, minimapColor: "#ffc65b", depthOffset: SUNSCARAB_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: SUNSCARAB_RADIUS, verticalRadius: SUNSCARAB_VERTICAL_RADIUS, hitboxOffsetY: SUNSCARAB_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.SUNSCARAB_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "pyramidValleyBoss", art: { pages: [sheet(BOSS_ART.SUNSCARAB.sheet)], used: [0] },
  },
  plaguewing: {
    kind: "plaguewing", mapId: COPPER_CANYON_MAP_ID, name: BOSS_ART.PLAGUEWING.name, minimapColor: "#c2ea56", depthOffset: PLAGUEWING_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: PLAGUEWING_RADIUS, verticalRadius: PLAGUEWING_VERTICAL_RADIUS, hitboxOffsetY: PLAGUEWING_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.PLAGUEWING_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "copperCanyonBoss", art: { pages: [sheet(BOSS_ART.PLAGUEWING.sheet)], used: [0] },
  },
  boneking: {
    kind: "boneking", mapId: MIRROR_GLACIER_MAP_ID, name: BOSS_ART.BONEKING.name, minimapColor: "#6bf3c5", depthOffset: BONEKING_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: BONEKING_RADIUS, verticalRadius: BONEKING_VERTICAL_RADIUS, hitboxOffsetY: BONEKING_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.BONEKING_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "mirrorGlacierBoss", art: { pages: [sheet(BOSS_ART.BONEKING.sheet)], used: [0] },
  },
  jadefang: {
    kind: "jadefang", mapId: LANTERN_GROVE_MAP_ID, name: BOSS_ART.JADEFANG.name, minimapColor: "#55e6a2", depthOffset: JADEFANG_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: JADEFANG_RADIUS, verticalRadius: JADEFANG_VERTICAL_RADIUS, hitboxOffsetY: JADEFANG_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.JADEFANG_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "lanternGroveBoss", art: { pages: [sheet(BOSS_ART.JADEFANG.sheet)], used: [0] },
  },
  voidweaver: {
    kind: "voidweaver", mapId: ECLIPSE_VAULT_MAP_ID, name: BOSS_ART.VOIDWEAVER.name, minimapColor: "#c497ff", depthOffset: VOIDWEAVER_DEPTH_OFFSET,
    spawn: ARENA_CENTRE,
    body: { radius: VOIDWEAVER_RADIUS, verticalRadius: VOIDWEAVER_VERTICAL_RADIUS, hitboxOffsetY: VOIDWEAVER_HITBOX_OFFSET_Y },
    maxHp: () => BOSS_RULES.VOIDWEAVER_MAX_HP,
    firstAttack: "shieldSweep", attackSlots: ["shatter"],
    assetGroup: "eclipseVaultBoss", art: { pages: [sheet(BOSS_ART.VOIDWEAVER.sheet)], used: [0] },
  },
} satisfies { [K in BossKind]: BossDefinitionOf<K> };

/** Every world boss, in campaign order. */
export const BOSS_KINDS = Object.keys(BOSSES) as BossKind[];

const BOSS_BY_MAP = new Map<string, BossDefinition>(BOSS_KINDS.map((kind) => [BOSSES[kind].mapId, BOSSES[kind]]));

/** The world boss that lives on `mapId`, if any. Generated maps have none. */
export function bossForMap(mapId: string): BossDefinition | null {
  return BOSS_BY_MAP.get(mapId) ?? null;
}

/** The live state of the world boss on `mapId`, if that map has one. */
export function bossStateForMap(bosses: BossStates, mapId: string): BossStates[BossKind] | null {
  const boss = bossForMap(mapId);
  return boss ? bosses[boss.kind] : null;
}

/** Builds one value per boss kind, in campaign order. */
export function perBoss<T>(build: <K extends BossKind>(kind: K) => T): Record<BossKind, T> {
  return Object.fromEntries(BOSS_KINDS.map((kind) => [kind, build(kind)])) as Record<BossKind, T>;
}

/** Ends the attack a boss is playing, without touching its ground hazards. */
export function clearBossAttack<K extends BossKind>(kind: K, state: BossStates[K]) {
  for (const slot of BOSSES[kind].attackSlots as unknown as readonly BossAttackSlot<K>[]) {
    (state as Record<BossAttackSlot<K>, unknown>)[slot] = null;
  }
}

/** Sheet art is a processed canvas; atlas art is its page images. */
export type BossSheetArt = { canvas: HTMLCanvasElement; ready: () => boolean };
export type BossPageArt = { pages: HTMLImageElement[]; ready: () => boolean };
export type BossArtAssets = {
  [K in BossKind]: (typeof BOSSES)[K]["art"] extends { pages: readonly string[] } ? BossPageArt : BossSheetArt;
};
