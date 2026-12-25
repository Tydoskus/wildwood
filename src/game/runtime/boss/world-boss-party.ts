import type { WorldBossView } from "../../../coop/services/world-boss-service";
import { TOWN_FEET_OFFSET } from "../../../../shared/town";
import { drawStartingPlayer, type PlayerAppearanceAssets } from "../../player-appearance";
import { PLAYER_WORLD_SCALE } from "../../player-render-scale";
import { actorShadowDimensions } from "../render/actor-shadow-geometry";
import { residentDrawable } from "../render/resident-image";
import { oval, spotX, spotY } from "./winter-arena";

type Paint = CanvasRenderingContext2D;
type Standing = WorldBossView["leaders"][number];
export type RaidOutfit = Pick<
  Parameters<typeof drawStartingPlayer>[2],
  "headItem" | "chestItem" | "feetItem" | "rightHandItem" | "leftHandItem" | "weaponItem" | "skinTone"
>;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (v: number) => v * v * (3 - 2 * v);

/** drawStartingPlayer adds a fixed foot offset after positioning the actor, independent of sprite scale. */
export function fighterPlacement(x: number, ground: number, scale: number, hop = 0) {
  const { width, height } = actorShadowDimensions((34 * scale) / PLAYER_WORLD_SCALE);
  return { x, y: ground - TOWN_FEET_OFFSET - hop, shadowX: x - width / 2, shadowY: ground - height / 2, width, height };
}

// Slot and appearance come from the fighter, never the order of the damage standings.
export function formation(leaders: readonly Standing[]) {
  const order = leaders
    .filter((p) => !p.mine && p.hp)
    .slice(0, 8)
    .sort((a, b) => a.networkId - b.networkId);
  const seats = [0, 0, 0, 0, 0];
  return order.map((player) => {
    const n = seats[player.lane]++;
    const row = Math.floor(n / 2);
    return {
      player,
      x: spotX(player.lane) + (n % 2 ? 34 : -34),
      y: spotY(player.lane) - 75 - row * 48,
      scale: 0.39 - row * 0.024,
    };
  });
}

type Fighter = {
  key: number;
  look: RaidOutfit;
  x: number;
  y: number;
  scale: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  start: number;
  duration: number;
  hop: number;
  fade: number;
  seen: boolean;
  local: boolean;
  alive: boolean;
  shot?: { x: number; y: number; start: number; dx: number; dy: number };
};

function move(f: Fighter, time: number, x: number, y: number) {
  if (x !== f.toX || y !== f.toY) {
    f.fromX = f.x;
    f.fromY = f.y;
    f.toX = x;
    f.toY = y;
    f.start = time;
    f.duration = Math.min(f.local ? 0.28 : 0.42, 0.14 + Math.hypot(f.x - x, f.y - y) / 1700);
  }
  const progress = clamp((time - f.start) / f.duration);
  f.x = f.fromX + (f.toX - f.fromX) * ease(progress);
  f.y = f.fromY + (f.toY - f.fromY) * ease(progress);
  f.hop = Math.sin(progress * Math.PI) * (f.local ? 9 : 5);
}

/** Each shot retains the launch point even if its owner has dodged to the other side. */
function volley(g: Paint, f: Fighter, t: number) {
  const stagger = f.local ? 0 : (f.key * 0.618034) % 1;
  const start = Math.floor(t - stagger - 0.14) + stagger + 0.14;
  const age = t - start;
  if (f.shot?.start !== start && age < 0.16) {
    const x = f.x + (f.x < 360 ? 1 : -1) * f.scale * 21,
      y = f.y - 82 * f.scale - f.hop;
    f.shot = { x, y, start, dx: 360 + Math.sin(f.key * 5 + Math.floor(t)) * 43 - x, dy: 243 + (f.key % 3) * 17 - y };
  }
  const shot = f.shot;
  if (!shot || shot.start !== start) return;
  const progress = clamp(age / 0.63);
  const x = shot.x + shot.dx * progress,
    y = shot.y + shot.dy * progress - 100 * progress * (1 - progress);
  g.save();
  g.translate(x, y);
  g.globalAlpha = f.fade;
  if (age < 0.63) {
    g.rotate(Math.atan2(shot.dy - 100 + 200 * progress, shot.dx));
    const size = f.local ? 1 : 0.62;
    g.scale(size, size);
    const len = Math.min(56, age * 560);
    if (len > 0) {
      const trail = g.createLinearGradient(-len, 0, 0, 0);
      trail.addColorStop(0, "#ffffff00");
      trail.addColorStop(1, f.local ? "#ffd599" : "#cce8ff");
      g.fillStyle = trail;
      g.beginPath();
      g.moveTo(-len, 0);
      g.lineTo(0, -2.7);
      g.lineTo(0, 2.7);
      g.fill();
    }
    oval(g, 0, 0, 7, 2.6, "#fff9e9");
  } else {
    const a = clamp((age - 0.63) / 0.25);
    g.globalAlpha *= (1 - a) ** 2;
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3);
      g.fillStyle = i % 2 ? "#ffe7b4" : "#fff";
      g.fillRect(3 + a * 27, -1.5, 10 - 7 * a, 3);
    }
  }
  g.restore();
}

export function createRaidParty(g: Paint, assets: PlayerAppearanceAssets, outfit: RaidOutfit, shadow: HTMLImageElement) {
  const fighters = new Map<number, Fighter>();
  let last = -1;
  function place(key: number, look: RaidOutfit, x: number, y: number, scale: number, t: number, alive = true) {
    let f = fighters.get(key);
    if (!f) {
      f = {
        key,
        look,
        x,
        y,
        fromX: x,
        fromY: y,
        toX: x,
        toY: y,
        start: t - 1,
        duration: 1,
        hop: 0,
        scale,
        fade: key < 0 || last < 0 ? 1 : 0,
        seen: true,
        local: key < 0,
        alive,
      };
      fighters.set(key, f);
    }
    f.seen = true;
    f.look = look;
    f.alive = alive;
    f.scale = scale;
    move(f, t, x, y);
  }
  return function party(t: number, view: WorldBossView | null, lane: number | null, attacking: boolean, dead: number) {
    if (t < last || t - last > 1) fighters.clear();
    const dt = Math.max(0, t - last);
    if (dead < 0) {
      for (const fighter of fighters.values()) fighter.seen = false;
      for (const { player, x, y, scale } of formation(view?.leaders ?? [])) {
        const { headItem, chestItem, feetItem, leftHandItem, rightHandItem, skinTone } = player;
        place(player.networkId, { headItem, chestItem, feetItem, leftHandItem, rightHandItem, skinTone }, x, y, scale, t);
      }
    } else {
      for (const f of fighters.values()) move(f, t, f.toX, f.toY);
    }
    if (lane !== null) place(-1, outfit, spotX(lane), spotY(lane), 0.67, t, (view?.health ?? 100) > 0);
    last = t;
    const ordered = [...fighters.values()].sort((a, b) => a.y - b.y || a.key - b.key);
    for (const f of ordered) {
      f.fade = clamp(f.fade + (f.seen ? 1 : -1) * dt * 5);
      if (!f.fade && !f.seen) {
        fighters.delete(f.key);
        continue;
      }
      const alpha = f.fade * (f.alive ? 1 : 0.33);
      const { x, y, shadowX, shadowY, width, height } = fighterPlacement(f.x, f.y, f.scale, f.hop);
      const facing = Math.atan2(226 - y, 360 - x);
      g.save();
      g.globalAlpha = alpha * (f.local ? 0.27 : 0.22) * (1 - f.hop * 0.033);
      if (shadow?.complete && shadow.naturalWidth > 0) g.drawImage(residentDrawable(shadow), shadowX, shadowY, width, height);
      else oval(g, x, f.y, width / 2, height / 2, "#0a131d");
      g.restore();
      const stagger = f.local ? 0 : (f.key * 0.618034) % 1;
      drawStartingPlayer(g, assets, {
        ...f.look,
        x,
        y,
        scale: f.scale,
        gameTime: t + stagger,
        facing,
        combatFacing: facing,
        moving: f.hop > 0.1,
        smooth: true,
        alpha,
        throwClock: attacking && f.alive ? Math.max(0, 0.42 - ((t + 1 - stagger) % 1)) : 0,
      });
    }
    if (attacking) for (const f of ordered) if (f.seen && f.alive) volley(g, f, t);
    return fighters.get(-1);
  };
}
