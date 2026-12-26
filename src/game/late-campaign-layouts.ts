import type { SpawnCamp, WorldDecor, WorldPath } from "./world";

const PORTAL_HUB = { x: 2400, y: 2440 };
const BOSS_ARENA = { x: 4050, y: 4050 };

function hash(seed: number): number {
  let h = (seed | 0) * 1597334677;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function makeClearance(paths: readonly WorldPath[], camps: readonly SpawnCamp[]) {
  return (x: number, y: number, roadPad = 95, campPad = 120) =>
    x > 160 && x < 4640 && y > 160 && y < 4640
    && Math.hypot(x - PORTAL_HUB.x, y - PORTAL_HUB.y) > 540
    && Math.hypot(x - BOSS_ARENA.x, y - BOSS_ARENA.y) > 780
    && !camps.some(c => Math.hypot(x - c.x, y - c.y) < c.radius + campPad)
    && !paths.some(p => x > p.x - roadPad && x < p.x + p.w + roadPad && y > p.y - roadPad && y < p.y + p.h + roadPad);
}

/** Places a clustered Town-grade stone/rune/flora prop group using SOUL_ATLAS (single batched texture). */
function addSoulProp(decor: WorldDecor[], frame: string, x: number, y: number, s: number, shadow = false) {
  decor.push({ type: "soulProp", frame, x: Math.round(x), y: Math.round(y), s, shadow });
}

function addBoulderCluster(
  decor: WorldDecor[],
  x: number,
  y: number,
  seed: number,
  options: {
    stones: readonly string[];
    accents?: readonly string[];
    runeChance?: number;
    staticAccent?: "gear" | "skyShard" | "glowMushroom" | "coral" | "rock";
    staticScale?: number;
  },
) {
  const mainStone = options.stones[Math.floor(hash(seed * 3 + 1) * options.stones.length)];
  const mainScale = 0.72 + hash(seed * 3 + 2) * 0.34;
  addSoulProp(decor, mainStone, x, y, mainScale);

  // Companion smaller stone or biome prop tucked naturally beside the main boulder
  const sideX = x + (hash(seed * 5 + 3) > 0.5 ? 42 : -42) + (hash(seed * 5 + 4) - 0.5) * 18;
  const sideY = y + 14 + (hash(seed * 5 + 5) - 0.5) * 20;
  if (options.runeChance && hash(seed * 7 + 9) < options.runeChance) {
    addSoulProp(decor, "RuneStone_01", sideX, sideY, 0.56 + hash(seed * 7 + 10) * 0.16);
  } else if (options.accents?.length && hash(seed * 7 + 11) < 0.72) {
    const accent = options.accents[Math.floor(hash(seed * 7 + 12) * options.accents.length)];
    addSoulProp(decor, accent, sideX, sideY, 0.78 + hash(seed * 7 + 13) * 0.28);
  }

  if (options.staticAccent && hash(seed * 11 + 17) < 0.58) {
    const ax = x + (hash(seed * 11 + 19) - 0.5) * 86;
    const ay = y + 24 + (hash(seed * 11 + 23) - 0.5) * 26;
    decor.push({
      type: options.staticAccent,
      x: Math.round(ax),
      y: Math.round(ay),
      s: (options.staticScale ?? 1.0) * (0.85 + hash(seed * 11 + 29) * 0.35),
      variant: seed % 4,
    });
  }
}

/** Places ceremonial RuneStones framing the outer rim of the Boss Sanctuary plaza (clear of the arena). */
function addBossSanctuaryRing(decor: WorldDecor[], frame: string, scale: number) {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = BOSS_ARENA.x + Math.cos(a) * 760;
    const y = BOSS_ARENA.y + Math.sin(a) * 760;
    if (x > 160 && x < 4640 && y > 160 && y < 4640) {
      addSoulProp(decor, frame, x, y, scale);
    }
  }
}

/** Map 16 — Ember Foundry: heavy ironworks causeway grid with central crucible hub and foundry approach. */
export function createEmberFoundryLayout(camps: readonly SpawnCamp[]) {
  const paths: WorldPath[] = [
    { x: 520, y: 2300, w: 3760, h: 200 },
    { x: 2300, y: 680, w: 200, h: 3440 },
    { x: 680, y: 840, w: 1820, h: 180 },
    { x: 680, y: 840, w: 180, h: 1660 },
    { x: 2300, y: 680, w: 1460, h: 180 },
    { x: 3580, y: 680, w: 180, h: 3460 },
    { x: 860, y: 3940, w: 2900, h: 180 },
    { x: 3580, y: 3940, w: 620, h: 200 },
  ];
  const decor: WorldDecor[] = [];
  const clear = makeClearance(paths, camps);
  for (let row = 0; row < 15; row++) {
    for (let col = 0; col < 15; col++) {
      const seed = row * 15 + col + 1600;
      const x = 220 + col * 310 + (hash(seed * 2) - 0.5) * 95;
      const y = 220 + row * 310 + (hash(seed * 2 + 1) - 0.5) * 95;
      if (!clear(x, y)) continue;
      addBoulderCluster(decor, x, y, seed, {
        stones: ["Stone_02_Gray", "Stone_03_Gray", "Stone_04_Gray", "Stone_06_Gray"],
        accents: ["Stone_01_Gray", "Stone_05_Gray", "Tree_Log_01", "Tree_Stump_02"],
        runeChance: 0.14,
        staticAccent: seed % 3 === 0 ? "gear" : "rock",
        staticScale: 1.05,
      });
    }
  }
  addBossSanctuaryRing(decor, "RuneStone_01", 0.72);
  return { paths, decor };
}

/** Map 17 — Crimson Keep: gothic grand nave, twin transepts, cloister ring, and citadel keep court. */
export function createCrimsonKeepLayout(camps: readonly SpawnCamp[]) {
  const paths: WorldPath[] = [
    { x: 2300, y: 620, w: 200, h: 3480 },
    { x: 640, y: 2300, w: 3520, h: 200 },
    { x: 640, y: 1220, w: 180, h: 2560 },
    { x: 640, y: 1220, w: 1860, h: 170 },
    { x: 640, y: 3610, w: 3120, h: 170 },
    { x: 3590, y: 1120, w: 170, h: 2980 },
    { x: 2300, y: 1120, w: 1460, h: 170 },
    { x: 3590, y: 3930, w: 620, h: 200 },
  ];
  const decor: WorldDecor[] = [];
  const clear = makeClearance(paths, camps);
  for (let row = 0; row < 15; row++) {
    for (let col = 0; col < 15; col++) {
      const seed = row * 15 + col + 1700;
      const x = 210 + col * 310 + (hash(seed * 2) - 0.5) * 90;
      const y = 210 + row * 310 + (hash(seed * 2 + 1) - 0.5) * 90;
      if (!clear(x, y)) continue;
      addBoulderCluster(decor, x, y, seed, {
        stones: ["Stone_03_Gray", "Stone_04_Gray", "Stone_07_Gray", "Stone_02_Gray"],
        accents: ["Stone_01_Gray", "Mushroom_01_Pink", "Mushroom_02_Pink", "Tree_Stump_01"],
        runeChance: 0.24,
        staticAccent: seed % 2 === 0 ? "skyShard" : "rock",
        staticScale: 1.15,
      });
    }
  }
  addBossSanctuaryRing(decor, "RuneStone_01", 0.78);
  // The keep's rubble has no collision. Walk across it without swapping depth with it.
  for (const item of decor) if (item.type === "soulProp") item.ground = true;
  return { paths, decor };
}

/** Map 18 — Sunken Reef: stepped coral causeways, sunken amphitheater loops, and abyssal trench approach. */
export function createSunkenReefLayout(camps: readonly SpawnCamp[]) {
  const paths: WorldPath[] = [
    { x: 760, y: 2300, w: 3240, h: 200 },
    { x: 2300, y: 740, w: 200, h: 3260 },
    { x: 760, y: 1100, w: 180, h: 2660 },
    { x: 760, y: 1100, w: 1740, h: 180 },
    { x: 2300, y: 740, w: 1520, h: 180 },
    { x: 3640, y: 740, w: 180, h: 3400 },
    { x: 760, y: 3580, w: 3060, h: 180 },
    { x: 3640, y: 3940, w: 560, h: 200 },
  ];
  const decor: WorldDecor[] = [];
  const clear = makeClearance(paths, camps);
  for (let row = 0; row < 15; row++) {
    for (let col = 0; col < 15; col++) {
      const seed = row * 15 + col + 1800;
      const x = 220 + col * 310 + (hash(seed * 2) - 0.5) * 100;
      const y = 220 + row * 310 + (hash(seed * 2 + 1) - 0.5) * 100;
      if (!clear(x, y)) continue;
      addBoulderCluster(decor, x, y, seed, {
        stones: ["Stone_02_Gray", "Stone_04_Gray", "Stone_05_Gray", "Stone_06_Gray"],
        accents: ["Mushroom_06_Mint", "Mushroom_04_Blue", "Mushroom_05_Blue", "Stone_01_Gray"],
        runeChance: 0.16,
        staticAccent: seed % 2 === 0 ? "coral" : "glowMushroom",
        staticScale: 1.25,
      });
    }
  }
  addBossSanctuaryRing(decor, "RuneStone_01", 0.72);
  return { paths, decor };
}

/** Map 19 — Storm Peak: high-altitude ridge switchbacks, lightning conduit roads, and summit plateau. */
export function createStormPeakLayout(camps: readonly SpawnCamp[]) {
  const paths: WorldPath[] = [
    { x: 2300, y: 640, w: 200, h: 3420 },
    { x: 600, y: 2300, w: 3600, h: 200 },
    { x: 600, y: 980, w: 180, h: 1520 },
    { x: 600, y: 980, w: 1900, h: 180 },
    { x: 2300, y: 640, w: 1460, h: 180 },
    { x: 3580, y: 640, w: 180, h: 3500 },
    { x: 960, y: 3860, w: 2800, h: 180 },
    { x: 960, y: 2300, w: 180, h: 1740 },
    { x: 3580, y: 3940, w: 620, h: 200 },
  ];
  const decor: WorldDecor[] = [];
  const clear = makeClearance(paths, camps);
  for (let row = 0; row < 15; row++) {
    for (let col = 0; col < 15; col++) {
      const seed = row * 15 + col + 1900;
      const x = 215 + col * 310 + (hash(seed * 2) - 0.5) * 95;
      const y = 215 + row * 310 + (hash(seed * 2 + 1) - 0.5) * 95;
      if (!clear(x, y)) continue;
      addBoulderCluster(decor, x, y, seed, {
        stones: ["Stone_02_Gray", "Stone_03_Gray", "Stone_04_Gray", "Stone_07_Gray"],
        accents: ["Stone_05_Gray", "Stone_06_Gray", "Mushroom_04_Blue", "Mushroom_05_Blue"],
        runeChance: 0.22,
        staticAccent: "skyShard",
        staticScale: 1.45,
      });
    }
  }
  addBossSanctuaryRing(decor, "RuneStone_01", 0.76);
  return { paths, decor };
}

/** Map 20 — Starfall Sanctum: grand celestial axial avenues, concentric outer cloister, and gilded starlit sanctum. */
export function createStarfallSanctumLayout(camps: readonly SpawnCamp[]) {
  const paths: WorldPath[] = [
    { x: 2290, y: 580, w: 220, h: 3580 },
    { x: 580, y: 2290, w: 3640, h: 220 },
    { x: 780, y: 780, w: 3140, h: 180 },
    { x: 780, y: 780, w: 180, h: 3140 },
    { x: 3740, y: 780, w: 180, h: 3360 },
    { x: 780, y: 3740, w: 3140, h: 180 },
    { x: 3740, y: 3940, w: 460, h: 220 },
  ];
  const decor: WorldDecor[] = [];
  const clear = makeClearance(paths, camps);
  for (let row = 0; row < 15; row++) {
    for (let col = 0; col < 15; col++) {
      const seed = row * 15 + col + 2000;
      const x = 210 + col * 310 + (hash(seed * 2) - 0.5) * 90;
      const y = 210 + row * 310 + (hash(seed * 2 + 1) - 0.5) * 90;
      if (!clear(x, y)) continue;
      addBoulderCluster(decor, x, y, seed, {
        stones: ["Stone_03_Gray", "Stone_04_Gray", "Stone_07_Gray", "Stone_02_Gray"],
        accents: ["Mushroom_04_Purple", "Mushroom_05_Purple", "Mushroom_04_Blue", "Stone_01_Gray"],
        runeChance: 0.30,
        staticAccent: seed % 2 === 0 ? "skyShard" : "glowMushroom",
        staticScale: 1.5,
      });
    }
  }
  addBossSanctuaryRing(decor, "RuneStone_01", 0.85);
  return { paths, decor };
}
