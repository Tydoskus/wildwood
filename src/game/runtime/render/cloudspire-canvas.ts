import { HEADER, NOISE_SIZE, SHOT_POWER, windTexture } from "./cloudspire-field";

// Canvas has no GPU field to sample. Carry a smaller grid of fog parcels in
// software, distributing their density between the four receiving cells.
export function createCanvasFog(doc: Document) {
  const width = 88, height = 128, n = width * height;
  const tile = doc.createElement("canvas");
  tile.width = width; tile.height = height;
  const ctx = tile.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(width, height), rgba = image.data;
  const noise = windTexture(), mask = NOISE_SIZE - 1;
  let vx = new Float32Array(n), vy = new Float32Array(n);
  let nextVX = new Float32Array(n), nextVY = new Float32Array(n);
  const columnWind = new Float32Array(width);
  let density = new Float32Array(n), next = new Float32Array(n);
  let ox = 0, oy = 0, sx = 1, sy = 1, last = -Infinity;
  function push(data: Float32Array, k: number) {
    const j = HEADER + k * 4;
    const dx = data[j + 2] - data[j], dy = data[j + 3] - data[j + 1];
    const length = Math.hypot(dx, dy);
    if (length < .01) return;
    const x = (data[j] + dx / 2 - ox) / sx - .5, y = (data[j + 1] + dy / 2 - oy) / sy - .5;
    const nx = -dy / length, ny = dx / length;
    const power = (k ? SHOT_POWER : data[15]) * Math.min(35, length);
    for (let row = Math.max(0, Math.floor(y - 55 / sy)); row < height && row <= y + 55 / sy; row++) {
      for (let col = Math.max(0, Math.floor(x - 55 / sx)); col < width && col <= x + 55 / sx; col++) {
        const a = (col - x) * sx, b = (row - y) * sy;
        const side = a * nx + b * ny, along = b * nx - a * ny;
        const force = power * 4.2 * Math.exp(-.005 * along * along - .00195 * side * side) * Math.tanh(side / 4);
        const i = row * width + col;
        vx[i] += nx * force; vy[i] += ny * force;
      }
    }
  }
  return (world: CanvasRenderingContext2D, data: Float32Array) => {
    const time = data[12];
    if (data[13] >= 0) {
      const reset = data[13] === 0 || time - last > .3;
      const dt = reset ? 0 : data[13];
      if (reset) { vx.fill(0); vy.fill(0); }
      const nextX = data[4], nextY = data[5], dx = data[6] / width, dy = data[7] / height;
      if (!reset) {
        for (let k = 0; k < data[14]; k++) push(data, k);
        next.fill(0);
        nextVX.fill(0); nextVY.fill(0);
        const ratio = sx * sy / (dx * dy);
        // Crossed shears have zero divergence. A stationary camera cannot
        // produce a permanent source or sink in an undisturbed bank.
        for (let col = 0; col < width; col++) {
          const sample = ((ox + (col + .5) * sx + time * 7) * .57) & mask;
          columnWind[col] = 13 + (noise[4 * sample + 2] - 128) * .22;
        }
        const drag = Math.exp(-5.8 * dt);
        for (let row = 0; row < height; row++) {
          const y = oy + (row + .5) * sy;
          const sample = ((y - time * 13) * .57) & mask;
          const rowWind = -7 + (noise[4 * sample * NOISE_SIZE + 1] - 128) * .22;
          for (let col = 0; col < width; col++) {
            const i = row * width + col;
            const x = ox + (col + .5) * sx;
            const u = (x - nextX + (vx[i] + rowWind) * dt) / dx - .5;
            const v = (y - nextY + (vy[i] + columnWind[col]) * dt) / dy - .5;
            if (u < 0 || v < 0 || u >= width - 1 || v >= height - 1) continue;
            const dest = (v | 0) * width + (u | 0), fx = u - (u | 0), fy = v - (v | 0);
            if (Math.abs(vx[i]) + Math.abs(vy[i]) > .1) {
              const cell = Math.round(v) * width + Math.round(u);
              nextVX[cell] += vx[i] * drag;
              nextVY[cell] += vy[i] * drag;
            }
            const amount = density[i] * ratio;
            next[dest] += (1 - fx) * (1 - fy) * amount;
            next[dest + 1] += fx * (1 - fy) * amount;
            next[dest + width] += (1 - fx) * fy * amount;
            next[dest + width + 1] += fx * fy * amount;
          }
        }
      }
      for (let i = 0; i < n; i++) {
        const x = nextX + (i % width + .5) * dx, y = nextY + ((i / width | 0) + .5) * dy;
        if (reset || x < ox + 2 * sx || x > ox + (width - 2) * sx || y < oy + 2 * sy || y > oy + (height - 2) * sy) {
          const a = 4 * ((((y - time * 13) * .26) & mask) * NOISE_SIZE + (((x + time * 7) * .26) & mask));
          next[i] = .12 + noise[a] * .003;
        }
        const d = next[i] = Math.min(2., next[i]);
        rgba[4*i] = 160 + d * 76; rgba[4*i+1] = 201 + d * 52;
        rgba[4*i+2] = 247; rgba[4*i+3] = Math.min(226, d * 226);
      }
      if (!reset) {
        const oldX = vx, oldY = vy;
        vx = nextVX; vy = nextVY; nextVX = oldX; nextVY = oldY;
      }
      const old = density; density = next; next = old;
      ox = nextX; oy = nextY; sx = dx; sy = dy; last = time;
      ctx.putImageData(image, 0, 0);
    }
    world.save();
    world.imageSmoothingEnabled = true;
    world.drawImage(tile, ox - data[0], oy - data[1], width * sx, height * sy);
    world.restore();
  };
}
