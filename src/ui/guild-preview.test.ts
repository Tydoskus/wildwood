import { parseHTML } from "linkedom";
import { describe, expect, it, vi } from "vitest";
import type { GuildPreview } from "../../shared/guilds";
import { createGuildPreview } from "./guild-preview";

const sampleGuild: GuildPreview = {
  id: "42",
  name: "FIRE",
  emblem: 3,
  leader: "0x01",
  vicePresident: null,
  captain: null,
  steward: null,
  score: 12,
  members: [
    { identity: "0x01", name: "Blaze", power: 5000, eligibleAt: "0", online: true },
  ],
};

describe("createGuildPreview", () => {
  it("renders a Visit Hall button that closes the preview and teleports to that guild's hall", async () => {
    const { document } = parseHTML("<!doctype html><html><body></body></html>");
    const visitHall = vi.fn();
    const preview = createGuildPreview({
      document: document as unknown as Document,
      load: async () => sampleGuild,
      openPlayer: vi.fn(),
      visitHall,
    });

    await preview.open("42");

    const visitBtn = [...document.querySelectorAll("button")].find(btn => btn.textContent === "Visit Hall");
    expect(visitBtn).toBeTruthy();
    visitBtn!.click();

    expect(visitHall).toHaveBeenCalledWith("42");
    expect(document.querySelector<HTMLElement>(".guild-overlay--overview")?.hidden).toBe(true);
    preview.dispose();
  });
});
