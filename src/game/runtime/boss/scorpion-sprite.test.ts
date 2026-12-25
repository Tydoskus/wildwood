import { it, expect, vi } from "vitest";
import { createGameBootstrap } from "../game-bootstrap";
import { createBossController, SPIDER_WEB_RANGE } from "./boss-controller";
import { createScorpionTimeline, flightProgress } from "./scorpion-timeline";
import { createScorpionRig, FALL_DURATION } from "./scorpion-rig";
import { createScorpionRenderer } from "./scorpion-sprite";
import { BOSSES } from "./boss-registry";
import sharp from "sharp";

function setup() {
  const { player, bosses, bossHazards } = createGameBootstrap();
  const boss = bosses.spider, pools = bossHazards.spider;
  boss.encounter = 1n;
  boss.attackClock = 0;
  player.x = boss.x + 301;
  player.y = boss.y;
  const timeline = createScorpionTimeline(boss, pools, player);
  const damagePlayer = vi.fn(() => true), playGameSound = vi.fn();
  const controller = createBossController({
    player, bosses, hazards: bossHazards, sharedBoss: () => null, bossResult: () => null,
    localIdentity: () => "local", currentMapId: () => "beginner_desert", running: () => true,
    portalCutscenes: {}, portalCutsceneActive: () => false, spawnBurst: vi.fn(), damagePlayer, playGameSound,
  }).byKind.spider;
  return { boss, pools, player, controller, timeline, damagePlayer, playGameSound };
}

it("keeps the two claws on the ground impact frame and the shock front on the damage radius", () => {
  const { boss, timeline, controller, damagePlayer, playGameSound } = setup();
  boss.attackClock = .12;
  const lift = timeline.update(0)!;
  controller.update(.12);
  const slam = timeline.update(.12)!;
  expect(slam.slam).toBeCloseTo(0);
  expect(slam.left.y - lift.left.y).toBeGreaterThan(40);
  expect(slam.right.y - lift.right.y).toBeGreaterThan(40);
  expect(playGameSound).toHaveBeenCalledWith("impact");
  const dt = (301 - 30 - boss.r - 1) * boss.web!.duration / (SPIDER_WEB_RANGE - boss.r);
  controller.update(dt);
  expect(damagePlayer).not.toHaveBeenCalled();
  controller.update(.01);
  expect(damagePlayer).toHaveBeenCalledOnce();
  expect(timeline.update(.13 + dt)!.slam).toBeCloseTo(dt + .01);
});

it("holds the actual tip at release and lands each shot on the controller's tick, including skipped frames", () => {
  const { boss, controller, timeline, pools } = setup();
  boss.nextAttack = "venom";
  controller.update(0);
  timeline.update(0);
  expect(timeline.flights).toHaveLength(6);
  const q = timeline.flights[0];
  expect(q.from).toBeUndefined();
  controller.update(.13);
  const release = timeline.update(.13)!.tip;
  expect(q.from).toEqual(release);
  controller.update(.33);
  expect(timeline.update(.46)!.tip).not.toEqual(release);
  expect(q.from).toEqual(release);
  expect(flightProgress(q)).toBeCloseTo(.45);
  let time = .46;
  for (let i = 0; i < 14; i++) {
    time += .09;
    controller.update(.09);
    timeline.update(time);
    expect(timeline.flights.filter(f => f.land === null)).toHaveLength(pools.length);
  }
  expect(pools).toHaveLength(0);
  expect(timeline.flights.every(f => f.land !== null)).toBe(true);
});

it("clears cancelled casts, hits and old encounters without manufacturing splashes or deaths", () => {
  const { boss, controller, timeline, pools } = setup();
  boss.nextAttack = "venom";
  controller.update(0);
  timeline.update(0);
  pools.length = 0;
  boss.hp -= 500;
  timeline.update(.2);
  expect(timeline.flights).toHaveLength(0);
  expect(timeline.strikes.length).toBe(1);
  boss.encounter = 2n;
  boss.dead = true;
  expect(timeline.update(.21)).toBeNull();
  expect(timeline.strikes.length).toBe(0);
  boss.dead = false;
  timeline.update(.3);
  boss.dead = true;
  expect(timeline.update(.31)!.fall).toBe(0);
  for (const age of [.5, 1, 1.5, 2, 2.5]) {
    const f = timeline.update(.31 + age)!;
    expect(f.alpha).toBeGreaterThan(0);
    if (age > 1.2) expect(f.alpha).toBeLessThan(1);
  }
  expect(timeline.update(.32 + FALL_DURATION)).toBeNull();
});

it("loops cleanly and can draw the entire rig, flash, venom and collapse from a single mobile page", async () => {
  const rig = createScorpionRig();
  const rest = { slam: Infinity, venom: Infinity, age: Infinity, heavy: false, direction: 0, aim: 0, fall: -1 };
  expect(rig({ ...rest, t: 0 }).tip).toEqual(rig({ ...rest, t: 3.6 }).tip);
  const { pages, used } = BOSSES.spider.art;
  expect(used).toEqual([1]);
  const {width, height} = await sharp("public/" + pages[1]).metadata();
  expect(Math.max(width, height)).toBeLessThanOrEqual(2048);
  const page = { naturalWidth: width, naturalHeight: height } as HTMLImageElement;
  const drawImage = vi.fn(), transform = vi.fn();
  const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, transform, drawImage, globalAlpha: 1 } as unknown as CanvasRenderingContext2D;
  const { boss, controller, pools, player } = setup();
  const draw = createScorpionRenderer(ctx, { pages: [page, page], ready: () => true }, boss, pools, player, SPIDER_WEB_RANGE, vi.fn());
  boss.nextAttack = "venom";
  controller.update(0);
  for(let i=0;i<46;i++) {
    const t = i / 10;
    if (i === 1) boss.hp -= 50;
    if (i === 18) boss.dead = true;
    draw.drawGround(t, 0, 0);
    if (!boss.dead) draw.drawBody(t, 0, 0);
    draw.drawFront(t, 0, 0);
    controller.update(.1);
  }
  expect(drawImage.mock.calls.length).toBeGreaterThan(500);
  expect(transform.mock.calls.flat().every(Number.isFinite)).toBe(true);
  expect(drawImage.mock.calls.every(([source, x,y,w,h,...dest]) =>
    source === page && x >= 0 && y >= 0 && x+w <= width && y+h <= height && dest.every(Number.isFinite)
  )).toBe(true);
});
