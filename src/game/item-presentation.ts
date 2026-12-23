import { CAMPAIGN_ITEM_PRESENTATIONS, GRADE_ITEM_PRESENTATIONS, gradeBootLegs, gradeItemSkin, staffPresentation } from "./campaign-item-presentation";
export { GRADE_SKINS, gradeItemSkin, gradeSkinForRefine, type GradeSkin } from "./campaign-item-presentation";
import { applyGalaxyArtTexture, galaxyIconOutlineVariable, skyFinishCssFallback, skyFinishCssVariable, type SkyFinish } from "./galaxy-finish";
import type { WeaponCategory } from "./equipment-alignment";
import type { LayerAdjustment } from "./player-layer-alignment";
import {
  BASIC_PAPER_HAT,
  ROOTBOUND_CROWN,
  BLACK_BOOTS,
  DARK_METAL_HELMET,
  SAMURAI_HAT,
  WATER_ARMOR,
  SKY_BOW,
  SAMURAI_BOW,
  CLOUDSPIRE_BOW,
  CLOUDSPIRE_ARMOR,
  MOONFEN_ARMOR,
  CLOUDSPIRE_HELMET,
  FIRE_METAL_BOW,
  FIRE_METAL_HELMET,
  FROST_ARMOR,
  FROST_BOW,
  DIAMOND_GALAXY_ARMOR,
  DIAMOND_GALAXY_BOOTS,
  DIAMOND_GALAXY_BOW,
  DIAMOND_GALAXY_HELMET,
  GALAXY_ARMOR,
  GALAXY_BOOTS,
  GALAXY_BOW,
  GALAXY_HELMET,
  IRON_BOW,
  LEGENDARY_WHITE_GOLD_ARMOR,
  LAVA_BOW,
  MAGMA_ARMOR,
  NIGHT_BOW,
  SNOW_BOW,
  STARTER_BOW,
  STARTER_STONE,
  STARTER_STAFF,
  SUPERIOR_GOLDEN_HELMET,
  WOOD_FULL_HELM,
  WOODEN_ARMOR,
  type ItemId,
  type ProjectileKind,
} from "../../shared/items";
import { STARTER_BOW_ASSET_SOURCE } from "./starter-bow-asset";
import { GALAXY_BOOTS_FRONT_SOURCE } from "./galaxy-boots-asset";
import { WOODEN_ARMOR_ASSET_SOURCE } from "./wooden-armor-asset";

type InventoryArt = {
  source?: string;
  equippedWidth?: number;
  equippedHeight?: number;
  fallback?: "BOOTS";
};

export type WorldSpritePresentation = {
  kind: "SPRITE";
  source: string;
  layer: "HEAD" | "CHEST" | "HAND";
  width?: number;
  height?: number;
  bottom?: number;
  top?: number;
  handAction?: "THROW" | "BOW" | "SWING" | "CAST";
  weaponCategory?: WeaponCategory;
  alignment?: LayerAdjustment;
};

export type WorldLegPresentation = {
  kind: "LEGS";
  frontSource: string;
  backSource: string;
};

export type ItemPresentation = {
  inventory: InventoryArt;
  world?: WorldSpritePresentation | WorldLegPresentation;
  projectile?: ProjectileKind;
  /** Paints the art with a live sky finish instead of drawing it as is (galaxy-finish.ts). */
  finish?: SkyFinish;
};

const PLAYER_PARTS = "assets/wildstat/player-parts";

/** The Galaxy set borrows the Ion Sovereign art, the endgame set, and the game's boot legs as its silhouettes. */
const galaxyFinish = (base: ItemPresentation, finish: SkyFinish = "GALAXY"): ItemPresentation => ({ ...base, finish });
/** The winged boot as the icon; on the character the game's own boot legs, so they sit and walk like every other pair. */
const SKY_BOOTS: ItemPresentation = {
  inventory: { source: GALAXY_BOOTS_FRONT_SOURCE, equippedWidth: 32, equippedHeight: 27 },
  world: { kind: "LEGS", frontSource: `${PLAYER_PARTS}/boots-leg-front.webp`, backSource: `${PLAYER_PARTS}/boots-leg-back.webp` },
};

/** Client-only art registry. New equipment gets one catalog entry and assets. */
export const ITEM_PRESENTATIONS: Partial<Record<ItemId, ItemPresentation>> = {
  ...CAMPAIGN_ITEM_PRESENTATIONS,
  ...GRADE_ITEM_PRESENTATIONS,
  reedward_cap: {
    inventory: { source: `${PLAYER_PARTS}/reedward-cap.webp`, equippedWidth: 30, equippedHeight: 27 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/reedward-cap.webp`, layer: "HEAD", bottom: 144 },
  },
  drowned_court_mail: {
    inventory: { source: `${PLAYER_PARTS}/drowned-court-mail.webp`, equippedWidth: 34, equippedHeight: 31 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/drowned-court-mail.webp`, layer: "CHEST", width: 76, height: 68, top: 100 },
  },
  crown_of_the_wishing_deep: {
    inventory: { source: `${PLAYER_PARTS}/wishing-deep-crown.webp`, equippedWidth: 30, equippedHeight: 27 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/wishing-deep-crown.webp`, layer: "HEAD", bottom: 144 },
  },
  [GALAXY_HELMET]: galaxyFinish(CAMPAIGN_ITEM_PRESENTATIONS.ion_helmet),
  [GALAXY_ARMOR]: galaxyFinish(CAMPAIGN_ITEM_PRESENTATIONS.ion_armor),
  [GALAXY_BOW]: galaxyFinish(CAMPAIGN_ITEM_PRESENTATIONS.ion_bow),
  [GALAXY_BOOTS]: galaxyFinish(SKY_BOOTS),
  // Diamond Galaxy: the same four silhouettes in the Patreon Diamond frame's sky.
  [DIAMOND_GALAXY_HELMET]: galaxyFinish(CAMPAIGN_ITEM_PRESENTATIONS.ion_helmet, "DIAMOND_GALAXY"),
  [DIAMOND_GALAXY_ARMOR]: galaxyFinish(CAMPAIGN_ITEM_PRESENTATIONS.ion_armor, "DIAMOND_GALAXY"),
  [DIAMOND_GALAXY_BOW]: galaxyFinish(CAMPAIGN_ITEM_PRESENTATIONS.ion_bow, "DIAMOND_GALAXY"),
  [DIAMOND_GALAXY_BOOTS]: galaxyFinish(SKY_BOOTS, "DIAMOND_GALAXY"),
  [BASIC_PAPER_HAT]: {
    inventory: { source: `${PLAYER_PARTS}/basic-paper-hat.webp`, equippedWidth: 30, equippedHeight: 27 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/basic-paper-hat.webp`, layer: "HEAD", bottom: 144 },
  },
  // Dropped by the cave's boss (scripts/art/draw-rootbound-crown.mjs); its canvas is larger, for the antlers.
  [ROOTBOUND_CROWN]: {
    inventory: { source: `${PLAYER_PARTS}/rootbound-crown.webp`, equippedWidth: 37, equippedHeight: 33 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/rootbound-crown.webp`, layer: "HEAD", bottom: 144 },
  },
  [SUPERIOR_GOLDEN_HELMET]: {
    inventory: { source: `${PLAYER_PARTS}/superior-golden-helmet.webp`, equippedWidth: 30, equippedHeight: 27 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/superior-golden-helmet.webp`, layer: "HEAD", bottom: 144 },
  },
  [WOOD_FULL_HELM]: {
    inventory: { source: `${PLAYER_PARTS}/wood-full-helm.webp`, equippedWidth: 30, equippedHeight: 27 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/wood-full-helm.webp`, layer: "HEAD", bottom: 144 },
  },
  [FIRE_METAL_HELMET]: {
    inventory: { source: `${PLAYER_PARTS}/fire-metal-helmet.webp`, equippedWidth: 30, equippedHeight: 27 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/fire-metal-helmet.webp`, layer: "HEAD", bottom: 144 },
  },
  [DARK_METAL_HELMET]: {
    inventory: { source: `${PLAYER_PARTS}/dark-metal-helmet.webp`, equippedWidth: 30, equippedHeight: 27 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/dark-metal-helmet.webp`, layer: "HEAD", bottom: 144 },
  },
  [SAMURAI_HAT]: {
    inventory: { source: `${PLAYER_PARTS}/samurai-hat.webp`, equippedWidth: 30, equippedHeight: 27 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/samurai-hat.webp`, layer: "HEAD", bottom: 144 },
  },
  [LEGENDARY_WHITE_GOLD_ARMOR]: {
    inventory: { source: `${PLAYER_PARTS}/legendary-white-gold-armor.webp`, equippedWidth: 30, equippedHeight: 27 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/legendary-white-gold-armor.webp`, layer: "CHEST", bottom: 168 },
  },
  [WOODEN_ARMOR]: {
    inventory: { source: WOODEN_ARMOR_ASSET_SOURCE, equippedWidth: 34, equippedHeight: 31 },
    world: { kind: "SPRITE", source: WOODEN_ARMOR_ASSET_SOURCE, layer: "CHEST", width: 76, height: 68, top: 100 },
  },
  [FROST_ARMOR]: {
    inventory: { source: `${PLAYER_PARTS}/frost-armor.webp`, equippedWidth: 34, equippedHeight: 31 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/frost-armor.webp`, layer: "CHEST", width: 76, height: 68, top: 100 },
  },
  [CLOUDSPIRE_ARMOR]: {
    inventory: { source: `${PLAYER_PARTS}/cloudspire-armor.webp`, equippedWidth: 34, equippedHeight: 31 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/cloudspire-armor.webp`, layer: "CHEST", width: 76, height: 68, top: 100 },
  },
  [MOONFEN_ARMOR]: {
    inventory: { source: `${PLAYER_PARTS}/moonfen-armor.webp`, equippedWidth: 34, equippedHeight: 31 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/moonfen-armor.webp`, layer: "CHEST", width: 76, height: 68, top: 100 },
  },
  [CLOUDSPIRE_HELMET]: {
    inventory: { source: `${PLAYER_PARTS}/cloudspire-helmet.webp`, equippedWidth: 30, equippedHeight: 27 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/cloudspire-helmet.webp`, layer: "HEAD", bottom: 144 },
  },
  [CLOUDSPIRE_BOW]: {
    inventory: { source: `${PLAYER_PARTS}/cloudspire-bow.webp`, equippedWidth: 44, equippedHeight: 34 },
    world: {
      kind: "SPRITE", source: `${PLAYER_PARTS}/cloudspire-bow.webp`, layer: "HAND",
      width: 115, height: 63, top: 106, handAction: "BOW",
    },
    projectile: "ARROW",
  },
  [SAMURAI_BOW]: {
    inventory: { source: `${PLAYER_PARTS}/samurai-bow.webp`, equippedWidth: 44, equippedHeight: 34 },
    world: {
      kind: "SPRITE", source: `${PLAYER_PARTS}/samurai-bow.webp`, layer: "HAND",
      width: 115, height: 63, top: 106, handAction: "BOW",
    },
    projectile: "ARROW",
  },
  [SKY_BOW]: {
    inventory: { source: `${PLAYER_PARTS}/sky-bow.webp`, equippedWidth: 44, equippedHeight: 34 },
    world: {
      kind: "SPRITE", source: `${PLAYER_PARTS}/sky-bow.webp`, layer: "HAND",
      width: 115, height: 63, top: 106, handAction: "BOW",
    },
    projectile: "ARROW",
  },
  [WATER_ARMOR]: {
    inventory: { source: `${PLAYER_PARTS}/water-armor.webp`, equippedWidth: 34, equippedHeight: 31 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/water-armor.webp`, layer: "CHEST", width: 76, height: 68, top: 100 },
  },
  [MAGMA_ARMOR]: {
    inventory: { source: `${PLAYER_PARTS}/magma-armor.webp`, equippedWidth: 34, equippedHeight: 31 },
    world: { kind: "SPRITE", source: `${PLAYER_PARTS}/magma-armor.webp`, layer: "CHEST", width: 76, height: 68, top: 100 },
  },
  [BLACK_BOOTS]: {
    inventory: { fallback: "BOOTS" },
    world: {
      kind: "LEGS",
      frontSource: `${PLAYER_PARTS}/black-boots-leg-front.svg`,
      backSource: `${PLAYER_PARTS}/black-boots-leg-back.svg`,
    },
  },
  [STARTER_STONE]: {
    inventory: { source: `${PLAYER_PARTS}/stone.webp`, equippedWidth: 26, equippedHeight: 26 },
    world: {
      kind: "SPRITE",
      source: `${PLAYER_PARTS}/stone.webp`,
      layer: "HAND",
      top: 116,
      handAction: "THROW",
    },
    projectile: "ROCK",
  },
  [STARTER_STAFF]: staffPresentation(`${PLAYER_PARTS}/starter-staff.webp`),
  [STARTER_BOW]: {
    inventory: { source: STARTER_BOW_ASSET_SOURCE, equippedWidth: 44, equippedHeight: 34 },
    world: {
      kind: "SPRITE",
      source: STARTER_BOW_ASSET_SOURCE,
      layer: "HAND",
      width: 115,
      height: 63,
      top: 106,
      handAction: "BOW",
    },
    projectile: "ARROW",
  },
  [IRON_BOW]: {
    inventory: { source: `${PLAYER_PARTS}/iron-bow.webp`, equippedWidth: 44, equippedHeight: 34 },
    world: {
      kind: "SPRITE",
      source: `${PLAYER_PARTS}/iron-bow.webp`,
      layer: "HAND",
      width: 115,
      height: 63,
      top: 106,
      handAction: "BOW",
    },
    projectile: "ARROW",
  },
  [SNOW_BOW]: {
    inventory: { source: `${PLAYER_PARTS}/snow-bow.webp`, equippedWidth: 44, equippedHeight: 34 },
    world: {
      kind: "SPRITE",
      source: `${PLAYER_PARTS}/snow-bow.webp`,
      layer: "HAND",
      width: 115,
      height: 63,
      top: 106,
      handAction: "BOW",
    },
    projectile: "ARROW",
  },
  [FROST_BOW]: {
    inventory: { source: `${PLAYER_PARTS}/frost-bow.webp`, equippedWidth: 44, equippedHeight: 34 },
    world: {
      kind: "SPRITE",
      source: `${PLAYER_PARTS}/frost-bow.webp`,
      layer: "HAND",
      width: 115,
      height: 63,
      top: 106,
      handAction: "BOW",
    },
    projectile: "ARROW",
  },
  [LAVA_BOW]: {
    inventory: { source: `${PLAYER_PARTS}/lava-bow.webp`, equippedWidth: 44, equippedHeight: 34 },
    world: {
      kind: "SPRITE",
      source: `${PLAYER_PARTS}/lava-bow.webp`,
      layer: "HAND",
      width: 115,
      height: 63,
      top: 106,
      handAction: "BOW",
    },
    projectile: "ARROW",
  },
  [NIGHT_BOW]: {
    inventory: { source: `${PLAYER_PARTS}/night-bow.webp`, equippedWidth: 44, equippedHeight: 34 },
    world: {
      kind: "SPRITE",
      source: `${PLAYER_PARTS}/night-bow.webp`,
      layer: "HAND",
      width: 115,
      height: 63,
      top: 106,
      handAction: "BOW",
    },
    projectile: "ARROW",
  },
  [FIRE_METAL_BOW]: {
    inventory: { source: `${PLAYER_PARTS}/fire-metal-bow.webp`, equippedWidth: 44, equippedHeight: 34 },
    world: {
      kind: "SPRITE",
      source: `${PLAYER_PARTS}/fire-metal-bow.webp`,
      layer: "HAND",
      width: 115,
      height: 63,
      top: 106,
      handAction: "BOW",
    },
    projectile: "ARROW",
  },
};

const skinnedPresentations = new Map<string, ItemPresentation>();

/** The item's art; a graded piece at ★10 or ★20 in that refine's look (gradeItemSkin), drawn and held the same way. */
export function itemPresentation(itemId: string | undefined, refineLevel: unknown = 0) {
  const presentation = ITEM_PRESENTATIONS[itemId as ItemId];
  const skin = presentation && gradeItemSkin(itemId, refineLevel);
  if (!presentation || !skin || skin === presentation.inventory.source) return presentation;
  let skinned = skinnedPresentations.get(skin);
  if (!skinned) {
    skinned = {
      ...presentation,
      inventory: { ...presentation.inventory, source: skin },
      world: presentation.world?.kind === "SPRITE" ? { ...presentation.world, source: skin }
        : presentation.world?.kind === "LEGS" ? gradeBootLegs(itemId!, refineLevel) : presentation.world,
    };
    skinnedPresentations.set(skin, skinned);
  }
  return skinned;
}

/** The item's sky finish, Galaxy or Diamond Galaxy, if it has one. */
export function itemFinish(itemId: string | undefined): SkyFinish | undefined {
  return itemPresentation(itemId)?.finish;
}

/** Whether the item is drawn with a moving sky finish (either palette). */
export function itemHasGalaxyFinish(itemId: string | undefined) {
  return itemFinish(itemId) !== undefined;
}

/** Whether a look wears any galaxy piece, so a picture of it has to keep moving. */
export function appearanceHasGalaxyFinish(look: { headItem?: string; chestItem?: string; feetItem?: string; rightHandItem?: string; leftHandItem?: string } | null | undefined) {
  return Boolean(look && [look.headItem, look.chestItem, look.feetItem, look.rightHandItem, look.leftHandItem].some(itemHasGalaxyFinish));
}

/** UI-only rotation shared by bag, loadout, and inspection; world grips stay unchanged. */
export function itemInventoryRotation(itemId: string) {
  const world = itemPresentation(itemId)?.world;
  // A staff lies across the slot, its head up and to the right.
  return world?.kind === "SPRITE" && world.handAction === "BOW" ? -45 : world?.kind === "SPRITE" && world.handAction === "CAST" ? 40 : 0;
}

/** The item's icon markup; `refineLevel` picks a graded piece's refine look. */
export function itemArtMarkup(itemId: string, hidden = true, refineLevel: unknown = 0) {
  const presentation = itemPresentation(itemId, refineLevel)?.inventory;
  const aria = hidden ? ' aria-hidden="true"' : "";
  if (presentation?.source && itemHasGalaxyFinish(itemId)) {
    const style = [
      galaxyArtStyle(presentation.source, itemFinish(itemId)),
      `--item-art-rotation: ${itemInventoryRotation(itemId)}deg`,
      presentation.equippedWidth ? `--equipped-art-width: ${presentation.equippedWidth}px` : "",
      presentation.equippedHeight ? `--equipped-art-height: ${presentation.equippedHeight}px` : "",
    ].filter(Boolean).join("; ");
    return `<span class="inventory-item-art has-galaxy-finish" style="${style}"${aria}>${GALAXY_SKY_MARKUP}</span>`;
  }
  if (presentation?.source) {
    const style = [
      `background-image: url(${presentation.source})`,
      `--item-art-rotation: ${itemInventoryRotation(itemId)}deg`,
      presentation.equippedWidth ? `--equipped-art-width: ${presentation.equippedWidth}px` : "",
      presentation.equippedHeight ? `--equipped-art-height: ${presentation.equippedHeight}px` : "",
    ].filter(Boolean).join("; ");
    return `<span class="inventory-item-art" style="${style}"${aria}></span>`;
  }
  return `<span class="boot-pixel-icon"${itemId === BLACK_BOOTS ? ' style="filter: grayscale(1) brightness(.45)"' : ""} aria-hidden="true"><i></i><i></i></span>`;
}

/** The sky layer a galaxy icon masks; it drifts by transform, so the compositor moves it, not a restyle each frame. */
export const GALAXY_SKY_MARKUP = '<span class="galaxy-sky"></span>';

/**
 * The inline half of a galaxy icon: the art masks the shared sky and is
 * blended back over it (`.has-galaxy-finish` in game.css draws the rest). The
 * url stays inline: one inside a custom property would resolve against the
 * stylesheet's folder instead of the page. The sky tile is a data URL, so it
 * can go through a property to the .galaxy-sky layer.
 */
export function galaxyArtStyle(source: string, finish: SkyFinish = "GALAXY") {
  applyGalaxyArtTexture(finish);
  // Absolute, because a url in a custom property resolves against the stylesheet that uses it (assets/h/).
  const absolute = typeof document === "undefined" ? source : new URL(source, document.baseURI).href;
  return [
    // The sky for .galaxy-sky; game.css .has-galaxy-finish lays the art over it in grey from --galaxy-art,
    // and the solid outline from --galaxy-outline (made once per art; none until it loads).
    `--galaxy-art: url(${absolute})`,
    `--galaxy-outline: var(${galaxyIconOutlineVariable(source)}, none)`,
    `--galaxy-sky: var(${skyFinishCssVariable(finish)}, ${skyFinishCssFallback(finish)})`,
    `-webkit-mask-image: url(${source})`,
    `mask-image: url(${source})`,
  ].join("; ");
}

/**
 * An item's art as an element for places that show a plain image: an <img>,
 * or for a galaxy piece a masked span whose sky moves. `className` goes on it
 * either way, so the place's own sizing applies to both.
 */
export function itemArtImage(itemId: string, className = "", refineLevel: unknown = 0) {
  const source = itemPresentation(itemId, refineLevel)?.inventory.source ?? "";
  if (itemHasGalaxyFinish(itemId) && source) {
    const span = document.createElement("span");
    span.className = `${className} item-art-image has-galaxy-finish`.trim();
    span.setAttribute("style", galaxyArtStyle(source, itemFinish(itemId)));
    span.innerHTML = GALAXY_SKY_MARKUP;
    span.setAttribute("aria-hidden", "true");
    return span;
  }
  const image = document.createElement("img");
  if (className) image.className = className;
  image.src = source;
  image.alt = "";
  image.draggable = false;
  return image;
}

export function projectileKindForWeapon(itemId: string | undefined) {
  return itemPresentation(itemId)?.projectile;
}
