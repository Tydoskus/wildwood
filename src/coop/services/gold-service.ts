import { tables, type DbConnection, type EventContext } from "../../module_bindings";
import { watchTables } from "./table-watch";

/** This account's gold (player_gold, its own row); no row means none. */
export function createGoldRows(notify: () => void) {
  let gold = 0n;
  let onGain: ((amount: bigint) => void) | null = null;

  function watch(connection: DbConnection, isCurrent: () => boolean) {
    gold = 0n;
    let loaded = false;
    const read = (event?: EventContext) => {
      let next = 0n;
      for (const row of connection.db.playerGold.iter()) if (row.identity.isEqual(me)) next = row.gold;
      // watchTables calls read without an event once the initial balance has settled.
      // A fresh connection must never present the entire wallet as new loot.
      if (!event) loaded = true;
      if (next === gold) return;
      const amount = next - gold;
      gold = next;
      if (loaded && event && amount > 0n) onGain?.(amount);
      notify();
    };
    const me = connection.identity!;
    watchTables(connection, { what: "gold", isCurrent, listen: [connection.db.playerGold], queries: [tables.playerGold.where(row => row.identity.eq(me))], read });
  }

  return {
    watch,
    api: {
      gold: (): bigint => gold,
      setOnGoldGain(callback: typeof onGain) { onGain = callback; },
    },
  };
}
