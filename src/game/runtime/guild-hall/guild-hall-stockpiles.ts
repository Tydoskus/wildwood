import { GUILD_HALL_STOCKPILES } from "../../../../shared/guild-hall";
import { guildHallShown } from "../../guild-hall";
import type { Camera } from "../render/camera";
import { withoutBiomeGrade } from "../render/gpu-fx-hint";

const INK = "#1b140d";
const LABEL_FONT = '900 13px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif';

function fillTier(value: number, goal: number): 0 | 1 | 2 | 3 {
  const ratio = goal > 0 ? value / goal : 0;
  if (ratio >= 0.8) return 3;
  if (ratio >= 0.4) return 2;
  if (value > 0) return 1;
  return 0;
}

function drawOutlinedBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  topHighlight?: string,
) {
  ctx.fillStyle = fill;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 3);
  ctx.fill();
  ctx.stroke();
  if (topHighlight) {
    ctx.fillStyle = topHighlight;
    ctx.fillRect(x + 2, y + 2, Math.max(0, w - 4), Math.min(4, Math.max(2, h * 0.25)));
  }
}

function drawFish(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, body: string, fin: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = body;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(0, 0, 8, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = fin;
  ctx.beginPath();
  ctx.moveTo(-7, 0);
  ctx.lineTo(-12, -3.5);
  ctx.lineTo(-12, 3.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.fillRect(3.5, -1.4, 1.8, 1.8);
  ctx.restore();
}

function drawFoodBay(ctx: CanvasRenderingContext2D, cx: number, baseY: number, tier: 0 | 1 | 2 | 3) {
  // Base wooden crate
  drawOutlinedBox(ctx, cx - 22, baseY - 14, 44, 24, "#7c522d", "#9b6b3e");
  ctx.strokeStyle = "#4b2e16";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 20, baseY - 2); ctx.lineTo(cx + 20, baseY - 2);
  ctx.moveTo(cx - 10, baseY - 13); ctx.lineTo(cx - 10, baseY + 9);
  ctx.moveTo(cx + 10, baseY - 13); ctx.lineTo(cx + 10, baseY + 9);
  ctx.stroke();

  if (tier >= 1) {
    drawFish(ctx, cx - 7, baseY - 15, -0.25, "#92c5dc", "#699db6");
    drawFish(ctx, cx + 8, baseY - 14, 0.3, "#e49b72", "#be744d");
  }
  if (tier >= 2) {
    // Provision barrel behind-left of crate
    drawOutlinedBox(ctx, cx - 24, baseY - 34, 22, 24, "#6f4725", "#8f6037");
    ctx.fillStyle = "#3c4146";
    ctx.fillRect(cx - 24, baseY - 28, 22, 3);
    ctx.fillRect(cx - 24, baseY - 17, 22, 3);
    drawFish(ctx, cx + 3, baseY - 21, -0.1, "#b4d9ea", "#7caac0");
  }
  if (tier >= 3) {
    // Overflowing grain/provision sack + extra golden fish
    ctx.fillStyle = "#c8ad7c";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx + 12, baseY - 24, 11, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#916b3b";
    ctx.fillRect(cx + 7, baseY - 36, 10, 4);
    drawFish(ctx, cx - 12, baseY - 36, 0.2, "#f0c869", "#c4983d");
  }
}

function drawOreChunk(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, light: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = fill;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-r, r * 0.35);
  ctx.lineTo(-r * 0.65, -r * 0.72);
  ctx.lineTo(r * 0.25, -r * 0.9);
  ctx.lineTo(r * 0.95, -r * 0.15);
  ctx.lineTo(r * 0.65, r * 0.75);
  ctx.lineTo(-r * 0.55, r * 0.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.moveTo(-r * 0.45, -r * 0.45);
  ctx.lineTo(r * 0.15, -r * 0.62);
  ctx.lineTo(r * 0.4, -r * 0.08);
  ctx.lineTo(-r * 0.2, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawOreBay(ctx: CanvasRenderingContext2D, cx: number, baseY: number, tier: 0 | 1 | 2 | 3, time: number) {
  // Iron-banded stone/timber ore bin
  drawOutlinedBox(ctx, cx - 23, baseY - 14, 46, 24, "#4b5158", "#69717a");
  ctx.fillStyle = "#2b2f34";
  ctx.fillRect(cx - 22, baseY - 6, 44, 3);
  ctx.fillRect(cx - 22, baseY + 3, 44, 3);

  if (tier >= 1) {
    drawOreChunk(ctx, cx - 10, baseY - 15, 8, "#c87a42", "#eb9e65");
    drawOreChunk(ctx, cx + 8, baseY - 14, 8, "#8e99a4", "#bdc7d1");
  }
  if (tier >= 2) {
    drawOreChunk(ctx, cx - 1, baseY - 21, 9, "#4e98b8", "#8cd4f2");
    drawOreChunk(ctx, cx + 13, baseY - 20, 7.5, "#c87a42", "#eb9e65");
    drawOreChunk(ctx, cx - 13, baseY - 21, 7, "#8e99a4", "#bdc7d1");
  }
  if (tier >= 3) {
    drawOreChunk(ctx, cx - 6, baseY - 29, 8.5, "#59b37d", "#93e5b2");
    drawOreChunk(ctx, cx + 6, baseY - 28, 8.5, "#7e68b8", "#b9a6f0");
    drawOreChunk(ctx, cx, baseY - 35, 7.5, "#4e98b8", "#9ce4ff");
    // Subtle glint pulse on the full ore heap
    const glint = Math.max(0, Math.sin(time * 3.1));
    if (glint > 0.45) {
      ctx.save();
      ctx.globalAlpha = (glint - 0.45) * 1.6;
      ctx.fillStyle = "#fff";
      ctx.fillRect(cx - 1, baseY - 40, 2, 7);
      ctx.fillRect(cx - 3.5, baseY - 37.5, 7, 2);
      ctx.restore();
    }
  }
}

function drawLog(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, r: number, bark: string, endFill: string) {
  ctx.fillStyle = bark;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(x - len / 2, y - r, len, r * 2, r);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = endFill;
  ctx.beginPath();
  ctx.ellipse(x + len / 2 - r * 0.7, y, r * 0.65, r * 0.85, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawWoodBay(ctx: CanvasRenderingContext2D, cx: number, baseY: number, tier: 0 | 1 | 2 | 3) {
  // Timber rack uprights
  drawOutlinedBox(ctx, cx - 22, baseY - 12, 6, 22, "#5c3b1e");
  drawOutlinedBox(ctx, cx + 16, baseY - 12, 6, 22, "#5c3b1e");
  drawOutlinedBox(ctx, cx - 22, baseY + 4, 44, 6, "#6d4725");

  if (tier >= 1) {
    drawLog(ctx, cx - 2, baseY + 1, 38, 5, "#7d512b", "#d9b583");
    drawLog(ctx, cx - 2, baseY - 6, 38, 5, "#6c4322", "#cca472");
  }
  if (tier >= 2) {
    drawLog(ctx, cx - 2, baseY - 13, 36, 5, "#8b5c33", "#e2be8d");
    drawLog(ctx, cx - 2, baseY - 20, 34, 4.8, "#6a4221", "#cfa775");
  }
  if (tier >= 3) {
    drawLog(ctx, cx - 2, baseY - 27, 32, 4.8, "#583519", "#c29663");
    drawLog(ctx, cx - 2, baseY - 33, 28, 4.5, "#7d512b", "#e6c696");
    // Rope lashing around the full timber stack
    ctx.strokeStyle = "#d9c293";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 10, baseY - 35); ctx.lineTo(cx - 10, baseY + 4);
    ctx.moveTo(cx + 6, baseY - 35); ctx.lineTo(cx + 6, baseY + 4);
    ctx.stroke();
  }
}

function drawMiniBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, ratio: number, fill: string) {
  ctx.fillStyle = "rgba(0, 0, 0, .78)";
  ctx.fillRect(x - 1, y - 1, w + 2, 6);
  ctx.fillStyle = "#1c2023";
  ctx.fillRect(x, y, w, 4);
  if (ratio > 0) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, Math.round(w * Math.min(1, ratio)), 4);
  }
}

/**
 * Draws the Guild Hall's courtyard Weekly Supply Stockpiles (Food, Ore, Wood) on the east lawn
 * north of the Fishing Pond. Visually grows as guild members donate resources in Battles -> Setup.
 */
export function createGuildHallStockpilesRenderer(options: {
  ctx: CanvasRenderingContext2D;
  camera: Camera;
  time: () => number;
  active: () => boolean;
}) {
  return function drawGuildHallStockpiles() {
    if (!options.active() || guildHallShown.indoors) return;
    const { ctx, camera } = options;
    const t = options.time();
    const cx = GUILD_HALL_STOCKPILES.x - camera.x;
    const cy = GUILD_HALL_STOCKPILES.y - camera.y;
    const { halfW, halfH } = GUILD_HALL_STOCKPILES;
    const { food, ore, wood, goal } = guildHallShown.supplies;

    ctx.save();
    // Soft ground shadow
    ctx.fillStyle = "rgba(18, 28, 14, .34)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + halfH - 2, halfW + 10, 18, 0, 0, Math.PI * 2);
    ctx.fill();

    // Timber platform deck
    drawOutlinedBox(ctx, cx - halfW, cy - halfH + 8, halfW * 2, halfH * 2 - 8, "#6a4729", "#875c37");
    ctx.strokeStyle = "#482e18";
    ctx.lineWidth = 1.5;
    for (let px = cx - halfW + 24; px < cx + halfW - 12; px += 24) {
      ctx.beginPath();
      ctx.moveTo(px, cy - halfH + 10);
      ctx.lineTo(px, cy + halfH - 2);
      ctx.stroke();
    }
    // Corner bollards
    for (const [bx, by] of [
      [cx - halfW + 2, cy - halfH + 2],
      [cx + halfW - 10, cy - halfH + 2],
      [cx - halfW + 2, cy + halfH - 12],
      [cx + halfW - 10, cy + halfH - 12],
    ]) {
      drawOutlinedBox(ctx, bx, by, 8, 12, "#4f331c", "#744d2d");
    }

    // Three supply bays: Food (left), Ore (center), Wood (right)
    const bayY = cy + 6;
    drawFoodBay(ctx, cx - 56, bayY, fillTier(food, goal));
    drawOreBay(ctx, cx, bayY, fillTier(ore, goal), t);
    drawWoodBay(ctx, cx + 56, bayY, fillTier(wood, goal));

    // Compact fill bars along the front edge of the deck
    const safeGoal = Math.max(1, goal);
    drawMiniBar(ctx, cx - 74, cy + halfH + 4, 36, food / safeGoal, "#75d982");
    drawMiniBar(ctx, cx - 18, cy + halfH + 4, 36, ore / safeGoal, "#7dc4e8");
    drawMiniBar(ctx, cx + 38, cy + halfH + 4, 36, wood / safeGoal, "#d9a966");

    withoutBiomeGrade(() => {
      const bob = Math.sin(t * 2.1) * 1.5;
      ctx.font = LABEL_FONT;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineJoin = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.fillStyle = "#f2e7cf";
      ctx.strokeText("Stockpiles", cx, cy - halfH - 16 + bob);
      ctx.fillText("Stockpiles", cx, cy - halfH - 16 + bob);
    });
    ctx.restore();
  };
}
