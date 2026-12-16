import { describe, expect, it } from "vitest";
import { checkClient } from "./check-client.mjs";

describe("client release checks", () => {
  it.each([{}, { server: true }, { server: true, quick: true }])("keeps build and OTA coverage for %j", async options => {
    const calls = [];
    await checkClient(options, async tasks => calls.push(...tasks.map(([, cmd, args]) => [cmd, ...args].join(" "))));
    expect(calls).toContain("node mobile/scripts/ota/watch.mjs --preflight");
    for (const script of ["check:release", "typecheck:coop", "typecheck:balance", "test:balance", "build:client"]) {
      expect(calls.filter(call => call.endsWith(" " + script))).toHaveLength(1);
    }
    expect(calls.some(call => call.endsWith(" typecheck:server"))).toBe(Boolean(options.server));
    expect(calls.some(call => call.endsWith(" test:unit"))).toBe(!options.quick);
  });

  it("stops before building when a required check fails", async () => {
    const stages = [];
    await expect(checkClient({}, async tasks => {
      stages.push(tasks);
      throw new Error("OTA coverage failed");
    })).rejects.toThrow("OTA coverage failed");
    expect(stages).toHaveLength(1);
  });
});
