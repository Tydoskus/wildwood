import type { MapId, WorldPath } from "../world";
import type { PlayGameSound } from "./game-sounds";

type Cue = Parameters<PlayGameSound>[0];
type Landscape = readonly [Extract<Cue, `step-${string}`>, Extract<Cue, `air-${string}`>];
const forest: Landscape = ["step-grass", "air-leaves"];
const desert: Landscape = ["step-sand", "air-dunes"];
const snow: Landscape = ["step-snow", "air-ice"];
const fires: Landscape = ["step-stone", "air-fire"];
const cave: Landscape = ["step-stone", "air-cavern"];
const coast: Landscape = ["step-water", "air-surf"];
const night: Landscape = ["step-grass", "air-night"];
const landscapes: Partial<Record<MapId, Landscape>> = {
  dragon_field: snow,
  town: ["step-stone", "air-leaves"], tutorial_forest: forest, beginner_desert: desert,
  intermediate_snowlands: snow, advanced_lava_wastes: fires, infernal_depths: fires,
  water_reach: coast, samurai_garden: forest, cloudspire: ["step-stone", "air-ice"],
  moonfen: ["step-water", "air-night"], crystal_hollows: cave, clockwork_ruins: cave,
  duskfall_orchard: night, neon_bastion: cave, verdant_catacombs: ["step-grass", "air-cavern"],
  ion_citadel: cave, ember_foundry: fires, crimson_keep: ["step-stone", "air-night"],
  sunken_reef: coast, storm_peak: snow, starfall_sanctum: ["step-stone", "air-ice"],
  pyramid_valley: desert, copper_canyon: ["step-stone", "air-dunes"], mirror_glacier: snow,
  lantern_grove: night, eclipse_vault: cave,
};

// Use simulation time so a paused game never schedules a backlog of sounds.
export function createWorldSounds(play: PlayGameSound, paths: WorldPath[]) {
  let map: MapId | undefined;
  let untilAir = 0, distance = 0, sinceStep = 0;
  return (id: MapId, dt: number, x: number, y: number, travel: number) => {
    if (id !== map) {
      map = id;
      distance = sinceStep = 0;
      untilAir = 1.8 + Math.random() * 2;
    }
    if (dt <= 0 || dt > .25 || globalThis.document?.hidden) {
      distance = 0;
      return;
    }
    untilAir -= dt;
    if (untilAir <= 0) {
      play((landscapes[id] ?? forest)[1]);
      untilAir = 13 + Math.random() * 12;
    }
    sinceStep += dt;
    if (travel <= 0) {
      distance = 0;
      return;
    }
    distance += travel;
    if (distance < 72 || sinceStep < .21) return;
    distance = (distance - 72) % 72;
    sinceStep = 0;
    const surface = (landscapes[id] ?? forest)[0];
    // Only test road rectangles at footfall, never for remote players.
    const paved = surface !== "step-stone" && paths.some(p =>
      x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h);
    play(paved ? "step-stone" : surface);
  };
}
