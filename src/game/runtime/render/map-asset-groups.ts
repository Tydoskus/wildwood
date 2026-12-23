import { ONBOARDING_MAP_ID } from "../../../../shared/onboarding";
import { generatedMapContent, withGeneratedMaps } from "../../procedural-maps";
import { DUNGEON_FOES } from "../../../../shared/dungeon";
import {
  ADVANCED_LAVA_WASTES_MAP_ID,
  BEGINNER_DESERT_MAP_ID,
  CLOUDSPIRE_MAP_ID,
  INFERNAL_DEPTHS_MAP_ID,
  INTERMEDIATE_SNOWLANDS_MAP_ID,
  SAMURAI_GARDEN_MAP_ID,
  TUTORIAL_FOREST_MAP_ID,
  WATER_REACH_MAP_ID,
  MOONFEN_MAP_ID,
  CRYSTAL_HOLLOWS_MAP_ID, CLOCKWORK_RUINS_MAP_ID, DUSKFALL_ORCHARD_MAP_ID, NEON_BASTION_MAP_ID, VERDANT_CATACOMBS_MAP_ID, ION_CITADEL_MAP_ID,
  EMBER_FOUNDRY_MAP_ID, CRIMSON_KEEP_MAP_ID, SUNKEN_REEF_MAP_ID, STORM_PEAK_MAP_ID, STARFALL_SANCTUM_MAP_ID,
  PYRAMID_VALLEY_MAP_ID, COPPER_CANYON_MAP_ID, MIRROR_GLACIER_MAP_ID, LANTERN_GROVE_MAP_ID, ECLIPSE_VAULT_MAP_ID,
  type MapId,
} from "../../world";
import type { EnemyKind } from "../../enemies";
import { SOUL_DEFENSE_FORCE_KIND, SOUL_ENEMY_KINDS } from "../../soul-world";

export type MapArtAssetGroup =
  | "forestBoss"
  | "forestDecor"
  | "desertBoss"
  | "snowBoss"
  | "snowDecor"
  | "lavaBoss"
  | "lavaDecor"
  | "nightBoss"
  | "nightDecor"
  | "cherryDecor"
  | "waterBoss"
  | "samuraiBoss"
  | "cloudspireBoss"
  | "moonfenBoss"
  | "orchardDecor"
  | "townVillage"
  /** A guild hall: its baked courtyard, rooms and props, and the guild badges its crests are cut from. */
  | "guildHall"
  /** The Soul Dimension's nature atlas alone: the pack mushrooms the glowing campaign maps draw. */
  | "packNature"
  /** The Town's road tiles: the tutorial forest's paths and the road to the Town's market (forest-road.ts). */
  | "forestRoad"
  /** The cave outside the Town: its mouth, and the roots across its tunnel. */
  | "dungeon"
  | "crystalHollowsBoss" | "clockworkRuinsBoss" | "duskfallOrchardBoss" | "neonBastionBoss" | "verdantCatacombsBoss" | "ionCitadelBoss"
  | "emberFoundryBoss" | "crimsonKeepBoss" | "sunkenReefBoss" | "stormPeakBoss" | "starfallSanctumBoss"
  | "pyramidValleyBoss" | "copperCanyonBoss" | "mirrorGlacierBoss" | "lanternGroveBoss" | "eclipseVaultBoss";

export type MapAssetGroup = {
  /** Boss and scenery images used only by this map. */
  art: readonly MapArtAssetGroup[];
  /** Regular-enemy render definitions that must be ready before this map appears. */
  enemies: readonly EnemyKind[];
};

/** Source-of-truth for every image-backed asset that is gated by the active map. */
const AUTHORED_MAP_ASSET_GROUPS = {
  [ONBOARDING_MAP_ID]: { art: ["forestDecor"], enemies: ["Spitter", "Brood"] },
  home_exterior: { art: ["forestDecor", "snowDecor"], enemies: [] },
  endless_forest: { art: ["packNature"], enemies: [] },
  // The Town's Slot Upgrades station is the snow set's workbench sprite.
  town: { art: ["townVillage", "snowDecor", "forestRoad", "dungeon"], enemies: [] },
  // The soul camps, and the Soul Defense Force that comes every thousand of them.
  soul_dimension: { art: ["nightDecor"], enemies: [...SOUL_ENEMY_KINDS, SOUL_DEFENSE_FORCE_KIND] },
  [TUTORIAL_FOREST_MAP_ID]: {
    // Its trees and grass are the pack's (pack-forest.ts).
    art: ["forestBoss", "packNature", "forestRoad"],
    enemies: ["Bramble", "Mossback", "Spitter", "Brood", "Cindermaw", "King Slime", "Dread Warden"],
  },
  [BEGINNER_DESERT_MAP_ID]: {
    art: ["desertBoss"],
    enemies: ["Dune Raider", "Dune Archer", "Dune Regent", "Venom Guard", "Wastes Reaper", "Blight Oracle"],
  },
  [INTERMEDIATE_SNOWLANDS_MAP_ID]: {
    art: ["snowBoss", "snowDecor"],
    enemies: ["Frost Raider", "Glacier Archer", "Glacier Regent", "Rime Guard", "Whiteout Reaper", "Aurora Oracle"],
  },
  [ADVANCED_LAVA_WASTES_MAP_ID]: {
    art: ["lavaBoss", "lavaDecor"],
    enemies: ["Ember Raider", "Cinder Archer", "Cinder Regent", "Magma Guard", "Ash Reaper", "Inferno Oracle"],
  },
  [INFERNAL_DEPTHS_MAP_ID]: {
    art: ["nightBoss", "nightDecor"],
    enemies: ["Depth Raider", "Abyss Archer", "Abyss Regent", "Obsidian Colossus", "Doom Reaper", "Nether Oracle"],
  },
  [WATER_REACH_MAP_ID]: {
    art: ["waterBoss"],
    enemies: ["Tide Raider", "Reef Archer", "Reef Regent", "Coral Colossus", "Drowned Reaper", "Tidal Oracle"],
  },
  [SAMURAI_GARDEN_MAP_ID]: {
    art: ["samuraiBoss", "cherryDecor"],
    enemies: ["Sakura Ronin", "Petal Archer", "Petal Regent", "Bamboo Guardian", "Moonblade Reaper", "Shrine Oracle"],
  },
  [CLOUDSPIRE_MAP_ID]: {
    art: ["cloudspireBoss"],
    enemies: ["Gale Prowler", "Nimbus Archer", "Nimbus Regent", "Skyguard Colossus", "Thunder Reaper", "Tempest Oracle"],
  },
  [MOONFEN_MAP_ID]: {
    art: ["moonfenBoss"],
    enemies: ["Fen Prowler", "Glowcap Archer", "Glowcap Regent", "Bog Colossus", "Moonmire Reaper", "Wisp Oracle"],
  },
  [CRYSTAL_HOLLOWS_MAP_ID]: {
    art: ["crystalHollowsBoss"],
    enemies: ["Shard Hopper", "Crystal Spitter", "Crystal Regent", "Geode Guardian", "Prism Reaver", "Hollow Oracle"],
  }, [CLOCKWORK_RUINS_MAP_ID]: {
    art: ["clockworkRuinsBoss"],
    enemies: ["Gear Prowler", "Rivet Spitter", "Gear Regent", "Iron Guardian", "Scrap Reaver", "Spark Oracle"],
  }, [DUSKFALL_ORCHARD_MAP_ID]: {
    art: ["duskfallOrchardBoss", "orchardDecor"],
    enemies: ["Gourd Prowler", "Seed Spitter", "Harvest Regent", "Husk Guardian", "Thorn Reaver", "Harvest Oracle"],
  }, [NEON_BASTION_MAP_ID]: {
    art: ["neonBastionBoss"],
    enemies: ["Circuit Prowler", "Pulse Spitter", "Voltage Regent", "Relay Guardian", "Arc Reaver", "Signal Oracle"],
  }, [VERDANT_CATACOMBS_MAP_ID]: {
    art: ["verdantCatacombsBoss", "forestDecor"],
    enemies: ["Mossbound Stalker", "Spore Slinger", "Mycelial Regent", "Ossuary Guardian", "Briar Reaver", "Crypt Oracle"],
  }, [ION_CITADEL_MAP_ID]: {
    art: ["ionCitadelBoss"],
    enemies: ["Ion Patrol", "Capacitor Gunner", "Citadel Marshal", "Bastion Defender", "Flux Enforcer", "Reactor Warden"],
  }, [EMBER_FOUNDRY_MAP_ID]: {
    art: ["emberFoundryBoss", "packNature"],
    enemies: ["Slag Bruiser", "Cinder Lobber", "Forge Captain", "Anvil Guard", "Smelter Reaver", "Furnace Warden"],
  }, [CRIMSON_KEEP_MAP_ID]: {
    art: ["crimsonKeepBoss", "packNature"],
    enemies: ["Keep Stalker", "Bramble Caster", "Thorn Regent", "Bastion Knight", "Scarlet Reaver", "Sanguine Warden"],
  }, [SUNKEN_REEF_MAP_ID]: {
    art: ["sunkenReefBoss", "packNature"],
    enemies: ["Trench Skitterer", "Brine Spitter", "Reef Sovereign", "Shellback Guard", "Abyss Reaver", "Kelp Warden"],
  }, [STORM_PEAK_MAP_ID]: {
    art: ["stormPeakBoss", "packNature"],
    enemies: ["Squall Fang", "Bolt Spitter", "Thunder Marshal", "Crag Defender", "Storm Reaver", "Volt Warden"],
  }, [STARFALL_SANCTUM_MAP_ID]: {
    art: ["starfallSanctumBoss", "packNature"],
    enemies: ["Astral Runner", "Nova Slinger", "Star Regent", "Obsidian Guard", "Void Reaver", "Celestial Warden"],
  }, [PYRAMID_VALLEY_MAP_ID]: {
    art: ["pyramidValleyBoss"],
    enemies: ["Sand Crawler", "Sand Spitter", "Dune Prince", "Tomb Guard", "Sun Slinger", "Temple Keeper"],
  }, [COPPER_CANYON_MAP_ID]: {
    art: ["copperCanyonBoss", "packNature"],
    enemies: ["Dust Charger", "Flint Tosser", "Pit Foreman", "Copperhide", "Ridge Breaker", "Ore Keeper"],
  }, [MIRROR_GLACIER_MAP_ID]: {
    art: ["mirrorGlacierBoss", "packNature"],
    enemies: ["Ice Drifter", "Hail Thrower", "Winter Herald", "Frost Shell", "Sleet Hunter", "Snow Keeper"],
  }, [LANTERN_GROVE_MAP_ID]: {
    art: ["lanternGroveBoss", "packNature"],
    enemies: ["Briar Bud", "Pollen Spitter", "Bloom Queen", "Bark Shield", "Petal Dancer", "Lotus Tender"],
  }, [ECLIPSE_VAULT_MAP_ID]: {
    art: ["eclipseVaultBoss", "packNature"],
    enemies: ["Dusk Watcher", "Shadow Eye", "Eclipse Seer", "Onyx Shell", "Night Hunter", "Moon Keeper"],
  },
} as const satisfies Record<MapId, MapAssetGroup>;

/** The cave's own enemies, whose art loads as any map's does (enemies.ts). */
const DUNGEON_KINDS = Object.keys(DUNGEON_FOES) as unknown as readonly EnemyKind[];

export const MAP_ASSET_GROUPS = withGeneratedMaps<MapAssetGroup>(AUTHORED_MAP_ASSET_GROUPS, id => ({ art: [], enemies: generatedMapContent(id).kinds }),
  { art: ["guildHall"], enemies: [] }, { art: [], enemies: [] }, { art: ["dungeon"], enemies: DUNGEON_KINDS });

/** Map-keyed view consumed by the regular-enemy image loader. */
export const MAP_ENEMY_SPRITE_GROUPS = withGeneratedMaps<readonly EnemyKind[]>({
  [ONBOARDING_MAP_ID]: ["Spitter", "Brood"],
  home_exterior: [],
  soul_dimension: AUTHORED_MAP_ASSET_GROUPS.soul_dimension.enemies,
  town: [],
  endless_forest: [],
  [TUTORIAL_FOREST_MAP_ID]: MAP_ASSET_GROUPS[TUTORIAL_FOREST_MAP_ID].enemies,
  [BEGINNER_DESERT_MAP_ID]: MAP_ASSET_GROUPS[BEGINNER_DESERT_MAP_ID].enemies,
  [INTERMEDIATE_SNOWLANDS_MAP_ID]: MAP_ASSET_GROUPS[INTERMEDIATE_SNOWLANDS_MAP_ID].enemies,
  [ADVANCED_LAVA_WASTES_MAP_ID]: MAP_ASSET_GROUPS[ADVANCED_LAVA_WASTES_MAP_ID].enemies,
  [INFERNAL_DEPTHS_MAP_ID]: MAP_ASSET_GROUPS[INFERNAL_DEPTHS_MAP_ID].enemies,
  [WATER_REACH_MAP_ID]: MAP_ASSET_GROUPS[WATER_REACH_MAP_ID].enemies,
  [SAMURAI_GARDEN_MAP_ID]: MAP_ASSET_GROUPS[SAMURAI_GARDEN_MAP_ID].enemies,
  [CLOUDSPIRE_MAP_ID]: MAP_ASSET_GROUPS[CLOUDSPIRE_MAP_ID].enemies,
  [MOONFEN_MAP_ID]: MAP_ASSET_GROUPS[MOONFEN_MAP_ID].enemies,
  [CRYSTAL_HOLLOWS_MAP_ID]: MAP_ASSET_GROUPS[CRYSTAL_HOLLOWS_MAP_ID].enemies, [CLOCKWORK_RUINS_MAP_ID]: MAP_ASSET_GROUPS[CLOCKWORK_RUINS_MAP_ID].enemies, [DUSKFALL_ORCHARD_MAP_ID]: MAP_ASSET_GROUPS[DUSKFALL_ORCHARD_MAP_ID].enemies, [NEON_BASTION_MAP_ID]: MAP_ASSET_GROUPS[NEON_BASTION_MAP_ID].enemies, [VERDANT_CATACOMBS_MAP_ID]: MAP_ASSET_GROUPS[VERDANT_CATACOMBS_MAP_ID].enemies, [ION_CITADEL_MAP_ID]: MAP_ASSET_GROUPS[ION_CITADEL_MAP_ID].enemies,
  [EMBER_FOUNDRY_MAP_ID]: MAP_ASSET_GROUPS[EMBER_FOUNDRY_MAP_ID].enemies, [CRIMSON_KEEP_MAP_ID]: MAP_ASSET_GROUPS[CRIMSON_KEEP_MAP_ID].enemies, [SUNKEN_REEF_MAP_ID]: MAP_ASSET_GROUPS[SUNKEN_REEF_MAP_ID].enemies, [STORM_PEAK_MAP_ID]: MAP_ASSET_GROUPS[STORM_PEAK_MAP_ID].enemies, [STARFALL_SANCTUM_MAP_ID]: MAP_ASSET_GROUPS[STARFALL_SANCTUM_MAP_ID].enemies,
  [PYRAMID_VALLEY_MAP_ID]: MAP_ASSET_GROUPS[PYRAMID_VALLEY_MAP_ID].enemies,
  [COPPER_CANYON_MAP_ID]: MAP_ASSET_GROUPS[COPPER_CANYON_MAP_ID].enemies,
  [MIRROR_GLACIER_MAP_ID]: MAP_ASSET_GROUPS[MIRROR_GLACIER_MAP_ID].enemies,
  [LANTERN_GROVE_MAP_ID]: MAP_ASSET_GROUPS[LANTERN_GROVE_MAP_ID].enemies,
  [ECLIPSE_VAULT_MAP_ID]: MAP_ASSET_GROUPS[ECLIPSE_VAULT_MAP_ID].enemies,
}, id => MAP_ASSET_GROUPS[id].enemies, [], [], DUNGEON_KINDS);
