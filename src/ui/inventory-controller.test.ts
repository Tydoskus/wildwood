import { afterEach, expect, it, vi } from "vitest";
import { createGameDocument } from "../../tests/helpers/game-document";
import { createGameBootstrap } from "../game/runtime/game-bootstrap";
import { createInventoryController } from "./inventory-controller";
import { createItemInspectionController } from "./item-inspection-controller";

afterEach(() => vi.unstubAllGlobals());

it("offers Eat All only for cooked stacks and sends the displayed quantity once", async () => {
  const document = createGameDocument();
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", document.defaultView);
  vi.stubGlobal("HTMLElement", document.defaultView!.HTMLElement);
  vi.stubGlobal("navigator", {});
  const panel = document.createElement("section");
  panel.innerHTML = '<div class="item-inspection-tools"></div><h2></h2><div class="body"></div><button></button>';
  document.body.append(panel);
  const itemInspection = createItemInspectionController({
    panel, title: panel.querySelector("h2")!, content: panel.querySelector<HTMLElement>(".body")!, back: panel.querySelector("button")!,
  });
  const stock = { minnow: 5, cooked_minnow: 1, cooked_perch: 4 };
  const eatFish = vi.fn(async () => { stock.cooked_minnow = 0; return { ok: true }; });
  const afterFoodChanged = vi.fn();
  const success = async () => ({ ok: true });
  const inventory = createInventoryController({
    inventory: createGameBootstrap().inventory, itemInspection, ores: () => stock,
    eatFish, afterFoodChanged, sellCookedFish: success, move: () => false, moveCosmetic: () => false,
    toggleCosmeticVisibility: () => false, upgradeLevel: () => 0, inventorySlotsUnlocked: () => 0,
    gemBalance: () => 0n, destroyEquipment: success, destroyEquipmentCopy: success,
    equipmentCopies: () => [], unlockInventorySlot: success, showMessage: vi.fn(),
  });
  const find = (label: string) => Array.from(panel.querySelectorAll("button")).find(b => b.textContent?.toLowerCase() === label);
  inventory.inspectOre("minnow");
  expect(find("eat all")).toBeUndefined();
  inventory.inspectOre("cooked_minnow");
  expect(find("eat")).toBeDefined();
  expect(find("eat all")).toBeUndefined();
  stock.cooked_minnow = 135;
  inventory.inspectOre("cooked_minnow");
  find("eat all")!.click();
  find("eat")!.click();
  expect(eatFish).toHaveBeenCalledExactlyOnceWith("minnow", 135);
  await vi.waitFor(() => expect(afterFoodChanged).toHaveBeenCalledOnce());
  expect(itemInspection.isOpen()).toBe(false);
  expect(stock.cooked_perch).toBe(4);
});
