import {
  COOKING_RECIPES, cookedFishSellPrice, cookedPortionsFor, cookingStopBurnLevel,
  fishCookingLevel, formatFoodBuffSummary,
} from "../../shared/cooking";
import { CRAFT_LEVEL, CRAFTED_REFINE, CRAFT_MAX_LEVEL, MATERIAL_NAMES, type CraftSkill } from "../../shared/crafting";
import { FISH, FISHING_MAX_LEVEL, fishingCatchSeconds, fishingExperienceForLevel } from "../../shared/fishing";
import { FISHING_TREASURES } from "../../shared/fishing-treasures";
import { GEAR_GRADES, GEAR_GRADE_NAMES, GRADE_MASTERY_LEVEL, type GearGrade } from "../../shared/gear-grades";
import { MINING_VEINS } from "../../shared/mining";
import { CRAFT_TOOL, TOOL_MAX_LEVEL, toolEffectText, toolLevelNeed, toolName, type ToolId } from "../../shared/tools";
import {
  MASTERY_MAX_LEVEL, SCHOOL_DETAILS, schoolPassiveValue, skillProficiency, type WeaponSchool,
} from "../../shared/weapon-mastery";
import { WOOD_STANDS } from "../../shared/woodcutting";
import type { ProfileSkillGroup, ProfileSkillRow } from "./profile-skills";
import type { ProfileSkillKind } from "./profile-skill-icons";

export type SkillUnlockCategory = { id: string; label: string };

export type SkillUnlockEntry = {
  level: number;
  levelLabel: string;
  category: string;
  categoryLabel: string;
  name: string;
  detail: string;
  unlocked: boolean;
  next?: boolean;
  iconUrl?: string;
  rarityColor?: string;
};

export type ProfileSkillGuideData = {
  kind: ProfileSkillKind;
  group: ProfileSkillGroup;
  name: string;
  levelText: string;
  numericLevel: number;
  maxLevel?: number;
  started: boolean;
  own: boolean;
  isStatSkill: boolean;
  currentXp?: number;
  nextLevelXp?: number;
  xpInto?: number;
  xpNeeded?: number;
  xpRemaining?: number;
  progressFraction?: number;
  nextGoal?: string;
  summary: string;
  bonuses: string[];
  categories: SkillUnlockCategory[];
  unlocks: SkillUnlockEntry[];
  unlockedCount: number;
};

const whole = (value: number) => Math.floor(value).toLocaleString("en-US");
const trimFixed = (value: number, digits = 1) => Number(value.toFixed(digits)).toString();

const SCHOOL_GEAR_LABELS: Readonly<Record<WeaponSchool, string>> = {
  archery: "Bows & Light Armor",
  swordplay: "Swords, Daggers, Medium & Heavy Armor",
  sorcery: "Staffs & Magic Armor",
};

const SCHOOL_TRAIN_LABELS: Readonly<Record<WeaponSchool, string>> = {
  archery: "Fight with bows · Archery Range",
  swordplay: "Fight with swords · Sword Hall",
  sorcery: "Fight with staffs · Mage Tower",
};

const CRAFT_GEAR_LABELS: Readonly<Record<CraftSkill, string>> = {
  smithing: "Swords, Daggers, Medium & Heavy Armor",
  fletching: "Bows & Light Armor",
  enchanting: "Staffs & Magic Armor",
};

const GRADE_BAND_LABEL = (grade: GearGrade) => {
  const tier = GEAR_GRADES.indexOf(grade) + 1;
  return `Tier ${tier}`;
};

function toolUnlocks(tool: ToolId, current: number, statBased: boolean, extraDetail?: (lv: number) => string): SkillUnlockEntry[] {
  const entries: SkillUnlockEntry[] = [];
  for (let lv = 1; lv <= TOOL_MAX_LEVEL; lv++) {
    const need = toolLevelNeed(tool, lv);
    const effect = toolEffectText(tool, lv);
    const tail = extraDetail ? extraDetail(lv) : "";
    entries.push({
      level: need,
      levelLabel: statBased ? whole(need) : `Lv ${need}`,
      category: "tools",
      categoryLabel: "Tool",
      name: toolName(tool, lv),
      detail: tail ? `${effect} · ${tail}` : effect,
      unlocked: current >= need,
    });
  }
  return entries;
}

function finalizeUnlocks(entries: SkillUnlockEntry[]) {
  entries.sort((a, b) => a.level - b.level || a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const firstLocked = entries.find(entry => !entry.unlocked);
  if (firstLocked) firstLocked.next = true;
  return entries;
}

function buildMasteryGuide(school: WeaponSchool, level: number) {
  const info = SCHOOL_DETAILS[school];
  const passiveVal = schoolPassiveValue(school, level);
  const passiveText = school === "archery"
    ? `${info.passive}: +${trimFixed(passiveVal)} attack range`
    : school === "swordplay"
      ? `${info.passive}: -${trimFixed(passiveVal * 100)}% damage taken`
      : `${info.passive}: +${trimFixed(passiveVal * 100)}% bolt blast size`;
  const profText = `Skill Proficiency: +${Math.round(skillProficiency(level) * 100)}% weapon skill chance`;

  const unlocks: SkillUnlockEntry[] = [
    ...info.techniques.map(tech => ({
      level: tech.level,
      levelLabel: `Lv ${tech.level}`,
      category: "techniques",
      categoryLabel: "Technique",
      name: tech.name,
      detail: tech.text,
      unlocked: level >= tech.level,
    })),
    ...GEAR_GRADES.map(grade => ({
      level: GRADE_MASTERY_LEVEL[grade],
      levelLabel: `Lv ${GRADE_MASTERY_LEVEL[grade]}`,
      category: "grades",
      categoryLabel: "Gear Grade",
      name: `${GEAR_GRADE_NAMES[grade]} Gear`,
      detail: `${GRADE_BAND_LABEL(grade)} · Unlocks ${SCHOOL_GEAR_LABELS[school]}`,
      unlocked: level >= GRADE_MASTERY_LEVEL[grade],
    })),
  ];

  return {
    summary: `${SCHOOL_TRAIN_LABELS[school]}. ${info.passivePerLevel}.`,
    bonuses: [passiveText, profText, `Building: ${info.building}`],
    categories: [
      { id: "all", label: "All" },
      { id: "techniques", label: "Techniques" },
      { id: "grades", label: "Gear Grades" },
    ],
    unlocks: finalizeUnlocks(unlocks),
  };
}

function buildMiningGuide(current: number) {
  const veinEntries: SkillUnlockEntry[] = [];
  for (const vein of MINING_VEINS) {
    const oreName = MATERIAL_NAMES[vein.ore] ?? vein.ore;
    const lastTier = Math.min(15, vein.firstTier + 3);
    veinEntries.push({
      level: vein.mining,
      levelLabel: whole(vein.mining),
      category: "veins",
      categoryLabel: "Ore Vein",
      name: oreName,
      detail: `Refines Tier ${vein.firstTier}–${lastTier} gear · ${vein.hardness}x rock hardness`,
      unlocked: current >= vein.mining,
    });
    veinEntries.push({
      level: vein.crystalMining,
      levelLabel: whole(vein.crystalMining),
      category: "veins",
      categoryLabel: "Crystal",
      name: `${oreName.replace(" Ore", "")} Crystal Rocks`,
      detail: `Drops Arcane Crystals for Enchanting (${vein.crystals} rocks in vein)`,
      unlocked: current >= vein.crystalMining,
    });
  }
  const unlocks = finalizeUnlocks([...veinEntries, ...toolUnlocks("pickaxe", current, true)]);
  return {
    summary: "Mine ore and crystal rocks in the Copper Hills east of Town. Higher Mining breaks rocks faster and never resets on prestige.",
    bonuses: [
      `Mining Stat: ${whole(current)}`,
      "Mysterious rocks guarantee Starshards",
      "Location: Copper Hills (East of Town)",
    ],
    categories: [
      { id: "all", label: "All" },
      { id: "veins", label: "Veins & Crystals" },
      { id: "tools", label: "Pickaxes" },
    ],
    unlocks,
  };
}

function buildWoodcuttingGuide(current: number) {
  const treeEntries: SkillUnlockEntry[] = WOOD_STANDS.map(stand => {
    const lastTier = Math.min(15, stand.firstTier + 3);
    const logName = MATERIAL_NAMES[stand.log] ?? stand.log;
    return {
      level: stand.woodcutting,
      levelLabel: whole(stand.woodcutting),
      category: "trees",
      categoryLabel: "Tree",
      name: stand.name,
      detail: `Drops ${logName}s (Tier ${stand.firstTier}–${lastTier} crafting) · ${stand.hardness}x hardness`,
      unlocked: current >= stand.woodcutting,
    };
  });
  const unlocks = finalizeUnlocks([...treeEntries, ...toolUnlocks("hatchet", current, true)]);
  return {
    summary: "Chop timber in Timberwood west of Town for Fletching and Enchanting. Higher Woodcutting fells trees faster and survives prestige.",
    bonuses: [
      `Woodcutting Stat: ${whole(current)}`,
      "2 logs base per felled tree",
      "Location: Timberwood (West of Town)",
    ],
    categories: [
      { id: "all", label: "All" },
      { id: "trees", label: "Trees" },
      { id: "tools", label: "Hatchets" },
    ],
    unlocks,
  };
}

function buildFishingGuide(level: number, started: boolean) {
  const effectiveLevel = started ? Math.max(1, level) : 0;
  const baseBite = fishingCatchSeconds(fishingExperienceForLevel(Math.max(1, level)), 0);
  const fishEntries: SkillUnlockEntry[] = FISH.map(fish => ({
    level: fish.level,
    levelLabel: `Lv ${fish.level}`,
    category: "fish",
    categoryLabel: "Fish",
    name: fish.name,
    detail: `${whole(fish.experience)} XP per catch${fish.id === "golden_koi" ? " · Rarest river catch" : fish.id === "starfish" ? " · Rare, cook it for Starshards" : ""}`,
    unlocked: effectiveLevel >= fish.level,
    iconUrl: `assets/wildstat/fish/${fish.id}.webp`,
  }));
  const treasureEntries: SkillUnlockEntry[] = FISHING_TREASURES.map(treasure => ({
    level: treasure.level,
    levelLabel: `Lv ${treasure.level}`,
    category: "treasures",
    categoryLabel: treasure.rarity,
    name: treasure.name,
    detail: `${treasure.faster}% faster bites while worn · 1 in ${whole(treasure.odds)} catches`,
    unlocked: effectiveLevel >= treasure.level,
    rarityColor: treasure.color,
  }));
  const unlocks = finalizeUnlocks([...fishEntries, ...treasureEntries, ...toolUnlocks("rod", effectiveLevel, false)]);
  return {
    summary: "Fish roaming river spots in Town or your Guild Hall Fishing Pond. Higher Fishing unlocks rarer fish and cuts bite time in half by Lv 99.",
    bonuses: [
      `Base Bite Time: ${trimFixed(baseBite)}s (4.5s at Lv ${FISHING_MAX_LEVEL})`,
      "Treasures drop from active catches",
      "Location: Town River & Guild Pond",
    ],
    categories: [
      { id: "all", label: "All" },
      { id: "fish", label: "Fish" },
      { id: "treasures", label: "Treasures" },
      { id: "tools", label: "Rods" },
    ],
    unlocks,
  };
}

function buildCraftGuide(skill: CraftSkill, level: number, started: boolean) {
  const effectiveLevel = started ? Math.max(1, level) : 0;
  const tool = CRAFT_TOOL[skill];
  const toolPlural = skill === "smithing" ? "Hammers" : skill === "fletching" ? "Knives" : "Focuses";
  const gradeEntries: SkillUnlockEntry[] = GEAR_GRADES.map(grade => ({
    level: CRAFT_LEVEL[grade],
    levelLabel: `Lv ${CRAFT_LEVEL[grade]}`,
    category: "grades",
    categoryLabel: "Gear Grade",
    name: `${GEAR_GRADE_NAMES[grade]} ${skill === "smithing" ? "Arms & Armor" : skill === "fletching" ? "Bows & Light" : "Staffs & Magic"}`,
    detail: `${GRADE_BAND_LABEL(grade)} · Starts at +${CRAFTED_REFINE} Refine with boosted skill rolls`,
    unlocked: effectiveLevel >= CRAFT_LEVEL[grade],
  }));
  const unlocks = finalizeUnlocks([...gradeEntries, ...toolUnlocks(tool, effectiveLevel, false)]);
  return {
    summary: `Craft ${CRAFT_GEAR_LABELS[skill]} at the Smith in Town. Crafted gear starts at +${CRAFTED_REFINE} Refine with double-rolled weapon skills.`,
    bonuses: [
      `Crafts: ${CRAFT_GEAR_LABELS[skill]}`,
      `Bonus: +${CRAFTED_REFINE} Refine & 2x skill roll`,
      "Location: Smith in Town",
    ],
    categories: [
      { id: "all", label: "All" },
      { id: "grades", label: "Gear Grades" },
      { id: "tools", label: toolPlural },
    ],
    unlocks,
  };
}

function buildCookingGuide(level: number, started: boolean) {
  const effectiveLevel = started ? Math.max(1, level) : 0;
  const fishEntries: SkillUnlockEntry[] = FISH.map(fish => {
    const req = fishCookingLevel(fish);
    const stopBurn = cookingStopBurnLevel(fish);
    return {
      level: req,
      levelLabel: `Lv ${req}`,
      category: "fish",
      categoryLabel: "Cooked Fish",
      name: `Cooked ${fish.name}`,
      detail: `${formatFoodBuffSummary(fish.id)} · ${cookedFishSellPrice(fish.id)}g · No burn Lv ${stopBurn}`,
      unlocked: effectiveLevel >= req,
      iconUrl: `assets/wildstat/fish/${fish.id}.webp`,
    };
  });
  const recipeEntries: SkillUnlockEntry[] = COOKING_RECIPES.map(recipe => ({
    level: recipe.level,
    levelLabel: `Lv ${recipe.level}`,
    category: "recipes",
    categoryLabel: "Recipe",
    name: recipe.name,
    detail: `${recipe.fish} raw fish → ${cookedPortionsFor(recipe)} cooked portions (${recipe.seconds}s)`,
    unlocked: effectiveLevel >= recipe.level,
  }));
  const unlocks = finalizeUnlocks([
    ...fishEntries,
    ...recipeEntries,
    ...toolUnlocks("skillet", effectiveLevel, false, lv => `+${lv * 2} Burn Lv`),
  ]);
  return {
    summary: "Cook caught fish at any Town campfire into meals you can eat for temporary combat buffs or sell for gold. Upgrading your Skillet lowers burn chance.",
    bonuses: [
      "1 active food buff at a time",
      "Skillet adds +2 effective levels per rank vs burning",
      "Location: Town Campfires",
    ],
    categories: [
      { id: "all", label: "All" },
      { id: "fish", label: "Fish & Buffs" },
      { id: "recipes", label: "Recipes" },
      { id: "tools", label: "Skillets" },
    ],
    unlocks,
  };
}

/** Builds full details & unlock guide for any skill tile in the Player Profile. */
export function buildProfileSkillGuide(row: ProfileSkillRow): ProfileSkillGuideData {
  const kind = row.kind as ProfileSkillKind;
  const isStatSkill = kind === "mining" || kind === "woodcutting";
  const details = kind === "archery" || kind === "swordplay" || kind === "sorcery"
    ? buildMasteryGuide(kind, row.numericLevel)
    : kind === "mining"
      ? buildMiningGuide(row.numericLevel)
      : kind === "woodcutting"
        ? buildWoodcuttingGuide(row.numericLevel)
        : kind === "fishing"
          ? buildFishingGuide(row.numericLevel, row.started)
          : kind === "cooking"
            ? buildCookingGuide(row.numericLevel, row.started)
            : buildCraftGuide(kind, row.numericLevel, row.started);

  const xpInto = row.progress?.into;
  const xpNeeded = row.progress?.needed;
  const progressFraction = xpInto != null && xpNeeded != null && xpNeeded > 0
    ? Math.max(0, Math.min(1, xpInto / xpNeeded))
    : undefined;
  const xpRemaining = xpInto != null && xpNeeded != null ? Math.max(0, xpNeeded - xpInto) : undefined;
  const unlockedCount = details.unlocks.filter(entry => entry.unlocked).length;

  return {
    kind,
    group: row.group,
    name: row.name,
    levelText: row.level,
    numericLevel: row.numericLevel,
    maxLevel: row.maxLevel ?? (kind === "archery" || kind === "swordplay" || kind === "sorcery" ? MASTERY_MAX_LEVEL
      : kind === "fishing" ? FISHING_MAX_LEVEL
      : isStatSkill ? undefined : CRAFT_MAX_LEVEL),
    started: row.started,
    own: row.own,
    isStatSkill,
    currentXp: row.totalXp,
    nextLevelXp: row.nextLevelXp,
    xpInto,
    xpNeeded,
    xpRemaining,
    progressFraction,
    nextGoal: row.next,
    summary: details.summary,
    bonuses: details.bonuses,
    categories: details.categories,
    unlocks: details.unlocks,
    unlockedCount,
  };
}
