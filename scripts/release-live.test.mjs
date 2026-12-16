import { describe, expect, it } from "vitest";
import {
  compareVersions,
  incrementVersion,
  insertReleaseDay,
  insertReleaseNotes,
  localReleaseDay,
} from "./release-live.mjs";

describe("live release helper", () => {
  it("continues the short 0.9xx series after a patched release", () => {
    expect(incrementVersion("0.922.29")).toBe("0.923");
    expect(incrementVersion("0.923")).toBe("0.924");
    expect(compareVersions("0.923", "0.922.29")).toBe(1);
  });

  it("increments the final numeric version segment", () => {
    expect(incrementVersion("0.456")).toBe("0.457");
    expect(incrementVersion("1.9.99")).toBe("1.9.100");
    expect(() => incrementVersion("v1.2")).toThrow("Invalid version");
    expect(compareVersions("0.457", "0.456")).toBe(1);
    expect(compareVersions("0.456.0", "0.456")).toBe(0);
    expect(compareVersions("0.455", "0.456")).toBe(-1);
  });

  it("inserts escaped release notes at the top", () => {
    const source = `export const RELEASE_NOTES: Record<string, string[]> = {\n  "0.456": [\n    "Old note.",\n  ],\n};\n`;
    const updated = insertReleaseNotes(source, "0.457", ["First note.", "Player's \"Bow\" fixed."]);
    expect(updated).toContain(`  "0.457": [\n    "First note.",\n    "Player's \\"Bow\\" fixed.",\n  ],\n`);
    expect(updated.indexOf('"0.457"')).toBeLessThan(updated.indexOf('"0.456"'));
    expect(() => insertReleaseNotes(updated, "0.457", ["Duplicate."])).toThrow("already contain");
  });

  it("records the local release day at the top", () => {
    const source = `export const RELEASE_DAYS: Record<string, string> = {\n  "0.456": "2026-08-19",\n};\n`;
    const updated = insertReleaseDay(source, "0.457", "2026-08-20");

    expect(updated).toContain(`export const RELEASE_DAYS: Record<string, string> = {\n  "0.457": "2026-08-20",\n  "0.456": "2026-08-19",`);
    expect(() => insertReleaseDay(updated, "0.457", "2026-08-20")).toThrow("already contain");
    expect(() => insertReleaseDay(source, "0.457", "AUG 20")).toThrow("Invalid release day");
    expect(localReleaseDay(new Date(2026, 7, 22, 23, 30))).toBe("2026-08-22");
  });
});
