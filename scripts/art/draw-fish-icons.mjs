// Draws the fish bag icons in VectorCraft: thick dark outline, each true to its species' build, fins and markings.
// Writes public/assets/wildstat/fish/<id>.webp (256 x 256); an optional path also writes a preview sheet.
//
//   node scripts/art/draw-fish-icons.mjs [preview.png]
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";
import { drawAll, fill, INK, limbs, part, ring, stroke } from "./vectorcraft.mjs";

const OUT = resolve(import.meta.dirname, "../../public/assets/wildstat/fish");
const SIZE = 256, SCALE = 6, BOARD = 176, TILT = -10;

// ---- Shared pieces, on a 128-unit square with the fish facing right ----

/** A smooth fill from `y0` down to `y1`: `[offset, colour]` stops. */
const shade = (y0, y1, ...stops) => ({ gradient: { kind: "linear", start: [64, y0], end: [64, y1], stops: stops.map(([offset, color]) => ({ offset, color })) } });
const dots = (list, color) => list.map(([x, y, rx, ry]) => fill(ring(x, y, rx, ry), color));
const eye = (x, y, r, iris = "#e8c65a") => [fill(ring(x, y, r), iris, 2.6), fill(ring(x + r * .08, y, r * .58), "#0b0d0f"), fill(ring(x + r * .3, y - r * .32, r * .24), "#ffffff")];
/** Fin rays fanning from the base segment to the edge segment. */
const rays = ([ax, ay], [bx, by], [cx, cy], [dx, dy], n) => Array.from({ length: n }, (_, i) => {
  const t = (i + .5) / n, at = (from, to) => from + (to - from) * t;
  return `M${at(ax, bx).toFixed(1)} ${at(ay, by).toFixed(1)} L${at(cx, dx).toFixed(1)} ${at(cy, dy).toFixed(1)}`;
}).join(" ");
const fin = (d, color, rayColor, lines, extra = []) => part(d, color, [...(lines ? [stroke(lines, rayColor, 1.5)] : []), ...extra], 3.4);
/** A forked tail from the body's end at (x, y): `long` back, `half` its spread, `notch` how deep the fork starts (1 is square). */
function tail(x, y, long, half, notch, color, rayColor, root = 4.5, extra = []) {
  const tip = x - long, fork = x - long * notch;
  return fin(`M${x + 4} ${y - root} C${x - long * .3} ${y - root - 1} ${x - long * .7} ${y - half * .72} ${tip} ${y - half} C${tip + long * .1} ${y - half * .5} ${fork} ${y - half * .22} ${fork} ${y} C${fork} ${y + half * .22} ${tip + long * .1} ${y + half * .5} ${tip} ${y + half} C${x - long * .7} ${y + half * .72} ${x - long * .3} ${y + root + 1} ${x + 4} ${y + root} Z`,
    color, rayColor, `${rays([x, y - 3], [x, y], [tip + 2, y - half + 3], [fork, y], 5)} ${rays([x, y], [x, y + 3], [fork, y], [tip + 2, y + half - 3], 5)}`, extra);
}
/** The outline round the whole fish, under its parts. */
const under = pieces => pieces.map(d => ({ d, fill: INK, line: 8 }));
/** A gill cover's line, kept inside the body. */
const gill = (d, color, width) => ({ ...stroke(d, color, width), onBody: true });
/** The head's own colour over the body's, with its marks. */
const head = (d, color, marks = []) => [fill(d, color), ...marks].map(each => ({ ...each, onBody: true }));
/** Fins behind, the body with its marks, then what lies on top. */
const swimmer = (back, body, color, marks, front) => [...under([...back.map(each => each.clip), body]), ...back,
  part(body, color, [...marks, ...front.filter(each => each.onBody)], 3.6), ...front.filter(each => !each.onBody)];
/** The net of scales between two x and two y. */
const scales = (x0, x1, y0, y1, step, color, width = 1.5) => {
  const list = [];
  for (let y = y0, row = 0; y <= y1; y += step * .62, row++) for (let x = x0 + (row % 2) * step / 2; x <= x1; x += step) list.push(`M${x.toFixed(1)} ${(y - step * .6).toFixed(1)} Q${(x - step * .7).toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${(y + step * .6).toFixed(1)}`);
  return stroke(list.join(" "), color, width);
};

/** The carp family's shape, the koi's too: a deep body, a dorsal running half its back, two pairs of barbels. */
function carp({ body, fins, ray, net, cover, lip, barbel, iris, long = 0 }) {
  const shape = "M121 72 C117 62 108 52 98 46 C88 38 74 35 62 38 C48 42 38 51 26 58 L26 71 C40 80 54 91 74 92 C94 93 112 86 121 72 Z";
  return swimmer([
    tail(28, 64.5, 25 + long, 26 + long, .52, fins, ray, 6),
    fin(`M84 40 C81 ${25 - long} 73 ${20 - long} 66 23 C54 27 44 34 ${33 - long} 38 C35 44 36 48 34 54 Z`, fins, ray, rays([84, 42], [38, 54], [74, 20 - long], [34 - long, 40], 11)),
    fin(`M54 86 C50 98 ${43 - long} ${104 + long} ${35 - long} ${103 + long} C38 95 39 88 38 78 Z`, fins, ray, rays([54, 86], [40, 80], [46, 104 + long], [36 - long, 102 + long], 5)),
    fin(`M76 90 C73 102 ${66 - long} ${108 + long} ${57 - long} ${107 + long} C60 99 61 94 61 88 Z`, fins, ray, rays([75, 90], [62, 90], [68, 108 + long], [58 - long, 106 + long], 5))], shape, body, [
    scales(32, 96, 40, 92, 9, net), stroke("M26 64 Q60 64 96 66", net, 1.6)], [
    ...head("M99 46 C110 53 118 63 121 72 C115 81 107 87 97 89 Q88 68 99 46 Z", body, []), gill("M98 47 Q87 68 97 89", cover, 2.8), stroke("M105 78 Q100 84 98 82", cover, 1.8),
    fin(`M94 82 C86 82 ${77 - long} 88 ${72 - long} 98 C84 100 95 94 99 87 Z`, fins, ray, rays([95, 83], [98, 88], [76 - long, 91], [77 - long, 98], 5)),
    ...eye(107, 63, 4.8, iris), stroke("M121 73 Q117 77 112 76", INK, 2.8), stroke("M120 73 Q117.5 75.5 114 75", lip, 1.2),
    ...["M117 77 Q119 83 116 88", "M111 78 Q111 83 107 86"].flatMap(d => [stroke(d, INK, 4.4), stroke(d, barbel, 1.8)])]);
}

const fish = {
  // Slender and silver, one dark stripe from snout to tail.
  minnow: { shapes: (() => {
    const body = "M121 64 C113 56 100 50 84 49 C64 48 44 55 28 60 L28 68 C44 74 62 80 82 80 C100 79 113 73 121 64 Z", fins = "#b9c3b4", ray = "#8a967f";
    return swimmer([tail(29, 64, 23, 19, .5, fins, ray), fin("M72 51 C70 40 62 33 53 33 C54 41 54 47 53 53 Z", fins, ray, rays([72, 52], [54, 53], [66, 35], [54, 34], 6)),
      fin("M68 79 C66 88 60 93 53 93 C55 87 56 83 55 78 Z", fins, ray, rays([67, 79], [56, 78], [62, 92], [54, 92], 4)), fin("M48 76 C46 85 40 90 33 89 C35 83 35 77 35 71 Z", fins, ray, rays([47, 76], [36, 72], [41, 89], [34, 88], 4))],
    body, shade(48, 80, [0, "#6f7a4c"], [.3, "#a6ad7c"], [.46, "#dfe6e0"], [.75, "#ffffff"], [1, "#c3ced0"]), [
      scales(34, 94, 52, 78, 6.6, "#b4beb2", 1), stroke("M22 64 Q70 60 124 63", "#3f473a", 3.4), stroke("M30 60.5 Q68 56 96 58", "#e6d98a", 1.6)], [
      gill("M97 52 Q90 65 97 77", "#68745f", 2.4), fin("M94 69 C87 69 80 72 76 78 C84 80 92 77 96 73 Z", fins, ray, rays([94, 70], [95, 73], [79, 74], [79, 78], 4)), ...eye(107, 60, 5.4, "#f2eccb"), stroke("M120 65 Q115 68 111 67", INK, 2.4)]);
  })() },

  // European perch: a high back, two dorsals, the first spiny with a black spot, dark bars and red lower fins.
  perch: { shapes: (() => {
    const body = "M121 69 C115 60 106 52 96 45 C86 37 74 35 64 38 C50 43 38 53 26 60 L26 71 C38 78 54 89 74 90 C96 91 113 82 121 69 Z", red = "#e8502a", ray = "#a62f16";
    return swimmer([tail(28, 65.5, 23, 21, .72, "#df5a2c", ray, 5),
      fin("M94 45 L91 26 L85 31 L82 18 L76 24 L72 15 L67 23 L62 17 L59 27 L54 24 L53 45 Z", "#8c9560", "#565f34", "M90 28 L89 44 M82 20 L82 42 M72 17 L73 40 M62 19 L65 42 M55 27 L58 44", [fill(ring(56, 33, 4.4, 5.4), "#1d2016")]),
      fin("M51 44 C49 33 42 29 34 32 C35 41 36 47 34 55 Z", "#8c9560", "#565f34", rays([50, 46], [36, 54], [45, 32], [35, 34], 6)),
      fin("M50 85 C47 95 41 99 34 97 C36 90 36 84 36 77 Z", red, ray, rays([49, 85], [37, 78], [42, 97], [35, 96], 5)), fin("M82 89 C80 101 73 107 64 106 C67 98 67 93 67 88 Z", red, ray, rays([81, 90], [68, 89], [74, 105], [65, 105], 5))],
    body, shade(36, 91, [0, "#4c5a24"], [.4, "#93a03f"], [.7, "#d8cb6a"], [.88, "#f6f0cf"]), [
      scales(34, 92, 42, 86, 7.4, "#76823a", 1), ...[[88, 40], [76, 37], [63, 38], [50, 45], [39, 52]].map(([x, y]) => fill(`M${x - 4.6} ${y - 6} L${x + 4.6} ${y - 6} Q${x + 3} ${y + 26} ${x} ${y + 36} Q${x - 4} ${y + 24} ${x - 4.6} ${y - 6} Z`, "#36421a"))], [
      gill("M99 47 Q88 67 98 84 M107 72 Q102 78 101 85", "#424f1e", 2.6), fin("M95 74 C87 74 80 79 77 87 C86 88 94 84 98 79 Z", "#dfa24e", "#a86c25", rays([95, 75], [97, 79], [80, 80], [80, 86], 4)), ...eye(107, 60, 5, "#e9b93c"), stroke("M121 70 Q115 75 107 74", INK, 2.6)]);
  })() },

  // Bluegill: a deep plate of a fish, small mouth, black ear flap, blue cheek and a copper breast.
  bluegill: { shapes: (() => {
    const body = "M117 65 C112 54 104 42 92 33 C80 25 62 24 50 34 C40 42 34 53 24 59 L24 72 C34 78 42 90 54 98 C70 107 90 100 102 88 C110 80 115 73 117 65 Z", fins = "#5d7452", ray = "#394a35";
    return swimmer([tail(26, 65.5, 20, 21, .74, fins, ray, 6),
      fin("M90 33 L86 17 L80 20 L76 11 L70 16 L65 9 L60 17 C50 12 38 18 30 32 C36 38 38 44 34 53 Z", fins, ray, `M86 19 L85 30 M76 13 L77 26 M66 11 L68 26 ${rays([60, 30], [38, 50], [54, 15], [32, 31], 6)}`, [fill(ring(42, 40, 5, 6), "#1b2622")]),
      fin("M62 101 C57 112 45 113 34 102 C38 95 38 87 34 78 Z", fins, ray, rays([60, 100], [38, 82], [53, 111], [35, 101], 7)), fin("M88 98 C87 108 81 114 73 114 C75 107 75 103 74 99 Z", fins, ray, rays([87, 99], [75, 100], [81, 112], [74, 112], 4))],
    body, shade(25, 104, [0, "#33463c"], [.35, "#5f7f5e"], [.6, "#9aa458"], [.8, "#e08a2e"], [1, "#d9641c"]), [
      scales(32, 90, 30, 100, 7.8, "#4a6549", 1.1), ...[82, 71, 60, 49, 39].map(x => fill(`M${x - 3} 18 L${x + 3} 18 Q${x + 2} 62 ${x - 1} 82 Q${x - 4} 62 ${x - 3} 18 Z`, "#40594a"))], [
      ...head("M94 34 C105 43 112 54 117 65 C113 76 106 84 97 91 Q84 64 94 34 Z", shade(34, 92, [0, "#3f5750"], [.45, "#4f86a8"], [.75, "#5b9fd0"], [1, "#d9762a"]), []), gill("M94 36 Q82 62 96 90", "#263833", 2.6), fill("M89 54 Q79 53 77 60 Q80 66 89 65 Z", "#0d1213"),
      stroke("M99 72 Q106 75 112 71 M98 78 Q104 81 109 78", "#8ed4f5", 1.8), fin("M92 72 C82 70 70 74 60 83 C72 88 86 85 94 78 Z", "#b7a862", "#7a6d35", rays([92, 72], [93, 78], [64, 81], [68, 84], 4)), ...eye(103, 53, 5.6, "#c9502a"), stroke("M117 66 Q113 69.5 109 68", INK, 2.6)]);
  })() },

  // One long ribbon of fin over the back, round the tail and under the belly.
  eel: { tilt: 0, shapes: (() => {
    const spine = "M8 92 C16 114 38 112 47 92 C57 68 74 44 104 47";
    return [limbs("#5b5c36", [["M6 88 C14 122 44 116 53 93 C60 72 70 58 84 54", 6, 14], ["M8 90 C12 106 34 106 42 88 C52 62 66 42 88 38", 5, 13]], [], 3.4),
      limbs("#76743f", [[spine, 6, 23], ["M96 46.5 C106 46 114 49 121 53", 22, 9]], [
        ["M10 95 C20 116 40 113 50 94 C60 72 76 54 104 55 C111 55.5 117 56 121 55.5", "#f1e6a8", 2, 7.5], ["M10 91 C18 107 36 107 44 90 C54 66 70 42 100 40", "#4b4a27", 2, 5.5], ["M24 105 C38 103 44 90 50 78 C58 62 70 48 96 45", "#99955a", 1, 2]], 3.4),
      stroke(rays([20, 104], [42, 88], [18, 108], [46, 91], 7), "#4b4a27", 1), stroke("M91 41 Q86 49 91 58", "#3b3a1e", 2.2), fin("M88 52 C80 51 73 55 70 62 C78 65 86 62 90 58 Z", "#5b5c36", "#3b3a1e", rays([88, 53], [90, 57], [73, 58], [74, 62], 4)),
      ...eye(110, 47, 3.8, "#d9b24a"), stroke("M122 54 Q114 56.5 105 54", INK, 2.4), fill(ring(117.6, 49.4, 1), INK)];
  })() },

  // Rainbow trout: a pink band, black specks on the back, dorsal and square tail, an adipose fin.
  trout: { shapes: (() => {
    const body = "M122 64 C115 54 100 46 82 45 C62 44 42 53 25 58 L25 70 C42 76 60 84 80 84 C100 83 115 76 122 64 Z", fins = "#8f9360", ray = "#5e6238", speck = "#23271a";
    return swimmer([tail(27, 64, 21, 20, .84, fins, ray, 6, dots([[17, 54, 1.4], [12, 50, 1.4], [16, 61, 1.4], [11, 60, 1.4], [16, 69, 1.4], [11, 73, 1.4], [18, 75, 1.4]], speck)),
      fin("M78 47 C76 34 68 29 58 30 C59 38 59 44 57 50 Z", fins, ray, rays([77, 48], [58, 50], [70, 31], [59, 32], 7), dots([[70, 37, 1.4], [64, 35, 1.4], [66, 42, 1.4], [73, 43, 1.4], [61, 43, 1.4]], speck)), fin("M42 54 C41 48 37 46 32 47 C34 51 34 54 33 57 Z", fins, ray),
      fin("M50 80 C48 90 42 95 35 94 C37 87 37 82 37 75 Z", "#d98f74", "#a35d46", rays([49, 80], [38, 76], [43, 93], [36, 92], 5)), fin("M72 83 C70 93 64 98 56 97 C58 91 59 87 59 82 Z", "#d98f74", "#a35d46", rays([71, 83], [60, 83], [65, 96], [57, 95], 5))],
    body, shade(45, 84, [0, "#4f5a34"], [.28, "#8f9a68"], [.5, "#d5d6c6"], [.8, "#fbfaf4"], [1, "#d4d6cc"]), [
      fill("M18 61 Q66 55 124 58 L124 70 Q66 70 18 67 Z", "#e8678a"), stroke("M22 63.5 Q66 60 122 62", "#f79cb2", 2.2),
      ...dots([[92, 51, 1.5], [86, 49, 1.4], [81, 53, 1.5], [75, 49, 1.4], [70, 54, 1.5], [64, 50, 1.4], [58, 55, 1.5], [52, 53, 1.4], [46, 57, 1.4], [40, 57, 1.3], [34, 59, 1.3], [78, 57, 1.2], [66, 58, 1.2], [54, 59, 1.2], [88, 55, 1.3], [98, 53, 1.3], [104, 53, 1.1]], speck)], [
      gill("M99 49 Q91 65 99 79", "#57613a", 2.6), fin("M95 74 C87 74 80 78 76 85 C85 87 93 83 97 79 Z", "#c9a184", "#8d6a50", rays([95, 75], [96, 79], [79, 80], [79, 85], 4)), ...eye(109, 58, 4.8, "#d8c27a"), stroke("M122 65 Q113 71 104 70", INK, 2.6)]);
  })() },

  carp: { shapes: carp({ body: shade(36, 92, [0, "#5e4a1e"], [.35, "#a97f30"], [.7, "#d9ae56"], [1, "#f3dc9c"]), fins: "#a8652a", ray: "#6d3d15", net: "#6e4f1b", cover: "#5b4117", lip: "#f3dc9c", barbel: "#e8c987", iris: "#d9a23a" }) },

  // Sockeye on its run upriver: red body, green head, humped back and hooked jaws.
  salmon: { shapes: (() => {
    const body = "M124 63 C117 57 108 51 99 47 C88 38 74 34 62 39 C48 45 38 54 25 59 L25 70 C40 76 56 87 78 87 C94 87 108 82 118 75 C120 73 120 70 118 69 C122 68 125 66 124 63 Z", fins = "#b4322a", ray = "#74191a";
    return swimmer([tail(27, 64.5, 22, 21, .76, "#8e3a33", "#5a1c1c", 5.5), fin("M74 38 C71 25 63 20 53 22 C54 31 54 38 51 45 Z", fins, ray, rays([73, 39], [52, 45], [65, 22], [54, 24], 7)), fin("M42 53 C41 47 36 45 31 46 C33 50 33 53 32 57 Z", fins, ray),
      fin("M50 81 C48 92 41 97 33 96 C36 88 36 82 36 75 Z", fins, ray, rays([49, 81], [37, 76], [42, 95], [34, 94], 5)), fin("M73 87 C71 97 65 102 57 101 C59 94 60 90 60 85 Z", fins, ray, rays([72, 87], [61, 86], [66, 100], [58, 99], 5))],
    body, shade(36, 88, [0, "#a01c20"], [.45, "#d8342c"], [.85, "#ee6a4e"], [1, "#f0a58c"]), [scales(32, 92, 42, 86, 7.4, "#ab2424", 1), stroke("M25 64 Q60 61 92 63", "#9c1c1f", 1.8)], [
      ...head("M99 47 C108 51 117 57 124 63 C125 66 122 68 118 69 C120 70 120 73 118 75 C112 79 106 82 99 84 Q86 65 99 47 Z", shade(47, 84, [0, "#3f5a34"], [.55, "#6f8f55"], [1, "#d5dcb8"]), []), gill("M99 47 Q86 65 99 84", "#2c4025", 2.8),
      fin("M94 77 C86 77 79 81 75 88 C84 90 92 87 96 82 Z", fins, ray, rays([94, 78], [95, 82], [78, 83], [78, 88], 4)), ...eye(107, 58, 4.4, "#e3c45a"), stroke("M124 65 Q122 69 118 68.5 Q110 69 103 71 M118 69 Q121 72 118.5 75", INK, 2.6)]);
  })() },

  // Bluefin: a torpedo with a crescent tail, sickle fins and yellow finlets.
  tuna: { shapes: (() => {
    const body = "M123 64 C115 52 99 42 80 42 C60 42 42 54 22 61.5 L22 66.5 C42 74 58 87 80 87 C100 86 115 76 123 64 Z", blue = "#2c4a78", ray = "#182c4d", yellow = "#f7c531";
    const finlets = [[52, 49, 79], [44, 52.5, 76], [36, 56, 72.5], [29, 58.5, 69.5]].flatMap(([x, top, low]) => [`M${x + 5} ${top + 1} L${x - 4} ${top - 9} L${x - 2} ${top + 4} Z`, `M${x + 5} ${low - 1} L${x - 4} ${low + 9} L${x - 2} ${low - 4} Z`]);
    return swimmer([fin("M27 64 C20 54 13 38 5 28 C5 44 9 56 13 64 C9 72 5 84 5 100 C13 90 20 74 27 64 Z", blue, ray, "M22 60 L9 38 M22 68 L9 90"), fin("M93 45 C91 34 85 29 77 28 C76 34 72 39 66 43 Z", blue, ray, rays([91, 45], [70, 44], [84, 31], [76, 30], 5)),
      fin("M66 45 C62 34 55 25 46 20 C49 31 50 41 54 49 Z", "#d9a62c", "#9c6f14"), fin("M66 85 C62 96 55 104 46 109 C49 98 50 89 54 81 Z", "#d9a62c", "#9c6f14"), fin("M90 86 C88 94 83 98 76 98 C77 93 77 90 77 86 Z", blue, ray), ...finlets.map(d => part(d, yellow, [], 1.6))],
    body, shade(42, 88, [0, "#14264a"], [.36, "#2f5796"], [.5, "#86a7c9"], [.62, "#dfe8ee"], [1, "#b7c5cf"]), [stroke("M22 63 Q60 58 98 60", "#c9d98a", 1.8), stroke("M60 72 L58 78 M68 72 L66 82 M76 73 L74 84 M52 71 L50 76", "#c4d1da", 1.6)], [
      gill("M99 48 Q91 65 99 80", "#1c335c", 2.8), fin("M94 66 C80 64 64 68 50 76 C66 79 84 78 96 72 Z", blue, ray, "M92 68 L60 75"), ...eye(109, 60, 4.8, "#cfd8dc"), stroke("M123 65 Q116 71 107 71", INK, 2.6)]);
  })() },

  // From above: a thick crusher claw and a slimmer cutter, eight walking legs, six tail rings and a five-lobed fan.
  lobster: { tilt: 18, shapes: (() => {
    const red = "#c93a22", dark = "#8a1f14", light = "#ee7a52", joint = "#e0572f";
    const crusher = "M86 44 C78 34 78 20 88 9 C93 3 100 1 105 2 C102 8 101 13 103 18 C106 13 110 9 114 8 C119 18 118 32 110 40 C103 47 93 49 86 44 Z", cutter = "M43 44 C49 34 48 20 41 8 C38 3 34 0 30 -1 C31 6 30 12 28 17 C25 12 21 8 17 7 C14 18 16 31 23 39 C29 46 37 48 43 44 Z";
    const shell = "M64 26 L68 34 C78 36 83 46 83 57 C83 68 78 76 72 79 L56 79 C50 76 45 68 45 57 C45 46 50 36 60 34 Z";
    const segments = [0, 1, 2, 3, 4, 5].map(n => { const y = 77 + n * 5.6, w = 15 - n * 1.25; return `M${64 - w} ${y} Q64 ${y - 3.4} ${64 + w} ${y} L${64 + w + 2} ${y + 6.4} Q64 ${y + 9} ${64 - w - 2} ${y + 6.4} Z`; });
    const lobes = [[-52, 15], [-27, 16], [27, 16], [52, 15], [0, 17]].map(([turn, long]) => { const a = turn * Math.PI / 180, at = (x, y) => `${(64 + x * Math.cos(a) - y * Math.sin(a)).toFixed(1)} ${(110 + x * Math.sin(a) + y * Math.cos(a)).toFixed(1)}`; return `M${at(-2.6, 0)} C${at(-8, long * .5)} ${at(-6.5, long)} ${at(0, long)} C${at(6.5, long)} ${at(8, long * .5)} ${at(2.6, 0)} Z`; });
    const legs = [[48, 27, 40, 22, 54], [55, 25, 54, 20, 68], [62, 26, 67, 22, 82], [69, 31, 78, 28, 92]].flatMap(([y, kx, ky, fx, fy]) => [`M48 ${y} L${kx} ${ky} L${fx} ${fy}`, `M80 ${y} L${128 - kx} ${ky} L${128 - fx} ${fy}`]);
    const arms = ["M76 40 C86 44 94 48 96 42", "M52 40 C42 44 36 48 34 42"], feelers = ["M60 34 C54 18 56 2 46 -14", "M68 34 C74 18 72 2 82 -14"];
    return [...feelers.map(d => stroke(d, INK, 5)), ...feelers.map(d => stroke(d, joint, 1.9)), ...legs.map(d => stroke(d, INK, 7)), ...legs.map(d => stroke(d, dark, 3)), ...under([crusher, cutter, shell, ...lobes, ...segments]),
      limbs(dark, arms.map(d => [d, 8, 7]), [], 3), ...lobes.map(d => part(d, red, [stroke("M64 108 L64 124 M58 112 L52 124 M70 112 L76 124 M54 112 L44 118 M74 112 L84 118", dark, 1.6)], 2.8)), ...[...segments].reverse().map(d => part(d, red, [fill("M70 60 L100 60 L100 124 L68 124 Z", dark), stroke(`M54 ${d.split(" ")[1]} l7 1`, light, 2)], 2.6)),
      part(crusher, red, [fill("M104 0 L124 0 L124 48 L92 52 C104 40 106 26 104 0 Z", dark), stroke("M86 32 Q84 22 91 14", light, 3), ...dots([[101, 22, 1.6], [99, 27, 1.6], [109, 15, 1.4]], "#ffe3c2")], 3.4), part(cutter, red, [fill("M10 0 L26 12 C26 28 32 40 42 48 L10 50 Z", dark), stroke("M43 30 Q43 20 38 10", light, 2.6), ...dots([[31, 20, 1.3], [32, 25, 1.3]], "#ffe3c2")], 3.4),
      part(shell, red, [fill("M70 24 L92 30 L92 84 L66 84 C74 70 76 48 70 24 Z", dark), stroke("M51 58 Q50 48 56 41", light, 3), stroke("M49 60 Q64 70 79 60 M64 66 L64 79", "#6f150e", 2)], 3.4), fill(ring(57, 35, 2.8), "#101214", 2), fill(ring(71, 35, 2.8), "#101214", 2)];
  })() },

  // Ochre sea star: five tapering arms in purple, a net of pale spines.
  starfish: { tilt: -10, sparkles: [[232, 38, 19], [26, 216, 13]], fit: .9, shapes: (() => {
    const at = (turn, r) => [64 + Math.sin(turn) * r, 66 - Math.cos(turn) * r], text = point => point.map(value => value.toFixed(2)).join(" "), step = Math.PI * 2 / 5, bend = [.1, -.07, .06, -.1, .05];
    const arms = bend.map((lean, n) => { const a = n * step, tip = a + lean, side = way => `${text(at(a + way * .42, 30))} ${text(at(tip + way * .2, 46))}`;
      return `C${side(-1)} ${text(at(tip - .1, 57))} Q${text(at(tip, 62))} ${text(at(tip + .1, 57))} C${text(at(tip + .2, 46))} ${text(at(a + .42, 30))} ${text(at(a + step / 2, 20))}`; });
    const body = `M${text(at(-step / 2, 20))} ${arms.join(" ")} Z`, spines = [], small = [];
    bend.forEach((lean, n) => { const a = n * step; for (let k = 0; k < 8; k++) { const r = 11 + k * 6, turn = a + lean * r / 57; spines.push([...at(turn, r), 2.1 - k * .13]); const spread = Math.min(.5, 5.4 / r + .05) * (k > 5 ? .62 : 1); if (k > 0 && k < 7) small.push([...at(turn - spread, r + 1), 1.5 - k * .08], [...at(turn + spread, r + 1), 1.5 - k * .08]); if (k > 0 && k < 4) small.push([...at(turn - spread * 1.95, r - 2), 1.2], [...at(turn + spread * 1.95, r - 2), 1.2]); } });
    return [...under([body]), part(body, "#8a4bb8", [fill("M64 66 L150 10 L150 150 L0 150 Z", "#6b3596"), ...bend.map((lean, n) => { const a = n * step; return fill(`M${text(at(a - 1.1, 7))} Q${text(at(a - .16, 30))} ${text(at(a + lean, 53))} Q${text(at(a + .16, 30))} ${text(at(a + 1.1, 7))} Z`, "#a868d6"); }), fill(ring(64, 66, 9), "#a868d6"),
      ...dots(small, "#d9b8ee"), ...dots(spines, "#fff4e4"), fill(ring(70, 60, 3), "#ffb074", 1.4)], 3.6)];
  })() },

  // Channel catfish: broad flat head, whiskers, forked tail, a long anal fin and dark freckles.
  catfish: { shapes: (() => {
    const body = "M121 67 C120 59 112 53 100 50 C88 45 76 44 64 47 C50 50 38 56 26 60 L26 69 C40 76 56 84 78 85 C98 86 112 82 118 76 C121 73 122 70 121 67 Z", fins = "#6a6f73", ray = "#43484d";
    const whiskers = ["M116 71 C126 76 126 90 116 101", "M108 78 C110 90 102 99 90 101", "M113 77 C117 85 114 92 109 95", "M112 54 C116 47 122 44 126 38"];
    return swimmer([tail(28, 64.5, 25, 24, .44, fins, ray, 5), fin("M88 47 C87 33 81 25 72 22 C72 32 71 40 69 47 Z", fins, ray, rays([87, 48], [70, 48], [80, 25], [73, 25], 6)), fin("M46 54 C44 47 38 45 32 47 C35 51 35 54 34 58 Z", fins, ray),
      fin("M64 83 C60 95 46 99 32 90 C36 84 36 79 34 73 Z", fins, ray, rays([62, 83], [37, 75], [57, 95], [34, 89], 10)), fin("M82 85 C80 94 75 98 68 98 C70 92 70 88 70 84 Z", fins, ray, rays([81, 85], [71, 85], [75, 97], [69, 97], 4))],
    body, shade(45, 86, [0, "#474f58"], [.4, "#7b858b"], [.66, "#b9bcb6"], [.85, "#f3efe4"]), [...dots([[84, 56, 1.8], [74, 53, 1.5], [66, 59, 1.8], [56, 56, 1.5], [48, 62, 1.6], [78, 64, 1.6], [62, 67, 1.5], [40, 62, 1.4], [70, 71, 1.3], [54, 70, 1.3], [90, 63, 1.4]], "#2e343a"), stroke("M26 64.5 Q60 62 92 64", "#5b656c", 1.4)], [
      gill("M97 53 Q88 67 95 81", "#3c444b", 2.6), fin("M92 76 C84 77 76 83 73 92 C83 93 92 88 96 82 Z", fins, ray, rays([92, 77], [95, 82], [76, 86], [77, 92], 4)), ...eye(107, 60, 3.8, "#cdbb7a"), stroke("M121 69 Q114 74.5 104 73", INK, 2.8), ...whiskers.map(d => stroke(d, INK, 5)), ...whiskers.map(d => stroke(d, "#a6a39a", 2))]);
  })() },

  // A flat bill a third of its length, one tall rigid dorsal, a crescent tail and no pelvic fins.
  swordfish: { fit: .98, tilt: -16, shapes: (() => {
    const body = "M133 61.6 L99 57.4 C92 50 80 45.6 66 46 C46 47 28 57 10 62 L10 66 C28 71 46 81 66 81 C82 81 93 75 99 66.6 L133 63.4 Z", fins = "#3b4668", ray = "#232b45";
    return swimmer([fin("M14 64 C8 54 2 40 -5 31 C-5 45 -2 56 1 64 C-2 72 -5 83 -5 97 C2 88 8 74 14 64 Z", fins, ray, "M10 60 L-2 41 M10 68 L-2 87"), fin("M85 50 C83 34 74 18 60 9 C63 23 62 36 54 49 Z", fins, ray, rays([83, 50], [58, 50], [70, 19], [61, 14], 6)), fin("M24 59 C23 55 20 53 16 53 C17 56 17 58 16 61 Z", fins, ray),
      fin("M50 78 C46 88 39 93 30 93 C34 86 36 80 36 73 Z", fins, ray, rays([48, 78], [38, 75], [38, 92], [32, 91], 4))],
    body, shade(46, 81, [0, "#2b3557"], [.38, "#56678f"], [.56, "#a9b6c6"], [.78, "#eef2f3"], [1, "#c3ccd2"]), [stroke("M8 63.5 Q40 60 78 61", "#7d8fb3", 1.6)], [
      stroke("M99 61.4 L130 62.4", "#1f2740", 1.8), gill("M81 51 Q73 64 80 76", "#2b3553", 2.6), fin("M79 72 C71 76 64 86 62 100 C73 95 81 87 84 77 Z", fins, ray, rays([79, 74], [83, 78], [64, 92], [67, 96], 3)), ...eye(90.5, 59, 5, "#7fb2d9"), stroke("M100 66 Q95 69.4 88 69", INK, 2.4)]);
  })() },

  // A duck-billed ambusher: dorsal and anal fins set right back by the tail, rows of pale bean spots.
  pike: { fit: .98, tilt: -16, shapes: (() => {
    const body = "M131 62 C129 59 122 58 113 57.6 C104 52 92 50 78 50 C54 50 34 56 16 60 L16 69 C34 73 54 80 78 80 C96 79 108 74 116 70 C125 68 131 66 131 62 Z", fins = "#b9793a", ray = "#74431a", blot = "#4a2d14";
    const spots = [0, 1, 2, 3].flatMap(row => Array.from({ length: 8 }, (_, n) => [92 - n * 9.6 - (row % 2) * 4.8, 54.5 + row * 5.6, 3, 1.5]));
    return swimmer([tail(18, 64.5, 23, 21, .5, fins, ray, 5, dots([[8, 54, 2, 1.3], [2, 50, 2, 1.3], [7, 75, 2, 1.3], [1, 78, 2, 1.3], [11, 62, 1.6, 1.2]], blot)), fin("M46 55 C45 42 38 35 28 36 C28 45 28 51 25 59 Z", fins, ray, rays([45, 55], [27, 58], [38, 38], [29, 38], 7), dots([[37, 44, 2, 1.3], [32, 49, 2, 1.3], [41, 50, 2, 1.3]], blot)),
      fin("M44 75 C43 87 36 93 27 91 C28 83 28 77 26 71 Z", fins, ray, rays([43, 75], [28, 72], [37, 91], [28, 89], 6), dots([[36, 82, 2, 1.3], [32, 78, 1.8, 1.2]], blot)), fin("M72 80 C70 89 65 93 58 93 C60 87 60 83 60 79 Z", fins, ray, rays([71, 80], [61, 80], [65, 91], [59, 91], 4))],
    body, shade(50, 80, [0, "#2f4a22"], [.4, "#56762f"], [.7, "#9fa752"], [.9, "#f3eccb"]), dots(spots, "#d8dd8c"), [
      ...head("M100 52 C106 53.6 110 55.4 113 57.6 C122 58 129 59 131 62 C131 66 125 68 116 70 C111 73 105 75.6 99 77 Q90 64 100 52 Z", shade(50, 78, [0, "#35522a"], [.5, "#6f8a3b"], [.85, "#e9e3bb"]), [stroke("M97 62 L110 60 M98 68 L108 68", "#d8dd8c", 1.7)]), gill("M100 52 Q90 64 99 77", "#22371a", 2.6),
      fin("M96 74 C89 75 82 79 79 86 C87 87 94 83 98 79 Z", fins, ray, rays([96, 75], [97, 79], [82, 82], [82, 86], 4)), ...eye(110, 58.6, 3.9, "#e9c243"), stroke("M131 63.6 Q121 66 110 67", INK, 2.6), stroke("M127 62.8 L127.4 65.4 M123 63.4 L123.4 66.4 M119 64 L119.4 67", "#ffffff", 1.2)]);
  })() },

  // Purple-striped jelly: a banded bell with a scalloped rim, fine tentacles and frilled arms.
  jellyfish: { tilt: 10, shapes: (() => {
    const bell = "M18 58 C18 30 38 10 64 10 C90 10 110 30 110 58 Q106 66 100 60 Q95 68 88 62 Q83 70 76 64 Q70 72 64 65 Q58 72 52 64 Q45 70 40 62 Q33 68 28 60 Q22 66 18 58 Z";
    const thin = ["M24 60 C16 78 32 92 20 116", "M35 63 C28 82 42 96 32 122", "M93 63 C100 82 86 96 96 122", "M104 60 C112 78 96 92 108 116", "M46 66 C40 86 52 100 45 126", "M82 66 C88 86 76 100 83 126"];
    const frill = (x, way) => { const left = [], right = []; for (let n = 0; n <= 7; n++) { const y = 62 + n * 8.4, sway = Math.sin(n * .8) * 3.4 * way, half = (n % 2 ? 7 : 4.6) * (1 - n * .075); left.push(`${(x + sway - half).toFixed(1)} ${y.toFixed(1)}`); right.unshift(`${(x + sway + half).toFixed(1)} ${(y + 3).toFixed(1)}`); } return `M${left.join(" L")} L${right.join(" L")} Z`; };
    const frills = [frill(56, 1), frill(72, -1)];
    return [limbs("#b04a78", thin.map(d => [d, 3, 1.6]), [], 2.6), ...under(frills), ...frills.map((d, n) => part(d, "#f3c6dc", [stroke(`M${n ? 72 : 56} 62 C${n ? 68 : 60} 84 ${n ? 76 : 52} 98 ${n ? 72 : 56} 120`, "#c9789f", 2)], 2.4)),
      ...under([bell]), part(bell, shade(10, 66, [0, "#fdeaf4"], [.55, "#efbfdc"], [1, "#d08cba"]), [
        ...[-46, -33, -19, -6.4, 6.4, 19, 33, 46].map(x => fill(`M${64 + x * .16} 13 C${64 + x * .62} 20 ${64 + x * .97} 40 ${64 + x * 1.0} 70 L${64 + x * 1.0 + (x > 0 ? -5.4 : 5.4)} 70 C${64 + x * .8} 40 ${64 + x * .46} 22 ${64 + x * .16} 13 Z`, "#a63d78")),
        fill(ring(64, 15, 9, 3.4), "#c76a9d"), stroke("M29 44 C32 31 40 22 50 18", "#ffffff", 3.4), stroke("M16 57 Q64 70 112 57", "#b85a90", 1.8)], 3.6)];
  })() },

  // Great white: a conical snout, five gill slits, a crescent tail and a hard line between grey and white.
  shark: { fit: .98, tilt: -8, shapes: (() => {
    const body = "M127 57 C118 50 104 45 86 44 C62 43 40 55 18 60 L18 66 C38 72 58 83 80 83 C98 83 112 77 119 68 C123 65 127 61 127 57 Z", grey = "#6d7a86", ray = "#46525e";
    return swimmer([fin("M22 63 C14 50 7 34 -3 24 C-2 40 3 52 8 62 C5 72 2 80 1 92 C10 85 17 74 22 63 Z", grey, ray), fin("M81 46 C76 32 66 19 53 12 C57 26 55 38 48 50 Z", grey, ray), fin("M30 57 C29 53 25 51 21 51 C23 54 23 56 22 59 Z", grey, ray), fin("M34 70 C33 75 29 78 25 78 C27 74 27 71 26 68 Z", grey, ray), fin("M54 78 C51 86 45 90 38 90 C41 84 42 79 42 74 Z", grey, ray)],
    body, "#7d8b97", [fill("M10 36 L132 36 L132 49 C100 42 60 46 10 58 Z", "#5d6a76"), fill("M10 66 C34 64 46 69 58 67 C72 65 84 70 96 66 C106 63 116 64 132 58 L132 96 L10 96 Z", "#f4f6f6"), fill("M10 76 C60 88 100 88 126 68 L126 98 L10 98 Z", "#d3dade")], [
      stroke("M90 55 Q87 62 90 69 M85.4 55 Q82.4 62 85.4 69.6 M80.8 55.4 Q77.8 62 80.8 70 M76.2 56 Q73.4 62 76.2 69.6 M71.6 56.6 Q69 62 71.6 69", "#3b4650", 1.8),
      fin("M86 74 C76 80 64 92 60 108 C77 104 92 92 97 78 Z", grey, ray, "", [fill("M58 100 L70 100 L64 112 L54 112 Z", "#38424c")]), fill(ring(107, 54.6, 3), "#0b0d0f", 1.6), fill(ring(108, 53.6, .9), "#ffffff"), fill(ring(119, 54, 1), "#2b333b"),
      part("M118 66 C112 66 104 68 99 72 C104 77 112 75 117 70 Z", "#5a1a22", [fill("M98 74 L101 68 L103 72 L105.6 66.6 L108 71 L110.6 65.6 L113 70 L115.6 64.6 L118 69 L120 64 L98 64 Z", "#ffffff")], 2.2)]);
  })() },

  // Black seadevil: a round dark body, needle teeth in a jaw that never shuts, a tiny eye and a glowing lure.
  anglerfish: { glow: [222, 52, 38, "#9df4ff"], tilt: 0, fit: .96, shapes: (() => {
    const body = "M110 52 C102 36 84 28 66 30 C46 33 34 47 28 58 L28 74 C36 88 52 104 76 106 C98 107 114 99 120 86 C110 88 98 84 92 74 C96 64 104 58 110 52 Z", skin = "#3a2f33", fins = "#5b4a4c", ray = "#2a2125";
    const gape = "M111 50 C102 56 92 64 90 74 C96 86 108 90 121 85 C116 76 113 62 111 50 Z", lure = "M84 32 C82 12 96 4 109 14";
    return [...under([gape]), stroke(lure, INK, 7), ...swimmer([fin("M32 66 C24 54 16 50 5 50 L9 58 L3 62 L8 67 L3 72 L9 76 L5 84 C16 84 26 80 32 66 Z", fins, ray, rays([28, 62], [28, 72], [6, 52], [6, 82], 7)), fin("M50 38 C46 28 38 23 28 25 C31 34 33 41 34 50 Z", fins, ray, rays([49, 39], [36, 49], [39, 26], [30, 27], 5)), fin("M50 98 C46 108 38 112 28 109 C32 101 34 94 34 86 Z", fins, ray, rays([49, 97], [36, 87], [38, 110], [30, 107], 5))],
    body, shade(30, 107, [0, "#64525a"], [.5, "#463a40"], [1, "#2a2227"]), [...dots([[52, 56, 1.8], [60, 48, 1.5], [46, 70, 1.8], [62, 66, 1.6], [56, 84, 1.7], [72, 92, 1.5], [74, 44, 1.4], [70, 78, 1.4], [84, 98, 1.4], [42, 60, 1.3]], "#8b747c"), stroke("M42 48 Q54 36 72 35", "#8b747c", 2.4)], []),
      part(gape, "#160c12", [fill("M96 70 Q106 72 116 82 L104 92 L88 84 Z", "#6b2436")], 2.6), stroke(lure, "#77636a", 3), fill(ring(110, 17, 6), "#aef6ff", 2.6), fill(ring(108.4, 15.2, 2.2), "#ffffff"),
      ...["M108 50 L107 67 L104 53 Z", "M103 54 L100 70 L98.6 57 Z", "M97.6 58 L95 71 L93.6 63 Z", "M111 50 L112 63 L108.6 51 Z", "M96 82 L99 68 L100.4 85 Z", "M102 86 L106 68 L107 87.4 Z", "M109 88 L112.6 71 L113.4 87.4 Z", "M115 87 L117 76 L118.6 86 Z"].map(d => fill(d, "#f4f0dc", 1)),
      stroke("M111 50 C102 56 92 64 90 74 C96 86 108 90 121 85", INK, 3.2), gill("M80 58 Q74 72 80 88", "#1d171b", 2.4), fin("M74 72 C65 71 58 76 56 84 C65 87 73 84 77 79 Z", fins, ray, rays([74, 73], [76, 79], [59, 79], [60, 84], 4)), fill(ring(94, 46, 3.4), "#cfe6e4", 2.2), fill(ring(94.4, 46, 1.6), "#0b0d0f")];
  })() },

  // The metallic gold koi, with the long fins of the butterfly breeds.
  golden_koi: { glow: [128, 128, 126, "#ffc933"], sparkles: [[36, 40, 19], [226, 212, 15]], fit: .9, shapes: carp({ long: 6, body: shade(36, 92, [0, "#e08a10"], [.35, "#ffbf26"], [.7, "#ffe06a"], [1, "#fff6cf"]), fins: "#ffe9a6", ray: "#e3a22c", net: "#d98a14", cover: "#b36a0c", lip: "#fff6cf", barbel: "#ffe9a6", iris: "#fff0b8" }) },
};

// ---- Placing ----

const shift = (BOARD - 128) / 2;
const move = shapes => ({ width: BOARD, height: BOARD, offset: [shift, shift], shapes });
const star = ([x, y, r]) => `<g transform="translate(${x} ${y}) scale(${r})"><path d="M0 -1Q.22 -.22 1 0Q.22 .22 0 1Q-.22 .22 -1 0Q-.22 -.22 0 -1Z" fill="#ffdf57" stroke="${INK}" stroke-width=".46" stroke-linejoin="round" paint-order="stroke"/></g>`;
const glowOf = ([x, y, r, color]) => `<radialGradient id="g"><stop offset=".25" stop-color="${color}" stop-opacity=".55"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient><circle cx="${x}" cy="${y}" r="${r}" fill="url(#g)"/>`;
const clear = { r: 0, g: 0, b: 0, alpha: 0 };

/** Tilts the drawing, trims it and centres it on the icon with its glow behind and sparkles in front. */
async function place(png, { tilt = TILT, fit = .94, glow, sparkles = [] }) {
  const turned = await sharp(png).rotate(tilt, { background: clear }).png().toBuffer();
  const box = Math.round(SIZE * fit), art = await sharp(turned).trim({ background: clear, threshold: 1 }).resize(box, box, { fit: "inside", kernel: "lanczos3" }).png().toBuffer();
  const layer = body => ({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">${body}</svg>`) });
  return sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: clear } })
    .composite([...(glow ? [layer(glowOf(glow))] : []), { input: art, gravity: "centre" }, layer(sparkles.map(star).join(""))]).png().toBuffer();
}

mkdirSync(OUT, { recursive: true });
const drawn = await drawAll(Object.fromEntries(Object.entries(fish).map(([id, { shapes }]) => [`fish/${id}`, move(shapes)])), SCALE);
const icons = [];
for (const [id, spec] of Object.entries(fish)) {
  const png = await place(drawn[`fish/${id}`], spec);
  await sharp(png).webp({ quality: 92, alphaQuality: 100, effort: 6, smartSubsample: true }).toFile(resolve(OUT, `${id}.webp`));
  icons.push(png);
}

if (process.argv[2]) {
  const perRow = 6, cell = SIZE + 12;
  await sharp({ create: { width: perRow * cell, height: Math.ceil(icons.length / perRow) * cell, channels: 4, background: "#24272c" } })
    .composite(icons.map((input, n) => ({ input, left: (n % perRow) * cell + 6, top: Math.floor(n / perRow) * cell + 6 }))).png().toFile(process.argv[2]);
}
