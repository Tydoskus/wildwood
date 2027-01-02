import type { HudInstances } from "./hud-instances";
import type { SpriteBatch, SpriteSource } from "./sprite-recorder";

type HudRun = { first: number; count: number; pages: SpriteSource[] };

/** A line can straddle several pages, particularly at 3×. Draw up to four
 * adjacent pages at once without sorting or moving past an actor or clip.
 * The page index fits in the spare bits of the source x coordinate. */
export function planHudRuns(batches: readonly SpriteBatch[], packed: Uint32Array) {
  const runs: HudRun[] = [];
  let run: HudRun | undefined;
  let clip: SpriteBatch["scissor"] = null;
  for (const batch of batches) {
    if (batch.hudFirst === undefined || !batch.source) { run = undefined; continue; }
    let slot = run?.pages.indexOf(batch.source) ?? -1;
    if (!run || batch.scissor !== clip || (slot < 0 && run.pages.length === 4)) {
      run = { first: batch.hudFirst, count: 0, pages: [] };
      runs.push(run);
      clip = batch.scissor;
      slot = -1;
    }
    if (slot < 0) slot = run.pages.push(batch.source) - 1;
    run.count += batch.count;
    if (!slot) continue;
    const end = (batch.hudFirst + batch.count) * 4;
    for (let i = batch.hudFirst * 4 + 1; i < end; i += 4) packed[i] |= slot << 12;
  }
  return runs;
}

// WebGL 1 on iOS. The VAO owns the instance divisors so no tile, actor,
// path or later frame inherits them, including on an interrupted draw.
const VERTEX = `
precision highp float;
attribute vec2 a_corner;
attribute vec4 a_xy_src;
attribute vec2 a_size;
attribute float a_opacity;
uniform vec2 u_resolution;
uniform vec2 u_texel[4];
varying vec2 v_uv;
varying float v_page;
varying float v_opacity;
void main() {
  vec2 offset = a_corner * a_size;
  vec2 clip = (a_xy_src.xy + offset) / u_resolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_page = floor(a_xy_src.z / 4096.0);
  vec2 source = a_xy_src.zw - vec2(v_page * 4096.0, 0.0);
  v_uv = (source + offset) * u_texel[int(v_page)];
  v_opacity = a_opacity;
}`;
const FRAGMENT = `
precision highp float;
uniform sampler2D u_texture[4];
varying vec2 v_uv;
varying float v_page;
varying float v_opacity;
void main() {
  vec4 ink;
  if (v_page < 0.5) ink = texture2D(u_texture[0], v_uv);
  else if (v_page < 1.5) ink = texture2D(u_texture[1], v_uv);
  else if (v_page < 2.5) ink = texture2D(u_texture[2], v_uv);
  else ink = texture2D(u_texture[3], v_uv);
  gl_FragColor = ink * v_opacity;
}`;

export function createWebGLHudInstances(gl: WebGLRenderingContext, compile: (vertex: string, fragment: string) => WebGLProgram | null) {
  const instancing = gl.getExtension?.("ANGLE_instanced_arrays");
  const vaos = gl.getExtension?.("OES_vertex_array_object");
  if (!instancing?.drawArraysInstancedANGLE || !vaos?.createVertexArrayOES) return null;
  const program = compile(VERTEX, FRAGMENT);
  if (!program) return null;
  const corner = gl.getAttribLocation(program, "a_corner"), xy = gl.getAttribLocation(program, "a_xy_src");
  const size = gl.getAttribLocation(program, "a_size"), opacity = gl.getAttribLocation(program, "a_opacity");
  const resolution = gl.getUniformLocation(program, "u_resolution"), texel = gl.getUniformLocation(program, "u_texel[0]");
  const textures = gl.getUniformLocation(program, "u_texture[0]");
  const vao = vaos.createVertexArrayOES(), corners = gl.createBuffer(), instances = gl.createBuffer();
  if (!vao || !corners || !instances || !resolution || !texel || !textures || Math.min(corner, xy, size, opacity) < 0) {
    gl.deleteProgram(program); gl.deleteBuffer(corners); gl.deleteBuffer(instances); vaos.deleteVertexArrayOES(vao);
    return null;
  }
  vaos.bindVertexArrayOES(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.UNSIGNED_BYTE, false, 0, 0);
  for (const index of [xy, size, opacity]) {
    gl.enableVertexAttribArray(index);
    instancing.vertexAttribDivisorANGLE(index, 1);
  }
  vaos.bindVertexArrayOES(null);
  const units = new Int32Array(4), texels = new Float32Array(8);
  let unitCount = 0;
  let runs: HudRun[] = [];
  let packed = new Uint32Array(0);
  return {
    upload(hud: HudInstances, batches: readonly SpriteBatch[], width: number, height: number) {
      if (packed.length < hud.count * 4) packed = new Uint32Array(hud.words.length);
      const data = packed.subarray(0, hud.count * 4);
      data.set(hud.words.subarray(0, data.length));
      runs = planHudRuns(batches, data);
      gl.useProgram(program);
      gl.uniform2f(resolution, width, height);
      gl.bindBuffer(gl.ARRAY_BUFFER, instances);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    },
    draw(index: number, bind: (source: SpriteSource, smooth: boolean) => void) {
      const { pages, first, count } = runs[index];
      let resized = false;
      try {
        for (let i = pages.length - 1; i >= 0; i--) {
          const page = pages[i];
          if (pages.length > 1) gl.activeTexture(gl.TEXTURE0 + i);
          bind(page, false);
          const u = 1 / page.width, v = 1 / page.height;
          if (texels[2 * i] !== u || texels[2 * i + 1] !== v) {
            texels[2 * i] = u; texels[2 * i + 1] = v; resized = true;
          }
        }
      } catch (error) {
        texels.fill(0);
        gl.activeTexture(gl.TEXTURE0);
        throw error;
      }
      gl.useProgram(program);
      if (unitCount !== pages.length) {
        unitCount = pages.length;
        for (let i = 0; i < 4; i++) units[i] = i < unitCount ? i : 0;
        gl.uniform1iv(textures, units);
      }
      if (resized) gl.uniform2fv(texel, texels);
      vaos.bindVertexArrayOES(vao);
      try {
        gl.bindBuffer(gl.ARRAY_BUFFER, instances);
        const start = first * 16;
        gl.vertexAttribPointer(xy, 4, gl.SHORT, false, 16, start);
        gl.vertexAttribPointer(size, 2, gl.UNSIGNED_SHORT, false, 16, start + 8);
        gl.vertexAttribPointer(opacity, 1, gl.FLOAT, false, 16, start + 12);
        instancing.drawArraysInstancedANGLE(gl.TRIANGLE_STRIP, 0, 4, count);
      } finally {
        vaos.bindVertexArrayOES(null);
      }
      return count;
    },
  };
}
