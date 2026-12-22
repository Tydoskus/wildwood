import { DUNGEON_ARRIVAL, dungeonMapIdFor, keepInCave } from "../../shared/dungeon";
import { dungeonGateOpen } from "../../shared/dungeon-simulation";
import { PLAYER_RADIUS } from "../../shared/rules";

type Ctx = any;
export const dungeonFoeRows = (ctx: Ctx, mapId: string): any[] => [...ctx.db.dungeonFoe.mapId.filter(mapId)].sort((a, b) => a.index - b.index);

/** Whether this player may be on this cave's map: their own, with a run in it. */
export const dungeonOpenFor = (ctx: Ctx, identity: any, mapId: string) =>
  mapId === dungeonMapIdFor(identity.toHexString()) && Boolean(ctx.db.dungeonRun.mapId.find(mapId));

/** Where a saved place in a cave puts its player back: on its floor. */
export function dungeonReturnPoint(ctx: Ctx, mapId: string, x: number, y: number) {
  return Number.isFinite(x) && Number.isFinite(y) ? keepInCave(x, y, PLAYER_RADIUS, dungeonGateOpen(dungeonFoeRows(ctx, mapId) as any)) : { ...DUNGEON_ARRIVAL };
}
