import { isMeleeWeapon } from "../../weapon-combat";
import { createCloudspireFog } from "./cloudspire-fog";
import { CLOUDSPIRE_MAP_ID, CRIMSON_KEEP_MAP_ID } from "../../world";
import { createDragonRenderer, type DragonScene } from "../boss/world-boss-arena";
import { winterGround } from "../boss/winter-arena";
import { DUNGEON_WORLD, isDungeonMap } from "../../../../shared/dungeon";
import { createDungeonGroundPainter } from "../dungeon/dungeon-ground";
import { PLAYER_WORLD_SCALE } from "../../player-render-scale";
import { TOWN_SCALE } from "./camera";
import { TOWN_FEET_OFFSET } from "../../../../shared/town";
import { createFrameRewards } from "../reward-display";
import { createWorldSpriteCapture } from "./world-sprite-capture";
import type { SwitchableContext } from "./switchable-context";
import { drawTownDoorLabels } from "../town/town-door-labels";
import { drawTownTeleport } from "../town/town-teleport";
import { createOreRockRenderer } from "../town/ore-rock-renderer";
import { createPickaxeSprite, MINING_PICKAXE, PICKAXE_OVERRIDES } from "../town/pickaxe-sprite";
import { miningScene } from "../town/mining-scene";
import { HATCHET_OVERRIDES, WOODCUTTING_HATCHET } from "../town/hatchet-sprite";
import { toolSprite } from "../town/tool-sprites";
import { woodcuttingScene } from "../town/woodcutting-scene";
import { fishingScene } from "../town/fishing-scene";
import { createFishingRodSprite, FISHING_ROD, FISHING_ROD_OVERRIDES } from "../town/fishing-rod-sprite";
import { createFishingLine } from "../town/fishing-line";
import { activeSkillBadge, paintSkillBadge, SKILL_BADGE_HEIGHT } from "../town/fishing-badge";
import { createFishingSpotRenderer } from "../town/fishing-spot-renderer";
import { createGuildHallPondRenderer } from "../guild-hall/guild-hall-pond";
import { createGuildHallStockpilesRenderer } from "../guild-hall/guild-hall-stockpiles";
import { guildHallShown } from "../../guild-hall";
import { createWoodTreeRenderer } from "../town/wood-tree-renderer";
import { createStarterChestRenderer } from "./starter-chest-renderer";
import { drawSoulWellFall, soulWellFall } from "../soul/soul-well-fall";
import { createActorRenderer, type ActorStatus } from "./actor-renderer";
import { createBossRenderer } from "../boss/boss-renderer";
import type { Camera } from "./camera";
import { createDepthWorldRenderer } from "./depth-world-renderer";
import { createRenderController, type RenderController } from "./render-controller";
import { createWorldRenderer, type MinimapBounds } from "./world-renderer";
import { DEFAULT_SKIN_TONE, drawStartingPlayer, equipmentSprite, type PlayerAppearanceAssets } from "../../player-appearance";
import { localItemRefine } from "../../local-item-refines";
import type { LoadedEnemySprite, RewardType } from "../../enemies";
import { TUTORIAL_FOREST_MAP_ID, type MapId, type WorldDecor, type WorldPath } from "../../world";
import type { MapPlayerMarker, RemotePlayer } from "../../../wildstat-coop";
import type { PlayerGender } from "../../../../shared/player-gender";
import type { DuelScene, EnemyShot, EnemyState, PlayerState, Projectile } from "../types";
import { bossForMap, bossStateForMap, type BossArtAssets, type BossHazards, type BossStates } from "../boss/boss-registry";
import { BASE_ATTACK_RANGE, WORLD } from "../../constants";
import type { PlayerDeathAnimationState } from "../player-death-animation";
import type { Particle } from "../combat-effects";
import { parseHexColorOrNull, STATIC_WORLD_LAYER_RESET_EVENT, type StaticWorldColorQuadFrame, type StaticWorldLayer, type StaticWorldSpriteFrame } from "./webgl-static-world-layer";
import { nightEnemyOpacity, nightGroundShadowsVisible } from "./night-visibility";
import { snapWorldRenderCoordinate } from "./render-space";
import { createSoulGroundRenderer, createSoulPropRenderer } from "../soul/soul-prop-renderer";
import { createGroveShadowRenderer } from "../town/grove-shadows";
import { createSoulParticles } from "../soul/soul-particles";
import { createSoulWater } from "../soul/soul-water";
import { createSoulWaterGL, routeRiver } from "../soul/soul-water-gl";
import { createSoulWaterWebGPU } from "../soul/soul-water-gpu";
import { createWorldGroundFxWebGPU } from "./world-ground-fx-gpu";
import { createForestRoadPainter } from "./forest-road";
import { mapVisualTheme } from "../../map-design";
import { createSoulGroundPropPainter, createTownGroundTilePainter, soulGroundPropsIn, townTileSource } from "../town/town-ground-tiles";
import { isTownMap } from "../../../../shared/town";
import { drawOxSprite } from "./ox-sprite";
import { isGuildHallMap } from "../../../../shared/guild-hall";
import { isGuildCrossingMap } from "../../../../shared/guild-crossing";
import { GUILD_HALL_GROUND } from "../../guild-hall";
import {
  createGuildCrestDrawer, createGuildHallRoomsDrawer, createGuildHallUnderDrawer, drawSeated, GUILD_HALL_SEAT_FACING, seatedAt,
} from "../guild-hall/guild-hall-render";
import {
  createGuildCrossingGroundRenderer, createGuildCrossingOverlayRenderer, createGuildHallCrossingPortalRenderer, drawCrossingFall,
} from "../guild-crossing/guild-crossing-render";
import type { TextSegment } from "../../canvas";

type Viewport = { width: number; height: number; dpr: number };
type Portal = { x: number; y: number; width: number; height: number; depth: number; destination: MapId };
type BootsPickup = { x: number; y: number; r: number; collected: boolean };
type OutlinedText = (text: string, x: number, y: number, color: string, strokeWidth?: number) => void;
type OutlinedSegments = (segments: readonly TextSegment[], x: number, y: number, strokeWidth?: number) => void;
type DrawShadow = (x: number, y: number, width: number, alpha?: number) => void;

export type WorldRenderRuntimeOptions = {
  ctx: CanvasRenderingContext2D;
  staticWorldLayer?: StaticWorldLayer | null;
  /** The context everything draws through, switched to the sprite recorder for the world (world-sprite-capture.ts). */
  worldContext?: SwitchableContext;
  camera: Camera;
  viewport: () => Viewport;
  minimapBounds?: () => MinimapBounds | null;
  minimapButton?: HTMLElement;
  devicePixelRatio: () => number;
  drawMapHazards?: () => void;
  dragonScene?: () => DragonScene | null;
  currentMapId: () => MapId;
  gameTime: () => number;
  nowMs: () => number;
  localDeath: () => PlayerDeathAnimationState | null;
  remoteDeath: (identity: string) => PlayerDeathAnimationState | null;
  isArenaScene: () => boolean;
  mapName: (mapId: MapId) => string;
  infernalMapId: MapId;
  paths: WorldPath[];
  decor: WorldDecor[];
  enemies: EnemyState[];
  isAttackTarget?: (enemy: EnemyState) => boolean;
  remoteEnemies?: () => readonly EnemyState[];
  player: PlayerState;
  bosses: BossStates;
  bossHazards: BossHazards;
  activePortal: () => Portal | null;
  cutscenePortal: () => Portal;
  secondaryPortal: () => Portal | null;
  cavePortal?: () => Portal | null;
  portalIsUnlocked: (portal: Portal) => boolean;
  portalRevealIntensity: () => number;
  portalDestinationOpacity: () => number;
  assets: {
    duelSpaceBackground: HTMLImageElement;
    treeSpritesheet: HTMLImageElement;
    treeSpriteBounds: () => { x: number; y: number; w: number; h: number; groundCenter: number; groundWidth: number; canopyWidth: number }[];
    nightTreeSpritesheet: HTMLImageElement;
    nightTreeSpriteBounds: () => { x: number; y: number; w: number; h: number; groundCenter: number; groundWidth: number; canopyWidth: number }[];
    cherryTreeSpritesheet: HTMLImageElement;
    cherryTreeSpriteBounds: () => { x: number; y: number; w: number; h: number; groundCenter: number; groundWidth: number; canopyWidth: number }[];
    portalArch: HTMLImageElement;
    snowPine: HTMLImageElement;
    workbench: HTMLImageElement;
    lavaPools: HTMLImageElement[];
    lavaRocks: HTMLImageElement[];
    charredTrees: HTMLImageElement[];
    /** The Soul Dimension's one atlas (town-village.ts). */
    soulAtlas?: HTMLImageElement;
    townVillageProps?: HTMLImageElement;
    townMarketSprites?: HTMLImageElement;
    townVillageGround?: HTMLImageElement;
    townMap?: HTMLImageElement;
    soulInteriors?: HTMLImageElement;
    soulWater?: HTMLImageElement;
    soulShore?: HTMLImageElement;
    forestRoad?: HTMLImageElement;
    /** The cave outside the Town (dungeon/): its mouth, and the roots across its tunnel. */
    caveMouth?: HTMLImageElement;
    rootGate?: HTMLImageElement;
    /** A guild hall's art (guild-hall.ts) and the badge sheets its crests are cut from. */
    guildHallProps?: HTMLImageElement;
    guildHallGround?: HTMLImageElement;
    guildHallRooms?: HTMLImageElement;
    guildEmblemSheets?: HTMLImageElement[];
    bossArt: BossArtAssets;
    duelPlatformArt: HTMLImageElement;
  };
  actorShadowSprite: HTMLImageElement;
  slotUpgradesStatus: () => { itemId: string; timer: string } | null;
  researchStatus?: () => { timer: string } | null;
  questBoardStatus?: () => { finished: boolean[]; timer: string } | null;
  drawShadow: DrawShadow;
  pixelCircle: (x: number, y: number, radius: number) => void;
  outlinedText: OutlinedText;
  outlinedSegments: OutlinedSegments;
  fillText: (text: string, x: number, y: number, color: string) => void;
  bossHpLossFlashDuration: number;
  spiderWebRange: number;
  playerAppearanceAssets: PlayerAppearanceAssets;
  skinTone: (identity: string | undefined) => number | undefined;
  /** The looks drawn, and `weapon`: the weapon fought with, which may be another kind than the hand's look. */
  equippedItems: () => { head: string; chest: string; feet: string; rightHand: string; leftHand: string; weapon?: string };
  equipmentForIdentity: (identity: string | undefined) => { headItem?: string; chestItem?: string; feetItem?: string; rightHandItem?: string; leftHandItem?: string };
  enemySprites: Record<string, LoadedEnemySprite>;
  rewardMultiplier: () => number;
  rewardAmount?: (type: RewardType, amount: number) => number;
  /** What attack speed and crit enemies' labels are worked out from (actor-renderer.ts). */
  rewardContext?: () => import("../reward-labels").RewardLabelContext;
  /** Developer overlay: draw each boss's collision shape over its artwork. */
  showBossHitboxes?: () => boolean;
  enemyTextVisible: (enemy: EnemyState) => boolean;
  drawStatus: (status: ActorStatus) => void;
  drawIdentity: (identity: string | undefined, name: string, power: number | null, centerX: number, headTop: number, color: string, gender?: PlayerGender) => void;
  drawSpeechBubble: (identity: string | undefined, x: number, headTop: number) => void;
  drawAbovePlate?: (identity: string | undefined, x: number, headTop: number, height: number, paint: (bottom: number) => void) => void;
  publicPlayerName: (identity: string | undefined, name: string | undefined) => string;
  playerPower: (player: PlayerState) => number;
  worldHealthBarHeight: number;
  /** Low Performance Mode: the Town drops its moving water and its smoke and sparks. */
  lowPerformanceMode?: () => boolean;
};

export type FrameRendererOptions = {
  bootsPickup: BootsPickup;
  remotePlayers: () => RemotePlayer[];
  mapPlayerMarkers: () => MapPlayerMarker[];
  isDueling: () => boolean;
  isArenaScene: () => boolean;
  duelAssetsReady: () => boolean;
  isReplayActive: () => boolean;
  replayScene: () => DuelScene | null;
  liveScene: () => DuelScene | null;
  heldScene: () => DuelScene | null;
  duelResultHeld: () => boolean;
  setRenderedDuelScene: (scene: DuelScene | null) => void;
  setDuelCountdown: (countdown: number) => void;
  drawProfileCharacterPreview: () => void;
  worldOccluded?: () => boolean;
  updateSpeechBubbles: () => void;
  localIdentity: () => string | undefined;
  localDisplayName: () => string | undefined;
  drawParticles: (ctx: CanvasRenderingContext2D, camera: Camera, devicePixelRatio: number) => void;
  drawDamageNumbers: (ctx: CanvasRenderingContext2D, camera: Camera, outlinedText: OutlinedText, devicePixelRatio: number) => void;
  portalCutsceneActive: () => boolean;
  portalBlackoutOpacity: () => number;
  attackRangeVisible: () => boolean;
  weaponAttackRange?: () => number;
  projectiles: Projectile[];
  enemyShots: EnemyShot[];
  particles: readonly Particle[];
};

/** Wires the independent world, actor, boss, depth, and frame renderers. */
/** How long the game must have been out of sight before its ground is redrawn on return (a quick tab switch keeps it). */
const RESUME_REDRAW_AFTER_MS = 3_000;

export function createWorldRenderRuntime(options: WorldRenderRuntimeOptions) {
  let invalidateDepthOrder = () => {};
  let soulGround: ReturnType<typeof createSoulGroundRenderer>;
  let hallGround: ReturnType<typeof createSoulGroundRenderer>;
  // The pickaxe is painted and the hatchet is a vendor axe: each joins the equipment art under its own name.
  const pickaxeSprite = createPickaxeSprite();
  if (pickaxeSprite) options.playerAppearanceAssets.equipment[MINING_PICKAXE] = { sprite: pickaxeSprite };
  const hatchetSprite = toolSprite("hatchet", 0);
  if (hatchetSprite) options.playerAppearanceAssets.equipment[WOODCUTTING_HATCHET] = { sprite: hatchetSprite };
  const rodSprite = createFishingRodSprite();
  if (rodSprite) options.playerAppearanceAssets.equipment[FISHING_ROD] = { sprite: rodSprite };
  // The tool out, if any: the pickaxe, hatchet or fishing rod coloured by its level.
  const inHand = (id: string, tool: "pickaxe" | "hatchet" | "rod", level: number, plain: HTMLImageElement) => {
    const asset = options.playerAppearanceAssets.equipment[id], sprite = (level > 0 && toolSprite(tool, level)) || plain;
    if (asset && asset.sprite !== sprite) asset.sprite = sprite;
    return id;
  };
  const toolInHand = () => miningScene.pickaxeOut && pickaxeSprite ? inHand(MINING_PICKAXE, "pickaxe", miningScene.toolLevel, pickaxeSprite)
    : woodcuttingScene.hatchetOut && hatchetSprite ? inHand(WOODCUTTING_HATCHET, "hatchet", woodcuttingScene.toolLevel, hatchetSprite)
    : fishingScene.rodOut && rodSprite ? inHand(FISHING_ROD, "rod", fishingScene.toolLevel, rodSprite) : null;
  const drawEntityShadow: DrawShadow = (x, y, width, alpha) => {
    // Arena scenes are visually separate from the current world map and retain
    // their shadows. Night Forest relies on its vignette to ground world actors.
    if (options.isArenaScene() || nightGroundShadowsVisible(options.currentMapId(), options.infernalMapId)) {
      options.drawShadow(x, y, width, alpha);
    }
  };
  const townGround = createTownGroundTilePainter({ ground: () => options.assets.townVillageGround, interiors: () => options.assets.soulInteriors,
    villageProps: () => options.assets.townVillageProps, atlas: () => options.assets.soulAtlas, road: () => options.assets.forestRoad });
  const townStaticTiles = townTileSource(townGround);
  // The tutorial forest's own tile, then the Town's road tiles over its paths, its pack grass and tree shadows (pack-forest.ts).
  const forestProps = createSoulGroundPropPainter({ villageProps: () => undefined, atlas: () => options.assets.soulAtlas });
  const forestRoads = createForestRoadPainter(() => options.assets.forestRoad);
  const forestStaticTiles = {
    world: WORLD,
    ready: () => Boolean(options.assets.soulAtlas?.complete && options.assets.forestRoad?.complete),
    paint(context: CanvasRenderingContext2D, tileX: number, tileY: number, tileSize: number, paintBase: () => void,
      layout: { paths: WorldPath[]; decor: WorldDecor[] } = options) {
      paintBase();
      const rect = { left: tileX * tileSize, top: tileY * tileSize, right: (tileX + 1) * tileSize, bottom: (tileY + 1) * tileSize };
      if (!forestRoads(context, layout.paths, rect.left, rect.top, tileSize, mapVisualTheme(TUTORIAL_FOREST_MAP_ID).ground)) return false;
      const { flat, shadows } = soulGroundPropsIn(layout.decor, rect);
      context.imageSmoothingEnabled = false;
      forestProps(context, flat, shadows, rect.left, rect.top, tileSize);
      return true;
    },
  };
  const paintDungeonGround = createDungeonGroundPainter();
  const dungeonStaticTiles = {
    world: { w: DUNGEON_WORLD.width, h: DUNGEON_WORLD.height },
    ready: () => true,
    paint(context: CanvasRenderingContext2D, tileX: number, tileY: number, tileSize: number) {
      paintDungeonGround(context, tileX * tileSize, tileY * tileSize, tileSize);
      return true;
    },
  };
  const lowPerformance = () => options.lowPerformanceMode?.() ?? false;
  const world = createWorldRenderer({
    ctx: options.ctx,
    staticWorldLayer: options.staticWorldLayer,
    camera: options.camera,
    getViewport: () => options.viewport(),
    getMinimapBounds: options.minimapBounds,
    minimapButton: options.minimapButton,
    townMapImage: () => options.assets.townMap,
    getDevicePixelRatio: options.devicePixelRatio,
    getMapId: options.currentMapId,
    getGameTime: options.gameTime,
    isArenaScene: options.isArenaScene,
    mapName: options.mapName,
    activePortal: options.activePortal,
    cutscenePortal: options.cutscenePortal,
    secondaryPortal: options.secondaryPortal,
    cavePortal: options.cavePortal,
    portalIsUnlocked: options.portalIsUnlocked,
    portalRevealIntensity: options.portalRevealIntensity,
    portalDestinationOpacity: options.portalDestinationOpacity,
    infernalMapId: options.infernalMapId,
    paths: options.paths,
    decor: options.decor,
    enemies: options.enemies,
    player: options.player,
    bosses: options.bosses,
    actorShadowSprite: options.actorShadowSprite,
    drawShadow: options.drawShadow,
    outlinedText: options.outlinedText,
    lowPerformance,
    slotUpgradesStatus: () => {
      const status = options.slotUpgradesStatus();
      return status ? { itemSprite: equipmentSprite(options.playerAppearanceAssets, status.itemId, localItemRefine(status.itemId)), timer: status.timer } : null;
    },
    researchStatus: options.researchStatus,
    questBoardStatus: options.questBoardStatus,
    // Ox is the game's original player sprite, standing still facing down, grounded by the same shadow
    // as a player.
    drawOx: (x, y) => {
      drawEntityShadow(x, y, 34 / TOWN_SCALE, .17);
      options.ctx.save();
      options.ctx.translate(x, y);
      options.ctx.scale(1 / TOWN_SCALE, 1 / TOWN_SCALE);
      drawOxSprite(options.ctx, 0, 0);
      options.ctx.restore();
    },
    // The Smith is a villager in the game's own gear: a fire-forged helm, magma plate and a sword, facing the room.
    drawSmith: (x, y) => {
      drawEntityShadow(x, y, 30 / TOWN_SCALE, .17);
      drawStartingPlayer(options.ctx, options.playerAppearanceAssets, {
        x, y: y - TOWN_FEET_OFFSET, scale: PLAYER_WORLD_SCALE / TOWN_SCALE, facing: Math.PI / 2, gameTime: options.gameTime(), skinTone: 5,
        headItem: "fire_metal_helmet", chestItem: "magma_armor", rightHandItem: "wooden_sword", leftHandItem: "",
      });
    },
    // The Trade Chrysanthemum's clerk: a villager in white gold and a straw hat, empty-handed, facing the square.
    drawExchangeClerk: (x, y) => {
      drawEntityShadow(x, y, 30 / TOWN_SCALE, .17);
      drawStartingPlayer(options.ctx, options.playerAppearanceAssets, {
        x, y: y - TOWN_FEET_OFFSET, scale: PLAYER_WORLD_SCALE / TOWN_SCALE, facing: Math.PI / 2, gameTime: options.gameTime(), skinTone: 2,
        headItem: "samurai_hat", chestItem: "legendary_white_gold_armor", rightHandItem: "", leftHandItem: "",
      });
    },
    ...options.assets,
    customStaticTiles: mapId => isTownMap(mapId) ? townStaticTiles(options.player) : mapId === TUTORIAL_FOREST_MAP_ID ? forestStaticTiles : isDungeonMap(mapId) ? dungeonStaticTiles : mapId === "dragon_field" ? winterGround : null,
  });
  const dragon = options.dragonScene && createDragonRenderer(options.ctx, options.camera, options.dragonScene, drawEntityShadow);
  const boss = createBossRenderer({
    player: options.player, viewport: options.viewport,
    ctx: options.ctx, camera: options.camera, devicePixelRatio: options.devicePixelRatio,
    bosses: options.bosses, hazards: options.bossHazards, art: options.assets.bossArt,
    gameTime: options.gameTime, pixelCircle: options.pixelCircle, outlinedText: options.outlinedText,
    drawShadow: drawEntityShadow, hpLossFlashDuration: options.bossHpLossFlashDuration, spiderWebRange: options.spiderWebRange,
    showBossHitboxes: options.showBossHitboxes,
  });
  const fishingLine = createFishingLine(options.camera);
  const rewards = createFrameRewards(options);
  let inMist = false;
  const actor = createActorRenderer({
    ctx: options.ctx,
    camera: options.camera,
    viewport: () => options.viewport(),
    devicePixelRatio: options.devicePixelRatio,
    gameTime: options.gameTime,
    nowMs: options.nowMs,
    localDeath: options.localDeath,
    remoteDeath: options.remoteDeath,
    drawPlayerAppearance: (rendered, alpha) => {
      // While fishing, the line runs from the rod's tip, found as the hand draws it, to the spot.
      const fishing = rendered.rightHandItem === FISHING_ROD && typeof options.ctx.getTransform === "function";
      const world = fishing ? options.ctx.getTransform() : null;
      drawStartingPlayer(options.ctx, options.playerAppearanceAssets, {
        ...rendered,
        inMist,
        scale: options.camera.town && !options.isArenaScene() ? PLAYER_WORLD_SCALE / TOWN_SCALE : PLAYER_WORLD_SCALE,
        // Mining in the Copper Hills: the Smith's pickaxe in hand, swinging on the mining's own clock.
        ...(rendered.rightHandItem === MINING_PICKAXE ? { throwClock: miningScene.swingClock, presentationOverrides: PICKAXE_OVERRIDES } : {}),
        // Chopping in Timberwood: the hatchet's axe, held at its own grip (hatchet-sprite.ts).
        ...(rendered.rightHandItem === WOODCUTTING_HATCHET ? { throwClock: woodcuttingScene.swingClock, presentationOverrides: HATCHET_OVERRIDES } : {}),
        // Fishing in the Town's river: the rod held still over the water.
        ...(rendered.rightHandItem === FISHING_ROD ? { throwClock: 0, presentationOverrides: FISHING_ROD_OVERRIDES, ...(fishing ? { onLayerBounds: fishingLine.layer } : {}) } : {}),
        gameTime: rendered.gameTime ?? options.gameTime(),
        skinTone: rendered.skinTone ?? options.skinTone(rendered.identity ?? rendered.id) ?? DEFAULT_SKIN_TONE,
        alpha,
      });
      if (world) fishingLine.draw(options.ctx, world, options.gameTime(), alpha);
    },
    localHeadItem: () => options.equippedItems().head,
    localChestItem: () => options.equippedItems().chest,
    localFeetItem: () => options.equippedItems().feet,
    localRightHandItem: () => toolInHand() ?? options.equippedItems().rightHand,
    localLeftHandItem: () => toolInHand() ? "" : options.equippedItems().leftHand,
    localWeaponItem: () => toolInHand() ? "" : options.equippedItems().weapon ?? "",
    equipmentForIdentity: options.equipmentForIdentity,
    itemSprite: (itemId, refineLevel) => equipmentSprite(options.playerAppearanceAssets, itemId, refineLevel),
    enemySprites: options.enemySprites,
    enemies: options.enemies,
    isAttackTarget: options.isAttackTarget,
    activeBossTarget: () => options.currentMapId() === "dragon_field" ? options.dragonScene?.()?.target ?? null
      : bossStateForMap(options.bosses, options.currentMapId()),
    remoteAttackRange: BASE_ATTACK_RANGE,
    duelPlatformArt: options.assets.duelPlatformArt,
    player: options.player,
    rewardMultiplier: options.rewardMultiplier,
    rewardAmount: rewards.amount, rewardContext: rewards.context,
    enemyTextVisible: options.enemyTextVisible,
    pixelCircle: options.pixelCircle,
    outlinedText: options.outlinedText,
    outlinedSegments: options.outlinedSegments,
    drawShadow: drawEntityShadow,
    drawStatus: options.drawStatus,
    localHealth: () => options.currentMapId() === "dragon_field" ? options.dragonScene?.()?.health : undefined,
    drawIdentity: options.drawIdentity,
    drawSpeechBubble: options.drawSpeechBubble,
    // Over the player's own plate while fishing, mining, chopping or cooking: unified skill badge and rising gains.
    drawLocalOverhead: (identity, x, headTop) => {
      const skill = activeSkillBadge();
      if (skill) options.drawAbovePlate?.(identity, x, headTop, SKILL_BADGE_HEIGHT, bottom => paintSkillBadge(options.ctx, bottom, skill));
    },
    publicName: options.publicPlayerName,
    worldHealthBarHeight: options.worldHealthBarHeight,
    mapId: options.currentMapId,
  });

  function createFrameRenderer(frame: FrameRendererOptions): RenderController {
    let renderer: RenderController;
    const worldSprites = createWorldSpriteCapture(options.worldContext, () => options.staticWorldLayer);
    const webGLProjectileFrames: StaticWorldSpriteFrame[] = [];
    const webGLProjectileBatchState = { frames: webGLProjectileFrames, complete: false };
    const webGLProjectileBatch = () => {
      webGLProjectileFrames.length = 0;
      webGLProjectileBatchState.complete = Boolean(options.staticWorldLayer?.active());
      if (!webGLProjectileBatchState.complete) return webGLProjectileBatchState;
      for (const projectile of frame.projectiles) {
        const sprite = actor.webGLProjectileFrame(projectile, false);
        if (!sprite) {
          webGLProjectileFrames.length = 0;
          webGLProjectileBatchState.complete = false;
          return webGLProjectileBatchState;
        }
        webGLProjectileFrames.push(sprite);
      }
      for (const shot of frame.enemyShots) {
        const sprite = actor.webGLProjectileFrame(shot, true);
        if (!sprite) {
          webGLProjectileFrames.length = 0;
          webGLProjectileBatchState.complete = false;
          return webGLProjectileBatchState;
        }
        webGLProjectileFrames.push(sprite);
      }
      return webGLProjectileBatchState;
    };
    const webGLParticleQuads: StaticWorldColorQuadFrame[] = [];
    const webGLParticleQuadPool: StaticWorldColorQuadFrame[] = [];
    const webGLParticleColorCache = new Map<string, [number, number, number] | null>();
    const webGLParticleBatchState = { frames: webGLParticleQuads, complete: false };
    const webGLParticleBatch = () => {
      webGLParticleQuads.length = 0;
      webGLParticleBatchState.complete = Boolean(options.staticWorldLayer?.active());
      if (!webGLParticleBatchState.complete) return webGLParticleBatchState;
      const devicePixelRatio = options.devicePixelRatio();
      for (const particle of frame.particles) {
        let color = webGLParticleColorCache.get(particle.color);
        if (color === undefined && !webGLParticleColorCache.has(particle.color)) {
          color = parseHexColorOrNull(particle.color);
          webGLParticleColorCache.set(particle.color, color);
        }
        if (!color) {
          webGLParticleQuads.length = 0;
          webGLParticleBatchState.complete = false;
          return webGLParticleBatchState;
        }
        const index = webGLParticleQuads.length;
        const quad = webGLParticleQuadPool[index] ?? {
          left: 0,
          top: 0,
          width: 0,
          height: 0,
          color,
          opacity: 0,
        };
        quad.left = snapWorldRenderCoordinate(particle.x - options.camera.x, options.camera.zoom, devicePixelRatio);
        quad.top = snapWorldRenderCoordinate(particle.y - options.camera.y, options.camera.zoom, devicePixelRatio);
        quad.width = particle.size;
        quad.height = particle.size;
        quad.color = color;
        quad.opacity = Math.max(0, Math.min(1, particle.life / (particle.maxLife || 1)));
        webGLParticleQuadPool[index] = quad;
        webGLParticleQuads.push(quad);
      }
      return webGLParticleBatchState;
    };
    const drawSoulProp = createSoulPropRenderer({ ctx: options.ctx, camera: options.camera, player: options.player, atlas: () => options.assets.soulAtlas,
      villageProps: () => options.assets.townVillageProps, devicePixelRatio: options.devicePixelRatio, time: options.gameTime,
      drawsOnCanvas: () => !worldSprites?.recording(),
      hallProps: () => options.assets.guildHallProps, marketProps: () => options.assets.townMarketSprites,
      drawCrest: createGuildCrestDrawer(() => options.assets.guildEmblemSheets) });
    const keepFloor = createSoulGroundRenderer({
      ctx: options.ctx, camera: options.camera, viewport: options.viewport, devicePixelRatio: options.devicePixelRatio,
      active: () => options.currentMapId() === CRIMSON_KEEP_MAP_ID, decor: options.decor, drawProp: drawSoulProp,
      ground: () => undefined, interiors: () => undefined, drawRooms: () => {},
    });
    const drawGuildHallPond = createGuildHallPondRenderer({ ctx: options.ctx, camera: options.camera, time: options.gameTime });
    const drawGuildHallStockpiles = createGuildHallStockpilesRenderer({
      ctx: options.ctx, camera: options.camera, time: options.gameTime,
      active: () => isGuildHallMap(options.currentMapId()),
    });
    const drawHallCrossingPortal = createGuildHallCrossingPortalRenderer({
      ctx: options.ctx, camera: options.camera, time: options.gameTime,
      active: () => isGuildHallMap(options.currentMapId()) && !guildHallShown.indoors,
      arch: () => options.assets.portalArch,
    });
    const drawCrossingGround = createGuildCrossingGroundRenderer({
      ctx: options.ctx, camera: options.camera, viewport: options.viewport, time: options.gameTime,
      active: () => isGuildCrossingMap(options.currentMapId()),
      assets: () => ({
        duelSpaceBackground: options.assets.duelSpaceBackground,
        duelPlatformArt: options.assets.duelPlatformArt,
        portalArch: options.assets.portalArch,
        guildHallProps: options.assets.guildHallProps,
        guildEmblemSheets: options.assets.guildEmblemSheets,
        playerAppearanceAssets: options.playerAppearanceAssets,
        skinTone: options.skinTone,
        equipmentForIdentity: options.equipmentForIdentity,
      }),
    });
    const drawCrossingOverlay = createGuildCrossingOverlayRenderer({
      ctx: options.ctx, camera: options.camera, viewport: options.viewport, time: options.gameTime,
      active: () => isGuildCrossingMap(options.currentMapId()), topInset: 66,
    });
    // The fishing spots lie on the water, under everyone on the bank (Town river and Guild Hall Pond).
    const drawFishingSpots = createFishingSpotRenderer({ ctx: options.ctx, camera: options.camera, viewport: options.viewport, time: options.gameTime,
      active: () => isTownMap(options.currentMapId()) || (isGuildHallMap(options.currentMapId()) && !guildHallShown.indoors && guildHallShown.pond > 0) });
    hallGround = createSoulGroundRenderer({ ctx: options.ctx, camera: options.camera, ground: () => options.assets.guildHallGround, area: GUILD_HALL_GROUND,
      interiors: () => undefined, drawRooms: createGuildHallRoomsDrawer({ ctx: options.ctx, camera: options.camera, rooms: () => options.assets.guildHallRooms,
        devicePixelRatio: options.devicePixelRatio }),
      drawUnder: createGuildHallUnderDrawer({ ctx: options.ctx, camera: options.camera }),
      drawWater: () => { drawGuildHallPond(); drawGuildHallStockpiles(); drawHallCrossingPortal(); drawFishingSpots(); },
      decor: options.decor, drawProp: drawSoulProp, viewport: options.viewport, devicePixelRatio: options.devicePixelRatio, active: () => isGuildHallMap(options.currentMapId()) });
    // The Town's ground, rooms, flat props and shadows are baked into the static world's tiles: only its water moves.
    // The GPU world layer (WebGPU or WebGL) draws the river with its tiles when it can; the canvas draws it otherwise.
    const riverActive = () => isTownMap(options.currentMapId()) && !lowPerformance();
    const drawSoulRiverWebGPU = createSoulWaterWebGPU({
      camera: options.camera, water: () => options.assets.soulWater, shore: () => options.assets.soulShore,
      time: options.gameTime, active: riverActive,
    });
    const drawGroundFxWebGPU = createWorldGroundFxWebGPU({
      camera: options.camera, currentMapId: options.currentMapId, decor: options.decor, paths: options.paths,
      time: options.gameTime, lowPerformance,
    });
    const fog = createCloudspireFog({
      active: () => options.currentMapId() === CLOUDSPIRE_MAP_ID && !lowPerformance() && !frame.isArenaScene() && !frame.isDueling(),
      melee: () => isMeleeWeapon(options.equippedItems().weapon),
      player: options.player, enemies: options.enemies, camera: options.camera, ctx: options.ctx,
      viewport: options.viewport, time: options.gameTime, kirin: options.bosses.tempestKirin,
      projectiles: frame.projectiles, enemyShots: frame.enemyShots,
    });
    let visiblePlayers: RemotePlayer[] = [];
    const drawRiverGL = createSoulWaterGL({ camera: options.camera, water: () => options.assets.soulWater, shore: () => options.assets.soulShore,
      time: options.gameTime, active: riverActive });
    const drawRiver = routeRiver(options.staticWorldLayer,
      (gl, view) => { fog.webgl(gl); return drawRiverGL(gl, view); },
      createSoulWater({ ctx: options.ctx, camera: options.camera, water: () => options.assets.soulWater, shore: () => options.assets.soulShore,
        viewport: options.viewport, time: options.gameTime, active: () => !lowPerformance() }),
      (context) => {
        fog.webgpu(context);
        const riverDrawn = drawSoulRiverWebGPU(context);
        drawGroundFxWebGPU(context);
        return riverDrawn;
      });
    soulGround = createSoulGroundRenderer({ ctx: options.ctx, camera: options.camera, ground: () => options.assets.townVillageGround, interiors: () => options.assets.soulInteriors,
      decor: options.decor, drawProp: drawSoulProp, baked: true,
      drawWater: () => { drawRiver(); drawFishingSpots(); },
      viewport: options.viewport, devicePixelRatio: options.devicePixelRatio, active: () => isTownMap(options.currentMapId()) });
    const drawGroveShadows = createGroveShadowRenderer({ ctx: options.ctx, camera: options.camera, viewport: options.viewport,
      drawProp: drawSoulProp, active: () => isTownMap(options.currentMapId()) });
    const drawTownParticles = createSoulParticles({ ctx: options.ctx, camera: options.camera, image: () => options.assets.townVillageProps,
        viewport: options.viewport, time: options.gameTime, active: () => isTownMap(options.currentMapId()) && !lowPerformance() });
    const depth = createDepthWorldRenderer({
      camera: options.camera,
      viewport: () => options.viewport(),
      decor: options.decor,
      enemies: options.enemies,
      remoteEnemies: options.remoteEnemies,
      player: options.player,
      bosses: options.bosses,
      bootsPickup: frame.bootsPickup,
      currentMapId: options.currentMapId,
      activePortal: options.activePortal,
      secondaryPortal: options.secondaryPortal,
      cavePortal: options.cavePortal,
      drawTree: world.drawTree,
      drawCactus: world.drawCactus,
      drawSnowPine: world.drawSnowPine,
      drawStation: world.drawStation,
      drawCharredTree: world.drawCharredTree,
      drawSoulProp,
      drawOreRock: createOreRockRenderer({ ctx: options.ctx, camera: options.camera, devicePixelRatio: options.devicePixelRatio, time: options.gameTime,
        drawSoulProp, outlinedText: options.outlinedText }),
      drawWoodTree: createWoodTreeRenderer({ ctx: options.ctx, camera: options.camera, devicePixelRatio: options.devicePixelRatio, drawSoulProp, outlinedText: options.outlinedText }),
      drawStarterChest: createStarterChestRenderer({ ctx: options.ctx, camera: options.camera, devicePixelRatio: options.devicePixelRatio, time: options.gameTime, outlinedText: options.outlinedText }),
      drawEnemy: actor.drawEnemy,
      enemyOpacity: (enemy) => options.currentMapId() === options.infernalMapId
        ? nightEnemyOpacity(Math.hypot(enemy.x - options.player.x, enemy.y - options.player.y), options.player.attackRange, enemy.r)
        : 1,
      dragon,
      drawBoss: (kind) => boss.drawBoss[kind](),
      drawBossHitboxes: boss.drawBossHitboxes,
      drawOverWorld: () => {
        drawTownParticles();
        drawCrossingOverlay();
        if (isTownMap(options.currentMapId())) drawTownDoorLabels(options);
      },
      drawBootPickup: () => renderer.drawBootPickup(),
      drawPortal: world.drawPortal,
      drawSecondaryPortal: world.drawSecondaryPortal,
      drawCavePortal: world.drawCavePortal,
      // Anyone standing still at a guild hall's table is drawn sitting at it.
      drawRemotePlayer: remote => {
        const seat = remote.moving ? null : seatedAt(remote.x, remote.y);
        drawSeated(options.ctx, remote.x, remote.y, remote.y - options.camera.y, seat, () => actor.drawRemotePlayer(seat ? { ...remote, facing: GUILD_HALL_SEAT_FACING[seat.side] } : remote));
      },
      drawPlayer: () => {
        const { ctx, player, camera } = options;
        const x = player.x - camera.x, y = player.y - camera.y;
        drawSeated(ctx, player.x, player.y, y, player.moving ? null : seatedAt(player.x, player.y), () =>
          drawCrossingFall(ctx, x, y, () => drawSoulWellFall(ctx, x, y, player.y, () =>
            drawTownTeleport(ctx, x, y, () => actor.drawPlayer(
              frame.localIdentity(),
              options.publicPlayerName(frame.localIdentity(), frame.localDisplayName()),
              options.playerPower(player), soulWellFall.active,
            )))));
      },
    });
    invalidateDepthOrder = () => { depth.invalidateDepthOrder(); soulGround.invalidate(); hallGround.invalidate(); keepFloor.invalidate(); };
    renderer = createRenderController({
      ctx: options.ctx,
      camera: options.camera,
      player: options.player,
      drawWellPlayer: () => {
        const gear = options.equippedItems();
        drawStartingPlayer(options.ctx, options.playerAppearanceAssets, {
          x: 0, y: -29, scale: .33, alpha: options.ctx.globalAlpha, facing: options.player.facing, gameTime: options.gameTime(),
          skinTone: options.skinTone(frame.localIdentity()), headItem: gear.head, chestItem: gear.chest,
          feetItem: gear.feet, rightHandItem: gear.rightHand, leftHandItem: gear.leftHand, weaponItem: gear.weapon,
        });
      },
      bootsPickup: frame.bootsPickup,
      viewport: options.viewport,
      pixelCircle: options.pixelCircle,
      remotePlayers: () => visiblePlayers = frame.remotePlayers(),
      mapPlayerMarkers: frame.mapPlayerMarkers,
      isDueling: frame.isDueling,
      isArenaScene: frame.isArenaScene,
      duelAssetsReady: frame.duelAssetsReady,
      isReplayActive: frame.isReplayActive,
      replayScene: frame.replayScene,
      liveScene: frame.liveScene,
      heldScene: frame.heldScene,
      duelResultHeld: frame.duelResultHeld,
      setRenderedDuelScene: frame.setRenderedDuelScene,
      setDuelCountdown: frame.setDuelCountdown,
      drawProfileCharacterPreview: frame.drawProfileCharacterPreview,
      worldOccluded: frame.worldOccluded,
      updateSpeechBubbles: frame.updateSpeechBubbles,
      drawMapHazards: () => { options.drawMapHazards?.(); dragon?.floor(); },
      drawGround: world.drawGround,
      drawStaticWorld: (sprites, quads) => {
        inMist = fog.begin(visiblePlayers);
        const rendered = world.drawStaticWorld(sprites, quads);
        fog.finish(rendered);
        return rendered;
      },
      drawDuelArena: actor.drawDuelArena,
      drawDuelScene: actor.drawDuelScene,
      drawDecor: () => { world.drawDecor(); keepFloor.draw(); soulGround.draw(); drawGroveShadows(); hallGround.draw(); drawCrossingGround(); },
      drawBossTelegraphs: () => {
        const mapBoss = bossForMap(options.currentMapId());
        if (mapBoss) boss.drawBossTelegraphs[mapBoss.kind]();
      },
      drawProjectile: actor.drawProjectile,
      drawDepthSortedWorld: (remotes, includePortal) => {
        rewards.begin();
        depth.drawDepthSortedWorld(remotes, includePortal ? null : options.cutscenePortal());
        if (!frame.isDueling()) {
          dragon?.overhead();
          const kind = bossForMap(options.currentMapId())?.kind;
          if (kind === "spider") boss.drawScorpionFront();
          if (kind === "tidewyrm") boss.drawAnglerFront();
        }
      },
      drawMinimap: world.drawMinimap,
      drawCutscenePortal: world.drawCutscenePortal,
      drawParticles: (ctx, camera) => frame.drawParticles(ctx, camera, options.devicePixelRatio()),
      drawDamageNumbers: (ctx, camera) => frame.drawDamageNumbers(ctx, camera, options.outlinedText, options.devicePixelRatio()),
      currentMapIsInfernal: () => options.currentMapId() === options.infernalMapId,
      portalCutsceneActive: frame.portalCutsceneActive,
      portalBlackoutOpacity: frame.portalBlackoutOpacity,
      attackRangeVisible: frame.attackRangeVisible,
      weaponAttackRange: frame.weaponAttackRange,
      projectiles: frame.projectiles,
      enemyShots: frame.enemyShots,
      webGLProjectileBatch,
      webGLParticleBatch,
      worldSprites,
      smoothCamera: () => Boolean(options.staticWorldLayer?.active()),
      endGpuFrame: () => options.staticWorldLayer?.endFrame?.(),
      canvasDraws: options.worldContext?.realDraws,
    });
    return renderer;
  }

  function invalidateStaticWorld() {
    world.invalidateStaticWorld();
    invalidateDepthOrder();
  }

  // A phone that sends the game to the background (another app, the lock
  // screen) or holds it under a long chat can drop the GPU context and the
  // cached ground tiles, and nothing redrew them: most of the screen came back
  // black. Coming back after a few seconds, or when the WebGL context is lost
  // or restored, rebuild a lost layer and redraw every ground tile from scratch.
  let hiddenAt = Number.POSITIVE_INFINITY;
  const redrawWorld = (rebuild: boolean) => {
    if (rebuild) options.staticWorldLayer?.recover?.();
    invalidateStaticWorld();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") { hiddenAt = performance.now(); return; }
    if (performance.now() - hiddenAt >= RESUME_REDRAW_AFTER_MS) redrawWorld(true);
    hiddenAt = Number.POSITIVE_INFINITY;
  });
  window.addEventListener("pageshow", (event) => { if (event.persisted) redrawWorld(true); });
  window.addEventListener(STATIC_WORLD_LAYER_RESET_EVENT, (event) => redrawWorld((event as CustomEvent).detail === "restored"));

  return { ...world, ...boss, ...actor, createFrameRenderer, invalidateStaticWorld, invalidateDepthOrder: () => invalidateDepthOrder() };
}
