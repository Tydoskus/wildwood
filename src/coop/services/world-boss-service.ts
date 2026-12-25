import { tables, type DbConnection, type SubscriptionHandle } from "../../module_bindings";
import { subscribeTables, type TableRow } from "./table-watch";

export type WorldBossView = TableRow<"myWorldBoss">;

/** Scope the per-second feed to the fight window. A reconnect gets a fresh view. */
export function createWorldBossService(connection: () => DbConnection | null) {
  let followed: DbConnection | null = null;
  let subscription: SubscriptionHandle | undefined;
  let loaded = false;
  function worldBoss(open: boolean): WorldBossView | null | undefined {
    const current = open ? connection() : null;
    if (followed !== current) {
      if (subscription && followed?.isActive && !subscription.isEnded()) subscription.unsubscribe();
      followed = current;
      subscription = undefined;
      loaded = false;
    }
    if (!current?.isActive) return undefined;
    subscription ??= subscribeTables(
      current,
      "world boss",
      () => current === followed,
      [tables.myWorldBoss],
      () => {
        loaded = true;
      },
    );
    if (!loaded) return undefined;
    for (const row of current.db.myWorldBoss.iter()) return row;
    return null;
  }
  async function playWorldBoss(round: number, lane: number) {
    const current = connection();
    if (!current?.isActive) throw new Error("Reconnect to join the fight.");
    await current.reducers.playWorldBoss({ round, lane });
  }
  return { worldBoss, playWorldBoss };
}
