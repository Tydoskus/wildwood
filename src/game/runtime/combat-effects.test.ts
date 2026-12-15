import { describe, expect, it } from "vitest";
import { DAMAGE_NUMBER_ACCENT_DURATION, MAX_DAMAGE_NUMBERS, MAX_PARTICLES, createCombatEffects } from "./combat-effects";

// How hits, numbers and skill effects look is checked by the combat-hits scene (tools/visual-check).
describe("combat effects pool", () => {
  it("caps and recycles transient effects", () => {
    const effects = createCombatEffects();
    for (let index = 0; index < MAX_PARTICLES + 50; index += 1) effects.spawnParticle(0, 0, 0, 0, 1, 1, 1, "#fff");
    for (let index = 0; index < MAX_DAMAGE_NUMBERS + 20; index += 1) effects.spawnDamageNumber(0, 0, 1);
    expect(effects.particles).toHaveLength(MAX_PARTICLES);
    expect(effects.damageNumbers).toHaveLength(MAX_DAMAGE_NUMBERS);
    effects.update(2);
    expect(effects.particles).toHaveLength(0);
    expect(effects.damageNumbers).toHaveLength(0);
  });

  it("clears actor anchors before reusing a sword effect", () => {
    const effects = createCombatEffects(), player = { x: 10, y: 20 };
    effects.spawnSwordSpin(10, 20, 110, .6, player);
    expect(effects.skillEffects[0].anchor).toBe(player);
    effects.update(1);
    effects.spawnSwordWave(0, 0, 260, 0, 20, .5);
    expect(effects.skillEffects[0].anchor).toBeUndefined();
  });

  it("accumulates repeated hits per actor and flashes live crit, reflect, and red player cues", () => {
    const effects = createCombatEffects();
    const firstEnemy = { id: 1 }, secondEnemy = { id: 2 }, player = { id: "player" };
    effects.spawnDamageNumber(100, 200, 40, false, false, false, firstEnemy);
    effects.spawnDamageNumber(240, 200, 15, false, false, true, secondEnemy);
    expect(effects.damageNumbers).toHaveLength(2);
    expect(effects.skillEffects.some((fx) => fx.kind === "ring" && fx.color === "#6fc8ff")).toBe(true);

    // A crit on the first enemy flashes gold and spawns a gold crit glint without snapping or jittering position.
    effects.update(.25);
    const yBeforeCrit = effects.damageNumbers[0].y;
    effects.spawnDamageNumber(112, 200, 60, true, false, false, firstEnemy);
    expect(effects.damageNumbers).toHaveLength(2);
    expect(effects.damageNumbers[0]).toMatchObject({
      x: 100,
      targetX: 112,
      amount: 100,
      text: "-100",
      critical: true,
      reflected: false,
      opacity: 1,
      target: firstEnemy,
    });
    expect(effects.damageNumbers[0].y).toBeCloseTo(yBeforeCrit);
    expect(effects.skillEffects.some((fx) => fx.kind === "crit" && fx.color === "#ffe36b")).toBe(true);

    // Smooth tracking glides toward the updated enemy x on subsequent frames instead of jumping on impact.
    effects.update(.2);
    expect(effects.damageNumbers[0].x).toBeGreaterThan(100);
    expect(effects.damageNumbers[0].x).toBeLessThan(112);

    // A reflect hit immediately overrides the flash to blue so reflects stay visible even after a crit.
    effects.spawnDamageNumber(112, 200, 25, false, false, true, firstEnemy);
    expect(effects.damageNumbers[0]).toMatchObject({
      amount: 125,
      text: "-125",
      critical: false,
      reflected: true,
    });

    // After the accent window expires, a plain hit returns the total to crisp white.
    effects.update(DAMAGE_NUMBER_ACCENT_DURATION + .05);
    effects.spawnDamageNumber(112, 200, 10, false, false, false, firstEnemy);
    expect(effects.damageNumbers[0]).toMatchObject({
      amount: 135,
      text: "-135",
      critical: false,
      reflected: false,
    });

    // Incoming red damage to the player also merges into one growing red number.
    effects.spawnDamageNumber(50, 50, 30, false, true, false, player);
    effects.spawnDamageNumber(54, 50, 45, false, true, false, player);
    const playerNumbers = effects.damageNumbers.filter((entry) => entry.damageTaken);
    expect(playerNumbers).toHaveLength(1);
    expect(playerNumbers[0]).toMatchObject({ x: 50, targetX: 54, amount: 75, text: "-75", damageTaken: true });

    // Once faded out, the next hit on an enemy starts a fresh total.
    effects.update(2);
    expect(effects.damageNumbers).toHaveLength(0);
    effects.spawnDamageNumber(112, 200, 25, false, false, false, firstEnemy);
    expect(effects.damageNumbers).toHaveLength(1);
    expect(effects.damageNumbers[0].text).toBe("-25");
  });
});
