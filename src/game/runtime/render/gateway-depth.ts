export type Gateway = { depth: number; x?: number; width?: number; height?: number };

/** How far past the arch someone must get before they can sink into it again. */
const CLEAR_OF_ARCH = 40;

/**
 * Where people sort against the gateways. Walking in, they sink behind the swirl. Once they stop in a doorway they
 * draw in front, and stay there until clear of the arch, so stopping and starting never makes them blink.
 */
export function createGatewayDepth() {
  let inFront = new Set<string>();
  let previous = new Set<string>();
  return {
    /** Call once before each frame's people. */
    begin() {
      [previous, inFront] = [inFront, previous];
      inFront.clear();
    },
    depth(id: string, x: number, feet: number, standing: boolean, gates: readonly (Gateway | null | undefined)[]) {
      let depth = feet;
      for (const gate of gates) {
        if (!gate || gate.x === undefined || !gate.width || !gate.height) continue;
        const aside = Math.abs(x - gate.x), above = gate.depth - feet;
        const stopped = standing && aside <= gate.width * .32 && above > 0 && above < gate.height * .5;
        const stillThere = previous.has(id) && aside <= gate.width * .5 + CLEAR_OF_ARCH
          && above > -CLEAR_OF_ARCH && above < gate.height + CLEAR_OF_ARCH;
        if (!stopped && !stillThere) continue;
        inFront.add(id);
        depth = Math.max(depth, gate.depth + .5);
      }
      return depth;
    },
  };
}
