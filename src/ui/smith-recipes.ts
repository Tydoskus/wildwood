import { CRAFT_LEVEL, CRAFT_SKILL_NAMES } from "../../shared/crafting";
import { ARMOR_CLASS_NAMES, BOOT_STYLE_NAMES, GEAR_GRADES, GEAR_GRADE_NAMES, type GearGrade } from "../../shared/gear-grades";
import { GRADE_SHOP_LINES, gradeShopLineKey, gradeShopItemId, type GradeShopLine } from "../../shared/grade-shop";
import { lineCraftSkill } from "../../shared/grade-craft";
import { itemArtMarkup } from "../game/item-presentation";

const groups = ["Weapon", "Helmet", "Armor", "Boots", "Arrows"] as const;
const groupOf = (line: GradeShopLine) => "bootStyle" in line ? "Boots" : "armorClass" in line
  ? line.kind === "helmet" ? "Helmet" : "Armor" : "Weapon";
const labelOf = (line: GradeShopLine) => "armorClass" in line ? ARMOR_CLASS_NAMES[line.armorClass]
  : "bootStyle" in line ? BOOT_STYLE_NAMES[line.bootStyle] : line.kind[0].toUpperCase() + line.kind.slice(1);

function option(text: string, active: boolean, choose: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.setAttribute("aria-pressed", String(active));
  button.addEventListener("click", choose);
  return button;
}

/** A remembered pick identifies a recipe, never permission to craft it. Locked recipes stay inspectable. */
export function createSmithRecipes(identity: () => string, change: () => void) {
  let line = GRADE_SHOP_LINES[0];
  let arrow = "";
  const grades = new Map<string, GearGrade>();
  const storageKey = () => "wildstat.smith.recipes." + identity();
  function save() {
    try {
      if (identity()) localStorage.setItem(storageKey(), JSON.stringify({ line: gradeShopLineKey(line), grades: Object.fromEntries(grades) }));
    } catch { /* Device storage may be unavailable. */ }
    change();
  }
  function reset() {
    arrow = "";
    grades.clear();
    line = GRADE_SHOP_LINES[0];
    try {
      if (!identity()) return;
      const stored = JSON.parse(localStorage.getItem(storageKey()) ?? "{}");
      for (const candidate of GRADE_SHOP_LINES) {
        const key = gradeShopLineKey(candidate);
        if (stored?.line === key) line = candidate;
        const grade = stored?.grades?.[key];
        if (GEAR_GRADES.includes(grade)) grades.set(key, grade);
      }
    } catch { /* Start on weapons. */ }
  }
  const key = () => arrow || gradeShopLineKey(line);
  const gradeFor = (recipe: GradeShopLine) => grades.get(gradeShopLineKey(recipe));
  function retain(grade: GearGrade) {
    const current = gradeShopLineKey(line);
    if (grades.get(current) === grade) return;
    grades.set(current, grade);
    save();
  }
  function render(host: HTMLElement, firstArrow: string | undefined, defaultGrade: GearGrade, level: number, busy: boolean) {
    const group = arrow ? "Arrows" : groupOf(line);
    const tabs = document.createElement("div");
    tabs.className = "smith-categories";
    for (const name of groups) {
      if (name === "Arrows" && !firstArrow) continue;
      tabs.append(option(name, group === name, () => {
        if (group === name) return;
        arrow = name === "Arrows" ? firstArrow! : "";
        line = GRADE_SHOP_LINES.find(row => groupOf(row) === name) ?? line;
        save();
      }));
    }
    host.replaceChildren(tabs);
    if (!arrow) {
      const types = document.createElement("div");
      types.className = "smith-types";
      for (const other of GRADE_SHOP_LINES.filter(row => groupOf(row) === group)) {
        const button = option(labelOf(other), line === other, () => { line = other; save(); });
        button.dataset.kind = other.kind;
        const art = document.createElement("span");
        art.setAttribute("aria-hidden", "true");
        art.innerHTML = itemArtMarkup(gradeShopItemId(other, gradeFor(other) ?? defaultGrade));
        button.prepend(art);
        types.append(button);
      }
      const heading = document.createElement("div");
      heading.className = "smith-tier-title";
      const skill = CRAFT_SKILL_NAMES[lineCraftSkill(line)];
      heading.textContent = `Tier · ${skill} Lv ${level}`;
      const tiers = document.createElement("div");
      tiers.className = "smith-tiers";
      GEAR_GRADES.forEach((grade, i) => {
        const need = CRAFT_LEVEL[grade];
        const button = option(GEAR_GRADE_NAMES[grade], grade === (gradeFor(line) ?? defaultGrade), () => retain(grade));
        button.dataset.grade = grade;
        const number = document.createElement("small");
        number.textContent = String(i + 1);
        button.prepend(number);
        if (level < need) {
          button.classList.add("is-locked");
          button.setAttribute("aria-label", `${GEAR_GRADE_NAMES[grade]}, requires ${skill} Lv ${need}`);
          const lock = document.createElement("small");
          lock.textContent = `Lv ${need}`;
          button.append(lock);
        }
        tiers.append(button);
      });
      host.append(types, heading, tiers);
    }
    for (const button of host.querySelectorAll("button")) button.disabled = busy;
  }
  return { reset, key, gradeFor, retain, render, current: () => line, arrows: () => Boolean(arrow),
    pickArrow(id: string) { arrow = id; change(); },
    state: () => [key(), [...grades]] };
}
