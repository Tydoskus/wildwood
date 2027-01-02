import { afterEach, expect, it, vi } from "vitest";
import { parseHTML } from "linkedom";
import { MAX_BATCH_QUADS, SPRITE_VERTEX_FLOATS, type SpriteBatch } from "./sprite-recorder";
import { createWebGLStaticWorldLayer, type StaticWorldLayerFrame } from "./webgl-static-world-layer";
import { markCanvasChanged } from "./frozen-canvas";
import type { SpriteRecording } from "./sprite-recorder";

// Falling back to Canvas on a GPU allocation failure is covered by tests/scenarios/rendering.test.ts.
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function fixture() {
  const { document } = parseHTML('<html><body><canvas id="game"></canvas></body></html>');
  const operations: string[] = [];
  const attributes = new Set<number>();
  let programNumber = 0, textureNumber = 0, currentProgram = 0;
  const gl = new Proxy({
    NO_ERROR: 0, OUT_OF_MEMORY: 0x505,
    createShader: vi.fn(() => ({})),
    getShaderParameter: vi.fn(() => true),
    createProgram: vi.fn(() => ({ index: programNumber++ })),
    getProgramParameter: vi.fn(() => true),
    getAttribLocation: vi.fn((program, name) => program.index === 0 ? 0 : program.index === 1 ? (name === "a_screen_position" ? 1 : 2) : (name === "a_screen_position" ? 3 : 4)),
    getUniformLocation: vi.fn(() => ({})), createBuffer: vi.fn(() => ({})),
    useProgram: vi.fn(program => { currentProgram = program.index; }),
    enableVertexAttribArray: vi.fn(slot => attributes.add(slot)),
    disableVertexAttribArray: vi.fn(slot => attributes.delete(slot)),
    createTexture: vi.fn(() => { const id = ++textureNumber; operations.push(`allocate:${id}`); return { id }; }),
    deleteTexture: vi.fn(texture => operations.push(`release:${texture.id}`)),
    getError: vi.fn(() => 0),
    getParameter: vi.fn(() => 8192),
    drawArrays: vi.fn(() => {
      const expected = currentProgram === 0 ? [0] : currentProgram === 1 ? [1, 2] : [3, 4];
      expect([...attributes].sort()).toEqual(expected);
    }),
  } as any, { get: (target, key) => target[key] ??= /^[A-Z_0-9]+$/.test(String(key)) ? 1 : vi.fn() });
  const createElement = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((name: string) => {
    const element = createElement(name);
    if (name === "canvas") Object.assign(element, { getContext: () => gl });
    return element;
  });
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", { location: { search: "" } });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const layer = createWebGLStaticWorldLayer(document.getElementById("game") as HTMLCanvasElement)!;
  expect(layer.prepare()).toBe(true);
  const frame: StaticWorldLayerFrame = {
    backgroundColor: "#123456", width: 400, height: 800, dpr: 1, zoom: 1,
    tiles: [{ key: "old", source: createElement("canvas"), left: 0, top: 0, width: 640, height: 640 }],
  };
  return { layer, frame, gl, document, operations };
}

function recording(...sources: HTMLCanvasElement[]): SpriteRecording {
  return {
    vertices: new Float32Array(4 * SPRITE_VERTEX_FLOATS * sources.length), quads: sources.length,
    batches: sources.map((source, first) => ({ source, first, count: 1, smooth: true, blend: "normal",
      radial: null, ring: null, linear: false, scissor: null, stencil: 0 })),
  };
}

it("rejects a failed player upload even if every texture is small, and frees the invalid frame", () => {
  const f = fixture();
  expect(f.layer.render(f.frame)).toBe(true);
  f.gl.getError.mockReturnValueOnce(f.gl.OUT_OF_MEMORY);
  const player = { width: 180, height: 171 } as HTMLCanvasElement;
  const enemy = { width: 80, height: 80 } as HTMLCanvasElement;
  expect(f.layer.drawSprites!(recording(player, enemy))).toBe(false);
  expect(f.layer.active()).toBe(false);
  expect(f.operations).toEqual(["allocate:1", "allocate:2", "allocate:3", "release:1", "release:2", "release:3"]);
  expect(f.gl.getError).toHaveBeenCalledTimes(2);
});

it("keeps a repainted page in its texture and skips error polling on a cached frame", () => {
  const f = fixture();
  const source = { width: 128, height: 128 } as HTMLCanvasElement;
  const draw = () => {
    expect(f.layer.render(f.frame)).toBe(true);
    expect(f.layer.drawSprites!(recording(source))).toBe(true);
  };
  draw();
  draw();
  expect(f.gl.getError).toHaveBeenCalledTimes(2);
  markCanvasChanged(source);
  draw();
  expect(f.gl.texSubImage2D).toHaveBeenCalledOnce();
  expect(f.operations).toEqual(["allocate:1", "allocate:2"]);
  source.width = 144;
  markCanvasChanged(source);
  draw();
  expect(f.operations.slice(-2)).toEqual(["release:2", "allocate:3"]);
});

it("releases old map textures before allocating the next set and declines an oversized frame before upload", () => {
  const f = fixture();
  // 256 MiB per virtual page, no pixel buffers in this fake GL.
  const page = () => ({ width: 8192, height: 8192 } as HTMLCanvasElement);
  const next = page();
  expect(f.layer.render(f.frame)).toBe(true);
  expect(f.layer.drawSprites!(recording(page()))).toBe(true);
  expect(f.layer.render(f.frame)).toBe(true);
  expect(f.layer.drawSprites!(recording(next, next))).toBe(true);
  expect(f.operations).toEqual(["allocate:1", "allocate:2", "release:2", "allocate:3"]);
  expect(f.layer.render(f.frame)).toBe(true);
  expect(f.layer.drawSprites!(recording(page(), next))).toBe(false);
  expect(f.operations.slice(4)).toEqual(["release:3"]);
  expect(f.layer.active()).toBe(true);
});

it("scans each WebGL vertex layout once, including at the 16-bit limit", () => {
  const f = fixture();
  const source = { width: 128, height: 64 } as HTMLCanvasElement;
  const batches: SpriteBatch[] = [];
  let quads = 0;
  function add(count: number) {
    batches.push({ source, smooth: true, blend: batches.length % 2 ? "add" : "normal",
      radial: null, ring: null, linear: false, stencil: 0, scissor: null, first: quads, count });
    quads += count;
  }
  for (let i = 0; i < 400; i++) add(1);
  add(MAX_BATCH_QUADS - 400);
  add(3);
  add(1);
  const vertices = new Float32Array(quads * 4 * SPRITE_VERTEX_FLOATS);
  expect(f.layer.render(f.frame)).toBe(true);
  f.gl.vertexAttribPointer.mockClear();
  f.gl.bindTexture.mockClear();
  expect(f.layer.drawSprites!({ batches, quads, vertices })).toBe(true);
  const bytes = 4 * SPRITE_VERTEX_FLOATS * Float32Array.BYTES_PER_ELEMENT;
  expect(f.gl.vertexAttribPointer.mock.calls.map((c: number[]) => c[5])).toEqual([0, 16, MAX_BATCH_QUADS * bytes, MAX_BATCH_QUADS * bytes + 16]);
  expect(f.gl.drawElements.mock.calls.map((c: number[]) => c[3])).toEqual(batches.map(b => (b.first % MAX_BATCH_QUADS) * 12));
  expect(f.gl.bindTexture).toHaveBeenCalledOnce();
});

it("updates a 1 MiB iOS label strip without allocating or waiting for another GPU error check", () => {
  const f = fixture();
  const source = { width: 1024, height: 256 } as HTMLCanvasElement;
  const batch: SpriteBatch = { source, smooth: true, blend: "normal", radial: null, ring: null, linear: false,
    stencil: 0, scissor: null, first: 0, count: 1 };
  const draw = () => {
    expect(f.layer.render(f.frame)).toBe(true);
    expect(f.layer.drawSprites!({ batches: [batch], quads: 1, vertices: new Float32Array(32) })).toBe(true);
  };
  draw();
  f.gl.getError.mockClear();
  for (let i = 0; i < 20; i++) { markCanvasChanged(source); draw(); }
  expect(f.gl.createTexture).toHaveBeenCalledTimes(2);
  expect(f.gl.texSubImage2D).toHaveBeenCalledTimes(20);
  expect(f.gl.deleteTexture).not.toHaveBeenCalled();
  expect(f.gl.getError).not.toHaveBeenCalled();
});

it("releases the old view before uploading movement tiles and checks only upload frames", () => {
  const f = fixture();
  expect(f.layer.render(f.frame)).toBe(true);
  expect(f.layer.render(f.frame)).toBe(true);
  expect(f.gl.getError).toHaveBeenCalledTimes(1);
  f.frame.tiles = [{ ...f.frame.tiles[0], key: "new", source: f.document.createElement("canvas") }];
  expect(f.layer.render(f.frame)).toBe(true);
  expect(f.operations).toEqual(["allocate:1", "release:1", "allocate:2"]);
  expect(f.gl.getError).toHaveBeenCalledTimes(2);
});

it("streams one neighbor per idle frame and reuses checked storage without waiting on the GPU", () => {
  const f = fixture();
  const tile = (key: string) => ({ ...f.frame.tiles[0], key, source: { width: 640, height: 640 } as HTMLCanvasElement });
  const a = tile("a"), b = tile("b"), c = tile("c"), d = tile("d");
  f.frame.tiles = [a];
  f.frame.groundWindow = { size: 640, capacity: 3, nearby: [b, c] };
  for (let i = 1; i <= 3; i++) {
    expect(f.layer.render(f.frame)).toBe(true);
    expect(f.gl.texImage2D).toHaveBeenCalledTimes(i);
    expect(f.gl.drawArrays).toHaveBeenCalledTimes(i);
  }
  f.frame.tiles = [b, c];
  f.frame.groundWindow.nearby = [d];
  expect(f.layer.render(f.frame)).toBe(true);
  expect(f.gl.texSubImage2D).toHaveBeenCalledOnce();
  expect(f.gl.texSubImage2D.mock.calls[0].at(-1)).toBe(d.source);
  f.frame.tiles = [c, d];
  f.frame.groundWindow = { size: 640, capacity: 2, nearby: [] };
  expect(f.layer.render(f.frame)).toBe(true);
  expect(f.gl.createTexture).toHaveBeenCalledTimes(3);
  expect(f.gl.getError).toHaveBeenCalledTimes(3);
  expect(f.gl.deleteTexture).toHaveBeenCalledOnce();
  f.layer.invalidate();
  expect(f.gl.deleteTexture).toHaveBeenCalledTimes(3);
});

it("does not allocate a texture for the ground-color placeholder", () => {
  const f = fixture();
  f.frame.tiles[0].source = { width: 1, height: 1 } as HTMLCanvasElement;
  expect(f.layer.render(f.frame)).toBe(true);
  expect(f.gl.createTexture).not.toHaveBeenCalled();
  expect(f.gl.drawArrays).not.toHaveBeenCalled();
});

it("isolates vertex attributes across terrain, projectiles, particles, and the next frame", () => {
  const f = fixture();
  f.frame.sprites = [{ source: f.document.createElement("canvas"), left: 10, top: 20, width: 10, height: 10 }];
  f.frame.colorQuads = [{ left: 1, top: 2, width: 3, height: 4, color: [1, 1, 1], opacity: .5 }];
  expect(f.layer.render(f.frame)).toBe(true);
  f.frame.sprites = []; f.frame.colorQuads = [];
  expect(f.layer.render(f.frame)).toBe(true);
  expect(f.gl.drawArrays).toHaveBeenCalledTimes(4);
});

it("draws the ground overlay over the tiles and under the sprites", () => {
  const f = fixture();
  f.frame.sprites = [{ source: f.document.createElement("canvas"), left: 10, top: 20, width: 10, height: 10 }];
  const overlay = vi.fn((_gl: WebGLRenderingContext, _frame: StaticWorldLayerFrame) => true);
  f.layer.setGroundOverlay!(overlay);
  expect(f.layer.render(f.frame)).toBe(true);
  expect(overlay.mock.calls[0][0]).toBe(f.gl);
  expect(overlay.mock.calls[0][1]).toBe(f.frame);
  const [tiles, sprites] = f.gl.drawArrays.mock.invocationCallOrder;
  expect(overlay.mock.invocationCallOrder[0]).toBeGreaterThan(tiles);
  expect(overlay.mock.invocationCallOrder[0]).toBeLessThan(sprites);
  f.layer.setGroundOverlay!(null);
  f.layer.render(f.frame);
  expect(overlay).toHaveBeenCalledOnce();
});
