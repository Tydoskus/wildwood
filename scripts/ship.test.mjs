import { describe, expect, it } from "vitest";
import { balanceVerdict, cutsOffClients, planShip } from "./ship.mjs";

describe("npm run ship order", () => {
  it("ships a client-only release by pushing and waiting for the deploy", () => {
    expect(planShip({ clientAhead: true, server: "none" }).steps).toEqual(["push", "wait-for-deploy", "announce"]);
  });
  it("publishes a compatible server first: a new client may need it, old clients work on it", () => {
    expect(planShip({ clientAhead: true, server: "compatible" }).steps).toEqual(["publish", "push", "wait-for-deploy", "announce"]);
    expect(planShip({ clientAhead: false, server: "compatible" }).steps).toEqual(["publish"]);
  });
  it("publishes a client-breaking server last, once the new client is live", () => {
    expect(planShip({ clientAhead: true, server: "breaking", allowClientBreak: true }).steps).toEqual(["push", "wait-for-deploy", "publish-breaking", "announce"]);
    // Pushed already (the post-commit hook): it still waits until the sites serve it.
    expect(planShip({ clientAhead: false, server: "breaking", allowClientBreak: true }).steps).toEqual(["wait-for-deploy", "publish-breaking"]);
  });
  it("counts a server that refuses the live client's protocol as breaking", () => {
    const rules = (version, compatible) => `export const PROTOCOL_VERSION = ${version};\nexport const COMPATIBLE_PROTOCOL_VERSIONS: readonly number[] = [${compatible}];`;
    expect(cutsOffClients(rules(7, "PROTOCOL_VERSION"), rules(8, "PROTOCOL_VERSION"))).toBe(true);
    expect(cutsOffClients(rules(7, "PROTOCOL_VERSION"), rules(8, "PROTOCOL_VERSION, 7"))).toBe(false);
    expect(cutsOffClients(rules(7, "PROTOCOL_VERSION"), rules(7, "PROTOCOL_VERSION"))).toBe(false);
    expect(() => cutsOffClients("", rules(8, "PROTOCOL_VERSION"))).toThrow();
  });
  it("tells open tabs about a new client unless asked not to", () => {
    expect(planShip({ clientAhead: true, server: "none", announce: false }).steps).toEqual(["push", "wait-for-deploy"]);
    expect(planShip({ clientAhead: false, server: "compatible" }).steps).toEqual(["publish"]);
  });
  it("refuses a client-breaking server without the flag, and refuses when nothing is new", () => {
    expect(planShip({ clientAhead: true, server: "breaking" }).refuse).toMatch(/--allow-client-break/);
    expect(planShip({ clientAhead: false, server: "none" }).refuse).toMatch(/Nothing to ship/);
  });
});

describe("balanceVerdict", () => {
  it("ships while the live balance is the repo's, or is from before the curve and this ship publishes its migration", () => {
    expect(balanceVerdict({ revision: 80, onCurve: true, matches: true }, "none").ok).toMatch(/is the repo's/);
    expect(balanceVerdict({ revision: 79, onCurve: false, matches: false, differences: ["curve old → 2"] }, "compatible").ok).toMatch(/replaced/);
  });
  it("refuses a live balance changed in the Balance Lab, and says how to adopt it", () => {
    const tweaked = { revision: 81, onCurve: true, matches: false, differences: ["cloudspire.enemyHealth 1 → 1.2"] };
    expect(balanceVerdict(tweaked, "none").refuse).toMatch(/cloudspire\.enemyHealth 1 → 1\.2.*npm run balance:adopt/);
    expect(balanceVerdict(tweaked, "compatible").refuse).toBeDefined();
    expect(balanceVerdict({ revision: 79, onCurve: false, matches: false, differences: [] }, "none").refuse).toBeDefined();
  });
});
