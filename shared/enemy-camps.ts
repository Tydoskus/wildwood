import type { EnemyKind } from "./enemy-definitions";
export type EnemyCamp = {
  name: string;
  x: number;
  y: number;
  radius: number;
  count: number;
  types: EnemyKind[];
  ground: string;
  ring: string;
};

export const CAMPS: EnemyCamp[] = [
  // Every camp is one reward track. The health elites keep a separate late
  // destination instead of being folded into the fast starter-health route.
  { name: "Ember Fen", x: 480, y: 2020, radius: 840, count: 4, types: ["Bramble"], ground: "#5b3b28", ring: "#b66a37" },
  { name: "Thornshot Rise", x: 2150, y: 520, radius: 720, count: 5, types: ["Spitter"], ground: "#4b3545", ring: "#a86591" },
  { name: "Brine Marsh", x: 4360, y: 2330, radius: 760, count: 8, types: ["Brood"], ground: "#243e4d", ring: "#5f9eb5" },
  { name: "Mossfall Ruins", x: 1900, y: 2910, radius: 800, count: 5, types: ["Mossback"], ground: "#33423a", ring: "#8d9b75" },
  { name: "Cinder Quarry", x: 4140, y: 740, radius: 800, count: 3, types: ["Cindermaw", "Cindermaw", "Dread Warden"], ground: "#4b4039", ring: "#b5875c" },
  { name: "Moonroot Grove", x: 960, y: 4190, radius: 720, count: 2, types: ["Bramble"], ground: "#3d3157", ring: "#9a79d5" },
  { name: "Sunken Yard", x: 2430, y: 4380, radius: 720, count: 3, types: ["Mossback"], ground: "#553334", ring: "#d37362" },
  { name: "Royal Hollow", x: 3260, y: 3060, radius: 520, count: 2, types: ["King Slime"], ground: "#405438", ring: "#82bc68" },
];

/** A camp's enemies spawn anywhere inside its circle: no formations, no inner radius. */
export type SpawnCamp = {
  name: string;
  x: number;
  y: number;
  radius: number;
  count: number;
  types: EnemyKind[];
  ground?: string;
  ring?: string;
  /** Spots its enemies keep clear of (the map's gateways), added at runtime (src/game/world.ts). */
  keepClear?: readonly { x: number; y: number; r: number }[];
};

export const DESERT_CAMPS: SpawnCamp[] = [
  { name: "Sunbaked Burrow", x: 1040, y: 1870, radius: 700, count: 6, types: ["Dune Raider"] },
  { name: "Copper Flats", x: 2490, y: 880, radius: 820, count: 8, types: ["Dune Archer", "Dune Archer", "Dune Archer", "Dune Regent"] },
  { name: "Oracle Mesa", x: 4150, y: 750, radius: 460, count: 8, types: ["Blight Oracle"] },
  { name: "Reaper Approach", x: 1770, y: 1480, radius: 90, count: 2, types: ["Wastes Reaper"] },
  { name: "Needle Dunes", x: 3800, y: 2230, radius: 940, count: 4, types: ["Venom Guard"] },
  { name: "Drybone Basin", x: 2050, y: 3650, radius: 980, count: 4, types: ["Venom Guard"] },
];

export const SNOW_CAMPS: SpawnCamp[] = [
  { name: "Rimegate Trail", x: 1280, y: 1900, radius: 880, count: 6, types: ["Frost Raider"] },
  { name: "Glacier Crossing", x: 2750, y: 860, radius: 800, count: 8, types: ["Glacier Archer", "Glacier Archer", "Glacier Archer", "Glacier Regent"] },
  { name: "Whiteout Hollow", x: 3860, y: 2280, radius: 880, count: 8, types: ["Rime Guard"] },
  { name: "Aurora Shelf", x: 1350, y: 3750, radius: 840, count: 8, types: ["Aurora Oracle"] },
  { name: "Reaper's Rest", x: 2580, y: 2740, radius: 360, count: 2, types: ["Whiteout Reaper"] },
];

export const LAVA_CAMPS: SpawnCamp[] = [
  { name: "Searing Approach", x: 1250, y: 1820, radius: 800, count: 4, types: ["Ember Raider"] },
  { name: "Magma Causeway", x: 3000, y: 850, radius: 800, count: 8, types: ["Cinder Archer", "Cinder Archer", "Cinder Archer", "Cinder Regent"] },
  { name: "Obsidian Crater", x: 4040, y: 2270, radius: 880, count: 8, types: ["Magma Guard"] },
  { name: "Ashen Shelf", x: 760, y: 3600, radius: 840, count: 4, types: ["Ash Reaper"] },
  { name: "Inferno Caldera", x: 2400, y: 3900, radius: 760, count: 8, types: ["Inferno Oracle"] },
];

export const INFERNAL_CAMPS: SpawnCamp[] = [
  { name: "Moonless Gate", x: 1260, y: 1820, radius: 800, count: 4, types: ["Depth Raider"] },
  { name: "Blackbough Trail", x: 3070, y: 820, radius: 800, count: 8, types: ["Abyss Archer", "Abyss Archer", "Abyss Archer", "Abyss Regent"] },
  { name: "Hollow Grove", x: 4040, y: 2270, radius: 880, count: 8, types: ["Obsidian Colossus"] },
  { name: "Dreadwood", x: 860, y: 3470, radius: 840, count: 4, types: ["Doom Reaper"] },
  { name: "Witching Glade", x: 2390, y: 4100, radius: 760, count: 8, types: ["Nether Oracle"] },
];

export const WATER_CAMPS: SpawnCamp[] = [
  { name: "Shallows Landing", x: 1530, y: 1580, radius: 800, count: 4, types: ["Tide Raider"] },
  { name: "Kelp Channel", x: 3030, y: 850, radius: 800, count: 8, types: ["Reef Archer", "Reef Archer", "Reef Archer", "Reef Regent"] },
  { name: "Coral Citadel", x: 4040, y: 2270, radius: 880, count: 8, types: ["Coral Colossus"] },
  { name: "Drowned Trench", x: 820, y: 3500, radius: 840, count: 4, types: ["Drowned Reaper"] },
  { name: "Mooncurrent Shrine", x: 2390, y: 4040, radius: 760, count: 8, types: ["Tidal Oracle"] },
];

export const SAMURAI_CAMPS: SpawnCamp[] = [
  { name: "Lantern Gate", x: 1180, y: 1870, radius: 800, count: 4, types: ["Sakura Ronin"] },
  { name: "Blossom Walk", x: 2900, y: 850, radius: 800, count: 8, types: ["Petal Archer", "Petal Archer", "Petal Archer", "Petal Regent"] },
  { name: "Bamboo Court", x: 4040, y: 2270, radius: 880, count: 8, types: ["Bamboo Guardian"] },
  { name: "Moonbridge", x: 840, y: 3530, radius: 840, count: 4, types: ["Moonblade Reaper"] },
  { name: "Sakura Shrine", x: 2390, y: 4130, radius: 760, count: 8, types: ["Shrine Oracle"] },
];

export const CLOUDSPIRE_CAMPS: SpawnCamp[] = [
  { name: "Zephyr Landing", x: 1370, y: 1740, radius: 800, count: 4, types: ["Gale Prowler"] },
  { name: "Nimbus Causeway", x: 2990, y: 880, radius: 800, count: 8, types: ["Nimbus Archer", "Nimbus Archer", "Nimbus Archer", "Nimbus Regent"] },
  { name: "Sunvault Bastion", x: 4040, y: 2270, radius: 880, count: 8, types: ["Skyguard Colossus"] },
  { name: "Thunderhead", x: 840, y: 3540, radius: 840, count: 4, types: ["Thunder Reaper"] },
  { name: "Eye of the Storm", x: 2390, y: 4130, radius: 760, count: 8, types: ["Tempest Oracle"] },
];

export const MOONFEN_CAMPS: SpawnCamp[] = [
  { name: "Firefly Landing", x: 1370, y: 1740, radius: 800, count: 4, types: ["Fen Prowler"] },
  { name: "Glowcap Crossing", x: 2990, y: 880, radius: 800, count: 8, types: ["Glowcap Archer", "Glowcap Archer", "Glowcap Archer", "Glowcap Regent"] },
  { name: "Sunken Bulwark", x: 4040, y: 2270, radius: 880, count: 8, types: ["Bog Colossus"] },
  { name: "Moonmire Hollow", x: 840, y: 3540, radius: 840, count: 4, types: ["Moonmire Reaper"] },
  { name: "Wispwater Shrine", x: 2390, y: 4130, radius: 760, count: 8, types: ["Wisp Oracle"] },
];
export const CRYSTAL_HOLLOWS_CAMPS: SpawnCamp[] = [
  { name: "Quartz Landing", x: 1420, y: 1700, radius: 800, count: 4, types: ["Shard Hopper"] },
  { name: "Amethyst Gallery", x: 2880, y: 820, radius: 800, count: 8, types: ["Crystal Spitter", "Crystal Spitter", "Crystal Spitter", "Crystal Regent"] },
  { name: "Geode Bastion", x: 3820, y: 2280, radius: 880, count: 8, types: ["Geode Guardian"] },
  { name: "Prismatic Cut", x: 880, y: 3310, radius: 840, count: 4, types: ["Prism Reaver"] },
  { name: "Resonant Vault", x: 2390, y: 4010, radius: 760, count: 8, types: ["Hollow Oracle"] },
];
export const CLOCKWORK_RUINS_CAMPS: SpawnCamp[] = [
  { name: "Foundry Gate", x: 1420, y: 1700, radius: 800, count: 4, types: ["Gear Prowler"] },
  { name: "Rivet Arcade", x: 2880, y: 820, radius: 800, count: 8, types: ["Rivet Spitter", "Rivet Spitter", "Rivet Spitter", "Gear Regent"] },
  { name: "Ironworks", x: 3820, y: 2280, radius: 880, count: 8, types: ["Iron Guardian"] },
  { name: "Scrap Yard", x: 880, y: 3310, radius: 840, count: 4, types: ["Scrap Reaver"] },
  { name: "Dynamo Vault", x: 2390, y: 4010, radius: 760, count: 8, types: ["Spark Oracle"] },
];
export const DUSKFALL_ORCHARD_CAMPS: SpawnCamp[] = [
  { name: "Lantern Landing", x: 1420, y: 1700, radius: 800, count: 4, types: ["Gourd Prowler"] },
  { name: "Seedling Rows", x: 2880, y: 820, radius: 800, count: 8, types: ["Seed Spitter", "Seed Spitter", "Seed Spitter", "Harvest Regent"] },
  { name: "Hollow Trunk", x: 3820, y: 2280, radius: 880, count: 8, types: ["Husk Guardian"] },
  { name: "Briar Patch", x: 880, y: 3310, radius: 840, count: 4, types: ["Thorn Reaver"] },
  { name: "Harvest Shrine", x: 2390, y: 4010, radius: 760, count: 8, types: ["Harvest Oracle"] },
];
export const NEON_BASTION_CAMPS: SpawnCamp[] = [
  { name: "Circuit Gate", x: 1320, y: 1650, radius: 700, count: 4, types: ["Circuit Prowler"] },
  { name: "Pulse Arcade", x: 2900, y: 760, radius: 700, count: 8, types: ["Pulse Spitter", "Pulse Spitter", "Pulse Spitter", "Voltage Regent"] },
  { name: "Relay Station", x: 3500, y: 2450, radius: 760, count: 8, types: ["Relay Guardian"] },
  { name: "Arc Foundry", x: 910, y: 3110, radius: 700, count: 4, types: ["Arc Reaver"] },
  { name: "Signal Core", x: 2290, y: 3820, radius: 660, count: 8, types: ["Signal Oracle"] },
];
export const VERDANT_CATACOMBS_CAMPS: SpawnCamp[] = [
  { name: "Rootfall Vestibule", x: 1330, y: 1620, radius: 680, count: 4, types: ["Mossbound Stalker"] },
  { name: "Luminous Gallery", x: 2730, y: 1010, radius: 720, count: 8, types: ["Spore Slinger", "Spore Slinger", "Spore Slinger", "Mycelial Regent"] },
  { name: "Ossuary Vault", x: 3590, y: 2380, radius: 780, count: 8, types: ["Ossuary Guardian"] },
  { name: "Briar Sepulcher", x: 990, y: 3190, radius: 700, count: 4, types: ["Briar Reaver"] },
  { name: "Mycelium Sanctum", x: 2550, y: 3570, radius: 680, count: 8, types: ["Crypt Oracle"] },
];
export const ION_CITADEL_CAMPS: SpawnCamp[] = [
  { name: "Shield Gate", x: 1330, y: 1610, radius: 680, count: 4, types: ["Ion Patrol"] },
  { name: "Capacitor Court", x: 2760, y: 980, radius: 720, count: 8, types: ["Capacitor Gunner", "Capacitor Gunner", "Capacitor Gunner", "Citadel Marshal"] },
  { name: "Armored Rampart", x: 3550, y: 2430, radius: 800, count: 8, types: ["Bastion Defender"] },
  { name: "Flux Assembly", x: 1020, y: 3150, radius: 720, count: 4, types: ["Flux Enforcer"] },
  { name: "Reactor Annex", x: 2530, y: 3700, radius: 660, count: 8, types: ["Reactor Warden"] },
];
export const EMBER_FOUNDRY_CAMPS: SpawnCamp[] = [
  { name: "Slag Gate", x: 1280, y: 1520, radius: 680, count: 4, types: ["Slag Bruiser"] },
  { name: "Crucible Yard", x: 2780, y: 960, radius: 720, count: 8, types: ["Cinder Lobber", "Cinder Lobber", "Cinder Lobber", "Forge Captain"] },
  { name: "Iron Rampart", x: 3640, y: 2400, radius: 800, count: 8, types: ["Anvil Guard"] },
  { name: "Bellows Pit", x: 980, y: 3180, radius: 720, count: 4, types: ["Smelter Reaver"] },
  { name: "Molten Annex", x: 2460, y: 3720, radius: 660, count: 8, types: ["Furnace Warden"] },
];
export const CRIMSON_KEEP_CAMPS: SpawnCamp[] = [
  { name: "Crimson Gate", x: 1290, y: 1560, radius: 680, count: 4, types: ["Keep Stalker"] },
  { name: "Rose Cloister", x: 2790, y: 950, radius: 720, count: 8, types: ["Bramble Caster", "Bramble Caster", "Bramble Caster", "Thorn Regent"] },
  { name: "Blood Nave", x: 3620, y: 2420, radius: 800, count: 8, types: ["Bastion Knight"] },
  { name: "Dread Gallery", x: 980, y: 3200, radius: 720, count: 4, types: ["Scarlet Reaver"] },
  { name: "Reliquary Court", x: 2480, y: 3710, radius: 660, count: 8, types: ["Sanguine Warden"] },
];
export const SUNKEN_REEF_CAMPS: SpawnCamp[] = [
  { name: "Coral Gate", x: 1310, y: 1580, radius: 680, count: 4, types: ["Trench Skitterer"] },
  { name: "Tidepool Basin", x: 2760, y: 980, radius: 720, count: 8, types: ["Brine Spitter", "Brine Spitter", "Brine Spitter", "Reef Sovereign"] },
  { name: "Barnacle Shelf", x: 3590, y: 2440, radius: 800, count: 8, types: ["Shellback Guard"] },
  { name: "Sunken Vault", x: 1010, y: 3170, radius: 720, count: 4, types: ["Abyss Reaver"] },
  { name: "Deep Alcove", x: 2510, y: 3690, radius: 660, count: 8, types: ["Kelp Warden"] },
];
export const STORM_PEAK_CAMPS: SpawnCamp[] = [
  { name: "Gale Pass", x: 1300, y: 1560, radius: 680, count: 4, types: ["Squall Fang"] },
  { name: "Cloud Ridge", x: 2770, y: 960, radius: 720, count: 8, types: ["Bolt Spitter", "Bolt Spitter", "Bolt Spitter", "Thunder Marshal"] },
  { name: "Basalt Spire", x: 3610, y: 2410, radius: 800, count: 8, types: ["Crag Defender"] },
  { name: "Tempest Ledge", x: 990, y: 3190, radius: 720, count: 4, types: ["Storm Reaver"] },
  { name: "Sky Pillar", x: 2490, y: 3710, radius: 660, count: 8, types: ["Volt Warden"] },
];
export const STARFALL_SANCTUM_CAMPS: SpawnCamp[] = [
  { name: "Starlight Gate", x: 1310, y: 1570, radius: 680, count: 4, types: ["Astral Runner"] },
  { name: "Comet Court", x: 2780, y: 970, radius: 720, count: 8, types: ["Nova Slinger", "Nova Slinger", "Nova Slinger", "Star Regent"] },
  { name: "Eclipse Hall", x: 3600, y: 2420, radius: 800, count: 8, types: ["Obsidian Guard"] },
  { name: "Nebula Walk", x: 1000, y: 3180, radius: 720, count: 4, types: ["Void Reaver"] },
  { name: "Sanctum Vault", x: 2500, y: 3700, radius: 660, count: 8, types: ["Celestial Warden"] },
];
export const PYRAMID_VALLEY_CAMPS: SpawnCamp[] = [
  { name: "West Tomb", x: 1450, y: 1450, radius: 580, count: 4, types: ["Sand Crawler"] },
  { name: "Sun Gate", x: 3650, y: 940, radius: 710, count: 8, types: ["Sand Spitter", "Sand Spitter", "Sand Spitter", "Dune Prince"] },
  { name: "Buried Court", x: 850, y: 3370, radius: 690, count: 8, types: ["Tomb Guard"] },
  { name: "East Temple", x: 4040, y: 2410, radius: 560, count: 4, types: ["Sun Slinger"] },
  { name: "Royal Vault", x: 2350, y: 3890, radius: 700, count: 8, types: ["Temple Keeper"] },
];
export const COPPER_CANYON_CAMPS: SpawnCamp[] = [
  { name: "East Cut", x: 3730, y: 2220, radius: 580, count: 4, types: ["Dust Charger"] },
  { name: "Dry Wash", x: 960, y: 2430, radius: 710, count: 8, types: ["Flint Tosser", "Flint Tosser", "Flint Tosser", "Pit Foreman"] },
  { name: "High Trestle", x: 2940, y: 740, radius: 690, count: 8, types: ["Copperhide"] },
  { name: "Tailings", x: 1860, y: 3880, radius: 560, count: 4, types: ["Ridge Breaker"] },
  { name: "Red Mesa", x: 980, y: 780, radius: 700, count: 8, types: ["Ore Keeper"] },
];
export const MIRROR_GLACIER_CAMPS: SpawnCamp[] = [
  { name: "North Shelf", x: 2330, y: 780, radius: 580, count: 4, types: ["Ice Drifter"] },
  { name: "Blue Fissure", x: 910, y: 3670, radius: 710, count: 8, types: ["Hail Thrower", "Hail Thrower", "Hail Thrower", "Winter Herald"] },
  { name: "Frozen Falls", x: 3850, y: 1770, radius: 690, count: 8, types: ["Frost Shell"] },
  { name: "Glacial Tongue", x: 2450, y: 3920, radius: 560, count: 4, types: ["Sleet Hunter"] },
  { name: "Mirror Lake", x: 850, y: 1480, radius: 700, count: 8, types: ["Snow Keeper"] },
];
export const LANTERN_GROVE_CAMPS: SpawnCamp[] = [
  { name: "South Arbor", x: 2120, y: 3790, radius: 580, count: 4, types: ["Briar Bud"] },
  { name: "Paper Bridge", x: 2130, y: 840, radius: 710, count: 8, types: ["Pollen Spitter", "Pollen Spitter", "Pollen Spitter", "Bloom Queen"] },
  { name: "Lotus Court", x: 3880, y: 950, radius: 690, count: 8, types: ["Bark Shield"] },
  { name: "Silk Gate", x: 750, y: 2140, radius: 560, count: 4, types: ["Petal Dancer"] },
  { name: "Peach Terrace", x: 3880, y: 2490, radius: 700, count: 8, types: ["Lotus Tender"] },
];
export const ECLIPSE_VAULT_CAMPS: SpawnCamp[] = [
  { name: "Inner Seal", x: 990, y: 2440, radius: 580, count: 4, types: ["Dusk Watcher"] },
  { name: "Moon Dial", x: 3820, y: 1790, radius: 710, count: 8, types: ["Shadow Eye", "Shadow Eye", "Shadow Eye", "Eclipse Seer"] },
  { name: "Outer Seal", x: 1260, y: 3950, radius: 690, count: 8, types: ["Onyx Shell"] },
  { name: "Dark Lens", x: 2220, y: 790, radius: 560, count: 4, types: ["Night Hunter"] },
  { name: "West Archive", x: 700, y: 860, radius: 700, count: 8, types: ["Moon Keeper"] },
];
