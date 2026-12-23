// The server harness first: it swaps the host-only SDK in before any server module loads.
import { scenarioWorld, type ScenarioPlayer, type ScenarioWorld } from "./harness/server";
import { gameWorld, playAs } from "./harness/game";
import { characterAt } from "./harness/combat";
import { describe, expect, it } from "vitest";
import { DUNGEON_ARRIVAL, DUNGEON_BOSS_INDEX, DUNGEON_DOOR, DUNGEON_DOOR_MAP_ID, DUNGEON_FOES, DUNGEON_LOOT, dungeonMapIdFor, isDungeonMap } from "../../shared/dungeon";

const PACK = [0, 1, 2, 3, 4];
const caveOf = (player: ScenarioPlayer) => dungeonMapIdFor(player.hex);
const foesOf = (world: ScenarioWorld, player: ScenarioPlayer) =>
  [...world.db.dungeonFoe.mapId.filter(caveOf(player))].sort((a, b) => a.index - b.index);
const goldOf = (player: ScenarioPlayer) => Number(player.view("my_gold")[0]?.gold ?? 0);

/** Puts a player in front of the door with `damage` a hit, and takes them in. */
function atTheDoor(world: ScenarioWorld, name: string, damage = 60) {
  const player = world.join(name), at = { mapId: DUNGEON_DOOR_MAP_ID, x: DUNGEON_DOOR.x, y: DUNGEON_DOOR.y };
  player.patch("player", { ...at, hp: 5_000, maxHp: 5_000 });
  player.patch("playerMotion", at);
  player.patch("playerProgress", { damage, maxHp: 5_000 });
  return player;
}
const enter = (player: ScenarioPlayer, mapId = caveOf(player)) => player.refusal("changeMap", { mapId, x: DUNGEON_DOOR.x, y: DUNGEON_DOOR.y });
/** Hits a foe every second until it falls; the seconds it took. */
function fell(world: ScenarioWorld, player: ScenarioPlayer, index: number, damage: number, most = 600) {
  for (let second = 1; second <= most; second++) {
    world.advance(1_000);
    player.call("hitDungeonFoes", { hits: [{ index, damage }] });
    if (foesOf(world, player)[index].state === "dead") return second;
  }
  return Infinity;
}

describe("the cave on the server", () => {
  it("lets a player into their own cave only, from its door", () => {
    const world = scenarioWorld(), ann = atTheDoor(world, "Ann"), bob = atTheDoor(world, "Bob");
    expect(enter(bob, caveOf(ann))).not.toBeNull();
    expect(ann.refusal("changeMap", { mapId: caveOf(ann), x: DUNGEON_DOOR.x - 1_500, y: DUNGEON_DOOR.y })).not.toBeNull();
    expect(enter(ann)).toBeNull();
    expect(ann.row("player").mapId).toBe(caveOf(ann));
    expect(foesOf(world, bob)).toHaveLength(0);
    // The way out and the Town button both let her out at the cave's door.
    ann.call("changeMap", { mapId: "town", x: DUNGEON_ARRIVAL.x, y: DUNGEON_ARRIVAL.y });
    expect(ann.row("player").mapId).toBe(DUNGEON_DOOR_MAP_ID);
    expect(Math.hypot(ann.row("player").x - DUNGEON_DOOR.x, ann.row("player").y - DUNGEON_DOOR.y)).toBeLessThan(150);
  });

  it("counts no more damage than the player could deal, and none on the boss while the pack stands", () => {
    const world = scenarioWorld(), ann = atTheDoor(world, "Ann");
    enter(ann);
    const [first] = foesOf(world, ann);
    ann.call("hitDungeonFoes", { hits: [{ index: 0, damage: 1e12 }, { index: DUNGEON_BOSS_INDEX, damage: 1e12 }] });
    const after = foesOf(world, ann);
    expect(after[0].hp).toBeGreaterThan(first.hp - ann.progress()!.damage * 3);
    expect(after[DUNGEON_BOSS_INDEX].hp).toBe(after[DUNGEON_BOSS_INDEX].maxHp);
    // Claiming the world every second is worth a few honest players at most.
    const honest = DUNGEON_FOES.Rootling.seconds;
    expect(fell(world, ann, 0, 1e12)).toBeGreaterThanOrEqual(Math.floor(honest / 3));
  });

  it("pays each kill once, the boss's loot once, and starts over after a clear", () => {
    const world = scenarioWorld(), ann = atTheDoor(world, "Ann", 900);
    enter(ann);
    const before = ann.progress()!, gold = goldOf(ann);
    for (const index of PACK) fell(world, ann, index, 900);
    const paid = ann.progress()!;
    expect(paid.damage).toBeGreaterThan(before.damage);
    expect(paid.maxHp).toBeGreaterThan(before.maxHp);
    for (const index of PACK) fell(world, ann, index, 900, 2);
    expect(ann.progress()!.damage).toBe(paid.damage);

    const boss = foesOf(world, ann)[DUNGEON_BOSS_INDEX];
    ann.patch("playerMotion", { x: boss.x, y: boss.y + 200 });
    expect(fell(world, ann, DUNGEON_BOSS_INDEX, 900)).toBeLessThan(600);
    expect([...world.db.dungeonLoot.iter()].filter(row => row.identity.isEqual(ann.identity))).toHaveLength(1);
    expect([...world.db.dungeonLoot.iter()][0]).toMatchObject({ gold: DUNGEON_LOOT.gold, ore: DUNGEON_LOOT.ore });
    expect(goldOf(ann) - gold).toBe(DUNGEON_LOOT.gold);
    fell(world, ann, DUNGEON_BOSS_INDEX, 900, 3);
    expect(goldOf(ann) - gold).toBe(DUNGEON_LOOT.gold);
    expect(ann.row("playerKingRank")).toMatchObject({ rank: 1 });
    // The next rank is open, the one after it is not.
    expect(ann.refusal("pickDungeonDepth", { depth: 3 })).not.toBeNull();

    ann.call("changeMap", { mapId: DUNGEON_DOOR_MAP_ID, x: DUNGEON_ARRIVAL.x, y: DUNGEON_ARRIVAL.y });
    ann.patch("player", { x: DUNGEON_DOOR.x, y: DUNGEON_DOOR.y });
    ann.patch("playerMotion", { x: DUNGEON_DOOR.x, y: DUNGEON_DOOR.y });
    expect(enter(ann)).toBeNull();
    expect(foesOf(world, ann).every(foe => foe.hp === foe.maxHp && foe.state !== "dead")).toBe(true);
    expect([...world.db.dungeonRun.iter()][0].depth).toBe(2);
    // Someone who got stronger after walking in finds the foes grown with them.
    const small = foesOf(world, ann)[0].maxHp;
    ann.patch("playerProgress", { damage: 9_000 });
    ann.call("hitDungeonFoes", { hits: [{ index: 0, damage: 1 }] });
    expect(foesOf(world, ann)[0].maxHp).toBeGreaterThan(small * 5);
  });
});

describe("the cave in the booted game", { timeout: 60_000 }, () => {
  it("is walked into, fought in, and still half cleared after a reload, for a player who hides from others too", async () => {
    const world = gameWorld();
    const ann = characterAt(world, "Ann", { mapId: DUNGEON_DOOR_MAP_ID, x: DUNGEON_DOOR.x, y: DUNGEON_DOOR.y + 120 });
    ann.patch("playerProgress", { damage: 400, maxHp: 1e5 });
    let tab = await playAs(world, "Ann");
    expect(ann.row("playerMultiplayerPreference")?.enabled ?? false).toBe(false);
    /** Play with the cave's clock running, until `done` or `ms` is up. */
    const play = async (ms: number, done = () => false) => {
      for (let at = 0; at < ms && !done(); at += 200) { await tab.play(200); world.runDue(["dungeonTick"]); }
      return done();
    };
    const inside = () => isDungeonMap(ann.row("player")?.mapId);
    const dead = () => foesOf(world, ann).filter(foe => foe.state === "dead").length;

    await tab.hold("KeyW", 1_500);
    const door = () => tab.document.querySelector<HTMLDialogElement>("#dungeonDoor");
    expect(await play(3_000, () => Boolean(door()?.open))).toBe(true);
    door()!.querySelector<HTMLButtonElement>(".dungeon-enter")!.click();
    expect(await play(3_000, inside)).toBe(true);
    const before = ann.progress()!;
    tab.key("KeyW");
    await play(2_800);
    tab.key("KeyW", "keyup");
    expect(await play(20_000, () => dead() >= 1)).toBe(true);
    const after = ann.progress()!;
    expect(after.damage + after.maxHp).toBeGreaterThan(before.damage + before.maxHp);

    const fallen = dead();
    tab = await tab.reload();
    expect(await tab.until(tab.playing, 20_000)).toBe(true);
    expect(inside()).toBe(true);
    expect(dead()).toBeGreaterThanOrEqual(fallen);
    // The pack fights on where she stands, and she fights back.
    expect(await play(30_000, () => dead() > fallen)).toBe(true);
  });
});
