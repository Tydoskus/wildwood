import { itemDefinition } from "./items";

/**
 * PvP Weapon Triangle (Duels & Guild Battles):
 *   Bows > Staffs > Swords > Bows (±15% damage dealt)
 *   Daggers and unarmed/starter stones are neutral.
 */
export type WeaponTriangleClass = "bow" | "staff" | "sword" | "dagger";

export const WEAPON_TRIANGLE_ADVANTAGE = 1.15;
export const WEAPON_TRIANGLE_DISADVANTAGE = 0.85;

export function weaponTriangleClass(itemId: unknown): WeaponTriangleClass | null {
  const weapon = itemDefinition(itemId)?.weapon;
  if (!weapon) return null;
  if (weapon.projectile === "ARROW") return "bow";
  if (weapon.projectile === "BOLT") return "staff";
  if (weapon.dagger) return "dagger";
  if (weapon.mode === "MELEE") return "sword";
  return null;
}

/**
 * Returns +1 when attacker has triangle advantage, -1 when disadvantaged, or 0 when neutral.
 * Bows > Staffs > Swords > Bows; Daggers and unarmed are neutral.
 */
export function weaponTriangleRelation(attackerItem: unknown, defenderItem: unknown): -1 | 0 | 1 {
  const atk = weaponTriangleClass(attackerItem);
  const def = weaponTriangleClass(defenderItem);
  if (!atk || !def || atk === def || atk === "dagger" || def === "dagger") return 0;
  if (
    (atk === "bow" && def === "staff")
    || (atk === "staff" && def === "sword")
    || (atk === "sword" && def === "bow")
  ) return 1;
  return -1;
}

export function weaponTriangleMultiplier(attackerItem: unknown, defenderItem: unknown): number {
  const rel = weaponTriangleRelation(attackerItem, defenderItem);
  if (rel > 0) return WEAPON_TRIANGLE_ADVANTAGE;
  if (rel < 0) return WEAPON_TRIANGLE_DISADVANTAGE;
  return 1;
}
