import { describe, expect, it } from "vitest";
import { MAX_DAMAGE_NUMBERS, MAX_PARTICLES, createCombatEffects } from "./combat-effects";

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

  it("accumulates repeated hits on the same enemy into one floating number that grows per hit", () => {
    const effects = createCombatEffects();
    const firstEnemy = { id: 1 }, secondEnemy = { id: 2 };
    effects.spawnDamageNumber(100, 200, 40, false, false, false, firstEnemy);
    effects.spawnDamageNumber(240, 200, 15, false, false, true, secondEnemy);
    expect(effects.damageNumbers).toHaveLength(2);

    effects.update(.25);
    const yAfterRise = effects.damageNumbers[0].y;
    effects.spawnDamageNumber(112, 200, 60, true, false, false, firstEnemy);

    expect(effects.damageNumbers).toHaveLength(2);
    expect(effects.damageNumbers[0]).toMatchObject({
      x: 112,
      amount: 100,
      text: "-100",
      critical: true,
      opacity: 1,
      target: firstEnemy,
    });
    // Subsequent hits keep the risen height instead of snapping back down.
    expect(effects.damageNumbers[0].y).toBeCloseTo(yAfterRise);
    // Once faded out, the next hit on that enemy starts a fresh total.
    effects.update(2);
    expect(effects.damageNumbers).toHaveLength(0);
    effects.spawnDamageNumber(112, 200, 25, false, false, false, firstEnemy);
    expect(effects.damageNumbers).toHaveLength(1);
    expect(effects.damageNumbers[0].text).toBe("-25");
  });
});
