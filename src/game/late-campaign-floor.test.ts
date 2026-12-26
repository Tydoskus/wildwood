import { expect, it } from "vitest";
import { createCrimsonKeepLayout } from "./late-campaign-layouts";
import { createSoulGroundRenderer } from "./runtime/soul/soul-prop-renderer";

it("places all walkable Keep rubble in the floor pass before the fighters", () => {
  const { decor } = createCrimsonKeepLayout([]);
  const props = decor.filter(item => item.type === "soulProp");
  expect(props.length).toBeGreaterThan(10);
  expect(props.every(item => item.ground)).toBe(true);
  const painted: unknown[] = [];
  const floor = createSoulGroundRenderer({
    ctx: {} as CanvasRenderingContext2D, camera: { x: 0, y: 0, zoom: 1 }, viewport: () => ({ width: 4900, height: 4900 }),
    devicePixelRatio: () => 1, ground: () => undefined, interiors: () => undefined, drawRooms: () => {},
    active: () => true, decor, drawProp: item => painted.push(item),
  });
  floor.draw();
  expect(new Set(painted)).toEqual(new Set(props));
});
