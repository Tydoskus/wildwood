import { mkdirSync } from "node:fs";
import sharp from "sharp";

/**
 * Draws the Rootbound Hollow's four foes: the forest's slimes, grown through by roots. One sheet each, 8 frames by
 * 3 rows (idle, walk, attack), at twice its units (src/game/enemy-atlases/dungeon-foes.mjs reads them back). The cave's
 * mouth and the roots across its tunnel are drawn here too (src/game/runtime/dungeon/dungeon-render.ts).
 */
const OUT = "public/assets/wildstat/enemies/rootbound";
const LINE = "#161616", BODY = "#57eb7d", SHADE = "#42d46a", SHINE = "#b2ffc6";
const ROOT = "#a9713f", ROOT_DARK = "#7d4e2a", GOLD = "#ffe14d";
const n = value => Number(value.toFixed(2));

/** A slime's outline, its base at y 0. */
const blob = (w, h) => `M${n(-w)} ${n(-h * .34)}C${n(-w)} ${n(-h * .78)} ${n(-w * .56)} ${n(-h)} 0 ${n(-h)}C${n(w * .56)} ${n(-h)} ${n(w)} ${n(-h * .78)} ${n(w)} ${n(-h * .34)}C${n(w)} ${n(-h * .04)} ${n(w * .62)} 0 0 0C${n(-w * .62)} 0 ${n(-w)} ${n(-h * .04)} ${n(-w)} ${n(-h * .34)}Z`;
/** A tapering root along points: the outline, then the wood. */
function root(points, wide, color = ROOT, line = 5) {
  const d = `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}`;
  const [a, b, c] = points, curve = points.length === 3 ? `M${n(a[0])} ${n(a[1])}Q${n(b[0])} ${n(b[1])} ${n(c[0])} ${n(c[1])}` : d;
  const stroke = (width, paint) => `<path d="${curve}" fill="none" stroke="${paint}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return { back: stroke(wide + line * 2, LINE), front: stroke(wide, color) };
}
const roots = list => list.map(r => r.back).join("") + list.map(r => r.front).join("");
const body = (w, h, fill = BODY, shade = SHADE, shine = SHINE, line = 5.4) =>
  `<path d="${blob(w, h)}" fill="${fill}" stroke="${LINE}" stroke-width="${line * 2}" stroke-linejoin="round"/><path d="${blob(w, h)}" fill="${fill}"/>`
  + `<ellipse cx="0" cy="${n(-h * .2)}" rx="${n(w * .72)}" ry="${n(h * .13)}" fill="${shade}"/>`
  + `<circle cx="${n(-w * .3)}" cy="${n(-h * .76)}" r="${n(w * .13)}" fill="${shine}"/>`;
/** Eyes and mouth, looking right. `mood`: calm, angry or shut. */
function face(x, y, s, mood, eye = "#050505") {
  const brow = mood === "angry" ? `<path d="M${n(x - 13 * s)} ${n(y - 9 * s)}L${n(x - 4 * s)} ${n(y - 4 * s)}M${n(x + 13 * s)} ${n(y - 9 * s)}L${n(x + 4 * s)} ${n(y - 4 * s)}" stroke="${LINE}" stroke-width="${n(3.4 * s)}" stroke-linecap="round"/>` : "";
  const eyes = mood === "shut" ? `<path d="M${n(x - 13 * s)} ${n(y)}h${n(8 * s)}M${n(x + 5 * s)} ${n(y)}h${n(8 * s)}" stroke="${LINE}" stroke-width="${n(3.6 * s)}" stroke-linecap="round"/>`
    : `<ellipse cx="${n(x - 9 * s)}" cy="${n(y)}" rx="${n(4.2 * s)}" ry="${n(5.2 * s)}" fill="${eye}"/><ellipse cx="${n(x + 9 * s)}" cy="${n(y)}" rx="${n(4.2 * s)}" ry="${n(5.2 * s)}" fill="${eye}"/>`;
  return eyes + brow + `<path d="M${n(x - 3.4 * s)} ${n(y + 7 * s)}h${n(6.8 * s)}" stroke="${LINE}" stroke-width="${n(3.8 * s)}" stroke-linecap="round"/>`;
}
const leaf = (x, y, turn, size, color = "#8fe05a") =>
  `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(turn)}) scale(${size})"><path d="M0 0C4 -9 15 -11 22 -4C16 5 6 6 0 0Z" fill="${color}" stroke="${LINE}" stroke-width="4.4" stroke-linejoin="round"/></g>`;

const FOES = {
  rootling: { frame: 128, base: 108, draw({ sway, mood }) {
    const w = 31, h = 50;
    const horns = [root([[-10, -h + 6], [-19, -h - 10], [-13 + sway, -h - 22]], 6), root([[9, -h + 6], [21, -h - 7], [29 + sway, -h - 17]], 6),
      root([[17, -h - 4], [15, -h - 12], [10 + sway, -h - 15]], 4)];
    const feet = [root([[-24, -9], [-37, -10], [-41, 0]], 7), root([[24, -9], [38, -11], [43, 0]], 7)];
    return roots(horns) + leaf(-13 + sway, -h - 22, -28, .62) + body(w, h)
      + `<path d="M-30 -16Q-14 -8 2 -15T31 -13" fill="none" stroke="${LINE}" stroke-width="11" stroke-linecap="round"/><path d="M-30 -16Q-14 -8 2 -15T31 -13" fill="none" stroke="${ROOT}" stroke-width="5.6" stroke-linecap="round"/>`
      + roots(feet) + face(9, -31, .84, mood);
  } },
  barkback: { frame: 128, base: 110, draw({ sway, mood }) {
    const w = 38, h = 53;
    const plate = "M-43 -15C-47 -48 -31 -68 0 -68C20 -68 33 -58 37 -46C22 -49 12 -45 9 -35C7 -26 -1 -19 -13 -16C-23 -13 -34 -12 -43 -15Z";
    return roots([root([[-25, -60], [-33, -72], [-27 + sway, -80]], 7), root([[2, -65], [5, -77], [16 + sway, -81]], 7)]) + leaf(16 + sway, -81, 6, .66)
      + body(w, h) + `<path d="${plate}" fill="${ROOT}" stroke="${LINE}" stroke-width="5.4" stroke-linejoin="round"/>`
      + `<path d="M-34 -24C-35 -42 -27 -54 -12 -60M-20 -22C-20 -38 -10 -50 8 -57M-39 -34L-24 -30M-28 -50L-13 -43M-8 -62L2 -53" fill="none" stroke="${ROOT_DARK}" stroke-width="4.4" stroke-linecap="round"/>`
      + roots([root([[-30, -8], [-42, -8], [-47, 0]], 8), root([[29, -7], [42, -8], [47, 0]], 8)]) + face(21, -30, .82, mood);
  } },
  sporecap: { frame: 128, base: 108, draw({ sway, mood, swell }) {
    const w = 25, h = 44, s = 1 + swell * .16;
    const cap = "M-41 0C-43 -26 -22 -41 2 -41C28 -41 45 -24 42 0C26 9 -24 9 -41 0Z";
    return roots([root([[-19, -7], [-29, -8], [-33, 0]], 6), root([[19, -7], [30, -8], [34, 0]], 6)]) + body(w, h) + face(8, -21, .78, mood)
      + `<g transform="translate(${n(sway * .5)} ${-h + 10}) rotate(${n(sway * 1.1)}) scale(${n(s)})"><path d="${cap}" fill="#c76bd6" stroke="${LINE}" stroke-width="${n(5.4 / s)}" stroke-linejoin="round"/>`
      + `<path d="M-37 -1C-22 6 22 6 38 -1C40 -8 -40 -8 -37 -1Z" fill="#9b47ad"/><ellipse cx="-17" cy="-22" rx="8" ry="6.6" fill="#f6d5fb"/><ellipse cx="11" cy="-29" rx="6.6" ry="5" fill="#f6d5fb"/><ellipse cx="26" cy="-13" rx="6" ry="5.4" fill="#f6d5fb"/><ellipse cx="0" cy="-12" rx="4.4" ry="3.6" fill="#f6d5fb"/></g>`;
  } },
  king: { frame: 248, base: 202, draw({ sway, mood, swell }) {
    const w = 66, h = 100;
    const crown = `<g transform="translate(${n(-6 + sway * .4)} ${-h + 5}) rotate(${n(-9 + sway * .6)})"><path d="M-23 0L-27 -24L-13 -14L-1 -31L11 -14L25 -23L21 0Z" fill="${GOLD}" stroke="${LINE}" stroke-width="6" stroke-linejoin="round"/><circle cx="-1" cy="-9" r="4" fill="#ff6a5c"/></g>`;
    const arms = [root([[-52, -46], [-88, -62 - swell * 26], [-84 + sway, -20 - swell * 72]], 15, ROOT, 5.6), root([[52, -46], [89, -62 - swell * 26], [86 + sway, -20 - swell * 72]], 15, ROOT, 5.6)];
    const top = [root([[-36, -h + 16], [-56, -h - 12], [-42 + sway, -h - 32]], 10, ROOT, 5.6), root([[34, -h + 18], [55, -h - 8], [45 + sway, -h - 30]], 10, ROOT, 5.6), root([[-48, -h], [-62, -h - 2], [-68 + sway, -h - 14]], 7, ROOT, 5.6)];
    const wrap = "M-65 -34C-38 -18 -20 -46 6 -30S50 -20 66 -38M-58 -66C-44 -52 -36 -66 -24 -84M60 -62C48 -58 46 -72 34 -84";
    return roots(top) + leaf(-42 + sway, -h - 32, -40, .9) + leaf(45 + sway, -h - 30, -8, .9) + roots(arms)
      + body(w, h, "#4fd06b", "#37b557", "#a8f7bb", 6) + `<path d="${wrap}" fill="none" stroke="${LINE}" stroke-width="22" stroke-linecap="round"/><path d="${wrap}" fill="none" stroke="${ROOT}" stroke-width="11.5" stroke-linecap="round"/><path d="${wrap}" fill="none" stroke="${ROOT_DARK}" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="9 13"/>`
      + crown + roots([root([[-46, -12], [-70, -14], [-80, 0]], 14, ROOT, 5.6), root([[-14, -6], [-18, 4], [-30, 6]], 10, ROOT, 5.6), root([[46, -12], [70, -14], [80, 0]], 14, ROOT, 5.6)])
      + `<circle cx="-1" cy="-46" r="9" fill="#f2a33c" opacity=".55"/><circle cx="45" cy="-46" r="9" fill="#f2a33c" opacity=".55"/>` + face(22, -58, 1.5, mood, "#2a0c00")
      + `<circle cx="9.5" cy="-59.5" r="2.8" fill="#ffb347"/><circle cx="36.5" cy="-59.5" r="2.8" fill="#ffb347"/>`;
  } },
};

/** Squash, lift and lean for each of the 8 frames of a row. */
const POSES = {
  idle: i => { const t = Math.sin(i / 8 * Math.PI * 2); return { sx: 1 + t * .025, sy: 1 - t * .03, lift: 0, lean: 0, sway: t * 1.6, swell: 0, mood: i === 6 ? "shut" : "calm" }; },
  walk: i => { const up = Math.max(0, Math.sin(i / 8 * Math.PI * 2)), down = Math.max(0, -Math.sin(i / 8 * Math.PI * 2)); return { sx: 1 - up * .07 + down * .09, sy: 1 + up * .09 - down * .1, lift: up * 9, lean: 4, sway: -up * 3 + down * 3, swell: 0, mood: "angry" }; },
  // Six frames gathering itself, two letting go.
  attack: i => i < 6 ? { sx: 1 + i * .026, sy: 1 - i * .036, lift: 0, lean: -i * 1.1, sway: i % 2 ? 1.6 : -1.6, swell: i / 5, mood: "angry" }
    : { sx: i === 6 ? .9 : .97, sy: i === 6 ? 1.16 : 1.05, lift: i === 6 ? 7 : 1, lean: i === 6 ? 12 : 5, sway: -4, swell: i === 6 ? .3 : 0, mood: "angry" },
};

mkdirSync(OUT, { recursive: true });
for (const [name, foe] of Object.entries(FOES)) {
  const { frame, base } = foe, calm = name === "king" ? "angry" : "calm";
  const cells = Object.values(POSES).flatMap((pose, row) => Array.from({ length: 8 }, (_, i) => {
    const p = pose(i), mood = p.mood === "calm" ? calm : p.mood;
    return `<svg x="${i * frame}" y="${row * frame}" width="${frame}" height="${frame}" viewBox="0 0 ${frame} ${frame}"><g transform="translate(${frame / 2} ${n(base - p.lift)}) skewX(${n(-p.lean)}) scale(${n(p.sx)} ${n(p.sy)})">${foe.draw({ ...p, mood })}</g></svg>`;
  }));
  const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${frame * 8}" height="${frame * 3}">${cells.join("")}</svg>`;
  const info = await sharp(Buffer.from(sheet), { density: 144 }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/${name}.webp`);
  console.log(`${name} ${info.width}x${info.height} ${Math.round(info.size / 1024)} KiB`);
}

const PLACES = "public/assets/wildstat/dungeon";
const rock = (d, fill) => `<path d="${d}" fill="${fill}" stroke="${LINE}" stroke-width="7" stroke-linejoin="round"/>`;
const line = (d, color, width) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const moss = (x, y, w) => `<path d="M${x - w} ${y}C${x - w} ${y - w * .7} ${x + w} ${y - w * .7} ${x + w} ${y}C${x + w * .6} ${y + 8} ${x + w * .3} ${y - 2} ${x} ${y + 7}C${x - w * .4} ${y + 14} ${x - w * .7} ${y} ${x - w} ${y}Z" fill="#4fae5d" stroke="${LINE}" stroke-width="5" stroke-linejoin="round"/>`;

/** 300 x 250, its opening's sill at (150, 226). */
const mouth = rock("M14 226C2 190 12 150 34 132C32 96 62 66 92 64C108 30 150 16 182 34C216 28 250 54 256 88C286 100 300 140 288 170C300 192 296 214 286 226Z", "#8a7f7a")
  + `<path d="M34 132C48 122 60 124 72 132M92 64C98 78 110 84 122 82M182 34C176 48 184 58 198 60M256 88C242 92 236 102 240 114M288 170C274 166 262 172 258 184" fill="none" stroke="#5f5652" stroke-width="6" stroke-linecap="round"/>`
  + `<path d="M22 226C18 200 22 186 34 176C40 190 36 212 40 226ZM268 226C262 206 268 190 278 184C290 200 290 216 286 226Z" fill="#6e6460"/>`
  + rock("M82 226C74 168 96 112 150 110C204 112 226 168 218 226Z", "#120d0c") + `<path d="M98 226C94 178 112 134 150 132C188 134 206 178 202 226Z" fill="#070504"/>`
  + `<ellipse cx="128" cy="176" rx="4.6" ry="6" fill="#ffb347"/><ellipse cx="146" cy="176" rx="4.6" ry="6" fill="#ffb347"/>`
  + roots([root([[84, 230], [62, 164], [98, 118]], 15, ROOT, 6), root([[216, 230], [240, 160], [200, 116]], 15, ROOT, 6), root([[96, 118], [150, 82], [204, 118]], 17, ROOT, 6),
    root([[132, 100], [128, 124], [140, 142]], 8, ROOT, 5), root([[176, 102], [184, 124], [174, 150]], 8, ROOT, 5), root([[80, 226], [58, 222], [44, 236]], 12, ROOT, 6), root([[220, 226], [244, 222], [258, 236]], 12, ROOT, 6)])
  + moss(112, 64, 30) + moss(232, 92, 24) + moss(44, 140, 20) + leaf(98, 112, -140, .9) + leaf(206, 112, -30, .9);
/** 340 x 190: roots grown across the tunnel. */
const barrier = roots([root([[14, 40], [110, 88], [326, 60]], 24, ROOT_DARK, 6), root([[10, 128], [150, 70], [330, 140]], 24, ROOT_DARK, 6), root([[70, 176], [92, 90], [60, 16]], 20, ROOT, 6), root([[266, 178], [240, 90], [284, 14]], 20, ROOT, 6)])
  + roots([root([[14, 92], [170, 140], [326, 98]], 27, ROOT, 6), root([[150, 176], [184, 90], [150, 18]], 20, ROOT, 6), root([[200, 180], [150, 100], [214, 20]], 16, ROOT, 6)])
  + line("M40 100Q170 140 300 104", ROOT_DARK, 4) + [[96, 104], [206, 126], [262, 72], [140, 58]].map(([x, y]) => `<path d="M${x - 8} ${y}L${x} ${y - 24}L${x + 8} ${y}Z" fill="#e6d3a5" stroke="${LINE}" stroke-width="5" stroke-linejoin="round"/>`).join("") + leaf(60, 18, -60, .9) + leaf(284, 16, -20, .9);
mkdirSync(PLACES, { recursive: true });
for (const [name, w, h, art] of [["cave-mouth", 300, 250, mouth], ["root-gate", 340, 190, barrier]]) {
  const info = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g transform="translate(${w * .04} ${h * .04}) scale(.92)">${art}</g></svg>`), { density: 144 }).webp({ lossless: true, effort: 6 }).toFile(`${PLACES}/${name}.webp`);
  console.log(`${name} ${info.width}x${info.height} ${Math.round(info.size / 1024)} KiB`);
}

/**
 * The Rootbound Crown as worn, on the other hats' 118 x 106 canvas. The head under it spans x 31 to 89 there, its eyes
 * start at y 55 and it faces right; the other hats are plain shapes with one thick outline. CROWN_DROP rests the band
 * on the brow, where their lower edges sit.
 */
const inked = (d, fill, width = 4.8) => `<path d="${d}" fill="${fill}"${width ? ` stroke="${LINE}" stroke-width="${width}" stroke-linejoin="round"` : ""}/>`;
const CROWN_DROP = 6;
const crownShape = "M34 47L29 21L44 30L53 10L65 28L79 9L84 29L93 21L88 47Q62 56 34 47Z";
const crown = inked(crownShape, "#ffd34d") + inked("M34 47L29 21L44 30L53 10L56 15Q49 34 50 51Q41 50 34 47Z", "#eda92f", 0) + inked(crownShape, "none")
  + inked("M33 40Q62 50 90 40L89 48Q62 58 34 48Z", ROOT) + `<circle cx="70" cy="35" r="4.6" fill="#ff5a4d" stroke="${LINE}" stroke-width="3.6"/>`
  + leaf(38, 44, 170, .8) + leaf(37, 43, 232, .75);
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="118" height="106"><g transform="translate(0 ${CROWN_DROP})">${crown}</g></svg>`)).webp({ lossless: true, effort: 6 }).toFile("public/assets/wildstat/player-parts/rootbound-crown.webp");
