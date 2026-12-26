import { cloudField, DEEP, FIELD_SIZE, FINE, HEADER, ROLL } from "./cloudspire-field";

const HEIGHT = 40;
const ROWS = 4;

// The sprite recorder reuses one small sheet. Soft edges let two adjacent wisps
// pass in front of the boots without needing a second full-screen fog pass.
function createVeilSheet(doc: Document) {
  const sheet = doc.createElement("canvas");
  sheet.width = FIELD_SIZE;
  sheet.height = HEIGHT * ROWS;
  const ctx = sheet.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(sheet.width, sheet.height), field = cloudField();
  for (let y = 0; y < sheet.height; y++) {
    const row = Math.floor(y / HEIGHT);
    for (let x = 0; x < sheet.width; x++) {
      const i = (y * sheet.width + x) * 4;
      const v = (y % HEIGHT) / HEIGHT;
      const sample = ((row * 32 + Math.floor(v * 24)) * FIELD_SIZE + x) * 4;
      const crest = field[sample + 3] / 255;
      const dx = 2 * x / (sheet.width - 1) - 1, dy = 2 * v - .99 + .16 * Math.sin(6 * dx + row);
      const mask = Math.max(0, 1 - dx * dx - dy * dy);
      image.data[i] = 181 + 67 * crest;
      image.data[i + 1] = 207 + 46 * crest;
      image.data[i + 2] = 243 + 12 * crest;
      image.data[i + 3] = 255 * mask * mask * (.47 + .6 * crest + field[sample] / 920);
    }
  }
  ctx.putImageData(image, 0, 0);
  return sheet;
}

// Bilinear sampling keeps even a slow walk through the bank continuous.
function density(u: number, v: number) {
  const field = cloudField(), mask = FIELD_SIZE - 1;
  const x = u * FIELD_SIZE - .5, y = v * FIELD_SIZE - .5;
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const a = (iy & mask) * FIELD_SIZE, b = ((iy + 1) & mask) * FIELD_SIZE;
  const l = ix & mask, r = (ix + 1) & mask;
  return ((field[(a + l) * 4] * (1 - fx) + field[(a + r) * 4] * fx) * (1 - fy)
    + (field[(b + l) * 4] * (1 - fx) + field[(b + r) * 4] * fx) * fy) / 255;
}

export function veilOpacity(data: Float32Array, x: number, y: number) {
  const bank = density(x / DEEP[0] + data[2], y / DEEP[1] + data[3]) * .65
    + density(x / ROLL[0] + data[4], y / ROLL[1] + data[5]) * .35;
  let clear = 0;
  for (let i = HEADER; i < data.length && data[i + 2]; i += 4) {
    const dx = (x - data[i]) * data[i + 2], dy = (y - data[i + 1]) * data[i + 2];
    const f = Math.max(0, 1 - dx * dx - dy * dy);
    clear = Math.max(clear, Math.abs(data[i + 3]) * f * f);
  }
  return Math.min(.76, .08 + bank * bank * 1.5) * (1 - .65 * clear);
}

export function createCloudspireVeil(ctx: CanvasRenderingContext2D) {
  let sheet: HTMLCanvasElement | null | undefined;
  return (data: Float32Array, x: number, y: number) => {
    if (sheet === undefined) sheet = createVeilSheet(document);
    if (!sheet) return;
    const alpha = veilOpacity(data, x, y) * ctx.globalAlpha;
    // Centre each wisp on the wind's moving grid. Its position is independent of the walker.
    const cell = (x / FINE[0] + data[6]) * 16;
    const first = Math.floor(cell), f = cell - first;
    const blend = f * f * (3 - 2 * f);
    const phase = (y / FINE[1] + data[7]) * Math.PI * 2;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    for (let i = first; i <= first + 1; i++) {
      const row = i & (ROWS - 1);
      const left = x + (i - cell) * FINE[0] / 16 - 76;
      const top = y - HEIGHT / 2 + Math.sin(phase + row * 1.3) * 3;
      ctx.globalAlpha = alpha * (i === first ? 1 - blend : blend);
      ctx.drawImage(sheet, 0, row * HEIGHT, FIELD_SIZE, HEIGHT, left, top, 152, HEIGHT);
    }
    ctx.restore();
  };
}
