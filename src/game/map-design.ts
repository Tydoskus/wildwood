import { FRONTIER_THEMES } from "./frontier-themes";
import { generateMap, isProceduralMap } from "../../shared/procedural-maps";
import { isGuildHallMap } from "../../shared/guild-hall";
import { isGuildCrossingMap } from "../../shared/guild-crossing";
import { isDungeonMap } from "../../shared/dungeon";
import storedMapDesigns from "../../shared/map-designs.json";
import type { MapId, SpawnCamp, WorldDecor, WorldPath } from "./world";

export const MAP_DECOR_TYPES = [
  "tree",
  "grass",
  "petal",
  "cherryPetal",
  "cactus",
  "rock",
  "desertGrass",
  "snowPine",
  "snowTuft",
  "station",
  "lavaPool",
  "lavaRock",
  "charredTree",
  "coral",
  "shell",
  "cloud",
  "skyShard",
  "gear",
  "pumpkin",
  "glowMushroom",
  "lilyPad",
] as const;

export type MapDecorType = typeof MAP_DECOR_TYPES[number];

export type MapVisualTheme = {
  ground: string;
  path: string;
  pathDetail: string;
  decorColors: Partial<Record<MapDecorType, string[]>>;
};

export type MapDesignPortal = {
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  destination: string;
};

export type MapDesignGameplay = {
  arrival: { x: number; y: number };
  boss: { x: number; y: number };
  bootsPickup?: { x: number; y: number };
  portals: MapDesignPortal[];
};

export type SavedMapDesign = {
  id: string;
  name: string;
  templateId: string;
  status: "live" | "draft";
  updatedAt: string;
  theme: MapVisualTheme;
  paths: WorldPath[];
  decor: WorldDecor[];
  spawnCamps: SpawnCamp[];
  gameplay: MapDesignGameplay;
  gameplayEdited?: boolean;
};

type StoredMapDesignDocument = {
  schemaVersion: number;
  maps: Record<string, SavedMapDesign>;
  drafts: Record<string, SavedMapDesign>;
};

const document = storedMapDesigns as unknown as StoredMapDesignDocument;
const resolvedThemeCache = new Map<string, MapVisualTheme>();

function frontierTheme({ ground, path, glow }: { ground: string; path: string; glow: string }): MapVisualTheme {
  return { ground, path, pathDetail: glow + "38", decorColors: { rock: [path, ground], skyShard: [glow, path] } };
}

const DEFAULT_MAP_THEMES: Record<MapId, MapVisualTheme> = {
  first_steps: { ground: "#31945b", path: "#8b6551", pathDetail: "rgba(68,38,29,.12)", decorColors: {} },
  home_exterior: { ground: "#3c7953", path: "#b6a381", pathDetail: "rgba(68,38,29,.12)", decorColors: {} },
  // ForestVillage's own meadow green, the colour the Town's village ground fades out to.
  endless_forest: { ground: "#61864e", path: "#b89070", pathDetail: "rgba(120,80,50,.15)", decorColors: {} },
  town: { ground: "#61864e", path: "#b89070", pathDetail: "rgba(120,80,50,.15)", decorColors: {} },
  // Tutorial Forest in the dark: its layout under a violet night.
  soul_dimension: { ground: "#1f1733", path: "#3b2b55", pathDetail: "rgba(170,120,255,.12)", decorColors: { grass: ["#2c2147", "#31264f"], petal: ["#c48cff", "#8f6bd6", "#6fd2ff"], rock: ["#3d3358", "#2f2846"] } },
  tutorial_forest: {
    ground: "#31945b",
    path: "#8b6551",
    pathDetail: "rgba(68,38,29,.12)",
    decorColors: {
      grass: ["#267f4c", "#237b49"],
      petal: ["#d9f4df", "#f3f0c6", "#ccebea"],
    },
  },
  beginner_desert: {
    ground: "#d9a95f",
    path: "#c48b4b",
    pathDetail: "rgba(111,65,32,.15)",
    decorColors: {
      cactus: ["#3f8050", "#245a36", "#70a961"],
      rock: ["#79543d", "#b77b4b"],
      desertGrass: ["#a28a43", "#8b7b3d"],
    },
  },
  intermediate_snowlands: {
    ground: "#bfddeb",
    path: "#8fb7d0",
    pathDetail: "rgba(61,104,137,.18)",
    decorColors: {
      snowTuft: ["rgba(221,242,255,.76)", "rgba(255,255,255,.78)"],
    },
  },
  advanced_lava_wastes: {
    ground: "#f5b255",
    path: "#df754b",
    pathDetail: "rgba(104,31,26,.24)",
    decorColors: {},
  },
  infernal_depths: {
    ground: "#100e17",
    path: "#261a26",
    pathDetail: "rgba(138,70,76,.2)",
    decorColors: {},
  },
  water_reach: {
    ground: "#238c9a",
    path: "#d5c58e",
    pathDetail: "rgba(255,248,198,.26)",
    decorColors: {
      coral: ["#ff7f87", "#f2a15f", "#b47be8"],
      shell: ["#f0bed0", "#f6d9b8"],
    },
  },
  samurai_garden: {
    ground: "#78a76f",
    path: "#d9c8ae",
    pathDetail: "rgba(102,69,75,.2)",
    decorColors: {
      tree: ["#f47fb2", "#ff94c2", "#e96ca7"],
      cherryPetal: ["#ffd0e5", "#ff9fc9", "#f477ad", "#fff0f7"],
    },
  },
  cloudspire: {
    ground: "#537eac",
    path: "#dbe7ef",
    pathDetail: "rgba(52,76,122,.24)",
    decorColors: {
      cloud: ["rgba(214,239,255,.82)", "rgba(235,248,255,.86)"],
      skyShard: ["#8de5ff", "#f3d778", "#c9b8ff"],
    },
  },
  moonfen: {
    ground: "#174f50",
    path: "#607d6b",
    pathDetail: "rgba(190,255,224,.18)",
    decorColors: {
      glowMushroom: ["#7b54c7", "#9b68e3", "#5f46ad", "#b174df"],
      lilyPad: ["#3a8e68", "#45a66f"],
    },
  },
  crystal_hollows: {
    ground: "#303347",
    path: "#626781",
    pathDetail: "rgba(207,217,255,.2)",
    decorColors: {
      skyShard: ["#85e7ec", "#c0a1f3", "#f1c790"],
      rock: ["#4c526b", "#64627c", "#526477", "#706879"],
    },
  }, clockwork_ruins: {
    ground: "#333c3d",
    path: "#897250",
    pathDetail: "rgba(245,207,117,.2)",
    decorColors: {
      gear: ["#b58b47", "#839695", "#cfad63"],
      rock: ["#4c526b", "#64627c", "#526477", "#706879"],
    },
  }, duskfall_orchard: {
    ground: "#29263e",
    path: "#68506b",
    pathDetail: "rgba(248,174,86,.18)",
    decorColors: {
      pumpkin: ["#df8139", "#b95935", "#e5a855"],
      rock: ["#4c526b", "#64627c", "#526477", "#706879"],
    },
  }, neon_bastion: {
    ground: "#101528",
    path: "#23324b",
    pathDetail: "rgba(65,245,255,.35)",
    decorColors: {
      skyShard: ["#4ef7ff", "#ff4cdb", "#8a79ff"],
      gear: ["#ff4cdb", "#4ef7ff", "#8a79ff"],
      rock: ["#1b2540", "#263250", "#222f48", "#303354"],
    },
  }, verdant_catacombs: {
    ground: "#172d25",
    path: "#51655a", pathDetail: "rgba(195,223,189,.18)",
    decorColors: { glowMushroom: ["#76eec4", "#b9f1ab", "#5fcbd0"], rock: ["#4a6052", "#63766b", "#89937b"], tree: ["#274731", "#355c3a", "#53764a"] },
  }, ion_citadel: {
    ground: "#102832", path: "#345563", pathDetail: "rgba(105,255,177,.14)",
    decorColors: {
      skyShard: ["#69ffb1", "#a6ffd1", "#5dcde0"],
      gear: ["#486e7d", "#385464", "#81a5ae"],
      rock: ["#25424f", "#315563", "#42606c", "#284450"],
    },
  }, ember_foundry: {
    ground: "#262226", path: "#433b40", pathDetail: "rgba(255,126,56,.22)",
    decorColors: {
      gear: ["#8c5f3b", "#645659", "#c87b42"],
      rock: ["#3a3338", "#4a3c3a", "#2e282d", "#5c3d32"],
    },
  }, crimson_keep: {
    ground: "#281b25", path: "#4d3a48", pathDetail: "rgba(217,59,92,.22)",
    decorColors: {
      skyShard: ["#d93b5c", "#ff7592", "#9e2442"],
      rock: ["#3c2c38", "#4d3544", "#2f202c", "#583444"],
    },
  }, sunken_reef: {
    ground: "#173742", path: "#4e7578", pathDetail: "rgba(75,232,216,.24)",
    decorColors: {
      coral: ["#4be8d8", "#74b8e8", "#e88b9c"],
      glowMushroom: ["#38d9c8", "#72f5e6", "#4aa8d8", "#8affec"],
      rock: ["#224854", "#2c5b66", "#1a3c47", "#366973"],
    },
  }, storm_peak: {
    ground: "#242c3b", path: "#4a556a", pathDetail: "rgba(126,184,255,.24)",
    decorColors: {
      skyShard: ["#7eb8ff", "#b8dcff", "#9b8cff"],
      rock: ["#333e52", "#404d66", "#283142", "#4b5973"],
    },
  }, starfall_sanctum: {
    ground: "#1a1930", path: "#353458", pathDetail: "rgba(232,196,106,.24)",
    decorColors: {
      skyShard: ["#b598ff", "#e8c46a", "#82b4ff"],
      glowMushroom: ["#8f72e8", "#b99eff", "#6b88f2", "#e8c46a"],
      rock: ["#282647", "#322f59", "#201e3b", "#3c3766"],
    },
  },
  pyramid_valley: frontierTheme(FRONTIER_THEMES.pyramid_valley),
  copper_canyon: frontierTheme(FRONTIER_THEMES.copper_canyon),
  mirror_glacier: frontierTheme(FRONTIER_THEMES.mirror_glacier),
  lantern_grove: frontierTheme(FRONTIER_THEMES.lantern_grove),
  eclipse_vault: frontierTheme(FRONTIER_THEMES.eclipse_vault),
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function savedMapDesign(mapId: string): SavedMapDesign | null {
  const saved = document.maps?.[mapId];
  return saved?.status === "live" ? clone(saved) : null;
}

export function storedDraftMapDesigns() {
  return clone(document.drafts ?? {});
}

export function savedMapName(mapId: string) {
  const saved = document.maps?.[mapId];
  return saved?.status === "live" && saved.name ? saved.name : null;
}

/** Every guild hall's: the courtyard's grass round its baked ground. */
const GUILD_HALL_THEME: MapVisualTheme = { ground: "#54783c", path: "#b89070", pathDetail: "rgba(120,80,50,.15)", decorColors: {} };
/** Every Glass Crossing's: deep midnight chasm under the glowing crystal bridge. */
const GUILD_CROSSING_THEME: MapVisualTheme = { ground: "#09121e", path: "#1e3246", pathDetail: "rgba(95,227,214,.2)", decorColors: {} };

/** The cave under the forest: rock, and the packed earth its floor is painted in (dungeon-ground.ts). */
const DUNGEON_THEME: MapVisualTheme = { ground: "#1d1613", path: "#7b6150", pathDetail: "rgba(40,26,20,.3)", decorColors: {} };

/**
 * Maps drawn with ForestVillage's trees and grass (pack-forest.ts) sit on its meadow green and road, as the
 * Town's countryside does: the pack's olive grass clashed with the old bright ground. This wins over a saved theme.
 */
const PACK_NATURE_GROUND: Partial<Record<MapId, Pick<MapVisualTheme, "ground" | "path" | "pathDetail">>> = {
  tutorial_forest: { ground: DEFAULT_MAP_THEMES.town.ground, path: DEFAULT_MAP_THEMES.town.path, pathDetail: DEFAULT_MAP_THEMES.town.pathDetail },
};

export function mapVisualTheme(mapId: MapId): MapVisualTheme {
  const cached = resolvedThemeCache.get(mapId);
  if (cached) return cached;
  if (isGuildHallMap(mapId)) return GUILD_HALL_THEME;
  if (isGuildCrossingMap(mapId)) return GUILD_CROSSING_THEME;
  if (isDungeonMap(mapId)) return DUNGEON_THEME;
  if (isProceduralMap(mapId)) {
    const palette = generateMap(mapId).palette;
    const theme = { ...palette, decorColors: { grass: [palette.accent], rock: [palette.pathDetail, palette.path] } };
    if (resolvedThemeCache.size >= 48) resolvedThemeCache.delete(resolvedThemeCache.keys().next().value!);
    resolvedThemeCache.set(mapId, theme);
    return theme;
  }
  const defaults = DEFAULT_MAP_THEMES[mapId];
  const saved = document.maps?.[mapId]?.status === "live" ? document.maps[mapId].theme : null;
  const resolved = !saved ? clone(defaults) : {
    ground: saved.ground || defaults.ground,
    path: saved.path || defaults.path,
    pathDetail: saved.pathDetail || defaults.pathDetail,
    decorColors: { ...clone(defaults.decorColors), ...clone(saved.decorColors ?? {}) },
  };
  Object.assign(resolved, PACK_NATURE_GROUND[mapId]);
  resolvedThemeCache.set(mapId, resolved);
  return resolved;
}

export function decorPaletteColor(
  theme: MapVisualTheme,
  type: MapDecorType,
  variant: number,
  fallback: readonly string[],
) {
  const colors = theme.decorColors[type];
  const palette = colors?.length ? colors : fallback;
  return palette[Math.abs(Math.trunc(variant)) % palette.length];
}
