import type { SoulFrame } from "./town-village";
import type { SpawnCamp, WorldDecor, WorldPath } from "./world";

type Point = readonly [number, number];
type Layout = {
  width: number;
  routes: readonly (readonly Point[])[];
  props: readonly SoulFrame[];
};

// Centre lines also drive the map guide and the space kept free of standing props.
const layouts = {
  pyramid_valley: {
    width: 176,
    routes: [
      [[850, 3370], [2400, 3370], [2400, 1450], [1450, 1450]],
      [[2400, 2400], [3650, 2400], [3650, 940]],
      [[3650, 2400], [4050, 2400], [4050, 4050]],
      [[2400, 3370], [2400, 3890]],
    ],
    props: [], // All monuments are baked into the sand.
  },
  copper_canyon: {
    width: 182,
    routes: [
      [[980, 780], [3730, 780], [3730, 2400], [960, 2400], [960, 4050], [4050, 4050]],
      [[2400, 2400], [2400, 1660], [1620, 1660]],
    ],
    props: ["Stone_03_Gray", "Stone_07_Gray", "Tree_Stump_02", "Stone_05_Gray"],
  },
  mirror_glacier: {
    width: 206,
    routes: [
      [[850, 1480], [2400, 1480], [2400, 4050], [4050, 4050]],
      [[2400, 1480], [2400, 780]],
      [[2400, 2400], [3850, 2400], [3850, 1770]],
      [[2400, 3090], [910, 3090], [910, 3670]],
    ],
    props: ["Stone_04_Gray", "Mushroom_04_Blue", "Mushroom_05_Blue", "Stone_01_Gray"],
  },
  lantern_grove: {
    width: 164,
    routes: [
      [[750, 2400], [750, 840], [2130, 840], [2130, 1500], [2400, 1500], [2400, 2400], [750, 2400]],
      [[2400, 2400], [3140, 2400], [3140, 950], [3880, 950], [3880, 2400], [3140, 2400]],
      [[1200, 2400], [1200, 3790], [2120, 3790], [2120, 3220], [3140, 3220], [3140, 2400]],
      [[3140, 3220], [3140, 4050], [4050, 4050]],
    ],
    props: ["Birch_01_Green", "Birch_02_Green", "Mushroom_03_Pink", "Small_Tree_03_Green"],
  },
  eclipse_vault: {
    width: 188,
    routes: [
      [[2400, 2400], [2400, 1760], [1580, 1760], [1580, 3100], [3030, 3100],
       [3030, 820], [700, 820], [700, 4050], [4050, 4050]],
      [[3030, 1790], [3820, 1790]],
      [[700, 2440], [990, 2440]],
    ],
    props: ["RuneStone_01", "Stone_02_Gray", "Mushroom_04_Purple", "Mushroom_05_Purple"],
  },
} as const satisfies Record<string, Layout>;

export type FrontierMapId = keyof typeof layouts;

export function createFrontierLayout(id: FrontierMapId, camps: readonly SpawnCamp[]) {
  const { routes, width, props } = layouts[id];
  const paths: WorldPath[] = [];
  for (const route of routes) {
    for (let i = 1; i < route.length; i++) {
      const [x, y] = route[i - 1], [u, v] = route[i];
      paths.push({ x: Math.min(x, u) - width / 2, y: Math.min(y, v) - width / 2,
        w: Math.abs(u - x) + width, h: Math.abs(v - y) + width });
    }
  }

  // Jitter one candidate per cell. All standing scenery shares the nature atlas.
  const decor: WorldDecor[] = [];
  if (!props.length) return { paths, decor };
  let seed = width;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 196; i++) {
    const x = Math.round(250 + (i % 14) * 330 + (random() - .5) * 170);
    const y = Math.round(250 + Math.floor(i / 14) * 330 + (random() - .5) * 170);
    if (Math.hypot(x - 2400, y - 2400) < 560 || Math.hypot(x - 4050, y - 4050) < 800) continue;
    if (paths.some(p => x > p.x - 110 && x < p.x + p.w + 110 && y > p.y - 110 && y < p.y + p.h + 110)) continue;
    if (camps.some(c => Math.hypot(x - c.x, y - c.y) < c.radius + 125)) continue;
    const frame = props[Math.floor(random() * props.length)];
    decor.push({ type: "soulProp", x, y, frame, s: .78 + random() * .34, flip: random() < .5, shadow: false });
  }
  return { paths, decor };
}
