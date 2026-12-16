import { isSoulMap, SOUL_MAP_ID } from "../../../shared/soul-dimension";
import { isDeveloperIdentity } from "../developer";
import { createSoulDimensionWindow } from "../../ui/soul-dimension-window";
import type { MapId } from "../../game/world";
import type { EnemyState } from "../../game/runtime/types";
import { createSoulDimensionRuntime } from "../../game/runtime/soul/soul-dimension-runtime";
import { createTownRuntime } from "../../game/runtime/town/town-runtime";
import { createDpsDummy } from "../../game/runtime/town/dps-dummy";
import { soulGainBonusWithResearch } from "../../../shared/utility-research";
import { createSoulLevelHud, createSoulPace, type SoulPace } from "../../ui/soul-level-hud";
import { gameConfirm } from "../../ui/confirm-dialog";

/**
 * The Town and the Soul Dimension its bottom road leads to, as the
 * composition root sees them: the Town's runtime (doors, wells, walls), the
 * Soul Dimension's (its camps and the soul stats combat adds), the
 * window at the Town's portal that leads in, and the Soul Level on the HUD.
 */
export function createSoulDimension(deps: Parameters<typeof createSoulDimensionRuntime>[0] & Parameters<typeof createTownRuntime>[0] & {
  travel: (mapId: MapId) => Promise<boolean>;
}) {
  const runtime = createSoulDimensionRuntime({ ...deps, notice: text => { void gameConfirm({ message: text, confirmLabel: "OK", cancelLabel: "" }); } });
  const town = createTownRuntime(deps);
  const dummy = createDpsDummy(deps);
  const timing = createSoulPace();
  let pace: SoulPace | null = null;
  let inside = false, nextUpdate = 0, owner = "";
  const sheet = createSoulDimensionWindow({
    state: () => {
      const source = deps.source();
      return {
        access: runtime.access(),
        developer: isDeveloperIdentity(source?.localIdentity?.() ?? ""),
        open: Boolean(source?.soulDimensionOpen?.()),
        tier: runtime.tier(),
        kills: runtime.rewardKills(),
        soul: runtime.soulStats(),
        active: runtime.inPlay(),
        inside: isSoulMap(deps.currentMapId()),
        xpBonus: soulGainBonusWithResearch(source?.research?.()?.soulGain ?? 0),
        pace,
        soulLevel: runtime.soulLevel(),
      };
    },
    enter: () => deps.travel(SOUL_MAP_ID),
    setOpen: async open => Boolean(await deps.source()?.setSoulDimensionOpen?.(open)),
    clearInput: deps.clearInput,
  });
  const levelHud = createSoulLevelHud(() => sheet.open());
  function update(dt: number) {
    runtime.update(dt);
    town.update(dt);
    dummy.update();
    const here = isSoulMap(deps.currentMapId());
    if (!here && !inside && !sheet.isOpen()) return;
    const now = performance.now();
    if (here === inside && now < nextUpdate) return;
    nextUpdate = now + 500;
    const identity = deps.source()?.localIdentity?.() ?? "";
    if (here !== inside || identity !== owner) {
      inside = here;
      owner = identity;
      timing.reset();
      pace = null;
      if (!here) levelHud.render(null, null);
    }
    if (here) {
      const progress = runtime.soulLevel();
      pace = timing.sample(progress, now);
      levelHud.render(progress, pace);
    }
    sheet.refresh();
  }
  return { ...runtime, defeated: (enemy: EnemyState) => dummy.defeated(enemy) || runtime.defeated(enemy),
    update, refreshTown: town.refresh, tapTown: town.tap, openWindow: () => sheet.open(), closeWindow: sheet.close };
}
