import { tables, type DbConnection, type SubscriptionHandle } from "../../module_bindings";
import type { DungeonRepeats } from "../../../shared/dungeon-depth";
import { onTableChange, subscribeTables, watchTables, type TableRow } from "./table-watch";

export type DungeonFoeRow = TableRow<"dungeonFoe">;
export type DungeonView = {
  /** In spawn order, the boss last; empty until the cave's rows have come. */
  foes: readonly DungeonFoeRow[];
  cleared: boolean;
  /** What the boss gave this player, once it has. */
  loot: TableRow<"dungeonLoot"> | null;
  /** When the server last stepped the cave (its own clock, in microseconds). */
  steppedAt: bigint;
  /** The King's rank in it. */
  rank: number;
};

/** The highest King's rank this player has beaten, and the repeats paid on their last day. */
export type KingRecord = { rank: number } & DungeonRepeats;
export const NO_KING: KingRecord = Object.freeze({ rank: 0, repeatDay: 0, repeats: 0 });
/** The relic the cave's first version gave. */
export type DungeonRelic = { level: number };
const NO_RELIC: DungeonRelic = Object.freeze({ level: 0 });

const EMPTY: DungeonView = { foes: [], cleared: false, loot: null, steppedAt: 0n, rank: 0 };

/** The cave the player is in: its rows are followed only while they are inside. */
export function createDungeonRows(connection: () => DbConnection | null, notify: () => void) {
  let relic = NO_RELIC, king = NO_KING;
  let mapId: string | null = null, view = EMPTY;
  let subscription: SubscriptionHandle | null = null, followed: DbConnection | null = null;

  function read(current: DbConnection) {
    if (!mapId) return;
    const run = current.db.dungeonRun.mapId.find(mapId), mine = current.identity?.toHexString();
    view = {
      foes: [...current.db.dungeonFoe.iter()].filter(foe => foe.mapId === mapId).sort((a, b) => a.index - b.index),
      cleared: Boolean(run && run.clearedAt > 0n), steppedAt: run?.steppedAt ?? 0n, rank: run?.depth ?? 0,
      loot: [...current.db.dungeonLoot.iter()].find(row => row.mapId === mapId && row.identity.toHexString() === mine) ?? null,
    };
  }

  function follow(next: string | null) {
    const current = connection();
    if (next === mapId && (!next || followed === current)) return;
    if (subscription?.isActive()) subscription.unsubscribe();
    subscription = null; followed = null; mapId = next; view = EMPTY;
    if (!next || !current?.isActive) return;
    followed = current;
    subscription = subscribeTables(current, "dungeon", () => followed === current && mapId === next, [
      tables.dungeonRun.where(row => row.mapId.eq(next)),
      tables.dungeonFoe.where(row => row.mapId.eq(next)),
      tables.dungeonLoot.where(row => row.mapId.eq(next)),
    ], () => read(current));
  }

  return {
    watch(current: DbConnection, isCurrent: () => boolean) {
      onTableChange([current.db.dungeonRun, current.db.dungeonFoe, current.db.dungeonLoot], () => isCurrent() && followed === current, () => read(current));
      relic = NO_RELIC; king = NO_KING;
      const me = current.identity!;
      watchTables(current, {
        what: "dungeon relic", isCurrent, listen: [current.db.playerDungeonRelic], queries: [tables.playerDungeonRelic.where(row => row.identity.eq(me))],
        read: () => {
          const { level } = current.db.playerDungeonRelic.identity.find(me) ?? NO_RELIC;
          if (level === relic.level) return;
          relic = { level };
          notify();
        },
      });
      watchTables(current, {
        what: "King's rank", isCurrent, listen: [current.db.playerKingRank], queries: [tables.playerKingRank.where(row => row.identity.eq(me))],
        read: () => {
          const { rank, repeatDay, repeats } = current.db.playerKingRank.identity.find(me) ?? NO_KING;
          if (rank === king.rank && repeatDay === king.repeatDay && repeats === king.repeats) return;
          king = { rank, repeatDay, repeats };
          notify();
        },
      });
    },
    api: {
      /** The cave with this map id, followed from now on; null stops following. */
      dungeon(next: string | null): DungeonView {
        follow(next);
        return view;
      },
      dungeonRelic: () => relic,
      kingRecord: () => king,
      /** Which of the King's ranks to meet next, before walking in. */
      async pickKingRank(rank: number) {
        const current = connection();
        if (!current?.isActive) return false;
        await current.reducers.pickDungeonDepth({ depth: rank });
        return true;
      },
      /** Damage dealt to the cave's foes since the last report. */
      async hitDungeonFoes(hits: { index: number; damage: number }[]) {
        const current = connection();
        if (!current?.isActive) return false;
        await current.reducers.hitDungeonFoes({ hits });
        return true;
      },
      /** Wakes the cave's clock again for a player who reconnected inside it. */
      async resumeDungeon() {
        const current = connection();
        if (!current?.isActive) return false;
        await current.reducers.resumeDungeon({});
        return true;
      },
    },
  };
}
