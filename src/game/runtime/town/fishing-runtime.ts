import { fishingTimeFactor } from "../../../../shared/fishing-treasures";
import { fishingTimeFactorWithResearch } from "../../../../shared/utility-research";
import {
  FISH, FISHING_REACH, GUILD_POND_REACH, GUILD_POND_SPOT, fishOpenAt, fishingCatchSeconds, fishingLevel, fishingSpotsAt,
  type Fish, type FishId,
} from "../../../../shared/fishing";
import { GUILD_HALL_BONUSES, GUILD_HALL_POND } from "../../../../shared/guild-hall";
import { TOWN_FEET_OFFSET } from "../../../../shared/town";
import { bagSlotsWithOres, type BagSpace } from "../../../../shared/ore-bag";
import type { ToolId } from "../../../../shared/tools";
import type { PlayerState } from "../types";
import { REJECTED_COLOR } from "./mining-runtime";
import { fishingScene, resetFishingScene } from "./fishing-scene";

/** What fishing needs from the session (fishing-service.ts on the coop API). */
export type FishingSource = {
  localIdentity?: () => string | undefined;
  sessionGeneration?: () => number;
  fishingExperience?: () => number;
  toolLevel?: (tool: ToolId) => number;
  serverBoostMultiplier?: () => number;
  catchFish?: (spot: number, site: number) => Promise<{ ok: boolean; error?: string }>;
  setOnFishCaught?: (callback: ((fish: Fish) => void) | null) => void;
  serverNowMs?: () => number;
  research?: () => { fishingSpeed?: number };
  syncMovementState?: (x: number, y: number, vx: number, vy: number, inputKind?: "keyboard", force?: boolean) => void;
};

/** Each fish's colour, for its catch's line. */
export const FISH_COLORS: Readonly<Record<FishId, string>> = {
  minnow: "#c9d6df", perch: "#e6c84a", bluegill: "#7fc4e0", trout: "#f0a0a6", carp: "#e3a640", eel: "#a8a46a",
  salmon: "#f49c7c", catfish: "#b3aca2", pike: "#9ccc62", lobster: "#ff6b4f", jellyfish: "#e3a0f0", tuna: "#8fb0e0",
  swordfish: "#a9c0d6", anglerfish: "#d8f070", starfish: "#d9b3ff", shark: "#c3cbd2", golden_koi: "#ffd34d",
};
const WATER = "#bfe8ff", LEVEL_UP = "#ffd34d";
/** How near a tap comes to a spot's middle to pick it. */
const TAP_RADIUS = 90;
/** A spot tapped from afar is fished on arrival within this long; after that the tap is forgotten. */
const HEADING_SECONDS = 20;
/** A hint says itself again only after this long, or with other words. */
const HINT_SECONDS = 6;

/**
 * Fishing in play: tap a spot and, standing on the bank within reach, the player fishes it, a catch every
 * fishingCatchSeconds, the server rolling each fish. Tapped from afar, the spot is fished once the player has walked
 * up and stopped. Walking off, or the spot moving on, ends it.
 */
export function createFishingRuntime(deps: {
  playGameSound?: import("../game-sounds").PlayGameSound;
  source: () => FishingSource | null | undefined;
  player: PlayerState;
  equipment?: { equippedHead: string; equippedChest: string };
  message?: (text: string, color: string) => void;
  logPickup?: (label: string, color: string) => void;
  burst?: (x: number, y: number, color: string, count: number, speed: number) => void;
  /** The bag as the server counts it: a new kind of fish needs a free slot (shared/ore-bag.ts). */
  bag?: () => BagSpace | null | undefined;
  /** Non-zero when standing outdoors in a guild hall that owns a Fishing Pond (1 = Koi Pond, 2 = Grand Fishing Pond). */
  guildPondLevel?: () => number;
  /** Stops active click/touch movement when arriving within reach of a tapped fishing spot. */
  clearInput?: () => void;
}) {
  let fishingAt: { spot: number; site: number } | null = null;
  let heading: { spot: number; site: number; left: number } | null = null;
  let elapsed = 0, waiting = false, clock = 0, active = false, movesAtMs = -Infinity, workedOutAt = Infinity, pondMode = false;
  /** The Fishing level last shown, so a catch that raises it says so. */
  let shownLevel = 1;
  let hint = { text: "", at: -Infinity };
  let listeningTo: FishingSource | null = null;
  /** Catches belong to the account and connection that cast for them. */
  let session: { source: FishingSource; identity: string; generation: number } | null = null;

  const now = () => deps.source()?.serverNowMs?.() ?? Date.now();
  const feet = () => ({ x: deps.player.x, y: deps.player.y + TOWN_FEET_OFFSET });
  const pondBonus = () => GUILD_HALL_BONUSES.pond.values[deps.guildPondLevel?.() ?? 0] ?? 0;
  const inReach = (spot: { spot: number; x: number; y: number }) => {
    const at = feet(), reach = spot.spot === GUILD_POND_SPOT ? GUILD_POND_REACH : FISHING_REACH;
    return Math.hypot(spot.x - at.x, spot.y - at.y) <= reach;
  };

  function sameSession(source: FishingSource | null | undefined) {
    return Boolean(source && session?.source === source
      && session.identity === (source.localIdentity?.() ?? "")
      && session.generation === (source.sessionGeneration?.() ?? 0));
  }

  function say(text: string, color: string) {
    if (text === hint.text && clock - hint.at < HINT_SECONDS) return;
    hint = { text, at: clock };
    deps.message?.(text, color);
  }

  function stop() {
    fishingScene.castAge = 0; fishingScene.bite = 0; fishingScene.splash = 0; fishingScene.caughtFish = null;
    fishingAt = null; elapsed = 0; waiting = false;
    fishingScene.fishing = null; fishingScene.rodOut = false;
  }

  function reset() {
    stop(); resetFishingScene();
    listeningTo?.setOnFishCaught?.(null);
    listeningTo = null; session = null; heading = null; movesAtMs = -Infinity; workedOutAt = Infinity;
    hint = { text: "", at: -Infinity };
  }

  /** Where every spot is: the single permanent Guild Pond when in a hall courtyard, else the Town river's roaming spots. */
  function refreshSpots(at: number) {
    const guildPond = (deps.guildPondLevel?.() ?? 0) > 0;
    if (guildPond) {
      if (!pondMode || !fishingScene.spots.length) {
        pondMode = true;
        fishingScene.spots = [{ spot: GUILD_POND_SPOT, site: 0, x: GUILD_HALL_POND.x, y: GUILD_HALL_POND.y }];
      }
      return;
    }
    if (pondMode) { pondMode = false; movesAtMs = -Infinity; }
    if (at < movesAtMs && at >= workedOutAt && fishingScene.spots.length) return;
    const spots = fishingSpotsAt(at);
    fishingScene.spots = spots;
    movesAtMs = Math.min(...spots.map(spot => spot.movesAtMs));
    workedOutAt = at;
  }

  /** A full bag holding none of the fish open: nothing can come in. */
  function bagFull(source: FishingSource) {
    const bag = deps.bag?.();
    if (!bag || bagSlotsWithOres(bag) < bag.capacity) return false;
    return !fishOpenAt(source.fishingExperience?.() ?? 0).some(fish => (bag.ores[fish.id] ?? 0) > 0);
  }

  function listen(source: FishingSource) {
    if (listeningTo === source || !source.setOnFishCaught) return;
    listeningTo = source;
    const started = session;
    source.setOnFishCaught(fish => {
      if (session !== started || !sameSession(deps.source())) return;
      const color = FISH_COLORS[fish.id], boost = source.serverBoostMultiplier?.() ?? 1;
      const bonus = fishingAt?.spot === GUILD_POND_SPOT ? pondBonus() : 0;
      deps.logPickup?.(`+${boost} ${fish.name}`, color);
      deps.playGameSound?.("fish");
      const spot = fishingScene.spots.find(each => each.spot === fishingAt?.spot);
      if (spot) {
        deps.burst?.(spot.x, spot.y - 6, WATER, 14, 110);
        deps.burst?.(spot.x, spot.y - 10, color, 6, 70);
        fishingScene.caughtFish = fish.id;
        fishingScene.splash = 1;
        fishingScene.castAge = 0;
      }
      fishingScene.gain = Math.round(fish.experience * (1 + bonus)) * boost;
      fishingScene.gainLeft = 1;
      const level = fishingLevel(source.fishingExperience?.() ?? 0), opened = FISH.find(each => each.level === level);
      if (level > shownLevel) deps.message?.(opened ? `Fishing Lv ${level}: ${opened.name} can bite now.` : `Fishing Lv ${level}`, LEVEL_UP);
      shownLevel = level;
    });
  }

  function start(source: FishingSource, spot: { spot: number; site: number; x: number; y: number }) {
    heading = null;
    if (bagFull(source)) { fishingScene.blocked = "bag"; say("Your bag is full. Free a slot for your fish.", "#ff9b91"); return; }
    fishingScene.blocked = null;
    fishingAt = { spot: spot.spot, site: spot.site };
    elapsed = 0; waiting = false;
    shownLevel = fishingLevel(source.fishingExperience?.() ?? 0);
    // The server judges reach from where it last heard the player stood: it hears it now.
    source.syncMovementState?.(deps.player.x, deps.player.y, 0, 0, "keyboard", true);
    const at = feet();
    deps.player.facing = Math.atan2(spot.y - at.y, spot.x - at.x);
    fishingScene.fishing = spot.spot;
    fishingScene.rodOut = true;
    say("You cast out your line.", WATER);
  }

  function cast(source: FishingSource, spot: { spot: number; site: number }) {
    waiting = true;
    elapsed = 0;
    const started = session, castAt = fishingAt;
    void (source.catchFish?.(spot.spot, spot.site) ?? Promise.resolve({ ok: false, error: "NOT CONNECTED" })).then(result => {
      if (session !== started || fishingAt !== castAt) return;
      waiting = false;
      if (result.ok) return;
      stop();
      say(result.error ?? "NOT CONNECTED", REJECTED_COLOR);
    });
  }

  /** `here`: in the Town and free to act (not through a door, not falling down a well). */
  function update(dt: number, here: boolean) {
    clock += dt;
    const source = deps.source();
    if (!sameSession(source)) {
      reset();
      if (!source) { active = false; return; }
      session = { source, identity: source.localIdentity?.() ?? "", generation: source.sessionGeneration?.() ?? 0 };
    }
    refreshSpots(now());
    fishingScene.splash = Math.max(0, fishingScene.splash - dt / .9);
    fishingScene.gainLeft = Math.max(0, fishingScene.gainLeft - dt / 1.4);
    fishingScene.experience = source?.fishingExperience?.() ?? 0;
    const rod = source?.toolLevel?.("rod") ?? 0;
    fishingScene.toolLevel = rod;
    active = Boolean(here && source && deps.player.hp > 0);
    if (!active || !source) { stop(); heading = null; fishingScene.wantSpot = null; fishingScene.blocked = null; return; }
    listen(source);
    if (fishingAt) {
      const spot = fishingScene.spots.find(each => each.spot === fishingAt!.spot);
      if (!spot || spot.site !== fishingAt.site) { stop(); say("The fishing spot moved.", WATER); return; }
      if (deps.player.moving || !inReach(spot)) { stop(); return; }
      if (fishingScene.splash === 0) fishingScene.castAge += dt;
      const bonus = spot.spot === GUILD_POND_SPOT ? pondBonus() : 0;
      const duration = fishingCatchSeconds(source.fishingExperience?.() ?? 0, rod)
        * fishingTimeFactor(deps.equipment?.equippedHead, deps.equipment?.equippedChest)
        * fishingTimeFactorWithResearch(source.research?.().fishingSpeed ?? 0) / (1 + bonus);
      if (!waiting) elapsed += dt;
      fishingScene.bite = waiting ? 1 : Math.max(0, 1 - (duration - elapsed) / 1.45);
      if (!waiting && elapsed >= duration) cast(source, spot);
      return;
    }
    if (fishingScene.wantSpot !== null) {
      const wanted = fishingScene.spots.find(each => each.spot === fishingScene.wantSpot);
      fishingScene.wantSpot = null;
      if (wanted && !deps.player.moving && inReach(wanted)) { start(source, wanted); return; }
    }
    if (!heading) return;
    const spot = fishingScene.spots.find(each => each.spot === heading!.spot);
    if ((heading.left -= dt) <= 0 || !spot || spot.site !== heading.site) { heading = null; return; }
    // Start fishing as soon as the player reaches the bank in reach of the tapped spot instead of
    // waiting for click-to-walk to stop (a clicked spot lies inside the blocked water collider, so
    // click-to-walk would otherwise keep sliding against the bank with player.moving === true).
    if (inReach(spot)) {
      deps.clearInput?.();
      deps.player.moving = false;
      start(source, spot);
    }
  }

  /**
   * A tap or click on the world, in world units: true when it picked a spot in reach (fishing starts there, and the
   * click does not walk). A spot out of reach is fished on arrival, and the click walks there as any click does.
   */
  function tap(x: number, y: number) {
    const source = deps.source();
    if (!active || !source?.catchFish) return false;
    let picked: (typeof fishingScene.spots)[number] | null = null, best = Infinity;
    for (const spot of fishingScene.spots) {
      const radius = spot.spot === GUILD_POND_SPOT ? GUILD_HALL_POND.rx + 25 : TAP_RADIUS;
      const distance = Math.hypot(spot.x - x, spot.y - y);
      if (distance <= radius && distance < best) { picked = spot; best = distance; }
    }
    if (!picked) { heading = null; return false; }
    if (fishingAt?.spot === picked.spot) return true;
    if (inReach(picked)) { deps.clearInput?.(); deps.player.moving = false; stop(); start(source, picked); return true; }
    stop();
    heading = { spot: picked.spot, site: picked.site, left: HEADING_SECONDS };
    say("Walk up to the fishing spot to fish it.", WATER);
    return false;
  }

  return {
    update,
    tap,
    /** Clears this session's local fishing and stops listening for its catches. */
    reset,
  };
}
