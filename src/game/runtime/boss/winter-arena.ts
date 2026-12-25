import { DRAGON_FIELD } from "../../../../shared/dragon-field";
type Painter = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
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


/** A frost-covered stone floor. All cuts, grain and frost are seeded in world
 * coordinates, so adjacent cached tiles meet on the same line at any zoom. */
export const winterGround = {
  world: { w: DRAGON_FIELD.width, h: DRAGON_FIELD.height },
  ready: () => true,
  paint(g: Painter, col: number, row: number, size: number) {
    const { boss, radius } = DRAGON_FIELD;
    const left = col * size - boss.x, top = row * size - boss.y - 29;
    g.save();
    g.translate(-left, -top);
    const floor = g.createRadialGradient(0, -40, 24, 0, 0, radius * 1.43);
    floor.addColorStop(0, "#465c6c");
    floor.addColorStop(.63, "#334755");
    floor.addColorStop(.74, "#2a3b4a");
    floor.addColorStop(1, "#121d29");
    g.fillStyle = floor;
    g.fillRect(left, top, size, size);
    let seed = 37219;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const stroke = (r: number, line: number, color: string, a = 0, b = TAU) => {
      g.beginPath();
      g.arc(0, 0, r, a, b);
      g.lineWidth = line;
      g.strokeStyle = color;
      g.stroke();
    };
    for (const r of [174, 358, radius]) {
      stroke(r, r === radius ? 30 : 2, "#15263765");
      stroke(r + (r === radius ? 16 : 2), 1.25, "#a8d3e839");
    }
    stroke(radius - 16, 2, "#acc9de95");
    for (let i = 0; i < 56; i++) {
      const a = TAU * i / 56;
      stroke(radius, 25, i % 3 === 0 ? "#698aa241" : "#87aac926", a + .002, a + TAU / 56 - .002);
      stroke(radius + 10, 2 + random() * 3, "#c6e8f463", a + .002, a + .077);
    }
    // Scuffed slate, with the bright snow confined to the outer bank.
    for (let i = 0; i < 5400; i++) {
      const a = random() * TAU, frost = i < 2300;
      const r = frost ? radius + 19 + random() ** 2 * 162 : Math.sqrt(random()) * radius;
      const x = r * Math.cos(a), y = r * Math.sin(a);
      const length = random() ** 2 * (frost ? 13 : 5) + .7;
      if (x < left - 15 || x > left + size + 15 || y < top - 15 || y > top + size + 15) continue;
      if (frost && Math.sin(5 * a) + Math.sin(13 * a) < -.6) continue;
      oval(g, x, y, length, length * .5, frost ? "#d4edff31" : i % 2 ? "#0d1d301b" : "#b2d4ec13");
    }
    g.restore();
    return true;
  },
};
