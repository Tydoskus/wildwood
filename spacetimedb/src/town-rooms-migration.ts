import { TOWN_INTERIORS, TOWN_MAP_ID, townInteriorArea } from "../../shared/town";
import { playerZone } from "./presence-runtime";
import { updateSnapshotRow } from "./snapshot-row-writes";

/** Where the Town's row of rooms stood before the forest was laid round it. */
const OLD_ROOMS_Y = 12_500;

/** A Town position in one of the rooms as they stood before, in the same room now; null anywhere else. */
export function movedRoomPosition(x: number, y: number) {
  const moved = TOWN_INTERIORS.y - OLD_ROOMS_Y, rooms = townInteriorArea();
  return x > rooms.left && x < rooms.right && y > rooms.top - moved && y < rooms.bottom - moved ? { x, y: y + moved } : null;
}

/** Whoever is in one of the Town's rooms, or was when they left, stays in it. */
export function moveTownRooms(ctx: any) {
  for (const saved of [...ctx.db.playerLastLocation.iter()] as any[]) {
    const at = saved.mapId === TOWN_MAP_ID && movedRoomPosition(saved.x, saved.y);
    if (at) ctx.db.playerLastLocation.identity.update({ ...saved, ...at });
  }
  for (const row of [...ctx.db.player.iter()] as any[]) {
    const at = row.mapId === TOWN_MAP_ID && movedRoomPosition(row.x, row.y);
    if (at) updateSnapshotRow(ctx, "player", { ...row, ...at, ...playerZone(at.x, at.y) });
  }
  for (const row of [...ctx.db.playerMotion.iter()] as any[]) {
    const at = row.mapId === TOWN_MAP_ID && movedRoomPosition(row.x, row.y);
    if (at) ctx.db.playerMotion.networkId.update({ ...row, ...at, ...playerZone(at.x, at.y) });
  }
}
