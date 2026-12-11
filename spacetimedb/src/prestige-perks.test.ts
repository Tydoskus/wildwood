import { expect, it } from "vitest";
import {
  PRESTIGE_PERK_IDS, PRESTIGE_PERK_MAX_RANK, PRESTIGE_PERKS, isPrestigePerkId,
  prestigeFortuneGatherBonus, prestigeFortuneGoldBonus, prestigePerkEffectLabel, prestigePerkMaxRank, prestigePerkRank, prestigePerkValue,
  prestigeReachMultiplier, prestigeScholarSpeedBonus, prestigeSwingMultiplier, prestigeTirelessGatherSpeed, prestigeTirelessWindowSeconds,
} from "../../shared/prestige-perks";

it("names all seventeen perks and rejects anything else", () => {
  expect(PRESTIGE_PERK_IDS).toEqual(["keenEdge", "doubleStrike", "splitShot", "riposte", "bossSlayer", "secondWind", "longShot", "fleetFoot", "quickDraw",
    "weaponCards", "helmetCards", "armorCards", "keepProgress", "questReduction", "fortune", "tireless", "scholar"]);
  expect(isPrestigePerkId("keenEdge")).toBe(true);
  expect(isPrestigePerkId("questReduction")).toBe(true);
  expect(isPrestigePerkId("fortune")).toBe(true);
  expect(isPrestigePerkId("tireless")).toBe(true);
  expect(isPrestigePerkId("scholar")).toBe(true);
  expect(isPrestigePerkId("constructor")).toBe(false);
  expect(isPrestigePerkId("nope")).toBe(false);
});

it("clamps ranks to the band and ignores nonsense", () => {
  expect(prestigePerkRank({ keenEdge: 9 }, "keenEdge")).toBe(PRESTIGE_PERK_MAX_RANK);
  expect(prestigePerkRank({ keenEdge: -4 }, "keenEdge")).toBe(0);
  expect(prestigePerkRank({ keenEdge: NaN }, "keenEdge")).toBe(0);
  expect(prestigePerkRank(null, "riposte")).toBe(0);
});

it("scales each perk by its own rate", () => {
  for (const id of PRESTIGE_PERK_IDS) {
    expect(prestigePerkValue({ [id]: 5 }, id)).toBeCloseTo(PRESTIGE_PERKS[id].perRank * Math.min(5, prestigePerkMaxRank(id)));
    expect(prestigePerkValue({}, id)).toBe(0);
  }
});

it("separates extra damage on a swing from extra enemies reached", () => {
  expect(prestigeSwingMultiplier({ doubleStrike: 5 })).toBeCloseTo(1.2);
  expect(prestigeSwingMultiplier({ splitShot: 5, riposte: 5 })).toBe(1);
  // Riposte reflects a hit (at most the player's own damage) only sometimes,
  // so it widens the claim bound by its average worth rather than its full chance.
  expect(prestigeReachMultiplier({ splitShot: 5, riposte: 5 })).toBeCloseTo(1.4 + .3);
  expect(prestigeReachMultiplier({ doubleStrike: 5 })).toBe(1);
  expect(prestigeReachMultiplier(null)).toBe(1);
  // Reflect returns the hit before armor: at half reduction, twice what got through.
  expect(prestigeReachMultiplier({ riposte: 5 }, .5)).toBeCloseTo(1 + .3 * 2);
  expect(prestigeReachMultiplier({ splitShot: 5 }, .5)).toBeCloseTo(1.4);
});

it("computes Fortune, Tireless, and Scholar bonuses and labels accurately", () => {
  expect(prestigeFortuneGoldBonus({ fortune: 5 })).toBeCloseTo(.60);
  expect(prestigeFortuneGatherBonus({ fortune: 5 })).toBeCloseTo(.25);
  expect(prestigeTirelessGatherSpeed({ tireless: 5 })).toBeCloseTo(.50);
  expect(prestigeTirelessWindowSeconds({ tireless: 5 })).toBe(5 * 3_600);
  expect(prestigeScholarSpeedBonus({ scholar: 5 })).toBeCloseTo(.30);
  expect(prestigePerkEffectLabel("fortune", 5)).toBe("+60% gold chance, +25% gather yield");
  expect(prestigePerkEffectLabel("tireless", 5)).toBe("+50% offline gather speed, +5h offline window");
  expect(prestigePerkEffectLabel("scholar", 5)).toBe("+30% research & slot upgrade speed");
});
