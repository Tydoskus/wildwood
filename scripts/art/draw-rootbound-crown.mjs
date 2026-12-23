// The Rootbound Crown as worn: a bark mask with the King's burning eyes, his root antlers and his gold crown. Drawn on
// the other helmets' 118 x 106 canvas, where the head spans x 31 to 89 and faces right, with room added for the antlers.
//
//   node scripts/art/draw-rootbound-crown.mjs [preview.png]
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { drawAll, fill, limbs, part, ring, stroke } from "./vectorcraft.mjs";

const BARK = "#a9713f", BARK_DARK = "#7d4f2b", BARK_LIGHT = "#c78d56", GOLD = "#ffcf3f", GOLD_DARK = "#e39a22", GOLD_LIGHT = "#ffe98a";
const LEAF = "#7fdc4f", LEAF_DARK = "#4fae3a";
/** A leaf from its stem, `turn` degrees round. */
const leaf = (x, y, turn, size = 1) => {
  const at = (px, py) => { const a = turn * Math.PI / 180; return `${(x + (px * Math.cos(a) - py * Math.sin(a)) * size).toFixed(2)} ${(y + (px * Math.sin(a) + py * Math.cos(a)) * size).toFixed(2)}`; };
  return part(`M${at(0, 0)} C${at(3, -8)} ${at(12, -9)} ${at(19, -2)} C${at(14, 6)} ${at(5, 7)} ${at(0, 0)} Z`, LEAF, [fill(`M${at(0, 0)} L${at(19, -2)} L${at(14, 9)} L${at(0, 9)} Z`, LEAF_DARK)], 4);
};
const shell = "M26 58 C21 33 36 15 60 14 C85 14 99 33 96 58 L96 70 L89 87 L83 77 L76 93 L68 79 L60 91 L53 80 L43 90 C31 84 27 73 26 58 Z";
const crown = "M25 50 L17 22 L35 35 L41 9 L55 31 L68 1 L78 31 L92 10 L95 32 L106 23 L97 49 Q62 41 25 50 Z";
const face = "M47 56 L71 64 L95 55 L94 67 L87 74 L72 70 L55 75 Q47 68 47 56 Z";

export const rootboundCrown = { width: 146, height: 131, offset: [14, 25], ink: "#060606", shapes: [
  limbs(BARK_DARK, [["M84 32 C100 32 108 18 101 2 C99 -4 102 -9 106 -11", 11, 4], ["M104 14 C111 13 116 7 117 -1", 7, 3.4], ["M102 3 C97 0 94 -4 94 -10", 6, 3]],
    [["M88 32 C102 29 107 17 100 3", BARK, 3, 1.6]]),
  limbs(BARK, [["M36 34 C16 34 8 20 17 4 C20 -2 18 -8 13 -11", 13, 4.4], ["M13 18 C5 17 0 10 0 1", 7.5, 3.6], ["M17 5 C23 1 26 -4 26 -11", 6.5, 3.2]],
    [["M32 32 C18 30 13 19 20 5", BARK_LIGHT, 3.4, 1.8], ["M24 37 C17 35 11 29 10 23", BARK_DARK, 2.4, 1.4]]),
  leaf(26, -9, -62, .62), leaf(0, 3, -128, .58), leaf(116, 1, -48, .58),
  fill("M38 66 L91 66 L87 83 Q64 90 42 84 Z", "#140906"),
  part(shell, BARK, [
    fill("M16 10 L42 10 C32 30 36 62 48 96 L16 96 Z", BARK_DARK),
    fill("M64 10 L100 10 L100 54 L76 58 C82 38 76 22 64 10 Z", BARK_LIGHT),
    stroke("M34 57 C33 67 37 76 42 82", BARK, 3.4), stroke("M53 74 L53 82", BARK_DARK, 3), stroke("M61 73 L60 84", BARK_LIGHT, 3), stroke("M69 72 L68 78", BARK_DARK, 3), stroke("M77 74 L76 86", BARK_LIGHT, 3), stroke("M89 74 L89 81", BARK_DARK, 3),
  ], 4.8),
  part(face, "#140906", [], 4.2),
  fill("M54 60.5 L69 66.5 L66.5 70 L57.5 69.5 Z", "#ff8a1f"), fill("M77 66.5 L92 60 L90 68.5 L80 70 Z", "#ff8a1f"),
  fill("M58 63.6 L66 67 L64 68.6 L59.4 68 Z", "#fff0a0"), fill("M81 67 L89 63.4 L88 67.2 L82 68.6 Z", "#fff0a0"),
  part("M41 48 Q56 48 71 57 Q84 48 95 47 L95 55 Q85 58 72 67 Q58 60 43 58 Z", BARK, [fill("M36 54 Q56 54 72 63 Q86 54 104 52 L104 72 L36 72 Z", BARK_DARK), stroke("M50 52 Q58 53 64 56", BARK_LIGHT, 2.4)], 4),
  part(crown, GOLD, [
    fill("M14 10 L35 35 L41 9 L45 56 L16 56 Z", GOLD_DARK), fill("M55 31 L68 1 L65 56 L52 56 Z", GOLD_DARK),
    fill("M68 1 L78 30 L74 56 L65 56 Z", GOLD_LIGHT), fill("M92 10 L95 32 L92 56 L85 56 Z", GOLD_LIGHT),
    stroke("M22 48.5 Q62 39 100 47.5", "#b8731a", 4.4),
  ], 4.8),
  fill("M69 28 L76 36 L69 45 L62 36 Z", "#ff3b36", 3.6), fill("M69 30.5 L69 36 L64.6 36 Z", "#ffb3a6"),
] };

const { "rootbound-crown": png } = await drawAll({ "rootbound-crown": rootboundCrown });
await sharp(png).webp({ lossless: true, effort: 6 }).toFile("public/assets/wildstat/player-parts/rootbound-crown.webp");
if (process.argv[2]) writeFileSync(process.argv[2], (await drawAll({ "rootbound-crown": rootboundCrown }, 5))["rootbound-crown"]);
