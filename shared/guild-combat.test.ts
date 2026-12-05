import { buildGuildEntrance } from "./guild-entrance";
import { describe, expect, it } from "vitest";
import { GUILD_MAX_RANGE, advanceGuildCombat, initialGuildCombat, simulateGuildBattle, simulateGuildBattleWithLedger, type GuildCombatFrame, type GuildFighter } from "./guild-combat";
const fighter = { maxHp: 100, damage: 20, armor: 0, regen: 0, attackRate: 1 };
const team = (count: number, side = "a", stats = fighter): GuildFighter[] => Array.from({ length: count }, (_, i) => ({ identity: `${side}${i}`, name: `${side}${i}`, fighter: stats }));

describe("whole-guild combat", () => {
  it("resolves equal simultaneous lethal attacks without a first-side advantage", () => {
    const result = simulateGuildBattle(team(1, "a", { ...fighter, damage: 1000 }), team(1, "b", { ...fighter, damage: 1000 }));
    expect(result.outcome).toBe("DRAW"); expect(result.attackerSurvivors).toBe(0); expect(result.defenderSurvivors).toBe(0);
  });
  it("fights a member with every range research rank and all five Long Shot ranks", () => {
    // 200 base + 50 research + 25 Long Shot: the bound must take all of it.
    expect(GUILD_MAX_RANGE).toBe(275);
    const longShot = team(1).map(member => ({ ...member, range: GUILD_MAX_RANGE }));
    expect(() => simulateGuildBattle(longShot, team(1, "b"))).not.toThrow();
    expect(() => simulateGuildBattle(team(1).map(member => ({ ...member, range: GUILD_MAX_RANGE + 1 })), team(1, "b"))).toThrow("combat stats");
  });
  it("allows unequal full rosters and retargets after a knockout", () => {
    const frames: GuildCombatFrame[] = [];
    const result = simulateGuildBattle(team(6), team(2, "b"), frame => frames.push(frame));
    expect(result.attackers).toHaveLength(6); expect(result.defenders).toHaveLength(2);
    expect(result.outcome).toBe("VICTORY");
    expect(frames.some(frame => frame.actors.some((actor, i) => i < 6 && actor.attacks > 0))).toBe(true);
    for (const frame of frames) expect(frame.actors.every(actor => actor.hp >= 0)).toBe(true);
  });
  it("keeps 20v20 combat deterministic and bounded", () => {
    const attackers = team(20), defenders = team(20, "b"), frames: GuildCombatFrame[] = [];
    const first = simulateGuildBattle(attackers, defenders, frame => frames.push(frame));
    expect(first).toEqual(simulateGuildBattle(attackers, defenders));
    expect(first.outcome).toBe("DRAW");
    expect(frames.length).toBeLessThanOrEqual(601);
    expect(frames.every(frame => frame.actors.length === 40)).toBe(true);
    expect(frames[80].actors.some((actor, i) => actor.x !== frames[0].actors[i].x)).toBe(true);
    expect(JSON.stringify(first).length).toBeLessThan(15000);
  });
  it("uses the identical tick function for an independently played replay", () => {
    const attackers = team(4), defenders = team(7, "b", { ...fighter, attackRate: .37 });
    const frames: GuildCombatFrame[] = []; simulateGuildBattle(attackers, defenders, frame => frames.push(frame), 4);
    const arrivals = buildGuildEntrance({ attackers, defenders, version: 4 }).arrivals.map(entry => entry.start + entry.travel);
    let replay = initialGuildCombat(attackers, defenders);
    for (const expected of frames.slice(1)) {
      replay = advanceGuildCombat([...attackers, ...defenders], attackers.length, replay, arrivals, 4);
      expect(replay).toEqual(expected);
    }
  });
  it("stops passive teams at sixty seconds and rejects invalid rosters", () => {
    const passive = { ...fighter, damage: 0, regen: 100 };
    expect(simulateGuildBattle(team(1, "a", passive), team(20, "b", passive))).toMatchObject({ duration: 60 });
    expect(() => simulateGuildBattle([], team(1))).toThrow();
    expect(() => simulateGuildBattle(team(21), team(1))).toThrow();
    expect(() => simulateGuildBattle(team(1, "a", { ...fighter, damage: NaN }), team(1))).toThrow();
  });
});

it("starts fighting before all arrivals and never targets a pending fighter in saved v5 fights", () => {
  const attackers = team(20), defenders = team(20, "b"), frames: GuildCombatFrame[] = [];
  const arrival = buildGuildEntrance({ attackers, defenders, version: 5 });
  const ready = arrival.arrivals.map(entry => entry.start + entry.travel);
  simulateGuildBattle(attackers, defenders, frame => frames.push(frame), 5);
  expect(frames.some(frame => frame.time < arrival.duration && frame.actors.some(actor => actor.attacks > 0))).toBe(true);
  for (const frame of frames) for (const [i, actor] of frame.actors.entries()) {
    if (frame.time < ready[i]) {
      expect(actor.hp).toBe(fighter.maxHp);
      expect(actor.attacks).toBe(0);
      expect(actor.target).toBe(-1);
    }
    if (actor.target >= 0) expect(frame.time).toBeGreaterThan(ready[actor.target]);
  }
});
it("keeps reserves alive when all currently arrived teammates have fallen in saved v5 fights", () => {
  const attackers = team(20, "a", { ...fighter, maxHp: 1, damage: 1000 });
  const defenders = team(20, "b", { ...fighter, maxHp: 1, damage: 1000 });
  const ready = buildGuildEntrance({ attackers, defenders, version: 5 }).arrivals.map(entry => entry.start + entry.travel);
  const frames: GuildCombatFrame[] = [];
  const result = simulateGuildBattle(attackers, defenders, frame => frames.push(frame), 5);
  expect(result.duration).toBeGreaterThan(Math.max(...ready));
  expect(frames.some(frame => frame.actors.some(actor => actor.hp === 0) && frame.actors.some((actor, i) => actor.hp > 0 && frame.time < ready[i]))).toBe(true);
});
it("retains the original simultaneous simulation for saved version 2 battles", () => {
  const frames: GuildCombatFrame[] = [];
  const result = simulateGuildBattle(team(20), team(20, "b"), frame => frames.push(frame), 2);
  expect(result.version).toBe(2); expect(result.outcome).toBe("DRAW");
  expect(frames[1].actors.every((actor, i) => actor.x !== frames[0].actors[i].x)).toBe(true);
});

// Fights saved under replay versions 2 and 3 replay with these outcomes and timings.
it.each([[2, 8], [3, 10.3]] as const)("retains saved v%s outcomes and timing", (version, duration) => {
  const side = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => ({ identity: prefix + i, name: prefix + i,
    fighter: { maxHp: 100 + i * 19, damage: 10 + i * 3, armor: 7 * i, regen: 0, attackRate: .7 }, range: 160 }));
  expect(simulateGuildBattle(side("a", 7), side("b", 5), undefined, version))
    .toMatchObject({ version, duration, outcome: "VICTORY", attackerSurvivors: 6, defenderSurvivors: 0 });
});
it("distributes random targets and keeps them stable between reinforcement waves", () => {
  const attackers = team(20), defenders = team(20, "b"), fighters = [...attackers, ...defenders];
  const initial = initialGuildCombat(attackers, defenders);
  // All opponents are eligible, including an artificially closest target.
  initial.actors[20].x = initial.actors[0].x + 1;
  const ready = fighters.map(() => 0);
  const first = advanceGuildCombat(fighters, 20, initial, ready);
  expect(new Set(first.actors.slice(0, 20).map(actor => actor.target)).size).toBe(20);
  expect(first.actors.slice(0, 20).some((actor, i) => actor.target !== i + 20)).toBe(true);
  const next = advanceGuildCombat(fighters, 20, first, ready);
  expect(next.actors.map(actor => actor.target)).toEqual(first.actors.map(actor => actor.target));
  expect(advanceGuildCombat(fighters, 20, initial, ready)).toEqual(first);
});


it("freezes normal walking speed for new fights while preserving historical speed", () => {
  for (const speed of [undefined, 180]) {
    const fighters = [...team(1), ...team(1, "b")].map(f => ({ ...f, moveSpeed: speed }));
    const frame = initialGuildCombat(fighters.slice(0, 1), fighters.slice(1));
    const next = advanceGuildCombat(fighters, 1, frame);
    expect(next.actors[0].x - frame.actors[0].x).toBeCloseTo((speed ?? 90) * .1);
    const arrival = buildGuildEntrance({ attackers: fighters.slice(0, 1), defenders: fighters.slice(1) });
    expect(arrival.arrivals[0].travel).toBeCloseTo(470 / (speed ?? 90));
  }
});
it("uses melee reach only for melee weapons and saved range for bows", async () => {
  const { guildWeaponRange } = await import("./guild-combat");
  expect(guildWeaponRange("wooden_sword", 200)).toBe(75);
  expect(guildWeaponRange("starter_bow", 200)).toBe(200);
  expect(guildWeaponRange("wooden_sword", 250)).toBe(125);
  expect(guildWeaponRange("starter_bow", 250)).toBe(250);
  const fighters = [...team(1), ...team(1, "b")].map((f, i) => ({ ...f, range: i ? 75 : 200, moveSpeed: 180 }));
  const initial = initialGuildCombat(fighters.slice(0, 1), fighters.slice(1));
  initial.actors[0].x = 0; initial.actors[1].x = 150;
  initial.actors.forEach(actor => { actor.cooldown = 0; });
  const next = advanceGuildCombat(fighters, 1, initial);
  expect(next.actors[0].attacks).toBe(1);
  expect(next.actors[1].attacks).toBe(0);
});

describe("guild combat v5 tactical depth", () => {
  it("preserves exact mirror symmetry across mixed 3-row + flank formations", () => {
    const mixed = (prefix: string): GuildFighter[] => [
      { identity: `${prefix}0`, name: `${prefix}Van`, fighter: { maxHp: 400, damage: 30, armor: 20, regen: 2, attackRate: .8 }, formation: "vanguard", doctrine: "hold", weaponItem: "wooden_sword", range: 75, moveSpeed: 160, skills: { whirlwind: 25, deflect: 25, cleave: true, bloodlust: true } },
      { identity: `${prefix}1`, name: `${prefix}Mid`, fighter: { maxHp: 300, damage: 35, armor: 10, regen: 1, attackRate: .7 }, formation: "midline", doctrine: "focus_fire", weaponItem: "starter_bow", range: 200, moveSpeed: 180, skills: { arrowStorm: 20, ricochet: 20 }, arrow: "fire_arrow" },
      { identity: `${prefix}2`, name: `${prefix}Back`, fighter: { maxHp: 260, damage: 40, armor: 8, regen: 1, attackRate: .9 }, formation: "backline", doctrine: "counter_ranged", weaponItem: "starter_staff", range: 200, moveSpeed: 170, skills: { meteor: 20, chain: 25, frostNova: 25, manaShield: true } },
      { identity: `${prefix}3`, name: `${prefix}Flank`, fighter: { maxHp: 240, damage: 45, armor: 5, regen: 0, attackRate: .5 }, formation: "flank", doctrine: "focus_backline", weaponItem: "iron_dagger", range: 75, moveSpeed: 240, skills: { backstab: 30, poison: 30, dodge: 15 } },
    ];
    const start = initialGuildCombat(mixed("a"), mixed("b"));
    for (let i = 0; i < 4; i++) {
      expect(start.actors[i].x + start.actors[i + 4].x).toBeCloseTo(1000, 6);
      expect(start.actors[i].y).toBeCloseTo(start.actors[i + 4].y, 6);
    }
    const { result, ledger } = simulateGuildBattleWithLedger({ attackers: mixed("a"), defenders: mixed("b"), version: 5 });
    expect(result.outcome).toBe("DRAW");
    expect(result.attackerSurvivors).toBe(result.defenderSurvivors);
    expect(ledger.attackerTotals).toEqual(ledger.defenderTotals);

    // Combat v6: simultaneous march-in + exact mirror symmetry across formation shapes.
    const v6Entrance = buildGuildEntrance({ attackers: mixed("a"), defenders: mixed("b"), version: 6, attackerFormation: "wedge", defenderFormation: "wedge" });
    expect(new Set(v6Entrance.arrivals.map(a => a.start + a.travel)).size).toBe(1);
    const v6 = simulateGuildBattleWithLedger({ attackers: mixed("a"), defenders: mixed("b"), version: 6, attackerFormation: "wedge", defenderFormation: "wedge" });
    expect(v6.result.version).toBe(6);
    expect(v6.result.outcome).toBe("DRAW");
    expect(v6.result.attackerSurvivors).toBe(v6.result.defenderSurvivors);
    expect(v6.ledger.attackerTotals).toEqual(v6.ledger.defenderTotals);

    // Combat v6 preserves saved raw moveSpeed; Combat v7 uses fixed battlefield pacing.
    const fast = (prefix: string): GuildFighter[] => [{ identity: `${prefix}0`, name: `${prefix}0`, weaponItem: "wooden_sword", range: 75, moveSpeed: 900, fighter: { maxHp: 100, damage: 200, armor: 0, regen: 0, attackRate: 1 } }];
    const v6Fast = simulateGuildBattle(fast("a"), fast("b"), undefined, 6);
    const v7Fixed = simulateGuildBattle(fast("a"), fast("b"), undefined, 7);
    expect(v6Fast.version).toBe(6);
    expect(v7Fixed.version).toBe(7);
    expect(v7Fixed.duration).toBeGreaterThan(v6Fast.duration);
    expect(ledger.entries.filter(e => e.mvp)).toHaveLength(1);
  });

  it("applies Sword Deflect, Reflect, and Active Cards and tracks ledger breakdown", () => {
    const tank: GuildFighter = {
      identity: "tank", name: "ShieldWall",
      fighter: { maxHp: 500, damage: 25, armor: 40, regen: 2, attackRate: .9 },
      formation: "vanguard", doctrine: "counter_ranged", weaponItem: "wooden_sword", range: 75, moveSpeed: 170,
      skills: { deflect: 100, parry: true, bloodlust: true },
      reflect: 1,
      cards: ["goblin_scout_card", "skeleton_archer_card"],
    };
    const archer: GuildFighter = {
      identity: "arch", name: "Marksman",
      fighter: { maxHp: 300, damage: 45, armor: 0, regen: 0, attackRate: .6 },
      formation: "backline", doctrine: "hold", weaponItem: "starter_bow", range: 220, moveSpeed: 180,
      arrow: "frost_arrow",
    };
    const { result, ledger } = simulateGuildBattleWithLedger({ attackers: [tank], defenders: [archer], version: 5 });
    expect(result.outcome).toBe("VICTORY");
    expect(ledger.entries[0].reflected).toBeGreaterThan(0);
    expect(ledger.entries[0].mitigated).toBeGreaterThan(0);
    expect(ledger.entries[0].knockouts).toBe(1);
    expect(ledger.entries[0].mvp).toBe(true);
  });

  it("triggers Piercing Shot armor ignore, Last Stand survival, and Focus Backline targeting", () => {
    const diver: GuildFighter = {
      identity: "diver", name: "Diver",
      fighter: { maxHp: 350, damage: 60, armor: 10, regen: 0, attackRate: .5 },
      formation: "flank", doctrine: "focus_backline", weaponItem: "starter_bow", range: 260, moveSpeed: 220,
      skills: { piercingShot: 100 },
    };
    const wall: GuildFighter = {
      identity: "wall", name: "Wall",
      fighter: { maxHp: 2000, damage: 5, armor: 500, regen: 0, attackRate: 1.5 },
      formation: "vanguard", doctrine: "hold", weaponItem: "wooden_sword", range: 75, moveSpeed: 150,
    };
    const squishy: GuildFighter = {
      identity: "back", name: "Backliner",
      fighter: { maxHp: 120, damage: 5, armor: 500, regen: 0, attackRate: 1.5 },
      formation: "backline", doctrine: "hold", weaponItem: "starter_bow", range: 200, moveSpeed: 150,
    };
    const frames: GuildCombatFrame[] = [];
    const { ledger } = simulateGuildBattleWithLedger({ attackers: [diver], defenders: [wall, squishy], version: 5 }, { onFrame: f => frames.push(f) });
    const firstAim = frames.find(f => f.actors[0].target >= 0)?.actors[0].target;
    expect(firstAim).toBe(2); // Backliner (index 2), not Vanguard Wall (index 1)
    expect(ledger.entries[0].knockouts).toBeGreaterThanOrEqual(1);
    // Piercing Shot bypassed 500 armor to knock out Backliner quickly.
    expect(ledger.entries[2].survived).toBe(false);
  });
});
