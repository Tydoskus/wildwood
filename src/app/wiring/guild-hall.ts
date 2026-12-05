import { EMPTY_GUILD_HALL_LEVELS, guildHallGuildId, guildHallMapId, isGuildHallMap, type GuildHallLevels, type GuildHallPart } from "../../../shared/guild-hall";
import { guildCrossingGuildId, guildCrossingMapId, type CrossingChoice, type GuildCrossingSnapshot } from "../../../shared/guild-crossing";
import type { GuildPreview, GuildSnapshot } from "../../../shared/guilds";
import { guildEmblemFor } from "../../game/guild-emblems";
import { guildHallShown } from "../../game/guild-hall";
import { createGuildHallWindow } from "../../ui/guild-hall-window";
import type { MapId } from "../../game/world";
import { guildHallCameraRegion } from "../../game/guild-hall";
import type { Camera } from "../../game/runtime/render/camera";
import { createGuildHallRuntime, type GuildHallSource } from "../../game/runtime/guild-hall/guild-hall-runtime";
import { createGuildCrossingRuntime } from "../../game/runtime/guild-crossing/guild-crossing-runtime";

export type GuildHallCoop = GuildHallSource & {
  localIdentity?: () => string | undefined;
  upgradeGuildHall?: (part: GuildHallPart) => Promise<boolean>;
  correctMovementPosition?: (x: number, y: number, force?: boolean) => void;
  guild?: {
    loadGuild: () => Promise<GuildSnapshot>;
    loadGuildPreview?: (guildId: string) => Promise<GuildPreview>;
    loadCrossing: () => Promise<GuildCrossingSnapshot | null>;
    stepCrossing: (expectedStep: number, side: CrossingChoice) => Promise<GuildCrossingSnapshot | null>;
  };
};

type VisitedHall = {
  guildId: string;
  name: string;
  emblem?: number;
  fund: number;
  levels: GuildHallLevels;
  supplies: { food: number; ore: number; wood: number; goal: number };
};

/**
 * Guild halls as the composition root sees them: the runtime that runs a hall
 * (either the player's own or another guild's hall being visited), and the
 * Guild Hall window (its upgrade board inside, and the way in from Home and
 * the Guild window).
 */
export function createGuildHall(deps: Omit<Parameters<typeof createGuildHallRuntime>[0], "source" | "openBoard" | "loadEmblem"> & {
  source: () => GuildHallCoop | null | undefined;
  travel: (mapId: MapId) => Promise<boolean>;
  camera: Camera;
  showMessage?: (text: string, color?: string) => void;
}) {
  // In a hall the camera keeps to the player's side of its door: the wood outdoors, the great hall's dark indoors.
  deps.camera.keepTo = x => isGuildHallMap(deps.currentMapId()) ? guildHallCameraRegion(x) : null;
  let guild: { name: string; emblem?: number; canUpgrade: boolean } | null = null;
  let visitedHall: VisitedHall | null = null;
  let windowMode: "own" | "board" = "own";

  const activeHallId = () => {
    const id = guildHallGuildId(deps.currentMapId());
    return id !== null ? String(id) : null;
  };
  const isVisiting = () => {
    const active = activeHallId();
    if (!active) return false;
    return active !== deps.source()?.guildHall?.()?.guildId;
  };

  async function loadGuild() {
    const snapshot = await deps.source()?.guild?.loadGuild();
    const me = deps.source()?.localIdentity?.() ?? "";
    const found = snapshot?.guild;
    if (found?.supplies && !isVisiting()) {
      guildHallShown.supplies = {
        food: found.supplies.food,
        ore: found.supplies.ore,
        wood: found.supplies.wood,
        goal: found.supplies.goal,
      };
    }
    guild = found ? { name: found.name, emblem: found.emblem, canUpgrade: found.leader === me || found.vicePresident === me || found.steward === me } : null;
    return guild;
  }

  async function loadVisitedHall(guildId: string): Promise<VisitedHall | null> {
    const preview = await deps.source()?.guild?.loadGuildPreview?.(guildId);
    if (!preview) return null;
    const supplies = preview.supplies ?? { food: 0, ore: 0, wood: 0, goal: 100 };
    visitedHall = {
      guildId,
      name: preview.name,
      emblem: preview.emblem,
      fund: preview.hall?.fund ?? 0,
      levels: preview.hall?.levels ?? EMPTY_GUILD_HALL_LEVELS,
      supplies,
    };
    if (activeHallId() === guildId) guildHallShown.supplies = { ...supplies };
    return visitedHall;
  }

  /** The player's own guild's hall map, or null without a guild. */
  const hallMap = () => {
    const id = deps.source()?.guildHall?.()?.guildId;
    return id ? guildHallMapId(id) as MapId : null;
  };

  const window = createGuildHallWindow({
    state: () => {
      const active = activeHallId();
      const own = deps.source()?.guildHall?.() ?? null;
      if (windowMode === "board" && active && active !== own?.guildId) {
        const visited = visitedHall?.guildId === active ? visitedHall : null;
        return {
          guild: visited ? { name: visited.name, emblem: visited.emblem, canUpgrade: false } : null,
          fund: visited?.fund ?? 0,
          levels: visited?.levels ?? EMPTY_GUILD_HALL_LEVELS,
          inHall: true,
          visiting: true,
        };
      }
      return {
        guild: own ? guild : null,
        fund: own?.fund ?? 0,
        levels: own?.levels ?? EMPTY_GUILD_HALL_LEVELS,
        inHall: Boolean(own && active === own.guildId),
        visiting: false,
      };
    },
    refresh: async () => {
      const active = activeHallId();
      const own = deps.source()?.guildHall?.() ?? null;
      if (windowMode === "board" && active && active !== own?.guildId) await loadVisitedHall(active);
      else await loadGuild();
    },
    upgrade: async part => Boolean(await deps.source()?.upgradeGuildHall?.(part)),
    enter: async () => { const map = hallMap(); return map ? deps.travel(map) : false; },
    pause: () => {},
    clearInput: deps.clearInput,
  });

  const hallSource = (): GuildHallSource | null | undefined => {
    const current = deps.source();
    if (!current) return current;
    const active = activeHallId();
    const own = current.guildHall?.() ?? null;
    if (!active || own?.guildId === active) return current;
    const visited = visitedHall?.guildId === active ? visitedHall : null;
    return {
      ...current,
      guildHall: () => ({
        guildId: active,
        fund: visited?.fund ?? 0,
        levels: visited?.levels ?? EMPTY_GUILD_HALL_LEVELS,
      }),
    };
  };

  const runtime = createGuildHallRuntime({
    ...deps,
    source: hallSource,
    openBoard: () => { windowMode = "board"; window.open(); },
    loadEmblem: async (mapId: string) => {
      const id = guildHallGuildId(mapId);
      const guildId = id !== null ? String(id) : null;
      const ownId = deps.source()?.guildHall?.()?.guildId;
      if (guildId && guildId !== ownId) {
        guildHallShown.isVisitor = true;
        const visited = await loadVisitedHall(guildId);
        if (visited) {
          guildHallShown.supplies = { ...visited.supplies };
          return guildEmblemFor(visited.name, visited.emblem);
        }
        return -1;
      }
      guildHallShown.isVisitor = false;
      const found = await loadGuild();
      return found ? guildEmblemFor(found.name, found.emblem) : -1;
    },
  });

  const crossingRuntime = createGuildCrossingRuntime({
    source: deps.source,
    player: deps.player,
    camera: deps.camera,
    currentMapId: deps.currentMapId,
    travel: deps.travel,
    clearInput: deps.clearInput,
    showMessage: deps.showMessage,
  });

  /** Enters the player's guild's playable Glass Crossing map, resolving the guild ID if needed. */
  async function enterCrossing(explicitGuildId?: string) {
    let id = explicitGuildId || deps.source()?.guildHall?.()?.guildId;
    if (!id) {
      const snap = await deps.source()?.guild?.loadGuild().catch(() => null);
      id = snap?.guild?.id;
    }
    return id ? deps.travel(guildCrossingMapId(id) as MapId) : false;
  }

  /** Teleports into another guild's hall (or own hall), preloading its upgrades & crest first. */
  async function visitHall(guildId: string) {
    if (!/^\d{1,20}$/.test(guildId)) return false;
    const ownId = deps.source()?.guildHall?.()?.guildId;
    if (guildId !== ownId) {
      await loadVisitedHall(guildId).catch(() => null);
    }
    return deps.travel(guildHallMapId(guildId) as MapId);
  }

  return {
    ...runtime,
    guildId: () => runtime.guildId() ?? guildCrossingGuildId(deps.currentMapId()),
    tapCrossing: crossingRuntime.tap,
    blocksFreeMove: crossingRuntime.blocksFreeMove,
    update(dt: number) {
      guildHallShown.isVisitor = isVisiting();
      runtime.update(dt);
      crossingRuntime.update(dt);
    },
    hallMap,
    mapName: () => {
      const active = activeHallId();
      if (!active || active === deps.source()?.guildHall?.()?.guildId) return null;
      return visitedHall?.guildId === active ? `${visitedHall.name} · Guild Hall` : null;
    },
    visitHall,
    enterCrossing,
    openWindow: () => { windowMode = "own"; window.open(); },
    refreshWindow: () => window.refresh(),
  };
}
