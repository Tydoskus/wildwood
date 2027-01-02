import { guildEntrancePosition, type GuildReplayEntrance } from "./guild-replay-entrance";
import { drawBolt, staffBoltColor } from "../game/staff-look";
import { GUILD_MOVE_SPEED } from "../../shared/guild-entrance";
import { createGuildReplayLabels } from "./guild-replay-labels";
import { formatCompactNumber } from "./number-format";
import { formatScore } from "../game/power-display";
import { WORLD_HEALTH_BAR_HEIGHT } from "../game/runtime/game-settings";
import { healthBarTextY } from "../game/runtime/render/health-bar-layout";
import { canvasRenderPixelRatio } from "../game/runtime/render/render-budget";
import { createWorldGpuLayer } from "../game/runtime/render/world-gpu-layer";
import { createSpriteRecorder, SpriteRecorderUnsupported } from "../game/runtime/render/sprite-recorder";
import { setSpriteRecordingBackend } from "../game/runtime/render/gpu-fx-hint";
import { beginSpriteTextFrame, outlinedGlyphs } from "../game/runtime/render/outlined-glyphs";
import { worldTextFor } from "../game/canvas";
import { drawStartingPlayer, type PlayerAppearanceAssets } from "../game/player-appearance";
import { PLAYER_WORLD_SCALE } from "../game/player-render-scale";
import { projectileKindForWeapon } from "../game/item-presentation";
import { paintArrowProjectile, paintRockProjectile } from "../game/runtime/render/weapon-projectile-renderer";
import { paintStaticTile, type StaticTileTreeBounds } from "../game/runtime/render/static-tile-painter";
import { mapVisualTheme } from "../game/map-design";
import type { WorldDecor } from "../game/world";
import { playerDeathPose } from "../game/runtime/player-death-animation";
import { replayEventIndex, type GuildReplayTimeline } from "./guild-replay-timeline";
import {
  createGuildReplayCamera, projectWorldPoint,
  type GuildCameraMode, type GuildCameraViewport,
} from "./guild-replay-camera";

export type GuildReplayAssets = { player: PlayerAppearanceAssets; prepare: () => Promise<void>; trees: HTMLImageElement; treeBounds: () => StaticTileTreeBounds[] };
const DAMAGE_POPUP_SECONDS = .8;
// Oversized world-space arena canvas so the spacious v7 battlefield and smooth pan/zoom never expose bare edges.
const WORLD_MIN_X = -920, WORLD_MIN_Y = -660;
const WORLD_W = 2840, WORLD_H = 1960;
// Keep ground canvas <= 2048px on every GPU (1988 x 1372).
const GROUND_PIXEL_SCALE = 0.7;

const SCATTERED_GEAR_IDS = [
  "wooden_sword", "iron_sword", "starter_bow", "starter_staff", "common_dagger",
  "common_sword", "fine_sword", "common_bow", "fine_bow", "common_staff",
  "common_helmet", "fine_helmet", "common_armor", "fine_armor", "leather_helmet",
] as const;

/** World-space cached battlefield ground paired with a smooth uniform-aspect action camera,
 * rendered on the isolated WebGPU/WebGL sprite pipeline with automatic Canvas 2D fallback. */
export function createGuildBattlefieldRenderer(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  timeline: GuildReplayTimeline,
  split: number,
  assets: GuildReplayAssets,
  entrance?: GuildReplayEntrance,
  onGpuReady?: () => void,
  viewerIdentity?: string,
) {
  const doc = canvas.ownerDocument;
  const ground = doc.createElement("canvas");
  const groundContext = ground.getContext("2d");
  const labels = createGuildReplayLabels(doc);
  const decor: WorldDecor[] = [];
  // Old replays (no moveSpeed) keep cosmetic offsets; new fights render actual
  // combat positions, so attacks land within their weapon's reach.
  const offsets = timeline.fighters.map((fighter, i) => {
    const index = i < split ? i : i - split;
    const count = i < split ? split : timeline.fighters.length - split;
    const rows = Math.min(5, count), columns = Math.ceil(count / rows);
    const row = index % rows, column = Math.floor(index / rows);
    let seed = 0;
    for (const letter of fighter.identity) seed = (Math.imul(seed, 31) + letter.charCodeAt(0)) >>> 0;
    return fighter.moveSpeed !== undefined || count === 1 ? { x: 0, y: 0 } : {
      x: (row % 2 ? 24 : -24) + seed % 13 - 6,
      y: (column - (columns - 1) / 2) * 104 / columns + (seed >>> 8) % 11 - 5,
    };
  });
  const stagger = (point: { x: number; y: number }, index: number) => ({
    x: point.x + offsets[index].x, y: point.y + offsets[index].y,
  });
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const frame of timeline.frames) for (const [i, position] of frame.actors.entries()) {
    const actor = stagger(position, i);
    bounds.minX = Math.min(bounds.minX, actor.x); bounds.maxX = Math.max(bounds.maxX, actor.x);
    bounds.minY = Math.min(bounds.minY, actor.y); bounds.maxY = Math.max(bounds.maxY, actor.y);
  }
  const camera = createGuildReplayCamera(timeline, bounds, stagger, entrance?.duration ?? 0);
  const theme = mapVisualTheme("tutorial_forest");
  let viewWidth = 900, viewHeight = 576, safeTop = 0, ratio = 1, sized = false;
  let groundBuilt = false, disposed = false, canvasHasPixels = true;

  // Isolated WebGPU -> WebGL -> Canvas 2D backend for hardware-accelerated guild battles.
  const gpu = typeof window !== "undefined" ? createWorldGpuLayer(canvas, { isolated: true }) : null;
  const recorder = gpu ? createSpriteRecorder(() => ctx) : null;
  let gpuFallbackFrames = 0;
  if (gpu) {
    gpu.prepare();
    void gpu.ready?.().then((kind) => {
      if (!disposed && kind !== "canvas2d") onGpuReady?.();
    });
  }

  let seed = 73421;
  const random = () => { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296; };
  for (let i = 0; i < 1200; i++) {
    const x = random() * WORLD_W, y = random() * WORLD_H;
    decor.push({ type: "grass", x, y, variant: i % 4, color: i % 3 ? "#30844d" : "#4a9a57" });
    const wx = x + WORLD_MIN_X, wy = y + WORLD_MIN_Y;
    if ((wx < -280 || wx > 1280 || wy < -200 || wy > 840) && i % 3 === 0) decor.push({ type: "petal", x: x + 8, y: y + 4, variant: i % 3 });
  }
  for (const [wx, wy, size] of [
    [-420, -180, .95], [-380, 820, .9], [1420, 840, .95], [1480, 280, .85],
    [1360, -240, .7], [-340, 320, .75], [480, -320, .7], [520, 980, .8],
    [120, -300, .65], [900, 960, .7], [-500, 120, .8], [1500, -60, .8],
  ]) {
    decor.push({ type: "rock", x: wx - WORLD_MIN_X, y: wy - WORLD_MIN_Y, s: size, variant: 0 });
  }

  function paintScatteredEquipment(target: CanvasRenderingContext2D) {
    const equipment = assets.player?.equipment;
    if (!equipment) return;
    const pool = SCATTERED_GEAR_IDS
      .map(id => equipment[id]?.sprite)
      .filter((img): img is HTMLImageElement => Boolean(img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0));
    if (!pool.length) return;
    let propSeed = 918273;
    const nextRand = () => { propSeed = (Math.imul(propSeed, 1664525) + 1013904223) >>> 0; return propSeed / 4294967296; };
    for (let i = 0; i < 34; i++) {
      const sprite = pool[Math.floor(nextRand() * pool.length)];
      const gx = 240 + nextRand() * (WORLD_W - 480);
      const gy = 180 + nextRand() * (WORLD_H - 360);
      const angle = (nextRand() - 0.5) * Math.PI * 1.85;
      const scale = 0.24 + nextRand() * 0.10;
      const w = sprite.naturalWidth * scale;
      const h = sprite.naturalHeight * scale;
      target.save();
      target.translate(gx, gy);
      target.fillStyle = "rgba(8, 28, 18, 0.34)";
      target.beginPath();
      target.ellipse(0, 3, Math.max(10, w * 0.42), Math.max(4, h * 0.16), 0, 0, Math.PI * 2);
      target.fill();
      target.rotate(angle);
      target.globalAlpha = 0.78;
      target.drawImage(sprite, -w / 2, -h / 2, w, h);
      target.restore();
    }
  }

  function buildGround() {
    if (groundBuilt || !groundContext) return;
    groundBuilt = true;
    ground.width = Math.round(WORLD_W * GROUND_PIXEL_SCALE);
    ground.height = Math.round(WORLD_H * GROUND_PIXEL_SCALE);
    groundContext.setTransform(GROUND_PIXEL_SCALE, 0, 0, GROUND_PIXEL_SCALE, 0, 0);
    paintStaticTile(groundContext, {
      tileSize: Math.max(WORLD_W, WORLD_H),
      colors: theme,
      paths: [],
      decor,
      treeBounds: [],
      treeShadowsVisible: false,
      snowPineAspect: 1,
    }, 0, 0);
    paintScatteredEquipment(groundContext);
  }

  function currentViewport(): GuildCameraViewport {
    return { width: viewWidth, height: viewHeight, safeTop };
  }

  function resize() {
    sized = true;
    const width = Math.max(1, canvas.clientWidth || 900), height = Math.max(1, canvas.clientHeight || width * 640 / 1000);
    const dpr = canvasRenderPixelRatio(doc.defaultView?.devicePixelRatio || 1);
    const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
    const parent = canvas.parentElement;
    safeTop = parent && doc.defaultView ? parseFloat(doc.defaultView.getComputedStyle(parent).paddingTop) || 0 : 0;
    viewWidth = width; viewHeight = height; ratio = dpr;
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth; canvas.height = pixelHeight;
      canvasHasPixels = true;
    }
    buildGround();
  }

  function paintActorsAndEffects(
    target: CanvasRenderingContext2D,
    actors: (ReturnType<GuildReplayTimeline["sample"]>[number] & { visible: boolean; entering: boolean })[],
    time: number,
    showNames: boolean,
    entranceTime: number | undefined,
    pose: ReturnType<typeof camera.computePose>,
    project: (point: { x: number; y: number }) => { x: number; y: number },
  ) {
    const actorScale = pose.actorScale;
    target.setTransform(ratio, 0, 0, ratio, 0, 0);
    target.imageSmoothingEnabled = true;
    target.imageSmoothingQuality = "high";

    const order = actors.map((_, i) => i).sort((a, b) => actors[a].y - actors[b].y);
    for (const i of order) {
      const actor = actors[i], fighter = timeline.fighters[i], diedAt = timeline.deaths[i];
      const deathAge = time - diedAt;
      if (!actor.visible || deathAge > 1.1) continue;
      const side = i < split ? 0 : 1;
      const eventIndex = replayEventIndex(timeline.attacks[i], time - .35, event => event.launch);
      const attack = actor.entering ? undefined : timeline.attacks[i].slice(eventIndex, eventIndex + 3).find(event => time >= event.launch - .12 && time <= event.launch + .30);
      const targetPos = attack ? project(stagger(attack.to, attack.target)) : actors[actor.target];
      const aim = targetPos ? Math.atan2(targetPos.y - actor.y, targetPos.x - actor.x) : side ? Math.PI : 0;
      const throwClock = attack ? Math.max(0, .42 - (time - (attack.launch - .12))) : 0;
      target.fillStyle = "#0b2e2438";
      target.beginPath();
      target.ellipse(actor.x, actor.y + 24 * actorScale, 17 * PLAYER_WORLD_SCALE * actorScale, 5 * PLAYER_WORLD_SCALE * actorScale, 0, 0, Math.PI * 2);
      target.fill();
      if (viewerIdentity && (fighter.identity === viewerIdentity || fighter.identity === `att:${viewerIdentity}`)) {
        target.strokeStyle = "rgba(255, 255, 255, 0.9)";
        target.lineWidth = Math.max(1.5, 2 * actorScale);
        target.beginPath();
        target.ellipse(actor.x, actor.y + 24 * actorScale, 21 * PLAYER_WORLD_SCALE * actorScale, 7.5 * PLAYER_WORLD_SCALE * actorScale, 0, 0, Math.PI * 2);
        target.stroke();
      }
      target.save();
      let alpha = 1;
      if (deathAge >= 0) {
        const poseDeath = playerDeathPose(diedAt * 1000, time * 1000, fighter.identity);
        target.translate(actor.x, actor.y + 24 * actorScale); target.rotate(poseDeath.bodyRotation); target.scale(1, poseDeath.bodyScaleY); target.translate(-actor.x, -actor.y - 24 * actorScale);
        alpha = Math.max(0, 1 - Math.max(0, deathAge - .6) / .5);
      }
      drawStartingPlayer(target, assets.player, {
        ...fighter.appearance, weaponItem: fighter.weaponItem, x: actor.x, y: actor.y - 5 * actorScale,
        facing: aim, combatFacing: aim, moving: actor.moving && deathAge < 0, gameTime: deathAge >= 0 ? 0 : (entranceTime ?? time) + i * .137,
        throwClock, alpha, scale: PLAYER_WORLD_SCALE * actorScale, smooth: true,
      });
      target.restore();
    }

    // Paint labels after every character so neighboring sprites cannot cover them.
    const barW = Math.min(84, Math.max(66, Math.round(viewWidth / 5 - 10)));
    const nameMaxW = Math.max(120, barW + 48);
    for (const [i, actor] of actors.entries()) {
      if (!actor.visible || actor.hp <= 0) continue;
      const fighter = timeline.fighters[i];
      const barH = WORLD_HEALTH_BAR_HEIGHT;
      const barY = actor.y - Math.max(26, 48 * actorScale), barX = actor.x - barW / 2;
      const fill = Math.round(barW * Math.max(0, Math.min(1, actor.hp / fighter.fighter.maxHp)));
      target.fillStyle = "rgba(0,0,0,.88)"; target.fillRect(barX - 2, barY - 2, barW + 4, barH + 4);
      target.fillStyle = "#000"; target.fillRect(barX, barY, barW, barH);
      target.fillStyle = "#19d64b"; target.fillRect(barX, barY, fill, barH);
      target.fillStyle = "rgba(255,255,255,.25)"; target.fillRect(barX, barY, fill, 1);
      const health = `${formatScore(actor.hp)} / ${formatScore(fighter.fighter.maxHp)}`;
      labels.draw(target, `hp:${i}`, health, actor.x, healthBarTextY(barY, barH), barW - 2, 10, 2, ratio);
      if (showNames) {
        labels.draw(target, `name:${i}`, fighter.name, actor.x, barY - 10, nameMaxW, 11, 3, ratio);
      }
    }

    // Projectiles.
    const start = replayEventIndex(timeline.shots, time - .5, event => event.launch);
    for (let i = start; i < timeline.shots.length; i++) {
      const shot = timeline.shots[i]; if (shot.launch > time) break;
      const from = project(stagger(shot.from, shot.actor)), to = project(stagger(shot.to, shot.target));
      const weapon = timeline.fighters[shot.actor].appearance?.rightHandItem || timeline.fighters[shot.actor].appearance?.leftHandItem;
      const kind = projectileKindForWeapon(timeline.fighters[shot.actor].weaponItem || weapon);
      if (time < shot.impact) {
        const progress = (time - shot.launch) / (shot.impact - shot.launch);
        const x = from.x + (to.x - from.x) * progress, y = from.y + (to.y - from.y) * progress;
        const angle = Math.atan2(to.y - from.y, to.x - from.x);
        if (kind === "ARROW") paintArrowProjectile(target, x, y, angle);
        else if (kind === "ROCK") paintRockProjectile(target, assets.player.equipment[weapon!]?.sprite, weapon, x, y, angle + progress * Math.PI * 2);
        else if (kind === "BOLT") drawBolt(target, x, y, angle, staffBoltColor(timeline.fighters[shot.actor].weaponItem || weapon));
      } else if (time - shot.impact < .16) {
        const progress = (time - shot.impact) / .16;
        target.globalAlpha = 1 - progress; target.strokeStyle = "#fff3c5"; target.lineWidth = 2;
        for (let ray = 0; ray < 4; ray++) {
          const angle = ray * Math.PI / 2 + .4;
          target.beginPath();
          target.moveTo(to.x + Math.cos(angle) * (3 + progress * 5), to.y + Math.sin(angle) * (3 + progress * 5));
          target.lineTo(to.x + Math.cos(angle) * (6 + progress * 7), to.y + Math.sin(angle) * (6 + progress * 7));
          target.stroke();
        }
        target.globalAlpha = 1;
      }
    }

    // Time-based v5 skill and card visual effects (scrub-safe).
    const fxWindow = .42;
    const fxStart = replayEventIndex(timeline.effects, time - fxWindow, event => event.time);
    for (let i = fxStart; i < timeline.effects.length; i++) {
      const fx = timeline.effects[i]; if (fx.time > time) break;
      const age = (time - fx.time) / fxWindow;
      if (age < 0 || age >= 1) continue;
      const from = project(stagger({ x: fx.x, y: fx.y }, fx.actor));
      const to = fx.toX !== undefined && fx.toY !== undefined ? project(stagger({ x: fx.toX, y: fx.toY }, fx.target)) : from;
      target.save();
      target.globalAlpha = Math.max(0, 1 - age);
      if (fx.kind === "whirlwind" || fx.kind === "frostNova" || fx.kind === "meteor" || fx.kind === "arrowStorm") {
        const radius = (fx.kind === "meteor" ? 56 : fx.kind === "frostNova" ? 48 : fx.kind === "arrowStorm" ? 42 : 44) * pose.zoom * (.45 + age * .75);
        target.strokeStyle = fx.kind === "meteor" ? "#ff7a33" : fx.kind === "frostNova" ? "#7ce4ff" : fx.kind === "arrowStorm" ? "#ffe484" : "#ffd65c";
        target.lineWidth = fx.kind === "meteor" ? 4 : 2.5;
        target.beginPath(); target.arc(from.x, from.y, Math.max(8, radius), 0, Math.PI * 2); target.stroke();
      } else if (fx.kind === "chain" || fx.kind === "ricochet" || fx.kind === "deflect" || fx.kind === "reflect" || fx.kind === "shockwave") {
        target.strokeStyle = fx.kind === "chain" ? "#84d9ff" : fx.kind === "deflect" ? "#fff1a6" : fx.kind === "reflect" ? "#ff98c4" : fx.kind === "shockwave" ? "#ffcb6b" : "#d7ff8d";
        target.lineWidth = fx.kind === "shockwave" ? 4 : 2.5;
        target.beginPath(); target.moveTo(from.x, from.y); target.lineTo(to.x, to.y); target.stroke();
      } else if (fx.kind === "backstab") {
        const s = 12 * actorScale * (1 - age * .3);
        target.strokeStyle = "#ff4558"; target.lineWidth = 3;
        target.beginPath(); target.moveTo(from.x - s, from.y - s); target.lineTo(from.x + s, from.y + s);
        target.moveTo(from.x + s, from.y - s); target.lineTo(from.x - s, from.y + s); target.stroke();
      } else if (fx.kind === "shield" || fx.kind === "heal" || fx.kind === "lastStand") {
        target.strokeStyle = fx.kind === "shield" ? "#6ee3ff" : fx.kind === "lastStand" ? "#ffd84d" : "#56f07e";
        target.lineWidth = fx.kind === "lastStand" ? 3.5 : 2;
        target.beginPath(); target.arc(from.x, from.y - 6 * actorScale, (18 + age * 10) * actorScale, 0, Math.PI * 2); target.stroke();
      }
      target.restore();
    }

    // Damage numbers.
    const damageStart = replayEventIndex(timeline.damage, time - DAMAGE_POPUP_SECONDS, event => event.time);
    target.save();
    const fontSize = Math.max(14, Math.round(14 * actorScale));
    const damageFont = `900 ${fontSize}px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif`;
    target.font = damageFont;
    target.textAlign = "center"; target.textBaseline = "middle"; target.lineJoin = "round";
    for (let i = damageStart; i < timeline.damage.length; i++) {
      const hit = timeline.damage[i]; if (hit.time > time) break;
      const age = (time - hit.time) / DAMAGE_POPUP_SECONDS;
      const point = project(stagger(hit, hit.target));
      const x = point.x + ((hit.target % 3) - 1) * 9 * actorScale;
      const y = point.y - (28 + age * 30) * actorScale;
      target.globalAlpha = Math.min(1, (1 - age) * 3);
      const label = formatCompactNumber(Math.round(hit.amount));
      if (!outlinedGlyphs()?.draw(target, label, x, y, damageFont, "#fff", 3, true)) {
        worldTextFor(target).outlinedWorldText(label, x, y, "#fff", 3);
      }
    }
    target.restore();
  }

  function draw(time: number, showNames: boolean, entranceTime?: number) {
    if (!sized) resize();
    const pose = camera.computePose(time, currentViewport());
    const project = (point: { x: number; y: number }) => projectWorldPoint(pose, point);
    const origin = project({ x: WORLD_MIN_X, y: WORLD_MIN_Y });

    const entering = entrance !== undefined && entranceTime !== undefined && entranceTime < entrance.duration;
    const actors = timeline.sample(time).map((actor, i) => {
      const position = project(stagger(actor, i));
      const baseSpeed = timeline.version >= 7 ? 210 : (timeline.fighters[i].moveSpeed ?? GUILD_MOVE_SPEED);
      const walkSpeed = baseSpeed * pose.zoom;
      const entry = entering ? guildEntrancePosition(entrance.arrivals[i], entranceTime, position, i < split ? 0 : 1, viewWidth, entrance.walking ? walkSpeed : undefined)
        : { ...position, visible: true, entering: false };
      return { ...actor, ...entry, moving: entry.entering || actor.moving };
    });

    // Try single-pass WebGPU / WebGL GPU rendering first.
    let drawnOnGpu = false;
    if (gpu && recorder && gpu.active() && gpuFallbackFrames <= 0) {
      const groundRendered = gpu.render({
        backgroundColor: theme.ground,
        width: viewWidth,
        height: viewHeight,
        dpr: ratio,
        zoom: pose.zoom,
        time: entranceTime ?? time,
        // Match the world top-left coordinate convention expected by WGSL shaders (e.g. Galaxy armor).
        cameraX: pose.x - pose.screenCenterX / pose.zoom,
        cameraY: pose.y - pose.screenCenterY / pose.zoom,
        tiles: [],
        sprites: ground.width > 0 ? [{
          source: ground,
          left: origin.x / pose.zoom,
          top: origin.y / pose.zoom,
          width: WORLD_W,
          height: WORLD_H,
        }] : [],
      });
      if (groundRendered) {
        const backend = gpu.activeRenderer?.() ?? gpu.renderer;
        recorder.begin(ctx, gpu.spritePaths?.() ?? false, backend === "webgpu" || gpu.hudInstances?.() === true);
        beginSpriteTextFrame();
        setSpriteRecordingBackend(backend);
        let recorded = true;
        try {
          paintActorsAndEffects(recorder.context, actors, time, showNames, entranceTime, pose, project);
        } catch (error) {
          recorded = false;
          if (!(error instanceof SpriteRecorderUnsupported)) throw error;
          gpuFallbackFrames = 120;
        } finally {
          setSpriteRecordingBackend(null);
        }
        if (recorded && !recorder.failure()) {
          drawnOnGpu = Boolean(gpu.drawSprites?.(recorder.finish()));
        } else {
          if (recorder.failure()) gpuFallbackFrames = 120;
          gpu.endFrame?.();
        }
      }
    } else if (gpuFallbackFrames > 0) {
      gpuFallbackFrames -= 1;
    }

    if (drawnOnGpu) {
      if (canvasHasPixels) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        canvasHasPixels = false;
      }
      return actors;
    }

    // Seamless Canvas 2D fallback (also covers frames before async WebGPU init settles).
    gpu?.hide();
    canvasHasPixels = true;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = theme.ground;
    ctx.fillRect(0, 0, viewWidth, viewHeight);
    ctx.drawImage(ground, origin.x, origin.y, WORLD_W * pose.zoom, WORLD_H * pose.zoom);
    paintActorsAndEffects(ctx, actors, time, showNames, entranceTime, pose, project);
    return actors;
  }

  return {
    draw,
    resize,
    cameraMode: (): GuildCameraMode => camera.mode,
    toggleCamera: (): GuildCameraMode => camera.toggleMode(),
    panBy: (dx: number, dy: number) => { camera.panByScreen(dx, dy); },
    zoomAt: (factor: number, screenX: number, screenY: number) => {
      if (!sized) resize();
      camera.zoomAroundScreen(factor, screenX, screenY, currentViewport());
    },
    dispose() {
      disposed = true;
      gpu?.destroy?.();
      labels.dispose();
      ground.width = 0;
      ground.height = 0;
    },
  };
}
