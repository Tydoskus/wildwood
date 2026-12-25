import { dragonAttack, raidRewardText, WORLD_BOSS } from "../../../../shared/world-boss";
import type { WorldBossView } from "../../../coop/services/world-boss-service";
import type { PlayerAppearanceAssets } from "../../player-appearance";
import { residentDrawable } from "../render/resident-image";
import { createChristmasDragon, DRAGON_X, DRAGON_Y, DRAGON_SCALE } from "./christmas-dragon";
import { venomDrop, venomLight } from "./dragon-venom";
import { createRaidParty, type RaidOutfit } from "./world-boss-party";
import { arenaWidth, arenaHeight, light, oval, spotX, spotY, winterArena } from "./winter-arena";
export type { RaidOutfit } from "./world-boss-party";

type Paint = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function selectedSpot(xFraction: number) {
  return Math.min(4, Math.max(0, Math.round((xFraction * arenaWidth - 360) / 136) + 2));
}

function ring(g: Paint, x: number, y: number, rx: number, ry: number, color: string, thickness: number, part = 1) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, -Math.PI / 2, TAU * part - Math.PI / 2);
  g.lineWidth = thickness;
  g.strokeStyle = color;
  g.stroke();
}

export function arenaText(g: Paint, value: string, x: number, y: number, size: number, color = "#fff") {
  g.font = "900 " + size + 'px "Wildstat Chat", Nunito, sans-serif';
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.lineWidth = Math.max(4, size * 0.17);
  g.strokeStyle = "#090d13";
  g.strokeText(value, x, y);
  g.fillStyle = color;
  g.fillText(value, x, y);
}

export function raidWarning(t: number, round: number) {
  const beat = Math.max(1, Math.floor((t - 0.86) / WORLD_BOSS.beat) + 1);
  const attack = dragonAttack(round, beat);
  return { ...attack, age: t - attack.impact };
}

type Attack = ReturnType<typeof raidWarning>;

function groundMarks(g: Paint, attack: Attack, warning: boolean, lane: number | null) {
  g.save();
  for (let i = 0; i < 5; i++) {
    const x = spotX(i),
      y = spotY(i),
      danger = warning && attack.lanes.includes(i);
    const selected = lane === i;
    oval(g, x, y, 56, 21, danger ? "#287100bc" : "#13233466");
    ring(g, x, y, 56, 21, "#0d1720c9", 6);
    ring(g, x, y, 56, 21, selected ? "#fff" : danger ? "#88ff41" : "#a1b8c6", selected ? 4 : 2);
    if (!danger) continue;
    const remaining = clamp(-attack.age / 2.8);
    light(g, x, y - 8, 63, "#74ff2f62");
    ring(g, x, y, 10 + 39 * remaining, 4 + 12 * remaining, "#c8ff77", 2.5);
    g.strokeStyle = "#a3ff53";
    g.lineWidth = 3;
    for (const side of [-1, 1]) {
      const edge = x + side * 66;
      g.beginPath();
      g.moveTo(edge + side * 6, y - 6);
      g.lineTo(edge, y);
      g.lineTo(edge + side * 6, y + 6);
      g.stroke();
    }
  }
  g.restore();
}

/** A travelling pulse reaches the marked ground on the server's impact second. */
function venomAttack(g: Paint, attack: Attack, mouth: { x: number; y: number }, t: number) {
  const { age, rain, lanes } = attack;
  const flight = rain ? 0.52 : 0.34;
  if (age < -flight || age >= 0.86) return;
  const tick = Math.floor(t * 28);
  g.save();
  if (!rain) {
    g.globalAlpha = clamp((age + flight) * 9) * clamp((0.19 - age) * 7);
    venomLight(g, mouth.x, mouth.y, 66);
  }
  for (const lane of lanes) {
    const x = spotX(lane),
      y = spotY(lane);
    const ox = rain ? x + (lane - 2) * 21 : mouth.x,
      oy = rain ? -40 : mouth.y;
    const dx = x - ox,
      dy = y - oy;
    const head = clamp((age + flight) / flight);
    const trail = rain ? 0.125 : 0.39;
    const tail = clamp((age + flight - trail) / flight);
    if (head > tail) {
      const angle = -Math.atan2(dx, dy);
      const count = rain ? 6 : 18;
      for (let i = 0; i <= count; i++) {
        const u = i / count,
          f = tail + (head - tail) * u;
        const drift = Math.sin(11 * f + lane + age * 26) * f * (rain ? 1.5 : 7);
        const radius = (rain ? 5 + 13 * u : 6 + 15 * f) * (1 + 0.15 * Math.sin(7 * i + t * 31));
        g.save();
        g.translate(ox + dx * f + drift, oy + dy * f);
        g.rotate(angle);
        g.globalAlpha = clamp((head - tail) * 6) * (rain ? 0.18 + 0.82 * u : 0.79);
        venomDrop(g, tick + lane + i, radius, rain ? 13 : radius * 1.1);
        g.restore();
      }
      g.globalAlpha = clamp((head - tail) * 7) * 0.83;
      venomLight(g, ox + dx * head, oy + dy * head, 58);
    }
    if (age < 0) continue;
    const a = clamp(age / 0.86);
    g.globalAlpha = (1 - a) ** 2;
    venomLight(g, x, y - 9, 116);
    ring(g, x, y, 21 + 54 * Math.sqrt(a), 9 + 22 * Math.sqrt(a), "#dbffa4", 5 - 4 * a);
    for (let j = 0; j < 6; j++) {
      g.save();
      g.translate(x + (j - 2.5) * 14, y + 5 * Math.sin(j * 8));
      g.rotate(Math.PI + 0.22 * Math.sin(j + t * 9));
      venomDrop(g, tick + j, 16 - 6 * a, (12 + (j % 3) * 5) * (1 - 0.65 * a));
      g.restore();
    }
    for (let j = 0; j < 18; j++) {
      const seed = j * 2.4 + lane;
      const sx = x + Math.cos(seed) * a * 91;
      const sy = y - (70 + (j % 4) * 57) * a + 205 * a * a;
      if (sy > y + 9) continue;
      g.globalAlpha = clamp(1.4 - 1.5 * a);
      g.fillStyle = j % 2 ? "#8dff33" : "#deff83";
      g.fillRect(sx, sy, 2.4, 4);
    }
  }
  g.restore();
}

export function createWorldBossArena(
  g: Paint,
  sheet: CanvasImageSource,
  assets: PlayerAppearanceAssets,
  outfit: RaidOutfit,
  shadow: HTMLImageElement,
) {
  const background = winterArena(),
    dragon = createChristmasDragon(g, sheet),
    party = createRaidParty(g, assets, outfit, shadow);
  let lastHealth = 100,
    delta = 0,
    changedAt = -10;
  return (t: number, round: number, view: WorldBossView | null, lane: number | null, live: boolean, dead = -1) => {
    const attacking = live && dead < 0 && Boolean(view?.count || lane !== null);
    const attack = raidWarning(t, round);
    const warning = attacking && attack.age >= -2.8 && attack.age < 0.24;
    const hp = view?.health ?? 100;
    if (hp !== lastHealth) {
      delta = hp - lastHealth;
      changedAt = t;
      lastHealth = hp;
    }
    g.save();
    g.imageSmoothingEnabled = true;
    g.drawImage(background, 0, 0, arenaWidth, arenaHeight);
    // Move the entire encounter together, keeping feet on shadows and the labels stationary.
    const shake = attacking && attack.age > 0 ? 2.8 * clamp(1 - attack.age * 3) * Math.sin(attack.age * 54) : 0;
    g.save();
    g.translate(0, shake);
    const ground = DRAGON_Y + 93 * DRAGON_SCALE;
    const opacity = dead < 0 ? 1 : clamp((4.3 - dead) / 3.2);
    g.globalAlpha = opacity * 0.45;
    if (shadow?.complete && shadow.naturalWidth > 0) g.drawImage(residentDrawable(shadow), DRAGON_X - 149, ground - 44, 298, 76);
    else oval(g, DRAGON_X, ground, 129, 25, "#121a27");
    g.globalAlpha = 1;
    const mouth = dragon(t, attack.age, dead, attacking, attack.rain);
    if (live && dead < 0) groundMarks(g, attack, warning, lane);
    const hero = party(t, view, lane, attacking, dead);
    if (attacking) venomAttack(g, attack, mouth, t);
    g.restore();
    if (live && dead < 0) {
      for (let i = 0; i < 5; i++) {
        const danger = warning && attack.lanes.includes(i);
        arenaText(
          g,
          danger ? "!" : i === lane ? "You" : String(i + 1),
          spotX(i),
          spotY(i) + 57,
          danger ? 34 : 23,
          danger ? "#a3ff59" : lane === i ? "#fff" : "#c6d1dc",
        );
      }
      if (hero && lane !== null) {
        const x = hero.x,
          y = hero.y + 27;
        g.fillStyle = "#0e1320";
        g.fillRect(x - 42, y, 84, 13);
        g.fillStyle = "#60df72";
        g.fillRect(x - 39, y + 3, (78 * hp) / 100, 7);
        if (!hp) arenaText(g, "Revive " + Math.max(1, Math.ceil((view?.recoverAt ?? 0) - t)), x, y - 90, 22);
        const age = t - changedAt;
        if (age >= 0 && age < 0.85 && Math.abs(delta) < 100) {
          g.globalAlpha = clamp((0.85 - age) * 3.5);
          arenaText(
            g,
            (delta > 0 ? "+" : "") + delta,
            x + (x > 500 ? -50 : 50),
            y - 109 - age * 48,
            26,
            delta < 0 ? "#ff9071" : "#9affbf",
          );
          g.globalAlpha = 1;
        }
      }
      if (warning && attack.age < 0)
        arenaText(g, (attack.rain ? "Venom rain" : "Poison breath") + "  " + (-attack.age).toFixed(1), 124, 38, 25);
    }
    if (dead >= 0) {
      g.globalAlpha = clamp((dead - 0.65) * 2.1);
      arenaText(g, "Dragon defeated", 360, 114, 49);
      if (view?.gold) arenaText(g, "+" + raidRewardText(view), 360, 166, 30);
    }
    g.restore();
  };
}
