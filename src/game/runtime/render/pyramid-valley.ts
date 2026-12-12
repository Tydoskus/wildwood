// Static landmarks in world coordinates. The open centre and south-east corner
// are reserved for the portals and Sunscarab's arena.
type Brush = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const pyramids = [
  { x: 1630, y: 2510, scale: 4.1 },
  { x: 800, y: 2050, scale: 2.5 },
  { x: 1080, y: 2390, scale: 1.65 },
  { x: 2310, y: 640, scale: 3.9 },
  { x: 3120, y: 1750, scale: 2.8 },
  { x: 3110, y: 3000, scale: 3.45 },
  { x: 3420, y: 3430, scale: 1.85 },
  { x: 535, y: 635, scale: 2.95 },
  { x: 1540, y: 4350, scale: 2.45 },
];
const obelisks = [
  [2080, 2620], [2720, 2620], [2080, 2210], [2720, 2210],
  [3830, 3330], [4270, 3330], [3420, 1350], [3880, 1350],
  [1350, 3590], [1350, 3150], [2190, 1200], [2610, 1200],
];

function face(ctx: Brush, color: string, ...points: number[]) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  ctx.fill();
}

function pyramid(ctx: Brush) {
  // Two stone faces share the ridge from the cap to the near corner.
  face(ctx, "#65341f66", -101, 48, 1, -28, 145, 36, 48, 81);
  face(ctx, "#573021", -103, 48, 0, -103, 104, 20, 41, 76);
  face(ctx, "#eaba72", -100, 46, 0, -98, 100, 19, 40, 72);
  face(ctx, "#99522e", 0, -98, 100, 19, 40, 72);
  // Courses follow the perspective of each face. Stagger the block joints.
  ctx.beginPath();
  for (let row = 2; row <= 10; row++) {
    const t = row / 10;
    ctx.moveTo(-100 * t, -98 + 144 * t);
    ctx.lineTo(40 * t, -98 + 170 * t);
    ctx.lineTo(100 * t, -98 + 117 * t);
    for (let col = row % 2 ? 1 : 2; col < row; col += 2) {
      const f = col / row, x = -100 + 140 * f, y = 144 + 26 * f;
      ctx.moveTo(x * t, -98 + y * t);
      ctx.lineTo(x * (t - .1), -98 + y * (t - .1));
    }
  }
  ctx.strokeStyle = "#67361965";
  ctx.lineWidth = 1.1;
  ctx.stroke();
  face(ctx, "#ffe3a7", -100, 46, 0, -98, -4, -84);
  face(ctx, "#ffdf96", 0, -98, 40, 72, 37, 71);
  face(ctx, "#24475a", -25, -62, 0, -98, 25, -68.75, 10, -55.5);
  face(ctx, "#ffe072", -20, -69.2, 0, -98, 20, -74.6, 8, -64);
  face(ctx, "#c18022", 0, -98, 20, -74.6, 8, -64);
  // Recessed doorway, turquoise lintel and stairs on the lit face.
  face(ctx, "#884321", -43, 56, -39, 24, -9, 29, -7, 63);
  face(ctx, "#302332", -36, 57, -33, 30, -16, 33, -14, 61);
  face(ctx, "#1c676f", -44, 21, -5, 28, -8, 34, -42, 28);
  face(ctx, "#ffda6c", -45, 19, -4, 26, -5, 29, -44, 22);
  for (let i = 0; i < 5; i++) {
    const x = -40 - i * 3, y = 55 + i * 4;
    face(ctx, "#f7c782", x, y, -11, y + 6, -11, y + 10, x - 3, y + 4);
    face(ctx, "#9c572d", x - 3, y + 3, -11, y + 9, -11, y + 11, x - 3, y + 5);
  }
}

function obelisk(ctx: Brush) {
  face(ctx, "#6439226b", -40, 4, 32, -14, 120, 18, 47, 23);
  ctx.fillStyle = "#673c27";
  ctx.fillRect(-40, -26, 80, 40);
  ctx.fillStyle = "#e8b46c";
  ctx.fillRect(-36, -23, 72, 23);
  face(ctx, "#6e4129", -29, -9, -20, -156, 0, -189, 20, -156, 29, -9);
  face(ctx, "#ffce80", -24, -13, -16, -154, 8, -154, 12, -13);
  face(ctx, "#ffd55e", -18, -157, 0, -185, 18, -157);
  ctx.fillStyle = "#195065";
  ctx.fillRect(-18, -153, 36, 9);
  ctx.fillRect(-24, -35, 48, 8);
  ctx.strokeStyle = "#85492b";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(-5, -120, 7, 10, 0, 0, Math.PI * 2);
  ctx.moveTo(-5, -110);
  ctx.lineTo(-5, -84);
  ctx.moveTo(-15, -106);
  ctx.lineTo(5, -106);
  ctx.moveTo(-14, -75);
  ctx.lineTo(-5, -57);
  ctx.lineTo(4, -75);
  ctx.stroke();
}

export function valleyLandmarks(ctx: Brush, visible: (x: number, y: number, r: number) => boolean) {
  for (const { x, y, scale } of pyramids) {
    if (!visible(x + 21 * scale, y - 10 * scale, 125 * scale)) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    pyramid(ctx);
    ctx.restore();
  }
  for (const [x, y] of obelisks) {
    if (!visible(x + 40, y - 80, 112)) continue;
    ctx.save();
    ctx.translate(x, y);
    obelisk(ctx);
    ctx.restore();
  }
}

// Winged sun inlaid in the plaza floor, scaled to either plaza.
export function wingedSun(ctx: Brush, radius: number) {
  ctx.save();
  ctx.scale(radius / 300, radius / 300);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    for (let i = 0; i < 5; i++) {
      const y = i * 16 - 38, tip = 220 - i * 23;
      face(ctx, i === 0 ? "#efbb59" : i % 2 ? "#32636d" : "#37877f", 45, y, tip, y - 38, tip - 20, y - 18, 45, y + 13);
    }
    ctx.restore();
  }
  for (const [r, color] of [[62, "#504036"], [55, "#efbc55"], [44, "#c56030"]] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
