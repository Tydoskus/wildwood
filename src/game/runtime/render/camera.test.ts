import { TOWN_WORLD } from "../../../../shared/town";
import { ONBOARDING_WORLD } from "../../../../shared/onboarding";
import { WORLD } from "../../constants";
import { HOME_WORLD_WIDTH, HOME_WORLD_HEIGHT } from "../../../../shared/home";
import { describe, expect, it } from "vitest";
import { createCamera, snapCameraToPlayer, updateCamera } from "./camera";
import { resetCameraZoomPreference, setCameraZoomPreference } from "./camera-zoom-preference";

describe("runtime camera", () => {
  const player = { x: 900, y: 700, attackRange: 180 };

  it.each([{ width: 390, height: 780 }, { width: 1440, height: 900 }])("scales both Town axes about the same player position", viewport => {
    const camera = createCamera();
    camera.keepTo = () => TOWN_WORLD;
    const square = { ...player, x: 6000, y: 5100 };
    snapCameraToPlayer(camera, square, viewport);
    const normal = camera.zoom;
    camera.town = true;
    snapCameraToPlayer(camera, square, viewport);
    updateCamera(camera, square, viewport, null, 1 / 60);
    expect(camera.zoom).toBeCloseTo(normal * 1.25);
    expect((square.x + 80 - camera.x) * camera.zoom).toBeCloseTo(viewport.width / 2 + 100 * normal);
    expect((square.y - 80 - camera.y) * camera.zoom).toBeCloseTo(viewport.height / 2 - 100 * normal);
    camera.town = false;
    snapCameraToPlayer(camera, square, viewport);
    expect(camera.zoom).toBeCloseTo(normal);
  });

  it("centers Home when a desktop viewport is wider than the lawn", () => {
    const original = { ...WORLD };
    try {
      WORLD.w = HOME_WORLD_WIDTH;
      WORLD.h = HOME_WORLD_HEIGHT;
      const wideViewport = { width: 2560, height: 900 };
      const camera = createCamera();
      snapCameraToPlayer(camera, { ...player, x: 600, y: 950 }, wideViewport);
      expect(wideViewport.width / camera.zoom).toBeGreaterThan(WORLD.w);
      expect((WORLD.w / 2 - camera.x) * camera.zoom).toBeCloseTo(wideViewport.width / 2);
    } finally {
      Object.assign(WORLD, original);
    }
  });

  it.each([{ width: 1920, height: 1080 }, { width: 3440, height: 1440 }, { width: 5120, height: 1440 }])("fills desktop tutorial framing with grass at $width × $height", viewport => {
    const original = { ...WORLD };
    try {
      WORLD.w = ONBOARDING_WORLD.width; WORLD.h = ONBOARDING_WORLD.height;
      const camera = createCamera();
      snapCameraToPlayer(camera, { ...player, ...ONBOARDING_WORLD.spawn }, viewport);
      expect(camera.x).toBeGreaterThanOrEqual(0);
      expect(camera.y).toBeGreaterThanOrEqual(0);
      expect(camera.x + viewport.width / camera.zoom).toBeLessThanOrEqual(WORLD.w);
      expect(camera.y + viewport.height / camera.zoom).toBeLessThanOrEqual(WORLD.h);
      expect((ONBOARDING_WORLD.spawn.x - camera.x) * camera.zoom).toBeCloseTo(viewport.width / 2);
    } finally { Object.assign(WORLD, original); }
  });

  it.each([{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 720 }])(
    "centers the player on entry and throughout zoom at $width × $height", viewport => {
      const centeredPlayer = { x: WORLD.w / 2, y: WORLD.h / 2, attackRange: 180 };
      const camera = createCamera();
      try {
        resetCameraZoomPreference();
        snapCameraToPlayer(camera, centeredPlayer, viewport);
        expect((centeredPlayer.y - camera.y) * camera.zoom).toBeCloseTo(viewport.height / 2, 4);
        for (const nextZoom of [1.45, 0.55, 1.0]) {
          setCameraZoomPreference(nextZoom, true);
          for (let frame = 0; frame < 30; frame++) {
            updateCamera(camera, centeredPlayer, viewport, null, 1 / 60);
            expect((centeredPlayer.x - camera.x) * camera.zoom).toBeCloseTo(viewport.width / 2, 4);
            expect((centeredPlayer.y - camera.y) * camera.zoom).toBeCloseTo(viewport.height / 2, 4);
          }
        }
      } finally {
        resetCameraZoomPreference();
      }
    },
  );
});
