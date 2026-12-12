import type { FrontierMapId } from "./frontier-layouts";

// Shared by travel previews, the map editor and the static terrain worker.
export const FRONTIER_THEMES = {
  pyramid_valley: { ground: "#b47440", path: "#e0ad68", glow: "#62e0d2" },
  copper_canyon: { ground: "#482927", path: "#9e5d41", glow: "#ffa35e" },
  mirror_glacier: { ground: "#23445f", path: "#6c9db8", glow: "#a2f5ff" },
  lantern_grove: { ground: "#30243b", path: "#76505e", glow: "#ff9eae" },
  eclipse_vault: { ground: "#191529", path: "#514067", glow: "#dbafff" },
} as const satisfies Record<FrontierMapId, { ground: string; path: string; glow: string }>;
