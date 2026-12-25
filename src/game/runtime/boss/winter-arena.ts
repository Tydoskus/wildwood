type Painter = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
export const arenaWidth = 720,
  arenaHeight = 632;
export const spotX = (lane: number) => 360 + (lane - 2) * 136;
export const spotY = (lane: number) => 548 - (lane - 2) ** 2 * 9;

export function oval(g: Painter, x: number, y: number, rx: number, ry: number, color: string) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, TAU);
  g.fillStyle = color;
  g.fill();
}

export function light(g: Painter, x: number, y: number, r: number, color: string) {
  if (r <= 0) return;
  const halo = g.createRadialGradient(x, y, 0, x, y, r);
  halo.addColorStop(0, color);
  halo.addColorStop(1, color.slice(0, 7) + "00");
  g.fillStyle = halo;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
}

/** A worn stone floor under a single pool of light. All surface detail stays still through camera impacts. */
export function winterArena() {
  const layer = document.createElement("canvas");
  layer.width = arenaWidth * 1.5;
  layer.height = arenaHeight * 1.5;
  const g = layer.getContext("2d")!;
  g.scale(1.5, 1.5);
  let state = 1171;
  const rnd = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const floor = g.createRadialGradient(360, 327, 40, 360, 330, 480);
  floor.addColorStop(0, "#485969");
  floor.addColorStop(0.7, "#324150");
  floor.addColorStop(1, "#19232f");
  g.fillStyle = floor;
  g.fillRect(0, 0, 720, 632);

  // Fine, low-contrast grain keeps the large empty area quiet at phone sizes.
  const surface = g.getImageData(0, 0, layer.width, layer.height);
  const pixels = surface.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const amount = (rnd() + rnd() - 1) * 6;
    for (let c = 0; c < 3; c++) pixels[i + c] += amount;
  }
  g.putImageData(surface, 0, 0);
  g.save();
  g.translate(360, 350);
  g.scale(1, 0.65);
  function arc(radius: number, start: number, end: number, width: number, color: string) {
    g.beginPath();
    g.arc(0, 0, radius, start, end);
    g.lineWidth = width;
    g.strokeStyle = color;
    g.stroke();
  }
  arc(382, 0, TAU, 18, "#16223134");
  arc(392, 0, TAU, 2, "#8595a43e");
  arc(373, 0, TAU, 2, "#18222d8c");
  arc(371, 0, TAU, 2, "#a6bacb45");
  for (let i = 0; i < 68; i++) {
    const a = TAU * rnd();
    arc(371 + rnd() * 21, a, a + rnd() * 0.17, 0.6 + rnd() * 2, i % 2 ? "#c3d5e224" : "#12203530");
  }
  // A faint trace of frost collects beyond the edge, away from the five positions.
  for (let i = 0; i < 3300; i++) {
    const a = TAU * rnd(),
      r = 393 + Math.pow(rnd(), 2) * 125;
    const x = Math.cos(a) * r,
      y = Math.sin(a) * r;
    if (y > 180 || Math.sin(a * 7) + Math.cos(a * 13) < -0.45) continue;
    oval(g, x, y, 0.6 + rnd() * 2, 0.45 + rnd() * 1.5, "#c3d7e921");
  }
  g.restore();
  return layer;
}
