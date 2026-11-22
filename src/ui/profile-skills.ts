import type { PlayerProfileData } from "../wildstat-coop";
import { MASTERY_MAX_LEVEL, WEAPON_SCHOOLS, WEAPON_SCHOOL_NAMES, masteryPointsForLevel, masteryProgress, type WeaponSchool } from "../../shared/weapon-mastery";
import { GEAR_GRADES, GEAR_GRADE_NAMES, GRADE_MASTERY_LEVEL, type GearGrade } from "../../shared/gear-grades";
import { CRAFT_LEVEL, CRAFT_MAX_LEVEL, ALL_CRAFT_SKILLS, CRAFT_SKILL_NAMES, MATERIAL_NAMES, craftExperienceForLevel, craftLevel, type PlayerCraftSkill } from "../../shared/crafting";
import { MINING_VEINS } from "../../shared/mining";
import { WOOD_STANDS } from "../../shared/woodcutting";
import { FISH, FISHING_MAX_LEVEL, fishingExperienceForLevel, fishingLevel } from "../../shared/fishing";
import { SOUL_STAT_DETAILS, SOUL_STAT_ORDER, SOUL_TIER_COUNT, SOUL_TIER_KILL_TYPES, soulTier, soulTierKillsNeeded, type RewardKillCounts } from "../../shared/soul-dimension";
import { nextCookingUnlock } from "../../shared/cooking";
import { formatCompactNumber } from "../../shared/compact-number";
import { skillVisual } from "./profile-skill-icons";
import { openProfileSkillGuide, syncProfileSkillGuide } from "./profile-skill-guide";

export type ProfileSkillGroup = "Weapon Mastery" | "Gathering" | "Crafting";
export type ProfileSkillRow = {
  kind: string; group: ProfileSkillGroup; name: string; level: string;
  numericLevel: number;
  maxLevel?: number;
  started: boolean;
  own: boolean;
  /** Your own profile only: total XP (or mastery points) accumulated in this skill. */
  totalXp?: number;
  /** Your own profile only: total XP required to reach the next level. */
  nextLevelXp?: number;
  /** Your own profile only: the way to the next level, or the next rocks or trees. */
  progress?: { into: number; needed: number };
  /** Your own profile only: what the skill opens next. */
  next?: string;
};
/** Your own points, which only your profile has: Mastery points, craft and Fishing experience. */
export type OwnSkillPoints = {
  mastery?: Readonly<Partial<Record<WeaponSchool, bigint | number>>>;
  crafts?: Readonly<Partial<Record<PlayerCraftSkill, bigint | number>>>;
  fishing?: number;
};

const KILL_LABELS: Readonly<Record<(typeof SOUL_TIER_KILL_TYPES)[number], string>> = {
  damage: "Damage Enemies", health: "Health Enemies", armor: "Armor Enemies", regen: "Regen Enemies",
};
const whole = (value: number) => Math.floor(value).toLocaleString("en-US");
const nextGrade = (levels: Readonly<Record<GearGrade, number>>, level: number) => {
  const grade = GEAR_GRADES.find(grade => levels[grade] > level);
  return grade ? `Next: ${GEAR_GRADE_NAMES[grade]} at Lv ${levels[grade]}` : undefined;
};

/** Mining and Woodcutting are stats, not levels: the next vein or stand they open is the goal. */
function gatheringRow(kind: string, name: string, value: number | null | undefined, gates: readonly { at: number; name: string }[], own: boolean): ProfileSkillRow {
  const started = value != null;
  const numericLevel = Math.max(0, value ?? 0);
  const level = !started ? "Not Started" : whole(numericLevel);
  if (!own) return { kind, group: "Gathering", name, level, numericLevel, started, own };
  const gate = gates.find(gate => gate.at > numericLevel);
  // Nothing to count before the first rock or tree: the goal alone says it.
  return gate
    ? {
        kind, group: "Gathering", name, level, numericLevel, started, own,
        progress: started ? { into: numericLevel, needed: gate.at } : undefined,
        next: `Next: ${gate.name} at ${whole(gate.at)}`,
      }
    : { kind, group: "Gathering", name, level, numericLevel, started, own, next: "Everything Open" };
}

/** Fishing is a level from 1 to 99: the next fish it opens is the goal. */
function fishingRow(level: number | null | undefined, experience: number | undefined, own: boolean): ProfileSkillRow {
  const base = { kind: "fishing", group: "Gathering" as const, name: "Fishing", maxLevel: FISHING_MAX_LEVEL, own };
  if (!own) {
    const started = level != null;
    return { ...base, level: !started ? "Not Started" : `Lv ${level}`, numericLevel: level ?? 0, started };
  }
  // Before the live experience arrives, the level the profile already has stands in.
  const points = Math.max(0, experience ?? (level ? fishingExperienceForLevel(level) : 0)), reached = fishingLevel(points);
  const started = points > 0 || level != null;
  if (!started) {
    return {
      ...base, level: "Not Started", numericLevel: 0, started: false,
      totalXp: 0, nextLevelXp: fishingExperienceForLevel(2),
      next: `Next: ${FISH[1].name} at Lv ${FISH[1].level}`,
    };
  }
  if (reached >= FISHING_MAX_LEVEL) {
    return { ...base, level: `Lv ${reached} Max`, numericLevel: reached, started: true, totalXp: points };
  }
  const floor = fishingExperienceForLevel(reached), ceiling = fishingExperienceForLevel(reached + 1);
  const fish = FISH.find(each => each.level > reached);
  return {
    ...base, level: `Lv ${reached}`, numericLevel: reached, started: true,
    totalXp: points, nextLevelXp: ceiling,
    progress: { into: points - floor, needed: ceiling - floor },
    next: fish ? `Next: ${fish.name} at Lv ${fish.level}` : "Every Fish Open",
  };
}

/** Every skill on the Skills tab: levels for anyone, progress and the next unlock on your own (`own`). */
export function profileSkillRows(profile: Pick<PlayerProfileData, "mastery" | "mining" | "woodcutting" | "fishing" | "crafts">, own?: OwnSkillPoints): ProfileSkillRow[] {
  const isOwn = Boolean(own);
  const rows: ProfileSkillRow[] = [];
  for (const school of WEAPON_SCHOOLS) {
    const base = { kind: school, group: "Weapon Mastery" as const, name: WEAPON_SCHOOL_NAMES[school], maxLevel: MASTERY_MAX_LEVEL, own: isOwn };
    if (!own) {
      const lv = profile.mastery?.[school] ?? 0;
      rows.push({ ...base, level: `Lv ${lv}`, numericLevel: lv, started: true });
      continue;
    }
    // Before the live points arrive, the level the profile already has stands in.
    const totalXp = Math.max(0, Number(own.mastery?.[school] ?? masteryPointsForLevel(profile.mastery?.[school] ?? 0)) || 0);
    const progress = masteryProgress(totalXp);
    const nextLevelXp = progress.needed ? masteryPointsForLevel(progress.level + 1) : undefined;
    rows.push({
      ...base,
      level: progress.needed ? `Lv ${progress.level}` : `Lv ${progress.level} Max`,
      numericLevel: progress.level,
      started: true,
      totalXp,
      nextLevelXp,
      progress: progress.needed ? { into: progress.into, needed: progress.needed } : undefined,
      next: nextGrade(GRADE_MASTERY_LEVEL, progress.level),
    });
  }
  rows.push(gatheringRow("mining", "Mining", profile.mining, MINING_VEINS.map(vein => ({ at: vein.mining, name: MATERIAL_NAMES[vein.ore] })), isOwn));
  rows.push(gatheringRow("woodcutting", "Woodcutting", profile.woodcutting, WOOD_STANDS.map(stand => ({ at: stand.woodcutting, name: `${stand.name}s` })), isOwn));
  rows.push(fishingRow(profile.fishing, own?.fishing, isOwn));
  for (const skill of ALL_CRAFT_SKILLS) {
    const base = { kind: skill, group: "Crafting" as const, name: CRAFT_SKILL_NAMES[skill], maxLevel: CRAFT_MAX_LEVEL, own: isOwn };
    const known = profile.crafts?.[skill];
    const experience = Math.max(0, Number(own?.crafts?.[skill] ?? (known ? craftExperienceForLevel(known) : 0)) || 0);
    const started = experience > 0 || known != null, level = own ? craftLevel(experience) : known ?? 1;
    if (!own) {
      rows.push({ ...base, level: started ? `Lv ${level}` : "Not Started", numericLevel: started ? level : 0, started });
      continue;
    }
    const floor = craftExperienceForLevel(level), ceiling = craftExperienceForLevel(level + 1);
    const max = level >= CRAFT_MAX_LEVEL;
    rows.push({
      ...base,
      level: !started ? "Not Started" : max ? `Lv ${level} Max` : `Lv ${level}`,
      numericLevel: started ? level : 0,
      started,
      totalXp: experience,
      nextLevelXp: max ? undefined : ceiling,
      progress: max || !started ? undefined : { into: experience - floor, needed: ceiling - floor },
      next: skill === "cooking" ? nextCookingUnlock(started ? level : 0) : nextGrade(CRAFT_LEVEL, started ? level : 0),
    });
  }
  return rows;
}

/** The Soul Portal's tier goal for your own profile: the tier, and each kill type toward the next one. */
export function profileSoulTier(kills: Partial<RewardKillCounts>) {
  const tier = soulTier(kills);
  if (tier >= SOUL_TIER_COUNT) return { title: `Soul Tier ${tier}: Every Soul Enemy Awake`, note: "", rows: [] };
  const needed = soulTierKillsNeeded(tier + 1);
  return {
    title: `Soul Tier ${tier} of ${SOUL_TIER_COUNT}`,
    note: `Tier ${tier + 1} wakes ${SOUL_STAT_DETAILS[SOUL_STAT_ORDER[tier]].label} enemies. Kill ${formatCompactNumber(needed)} of each:`,
    rows: SOUL_TIER_KILL_TYPES.map(type => {
      const count = Math.max(0, Number(kills[type] ?? 0) || 0);
      return { label: KILL_LABELS[type], value: `${formatCompactNumber(Math.min(count, needed))} / ${formatCompactNumber(needed)}`, done: count >= needed };
    }),
  };
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function tileMeta(row: ProfileSkillRow): [string, string] {
  if (!row.own) return [row.group === "Weapon Mastery" ? "Mastery" : row.group, "Details ›"];
  if (!row.started) return ["Not started", "Guide ›"];
  if (row.progress && row.progress.needed > 0) {
    const pct = Math.min(99, Math.floor((row.progress.into / row.progress.needed) * 100));
    if (row.totalXp != null) return [`${formatCompactNumber(row.totalXp)} XP`, `${pct}%`];
    return [`${whole(row.progress.into)} / ${whole(row.progress.needed)}`, `${pct}%`];
  }
  if (row.totalXp != null) return [`${formatCompactNumber(row.totalXp)} XP`, "Max"];
  return ["All Open", "Guide ›"];
}

export function renderProfileSkills(panel: HTMLElement, rows: readonly ProfileSkillRow[], options?: { ownerName?: string }) {
  const totalLevel = rows.reduce((sum, row) => sum + (row.maxLevel != null && row.started ? row.numericLevel : 0), 0);
  const summary = element("div", "profile-skills-summary");
  summary.append(
    element("span", "profile-skills-total", `Total Level ${whole(totalLevel)}`),
    element("span", "profile-skills-hint", "Click a skill for unlocks"),
  );

  const grid = element("div", "profile-skill-grid");
  for (const row of rows) {
    const visual = skillVisual(row.kind);
    const tile = element("button", `profile-skill profile-skill-${row.kind}${row.started ? "" : " is-unstarted"}`);
    tile.type = "button";
    tile.style.setProperty("--skill-accent", visual.color);
    tile.setAttribute("aria-haspopup", "dialog");
    tile.setAttribute("aria-label", `${row.name} ${row.level} — open skill details`);
    tile.dataset.skill = row.kind;

    const icon = element("span", "profile-skill-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = visual.svg;

    const body = element("span", "profile-skill-body");
    const head = element("span", "profile-skill-head");
    head.append(element("span", "profile-skill-name", row.name), element("strong", "profile-skill-level", row.level));
    body.append(head);

    const [leftMeta, rightMeta] = tileMeta(row);
    const meta = element("span", "profile-skill-meta");
    meta.append(element("span", "", leftMeta), element("span", "", rightMeta));
    body.append(meta);

    if (row.progress) {
      const fill = row.progress.needed > 0 ? Math.max(0, Math.min(1, row.progress.into / row.progress.needed)) : 0;
      const bar = element("span", "profile-skill-bar");
      bar.setAttribute("aria-hidden", "true");
      const inner = element("span", "");
      inner.style.width = `${Math.round(fill * 1000) / 10}%`;
      bar.append(inner);
      body.append(bar);
    }

    tile.append(icon, body);
    tile.addEventListener("click", () => openProfileSkillGuide(row, options?.ownerName));
    grid.append(tile);
  }

  panel.replaceChildren(summary, grid);
  syncProfileSkillGuide(rows, options?.ownerName);
}

/** The soul tier block under Info, on your own profile; hidden on anyone else's (`kills` undefined). */
export function renderProfileSoulTier(container: HTMLElement, kills: Partial<RewardKillCounts> | undefined) {
  container.hidden = !kills;
  if (!kills) { container.replaceChildren(); return; }
  const goal = profileSoulTier(kills);
  const list = element("dl", "profile-grid profile-soul-tier-kills");
  for (const row of goal.rows) {
    const cell = element("div", row.done ? "is-done" : "");
    cell.append(element("dt", "", row.label), element("dd", "", row.value));
    list.append(cell);
  }
  container.replaceChildren(element("h3", "profile-skill-heading", goal.title), ...(goal.note ? [element("p", "profile-soul-tier-note", goal.note), list] : []));
}
