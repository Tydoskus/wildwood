/**
 * The shape a boss is hit with.
 *
 * By default a circle of `radius` centred on its position. That holds for a
 * boss drawn about as tall as it is wide, and fails for a squat one: Miremaw
 * is a toad roughly 456 across and 342 tall, so a circle wide enough to cover
 * its flanks also reaches well above its head, and an arrow lands before it
 * touches the artwork.
 *
 * So a boss may carry a vertical radius and a vertical offset. Leaving both
 * out gives the plain circle.
 */
export type BossHitbox = {
  /** Half the body's width. */
  radius: number;
  /** Half its height; the radius when omitted, which is the circle. */
  verticalRadius?: number;
  /** Where the body's middle sits relative to the anchor, positive downward. */
  offsetY?: number;
};

/** Sheet-boss horizontal radii are shared by the tuner, client, and server. */
export const SPIDER_RADIUS = 146;
export const FROSTCLAW_RADIUS = 150;
export const MAGMALISK_RADIUS = 171;
export const GLOOMROOT_RADIUS = 137;
export const TIDEWYRM_RADIUS = 197;
export const KOI_SHOGUN_RADIUS = 103;
export const TEMPEST_KIRIN_RADIUS = 136;
export const MIREMAW_RADIUS = 119;

export function bossVerticalRadius(radius: number, verticalRadius?: number) {
  return Number.isFinite(verticalRadius) && (verticalRadius as number) > 0 ? verticalRadius as number : radius;
}

/**
 * How far a point is from the boss's surface: negative inside it, and the gap
 * to close outside it. Callers compare this with the attacker's range, exactly
 * as they compared `distance - radius` before.
 */
export function bossSurfaceDistance(
  dx: number,
  dy: number,
  radius: number,
  verticalRadius?: number,
  offsetY = 0,
) {
  const vertical = bossVerticalRadius(radius, verticalRadius);
  const fromCentre = dy - offsetY;
  if (vertical === radius) return Math.hypot(dx, fromCentre) - radius;
  // Scale the vertical axis so the ellipse becomes a circle of `radius`. This
  // is the usual approximation: exact along both axes, and slightly generous
  // on the diagonal, which is the forgiving direction for a player to be wrong.
  return Math.hypot(dx, fromCentre * radius / vertical) - radius;
}

/**
 * Miremaw is a toad: wide, low, and sitting below the point the server
 * measures from. A circle would reach well above the creature's head and
 * count an arrow as a hit while it is still in open air.
 *
 * Measured from the idle frame alone. The tongue reaches and the bog burst
 * rears the toad up out of its own body; sizing the hitbox to either hands
 * back the reach this is removing for every frame it is not doing it.
 * Measured by `node scripts/check-boss-hitboxes.mjs`.
 */
export const MIREMAW_VERTICAL_RADIUS = 95;
export const MIREMAW_HITBOX_OFFSET_Y = 63;

/**
 * The Koi Shogun's banners and the Kirin's mane both read as part of the
 * creature and neither is a body a player can aim at. Same measurement as
 * Miremaw, over the poses each one holds rather than its summoned attack.
 */
export const KOI_SHOGUN_VERTICAL_RADIUS = 116;
export const KOI_SHOGUN_HITBOX_OFFSET_Y = -13;
export const TEMPEST_KIRIN_VERTICAL_RADIUS = 139;
export const TEMPEST_KIRIN_HITBOX_OFFSET_Y = 42;

/** Spider's body height. Tuned in tools/boss-tuner. */
export const SPIDER_VERTICAL_RADIUS = 103;

/** Where Spider's body sits relative to its anchor. */
export const SPIDER_HITBOX_OFFSET_Y = -43;

/** Frostclaw's body height. Tuned in tools/boss-tuner. */
export const FROSTCLAW_VERTICAL_RADIUS = 191;

/** Where Frostclaw's body sits relative to its anchor. */
export const FROSTCLAW_HITBOX_OFFSET_Y = 24;

/** Magmalisk's body height. Tuned in tools/boss-tuner. */
export const MAGMALISK_VERTICAL_RADIUS = 126;

/** Where Magmalisk's body sits relative to its anchor. */
export const MAGMALISK_HITBOX_OFFSET_Y = 51;

/** Gloomroot's body height. Tuned in tools/boss-tuner. */
export const GLOOMROOT_VERTICAL_RADIUS = 154;

/** Where Gloomroot's body sits relative to its anchor. */
export const GLOOMROOT_HITBOX_OFFSET_Y = 29;

/** Tidewyrm's body height. Tuned in tools/boss-tuner. */
export const TIDEWYRM_VERTICAL_RADIUS = 119;

/** Where Tidewyrm's body sits relative to its anchor. */
export const TIDEWYRM_HITBOX_OFFSET_Y = 6;

// Remaining campaign bosses use the same tuner-backed hitbox fields.
export const DRAGON_RADIUS = 85;
export const DRAGON_VERTICAL_RADIUS = 115;
export const DRAGON_HITBOX_OFFSET_Y = 17;
export const PRISMSHELL_RADIUS = 147;
export const PRISMSHELL_VERTICAL_RADIUS = 144;
export const PRISMSHELL_HITBOX_OFFSET_Y = 29;
export const IRONHORN_RADIUS = 170;
export const IRONHORN_VERTICAL_RADIUS = 170;
export const IRONHORN_HITBOX_OFFSET_Y = 0;
export const DREADREAPER_RADIUS = 170;
export const DREADREAPER_VERTICAL_RADIUS = 170;
export const DREADREAPER_HITBOX_OFFSET_Y = 0;
export const VOLTWARDEN_RADIUS = 173;
export const VOLTWARDEN_VERTICAL_RADIUS = 173;
export const VOLTWARDEN_HITBOX_OFFSET_Y = 13;
export const GRAVEBLOOM_RADIUS = 170;
export const GRAVEBLOOM_VERTICAL_RADIUS = 170;
export const GRAVEBLOOM_HITBOX_OFFSET_Y = 0;
export const AEGIS_PRIME_RADIUS = 170;
export const AEGIS_PRIME_VERTICAL_RADIUS = 170;
export const AEGIS_PRIME_HITBOX_OFFSET_Y = 0;
export const CINDERJAW_RADIUS = 170;
export const CINDERJAW_VERTICAL_RADIUS = 170;
export const CINDERJAW_HITBOX_OFFSET_Y = 0;
export const BLOODTHORN_RADIUS = 170;
export const BLOODTHORN_VERTICAL_RADIUS = 170;
export const BLOODTHORN_HITBOX_OFFSET_Y = 0;
export const ABYSSAL_MAW_RADIUS = 170;
export const ABYSSAL_MAW_VERTICAL_RADIUS = 170;
export const ABYSSAL_MAW_HITBOX_OFFSET_Y = 0;
export const TEMPEST_REX_RADIUS = 170;
export const TEMPEST_REX_VERTICAL_RADIUS = 170;
export const TEMPEST_REX_HITBOX_OFFSET_Y = 0;
export const ASTRAL_CROWN_RADIUS = 170;
export const ASTRAL_CROWN_VERTICAL_RADIUS = 170;
export const ASTRAL_CROWN_HITBOX_OFFSET_Y = 0;
export const SUNSCARAB_RADIUS = 170;
export const SUNSCARAB_VERTICAL_RADIUS = 170;
export const SUNSCARAB_HITBOX_OFFSET_Y = 0;
export const PLAGUEWING_RADIUS = 170;
export const PLAGUEWING_VERTICAL_RADIUS = 170;
export const PLAGUEWING_HITBOX_OFFSET_Y = 0;
export const BONEKING_RADIUS = 170;
export const BONEKING_VERTICAL_RADIUS = 170;
export const BONEKING_HITBOX_OFFSET_Y = 0;
export const JADEFANG_RADIUS = 170;
export const JADEFANG_VERTICAL_RADIUS = 170;
export const JADEFANG_HITBOX_OFFSET_Y = 0;
export const VOIDWEAVER_RADIUS = 170;
export const VOIDWEAVER_VERTICAL_RADIUS = 170;
export const VOIDWEAVER_HITBOX_OFFSET_Y = 0;
