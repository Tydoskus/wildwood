import { describe, expect, it, vi } from "vitest";
import { TOWN_ARRIVAL, TOWN_DOORS, TOWN_WEST_BRIDGE } from "../../../../shared/town";
import { townWindowDecor } from "../../town-world";
import { setSpriteRecordingBackend } from "../render/gpu-fx-hint";
import { drawTownDoorLabels, TOWN_DOOR_LABELS } from "./town-door-labels";

vi.mock("../../../app/developer", () => ({ isDeveloperIdentity: () => false }));

describe("Town door labels", () => {
  it("centres each former building direction on its own doorway", () => {
    expect(TOWN_DOOR_LABELS).toHaveLength(6);
    expect(Object.fromEntries(TOWN_DOOR_LABELS.map(label => [label.door, label.name]))).toEqual({
      1: "Research", 2: "Archery Range", 3: "Sword Hall", 4: "Mage Tower", 5: "Quests", 8: "Ox · Cosmetics",
    });
    for (const label of TOWN_DOOR_LABELS) {
      const door = TOWN_DOORS[label.door];
      expect(label.x).toBe(door.x);
      expect(door.y - label.y).toBeGreaterThan(60);
      expect(door.y - label.y).toBeLessThan(100);
    }
    for (const point of [TOWN_ARRIVAL, TOWN_WEST_BRIDGE]) {
      expect(townWindowDecor(point.x, point.y).some(item => "signpost" in item)).toBe(false);
    }
  });

  it("tracks fractional camera movement and only draws nearby names", () => {
    const translate = vi.fn(), outlinedText = vi.fn();
    const ctx = { save: vi.fn(), restore: vi.fn(), translate, scale: vi.fn() } as unknown as CanvasRenderingContext2D;
    const label = TOWN_DOOR_LABELS.find(label => label.door === 8)!;
    const camera = { x: label.x - 100.25, y: label.y - 90.75, zoom: .8 };
    const frame = { camera, ctx, outlinedText, viewport: () => ({ width: 390, height: 844 }) };
    setSpriteRecordingBackend("webgpu");
    try {
      drawTownDoorLabels(frame);
      camera.x -= .25;
      camera.y += .25;
      drawTownDoorLabels(frame);
      expect(translate.mock.calls).toEqual([[100.25, 90.75], [100.5, 90.5]]);
      expect(outlinedText.mock.calls.map(call => call[0])).toEqual([label.name, label.name]);
      Object.assign(camera, TOWN_DOORS[8].inside);
      drawTownDoorLabels(frame);
      expect(outlinedText).toHaveBeenCalledTimes(2);
    } finally { setSpriteRecordingBackend(null); }
  });
});
