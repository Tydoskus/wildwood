/** Everyone asking within this long gets the same list, so many viewers cost one scan. */
export const ONLINE_PLAYERS_REFRESH_MICROS = 5n * 1_000_000n;

type Ctx = { db: any; timestamp: { microsSinceUnixEpoch: bigint } };

// One module instance serves one database, so the built list is shared by every caller.
let cached: { builtAt: bigint; json: string } | null = null;

/** Who is online and where, as JSON (shared/online-players.ts reads it), the strongest first. */
export function onlinePlayersJson(ctx: Ctx, isHidden: (ctx: Ctx, identity: any) => boolean) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  if (cached && now >= cached.builtAt && now - cached.builtAt < ONLINE_PLAYERS_REFRESH_MICROS) return cached.json;
  const rows: [string, string, number, string, number][] = [];
  for (const player of ctx.db.player.iter() as Iterable<any>) {
    if (isHidden(ctx, player.identity)) continue;
    const profile = ctx.db.playerProfile.identity.find(player.identity);
    if (profile?.displayName) rows.push([player.identity.toHexString(), profile.displayName, profile.profileIcon, player.mapId, player.powerLevel]);
  }
  rows.sort((a, b) => b[4] - a[4] || a[1].localeCompare(b[1]));
  const json = JSON.stringify(rows);
  cached = { builtAt: now, json };
  return json;
}
