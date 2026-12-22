/**
 * Local testing only: autofills opponent guilds across all 6 Ranks (Iron -> Eternal),
 * adds teammates to the local test guild (900001), populates Rankings, and seeds
 * initial Guild Seals + a claimable Weekly Reward so GvG Setup, Opponents, Battles,
 * Rankings, and the Guild Shop can be tested immediately.
 *
 * Writes ONLY to the local SpacetimeDB server (http://127.0.0.1:3000), never maincloud.
 */
import { execFileSync } from "node:child_process";

const DATABASE = process.env.WILDSTAT_LOCAL_DB || "wildwood-balance-local";
const SERVER = `http://${process.env.WILDSTAT_LOCAL_SPACETIME || "127.0.0.1:3000"}`;
const GUILD_DAY_MICROS = 86_400_000_000n;
const currentWeek = () => Math.floor((Number((BigInt(Date.now()) * 1000n) / GUILD_DAY_MICROS) + 3) / 7);

function sql(query) {
  const output = execFileSync(process.env.SPACETIME_BIN || "spacetime", ["sql", "--server", SERVER, DATABASE, "--format", "json", query], { encoding: "utf8" });
  const parsed = JSON.parse(output || "[]");
  const table = parsed[0];
  if (!table?.rows) return [];
  return table.rows.map(row => Object.fromEntries(table.schema.elements.map((el, i) => [el.name?.some ?? el.name, row[i]])));
}

const botIdentity = (index) => `0x100000000000000000000000000000000000000000000000000000000000${String(index).padStart(4, "0")}`;
const esc = (value) => String(value).replace(/'/g, "''");

const FORMATIONS = ["vanguard", "flank", "midline", "backline"];
const DOCTRINES = ["hold", "focus_backline", "focus_fire", "counter_ranged"];
const WEAPONS = ["iron_sword", "crude_bow", "apprentice_staff", "crude_dagger"];
const BOT_NAMES = [
  "Alden", "Bram", "Cora", "Dax", "Elin", "Finn", "Gwen", "Hale", "Iris", "Jace",
  "Kira", "Liam", "Mina", "Nolan", "Orin", "Pia", "Quinn", "Rowan", "Sera", "Tate",
  "Uma", "Vance", "Wren", "Yara", "Zane", "Bryn", "Cade", "Dara", "Ewan", "Faye",
  "Gale", "Hope", "Ivan", "Juno", "Knox", "Lark", "Milo", "Nora", "Owen", "Rhea",
  "Sage", "Tess", "Vero", "Will", "Zara", "Ash", "Cole", "Dawn", "Ember", "Flint",
];

function ensureBotPlayer(index, scale) {
  const id = botIdentity(index);
  const name = BOT_NAMES[(index - 1) % BOT_NAMES.length];
  const icon = index % 12;
  const weapon = WEAPONS[index % WEAPONS.length];
  const formation = FORMATIONS[index % FORMATIONS.length];
  const doctrine = DOCTRINES[index % DOCTRINES.length];

  if (!sql(`SELECT identity FROM player_profile WHERE identity = ${id}`).length) {
    sql(`INSERT INTO player_profile (identity, display_name, profile_icon, player_sprite, skin_tone, gender) VALUES (${id}, '${esc(name)}', ${icon}, 0, ${index % 15}, ${index % 2})`);
  }
  if (!sql(`SELECT identity FROM player_progress WHERE identity = ${id}`).length) {
    const hp = Math.round(700_000 * scale);
    const dmg = Math.round(22_000 * scale);
    const armor = Math.round(120_000 * scale);
    const regen = Math.round(45_000 * scale);
    const rate = weapon.includes("dagger") ? 1.55 : weapon.includes("bow") ? 1.25 : 1.05;
    const range = weapon.includes("bow") ? 260 : weapon.includes("staff") ? 230 : 95;
    const speed = weapon.includes("dagger") ? 290 : 250;
    sql(`INSERT INTO player_progress (identity, max_hp, damage, attack_rate, projectile_speed, projectile_count, attack_range, armor, regen, speed, boots_collected, intro_complete, inventory_json, equipped_feet, desert_unlocked, equipped_head, equipped_chest, snowlands_unlocked, equipped_right_hand, equipped_left_hand, lava_unlocked, bow_count, wooden_armor_count, cosmetic_head, cosmetic_chest, cosmetic_feet, cosmetic_right_hand, cosmetic_left_hand, speed_override, infernal_unlocked, water_unlocked, samurai_unlocked, cloudspire_unlocked, moonfen_unlocked, crystal_hollows_unlocked, boss_reward_claims, clockwork_ruins_unlocked, duskfall_orchard_unlocked, neon_bastion_unlocked, verdant_catacombs_unlocked, ion_citadel_unlocked, cosmetic_items_json, crit_rating, max_hp_wide, damage_wide, armor_wide, regen_wide) VALUES (${id}, ${hp}, ${dmg}, ${rate}, 1000, 1, ${range}, ${armor}, ${regen}, ${speed}, true, true, '["${weapon}"]', '', false, '', '', false, '${weapon}', '', false, 0, 0, '', '', '', '', '', 0, false, false, false, false, false, false, 0, false, false, false, false, false, '', 0, 0, 0, 0, 0)`);
  }
  if (!sql(`SELECT identity FROM guild_war_setup WHERE identity = ${id}`).length) {
    sql(`INSERT INTO guild_war_setup (identity, build_slot, formation, doctrine, snapshot_week, snapshot_power, snapshot_json, snapshot_label, updated_at) VALUES (${id}, -1, '${formation}', '${doctrine}', 0, 0, '', '', 0)`);
  }
  return { id, name };
}

export function seedLocalGuilds({ quiet = false } = {}) {
  if (sql("SELECT id FROM guild WHERE id >= 900010 AND id <= 900016").length >= 7) {
    if (!quiet) console.log("Local test guilds already seeded.");
    return;
  }
  const week = currentWeek();
  let nextBot = 1;

  // 1. Seed 7 opponent guilds spanning all 6 Ranks (Iron -> Eternal) and 3 Size Groups.
  const presets = [
    { id: 900_010, name: "OAKN", emblem: 13, rating: 920, rank: "iron", sizeGroup: "small", count: 3, scale: 0.55, score: 4, wins: 1, battles: 3 },
    { id: 900_011, name: "WOLF", emblem: 0, rating: 1015, rank: "bronze", sizeGroup: "small", count: 4, scale: 0.92, score: 9, wins: 3, battles: 4 },
    { id: 900_012, name: "PINE", emblem: 2, rating: 1060, rank: "bronze", sizeGroup: "small", count: 4, scale: 1.05, score: 12, wins: 4, battles: 5 },
    { id: 900_013, name: "FIRE", emblem: 9, rating: 1260, rank: "silver", sizeGroup: "small", count: 5, scale: 1.15, score: 15, wins: 5, battles: 6 },
    { id: 900_014, name: "GOLD", emblem: 5, rating: 1510, rank: "gold", sizeGroup: "medium", count: 7, scale: 1.30, score: 18, wins: 6, battles: 7 },
    { id: 900_015, name: "STAR", emblem: 14, rating: 1780, rank: "mithril", sizeGroup: "medium", count: 8, scale: 1.50, score: 21, wins: 7, battles: 8 },
    { id: 900_016, name: "APEX", emblem: 4, rating: 2140, rank: "eternal", sizeGroup: "large", count: 14, scale: 1.75, score: 27, wins: 9, battles: 10 },
  ];

  let created = 0;
  for (const g of presets) {
    const members = [];
    for (let i = 0; i < g.count; i++) members.push(ensureBotPlayer(nextBot++, g.scale));
    if (!sql(`SELECT id FROM guild WHERE id = ${g.id}`).length) {
      sql(`INSERT INTO guild (id, directory_id, name_key, name, leader, members, champions, week, score, wins, battles, attack_day, attacks, opponents, emblem) VALUES (${g.id}, ${g.id}, '${g.name.toLowerCase()}', '${g.name}', ${members[0].id}, ${g.count}, 0, ${week}, ${g.score}, ${g.wins}, ${g.battles}, 0, 0, '[]', ${g.emblem})`);
      created++;
    }
    for (const m of members) {
      if (!sql(`SELECT identity FROM guild_member WHERE identity = ${m.id}`).length) {
        sql(`INSERT INTO guild_member (identity, guild_id, name, joined_at, eligible_at, champion, fighter, power, vice_president) VALUES (${m.id}, ${g.id}, '${esc(m.name)}', 0, 0, false, '', 0, false)`);
      }
    }
    if (!sql(`SELECT guild_id FROM guild_league WHERE guild_id = ${g.id}`).length) {
      sql(`INSERT INTO guild_league (guild_id, rating, loss_streak, active_week, active_week_battles, last_week, last_week_rank, last_week_battles) VALUES (${g.id}, ${g.rating}, 0, ${week}, ${g.battles}, ${week - 1}, '${g.rank}', ${g.battles})`);
    }
  }

  // 2. Refresh weekly Rankings cache if empty so Rankings tab shows all seeded ranks immediately.
  if (!sql(`SELECT id FROM guild_standing WHERE id = 0`).length) {
    const standings = [...presets]
      .sort((a, b) => b.score - a.score || b.wins - a.wins)
      .map(g => ({
        id: String(g.id), name: g.name, emblem: g.emblem, members: g.count,
        score: g.score, wins: g.wins, battles: g.battles,
        rating: g.rating, rank: g.rank, sizeGroup: g.sizeGroup,
      }));
    sql(`INSERT INTO guild_standing (id, week, entries) VALUES (0, ${week}, '${esc(JSON.stringify(standings))}')`);
  }

  // 3. Populate local Test Hall (900001) with 3 teammate bots + fix member count + seed Seals & Weekly Reward.
  const testGuild = sql("SELECT id, members FROM guild WHERE id = 900001")[0];
  if (testGuild) {
    const existingMembers = sql("SELECT identity FROM guild_member WHERE guild_id = 900001");
    if (existingMembers.length < 5) {
      const needed = 5 - existingMembers.length;
      for (let i = 0; i < needed; i++) {
        const bot = ensureBotPlayer(900 + i, 0.95 + i * 0.08);
        if (!sql(`SELECT identity FROM guild_member WHERE identity = ${bot.id}`).length) {
          sql(`INSERT INTO guild_member (identity, guild_id, name, joined_at, eligible_at, champion, fighter, power, vice_president) VALUES (${bot.id}, 900001, '${esc(bot.name)}', 0, 0, false, '', 0, false)`);
        }
      }
    }
    const allMembers = sql("SELECT identity, joined_at FROM guild_member WHERE guild_id = 900001");
    sql(`UPDATE guild SET members = ${allMembers.length} WHERE id = 900001`);
    if (!sql("SELECT guild_id FROM guild_league WHERE guild_id = 900001").length) {
      sql(`INSERT INTO guild_league (guild_id, rating, loss_streak, active_week, active_week_battles, last_week, last_week_rank, last_week_battles) VALUES (900001, 1020, 0, ${week}, 0, ${week - 1}, 'bronze', 3)`);
    }
    // Give non-bot members in Test Hall starter Guild Seals (if empty) + eligible join time for testing weekly claim.
    for (const row of allMembers) {
      const id = String(Array.isArray(row.identity) ? row.identity[0] : row.identity);
      if (id.startsWith("0x100000000000")) continue;
      if (Number(row.joined_at) > 0) {
        sql(`UPDATE guild_member SET joined_at = 0 WHERE identity = ${id}`);
      }
      if (!sql(`SELECT identity FROM player_guild_seals WHERE identity = ${id}`).length) {
        sql(`INSERT INTO player_guild_seals (identity, seals, claimed_week) VALUES (${id}, 150, 0)`);
      }
    }
  }

  if (!quiet) console.log(`Local guild seed ready (${created} new opponent guilds added; 7 total opponents across Iron–Eternal).`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seedLocalGuilds();
}
