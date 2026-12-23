/** One player who is on now: who, where, and their power. */
export type OnlinePlayer = { identity: string; name: string; profileIcon: number; mapId: string; power: number };

/** Reads the server's `[identityHex, displayName, profileIcon, mapId, power][]`, dropping anything malformed. */
export function parseOnlinePlayers(json: string): OnlinePlayer[] {
  const rows: unknown = JSON.parse(json);
  if (!Array.isArray(rows)) return [];
  return rows.filter(row => Array.isArray(row) && typeof row[0] === "string" && typeof row[1] === "string" && row[1].trim())
    .map(([identity, name, icon, mapId, power]) => ({
      identity, name, profileIcon: Number(icon) || 0, mapId: typeof mapId === "string" ? mapId : "", power: Number(power) || 0,
    }));
}
