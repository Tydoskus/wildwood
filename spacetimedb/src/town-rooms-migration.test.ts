import { expect, it, vi } from "vitest";
import { crystalFixture } from "../../tests/helpers/crystal-hollows-fixture";
import { TOWN_ARRIVAL, TOWN_DOORS, TOWN_INTERIORS, townRoomAt } from "../../shared/town";
import { moveTownRooms } from "./town-rooms-migration";
vi.mock("spacetimedb/server", () => import("../../tests/helpers/spacetime-module"));

it("keeps whoever was in a Town room in that same room, once, and leaves everyone else where they are", () => {
  const f = crystalFixture(), moved = TOWN_INTERIORS.y - 12_500;
  const saved = () => f.db.playerLastLocation.identity.find(f.ctx.sender);
  const put = (mapId: string, x: number, y: number) => {
    f.db.playerLastLocation.identity.delete(f.ctx.sender);
    f.db.playerLastLocation.insert({ identity: f.ctx.sender, mapId, x, y, facing: 0 });
    f.patch("player", { mapId, x, y });
  };
  for (const door of TOWN_DOORS) {
    put("town", door.inside.x, door.inside.y - moved);
    moveTownRooms(f.ctx);
    moveTownRooms(f.ctx);
    expect(townRoomAt(saved().x, saved().y)).toBe(door);
    expect(f.db.player.identity.find(f.ctx.sender)).toMatchObject(door.inside);
  }
  for (const [mapId, at] of [["town", TOWN_ARRIVAL], ["crystal_hollows", { x: 3_100, y: 4_000 }]] as const) {
    put(mapId, at.x, at.y);
    moveTownRooms(f.ctx);
    expect(saved()).toMatchObject({ mapId, x: at.x, y: at.y });
  }
});
