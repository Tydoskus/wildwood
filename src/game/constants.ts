import { DEFAULT_ATTACK_RANGE, PLAYER_PROJECTILE_SPEED, WORLD_HEIGHT, WORLD_WIDTH } from "../../shared/rules";

export const TAU = Math.PI * 2;
/** The current map's edges: only the Town's world reaches left of, or above, 0. */
export const WORLD = { left: 0, top: 0, w: WORLD_WIDTH, h: WORLD_HEIGHT };
export const BOSS_AGGRO_RANGE = 575;
export const SPIDER_AGGRO_RANGE = 575;
export const BOSS_CONE_RANGE = 760;
export const BOSS_CONE_HALF_ANGLE = 0.42;
export const DRAGON_CONE_WINDUP = .75;
export const BOSS_RAIN_RANGE = 135;
export const FROSTCLAW_AGGRO_RANGE = 625;
export const FROSTCLAW_ROAR_RANGE = 820;
export const FROSTCLAW_RIFT_RANGE = 920;
export const FROSTCLAW_RIFT_HALF_ANGLE = .075;
export const FROSTCLAW_SPRITE_Y_OFFSET = -12;
export const FROSTCLAW_SPRITE_GROUND_OFFSET = 190;
export const MAGMALISK_AGGRO_RANGE = 650;
export const MAGMALISK_BITE_RANGE = 760;
export const MAGMALISK_BITE_HALF_ANGLE = .42;
export const MAGMALISK_SPRITE_Y_OFFSET = -8;
export const MAGMALISK_SPRITE_GROUND_OFFSET = 138;
export const GLOOMROOT_AGGRO_RANGE = 675;
export const GLOOMROOT_SWEEP_RANGE = 820;
export const GLOOMROOT_SWEEP_HALF_ANGLE = .5;
export const GLOOMROOT_SPRITE_Y_OFFSET = -18;
export const GLOOMROOT_SPRITE_GROUND_OFFSET = 162;
export const TIDEWYRM_AGGRO_RANGE = 700;
export const TIDEWYRM_SURGE_RANGE = 880;
export const TIDEWYRM_SURGE_HALF_ANGLE = .56;
export const TIDEWYRM_SPRITE_Y_OFFSET = -28;
export const TIDEWYRM_SPRITE_GROUND_OFFSET = 90;
export const KOI_SHOGUN_AGGRO_RANGE = 725;
export const KOI_SHOGUN_SLASH_RANGE = 900;
export const KOI_SHOGUN_SLASH_HALF_ANGLE = .54;
export const KOI_SHOGUN_SPRITE_Y_OFFSET = -30;
export const KOI_SHOGUN_SPRITE_GROUND_OFFSET = 90;
export const TEMPEST_KIRIN_AGGRO_RANGE = 750;
export const TEMPEST_KIRIN_CHARGE_RANGE = 940;
export const TEMPEST_KIRIN_CHARGE_HALF_ANGLE = .42;
export const TEMPEST_KIRIN_SPRITE_Y_OFFSET = -42;
export const TEMPEST_KIRIN_SPRITE_GROUND_OFFSET = 198;
export const MIREMAW_AGGRO_RANGE = 775;
export const PRISMSHELL_AGGRO_RANGE = 775;
export const IRONHORN_AGGRO_RANGE = 775;
export const DREADREAPER_AGGRO_RANGE = 775;
export const VOLTWARDEN_AGGRO_RANGE = 775;
export const GRAVEBLOOM_AGGRO_RANGE = 775;
export const AEGIS_PRIME_AGGRO_RANGE = 775;
export const CINDERJAW_AGGRO_RANGE = 775;
export const BLOODTHORN_AGGRO_RANGE = 775;
export const ABYSSAL_MAW_AGGRO_RANGE = 775;
export const TEMPEST_REX_AGGRO_RANGE = 775;
export const ASTRAL_CROWN_AGGRO_RANGE = 775;
export const SUNSCARAB_AGGRO_RANGE = 775;
export const PLAGUEWING_AGGRO_RANGE = 775;
export const BONEKING_AGGRO_RANGE = 775;
export const JADEFANG_AGGRO_RANGE = 775;
export const VOIDWEAVER_AGGRO_RANGE = 775;
export const MIREMAW_TONGUE_RANGE = 980;
export const PRISMSHELL_SHATTER_RANGE = 820;
export const IRONHORN_SHATTER_RANGE = 1100;
export const DREADREAPER_SHATTER_RANGE = 650;
export const MIREMAW_TONGUE_HALF_ANGLE = .2;
export const PRISMSHELL_SHATTER_HALF_ANGLE = .38;
export const IRONHORN_SHATTER_HALF_ANGLE = .24;
export const DREADREAPER_SHATTER_HALF_ANGLE = 1.15;
export const MIREMAW_SPRITE_Y_OFFSET = -45;
export const PRISMSHELL_SPRITE_Y_OFFSET = 0;
export const IRONHORN_SPRITE_Y_OFFSET = 0;
export const DREADREAPER_SPRITE_Y_OFFSET = 0;
export const VOLTWARDEN_SPRITE_Y_OFFSET = 0;
export const GRAVEBLOOM_SPRITE_Y_OFFSET = 0;
export const AEGIS_PRIME_SPRITE_Y_OFFSET = 0;
export const CINDERJAW_SPRITE_Y_OFFSET = 0;
export const BLOODTHORN_SPRITE_Y_OFFSET = 0;
export const ABYSSAL_MAW_SPRITE_Y_OFFSET = 0;
export const TEMPEST_REX_SPRITE_Y_OFFSET = 0;
export const ASTRAL_CROWN_SPRITE_Y_OFFSET = 0;
export const SUNSCARAB_SPRITE_Y_OFFSET = 0;
export const PLAGUEWING_SPRITE_Y_OFFSET = 0;
export const BONEKING_SPRITE_Y_OFFSET = 0;
export const JADEFANG_SPRITE_Y_OFFSET = 0;
export const VOIDWEAVER_SPRITE_Y_OFFSET = 0;
export const MIREMAW_SPRITE_GROUND_OFFSET = 187;
/**
 * Where the creature's own pixels start inside its cell, measured from the
 * sprite's centre. The status bar hangs off this rather than the cell's top
 * edge: a squat boss leaves most of its cell transparent, which had its name
 * and reward lines floating a long way above its head.
 *
 * Measured by `node scripts/check-boss-hitboxes.mjs`.
 */
export const MIREMAW_ART_TOP = -45;
export const KOI_SHOGUN_ART_TOP = -150;
export const BASE_PROJECTILE_SPEED = PLAYER_PROJECTILE_SPEED;
export const MAX_PROJECTILE_SPEED = BASE_PROJECTILE_SPEED * 7;
export const PLAYER_KNOCKBACK_FORCE = 90;
export const BASE_ATTACK_RANGE = DEFAULT_ATTACK_RANGE;
export const ATTACK_RANGE_ZOOM_REFERENCE = 155;
export const MIN_CAMERA_ZOOM = 0.5;
export const REGULAR_ENEMY_AGGRO_PADDING = 15;
export const ENEMY_HIT_MIN_MOVE_SPEED = 1;
/** Seconds a hit enemy takes to climb back to full chase speed. */
export const ENEMY_HIT_SPEED_RECOVERY_SECONDS = 1.5;
export const RANGED_PROJECTILE_SPEED = 165 * 3;

/** Where Spider's pixels start, which the status bar hangs from. */
export const SPIDER_ART_TOP = -310;

export const SPIDER_SPRITE_GROUND_OFFSET = 3;

/** Where Frostclaw's pixels start, which the status bar hangs from. */
export const FROSTCLAW_ART_TOP = -182;

/** Where Magmalisk's pixels start, which the status bar hangs from. */
export const MAGMALISK_ART_TOP = -150;

/** Where Gloomroot's pixels start, which the status bar hangs from. */
export const GLOOMROOT_ART_TOP = -187;

/** Where Tidewyrm's pixels start, which the status bar hangs from. */
export const TIDEWYRM_ART_TOP = -148;

/** Where Tempest Kirin's pixels start, which the status bar hangs from. */
export const TEMPEST_KIRIN_ART_TOP = -73;

/**
 * Where a boss sorts against the player, measured from its anchor.
 * Separate from the shadow's offset, so nudging a shadow never changes the draw order.
 */
export const DRAGON_DEPTH_OFFSET = 93;
export const SPIDER_DEPTH_OFFSET = -3;
/**
 * Where the scorpion's feet stand. Its artwork is placed from its feet rather
 * than from a centre, so this is its sprite position.
 */
export const SPIDER_STAND_OFFSET = 55;
export const FROSTCLAW_DEPTH_OFFSET = 178;
export const MAGMALISK_DEPTH_OFFSET = 142;
export const GLOOMROOT_DEPTH_OFFSET = 160;
export const TIDEWYRM_DEPTH_OFFSET = 79;
export const KOI_SHOGUN_DEPTH_OFFSET = 90;
export const TEMPEST_KIRIN_DEPTH_OFFSET = 171;
export const MIREMAW_DEPTH_OFFSET = 142;
export const PRISMSHELL_DEPTH_OFFSET = 170;
export const IRONHORN_DEPTH_OFFSET = 170;
export const DREADREAPER_DEPTH_OFFSET = 170;
export const VOLTWARDEN_DEPTH_OFFSET = 170;
export const GRAVEBLOOM_DEPTH_OFFSET = 170;
export const AEGIS_PRIME_DEPTH_OFFSET = 170;
export const CINDERJAW_DEPTH_OFFSET = 170;
export const BLOODTHORN_DEPTH_OFFSET = 170;
export const ABYSSAL_MAW_DEPTH_OFFSET = 170;
export const TEMPEST_REX_DEPTH_OFFSET = 170;
export const ASTRAL_CROWN_DEPTH_OFFSET = 170;
export const SUNSCARAB_DEPTH_OFFSET = 170;
export const PLAGUEWING_DEPTH_OFFSET = 170;
export const BONEKING_DEPTH_OFFSET = 170;
export const JADEFANG_DEPTH_OFFSET = 170;
export const VOIDWEAVER_DEPTH_OFFSET = 170;
/** How long the lost chunk of an enemy's health bar stays lit after the last hit. */
export const ENEMY_HP_LOSS_FLASH_SECONDS = .35;

// Presentation anchors shared with the boss tuner.
export const DRAGON_SPRITE_Y_OFFSET = 0;
export const DRAGON_ART_TOP = -158;
export const DRAGON_SPRITE_GROUND_OFFSET = 93;
export const PRISMSHELL_ART_TOP = -170;
export const IRONHORN_ART_TOP = -170;
export const DREADREAPER_ART_TOP = -170;
export const VOLTWARDEN_ART_TOP = -200;
export const GRAVEBLOOM_ART_TOP = -240;
export const AEGIS_PRIME_ART_TOP = -240;
export const CINDERJAW_ART_TOP = -240;
export const BLOODTHORN_ART_TOP = -240;
export const ABYSSAL_MAW_ART_TOP = -240;
export const TEMPEST_REX_ART_TOP = -240;
export const ASTRAL_CROWN_ART_TOP = -245;
export const SUNSCARAB_ART_TOP = -240;
export const PLAGUEWING_ART_TOP = -240;
export const BONEKING_ART_TOP = -240;
export const JADEFANG_ART_TOP = -240;
export const VOIDWEAVER_ART_TOP = -240;
export const PRISMSHELL_SPRITE_GROUND_OFFSET = 125;
export const IRONHORN_SPRITE_GROUND_OFFSET = 0;
export const DREADREAPER_SPRITE_GROUND_OFFSET = 0;
export const VOLTWARDEN_SPRITE_GROUND_OFFSET = 143;
export const GRAVEBLOOM_SPRITE_GROUND_OFFSET = 115;
export const AEGIS_PRIME_SPRITE_GROUND_OFFSET = 140;
export const CINDERJAW_SPRITE_GROUND_OFFSET = 140;
export const BLOODTHORN_SPRITE_GROUND_OFFSET = 140;
export const ABYSSAL_MAW_SPRITE_GROUND_OFFSET = 140;
export const TEMPEST_REX_SPRITE_GROUND_OFFSET = 140;
export const ASTRAL_CROWN_SPRITE_GROUND_OFFSET = 144;
export const SUNSCARAB_SPRITE_GROUND_OFFSET = 166;
export const PLAGUEWING_SPRITE_GROUND_OFFSET = 178;
export const BONEKING_SPRITE_GROUND_OFFSET = 166;
export const JADEFANG_SPRITE_GROUND_OFFSET = 170;
export const VOIDWEAVER_SPRITE_GROUND_OFFSET = 170;

export const TIDEWYRM_SURGE_WINDUP = .82;
