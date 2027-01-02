import { MAX_BATCH_QUADS, SPRITE_VERTEX_FLOATS, STENCIL, type SpriteRecording, type SpriteSource } from "./sprite-recorder";
import { canvasVersion } from "./frozen-canvas";
import { GPU_FX_MODE } from "./gpu-fx-hint";
import { useMobileRenderBudget } from "./render-budget";
import { createSpriteTextureBudget } from "./sprite-texture-budget";
import { sourceDimensions } from "./webgpu-image-source";
import { createWebGLHudInstances } from "./webgl-hud-instances";

const touchDevice = useMobileRenderBudget();
const TEXTURE_BUDGET_BYTES = (touchDevice ? 96 : 384) * 1024 * 1024;
const MAX_TEXTURE_COUNT = touchDevice ? 384 : 768;

const VERTEX_SHADER = `
precision highp float;
attribute vec4 a_position_uv;
attribute vec4 a_tint;
uniform vec2 u_resolution;
varying vec2 v_uv;
varying vec4 v_tint;

void main() {
  vec2 clip = a_position_uv.xy / u_resolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = a_position_uv.zw;
  v_tint = a_tint;
}
`;

// A radial batch's uv is the point's offset from the gradient's centre in outer radii, and its texture is the
// gradient's colour ramp, drawn by a 2D context so its colours blend exactly as the canvas blends them.
// A ring batch's uv is the same offset; its edges are antialiased over one device pixel (u_feather) as a canvas's are.
// A linear batch reads its ramp at u, a linear gradient's position along its line.
// highp: on phone and tablet GPUs mediump is 16-bit, too coarse to address one pixel of a large sprite sheet.
const FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D u_texture;
uniform float u_straight;
uniform float u_radial;
uniform float u_inner;
uniform float u_feather;
uniform float u_time;
varying vec2 v_uv;
varying vec4 v_tint;

// Match portal_vortex_color in webgpu-shaders.ts. Cartesian noise stays
// continuous across the angle wrap on the left side of the doorway.
float portalHash(vec2 p) {
  vec2 q = fract(p * vec2(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}
float portalNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(portalHash(i), portalHash(i + vec2(1, 0)), u.x),
             mix(portalHash(i + vec2(0, 1)), portalHash(i + vec2(1, 1)), u.x), u.y);
}
vec4 portalVortex(vec2 uv, vec4 tint, bool night, float phase) {
  vec2 p = (uv - vec2(0.5, 0.52)) * 2.0;
  float r = length(p * vec2(1.04, 0.92));
  float spin = u_time * 0.36 + phase;
  float cs = cos(spin), sn = sin(spin);
  vec2 rp = mat2(cs, sn, -sn, cs) * p;
  float wobble = portalNoise(rp * 2.5 + vec2(phase, -u_time * 0.45)) * 0.52;
  float twist = atan(p.y, p.x) + 4.2 / (r + 0.30) - u_time * 0.85 + phase;
  float arm1 = 0.5 + 0.5 * sin(twist * 3.0 + wobble * 3.0);
  float arm2 = 0.5 + 0.5 * sin(twist * 5.0 - r * 5.0 + u_time * 0.62);
  float wisp = pow(clamp(arm1 * 0.65 + arm2 * 0.35, 0.0, 1.0), 1.55);
  float core = smoothstep(0.08, 0.54, r);
  float rim = smoothstep(0.60, 0.98, r) * 0.55;
  float mask = (1.0 - smoothstep(0.88, 1.0, uv.y)) * smoothstep(0.0, 0.03, min(uv.x, 1.0 - uv.x));
  if (uv.y < 0.45) mask *= 1.0 - smoothstep(1.02, 1.18, length(uv - vec2(0.5, 0.45)) * 2.0);
  vec3 base = tint.rgb / max(tint.a, 0.001);
  vec3 rgb;
  if (night) {
    vec3 mist = vec3(0.58, 0.54, 0.72);
    rgb = mix(vec3(0.03, 0.03, 0.06), mist, wisp * core * 0.85)
        + vec3(0.90, 0.88, 0.98) * pow(wisp, 3.0) * core * 0.65 + mist * rim * 0.38;
  } else {
    vec3 bright = mix(base, vec3(1.0), 0.72);
    rgb = mix(base * 0.14, base, (0.28 + wisp * 0.72) * core)
        + bright * (pow(wisp, 2.8) * core * 0.85 + rim * 0.45);
  }
  float alpha = mask * tint.a;
  return vec4(rgb * alpha, alpha);
}

void main() {
  vec4 texel;
  if (u_radial > 7.5) {
    // Signed distance near the ellipse edge from its implicit gradient.
    vec2 radii = vec2(u_inner, u_feather);
    vec2 q = v_uv / radii;
    float distancePx = (1.0 - dot(q, q)) / max(2.0 * length(q / radii), 0.000001);
    texel = vec4(clamp(distancePx + 0.5, 0.0, 1.0));
  } else if (u_radial > 6.5) {
    vec2 halfSize = vec2(u_inner, u_feather);
    vec2 area = clamp(halfSize - abs(v_uv) + 0.5, vec2(0.0), min(2.0 * halfSize, vec2(1.0)));
    texel = vec4(area.x * area.y);
  } else if (u_radial > 3.5) {
    gl_FragColor = portalVortex(v_uv, v_tint, u_inner > 0.5, u_feather);
    return;
  } else if (u_radial > 2.5) {
    texel = texture2D(u_texture, vec2((clamp(v_uv.x, 0.0, 1.0) * 255.0 + 0.5) / 256.0, 0.5));
  } else if (u_radial > 1.5) {
    float d = length(v_uv);
    float coverage = clamp((1.0 - d) / u_feather + 0.5, 0.0, 1.0);
    if (u_inner > 0.0) coverage *= clamp((d - u_inner) / u_feather + 0.5, 0.0, 1.0);
    texel = vec4(coverage);
  } else if (u_radial > 0.5) {
    float t = clamp((length(v_uv) - u_inner) / (1.0 - u_inner), 0.0, 1.0);
    texel = texture2D(u_texture, vec2((t * 255.0 + 0.5) / 256.0, 0.5));
  } else {
    texel = texture2D(u_texture, v_uv);
    // Straight-alpha texels are premultiplied here, so every texture blends the same way.
    texel.rgb *= mix(1.0, texel.a, u_straight);
  }
  gl_FragColor = texel * v_tint;
}
`;

type SpriteTexture = { texture: WebGLTexture; smooth: boolean; straight: boolean; usedAt: number; version: number; width: number; bytes: number };

function isImageBitmap(source: SpriteSource): source is ImageBitmap {
  return typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap;
}

/**
 * Draws a sprite recording (sprite-recorder.ts) onto the WebGL world layer, one draw call per run of quads
 * that share a texture, filter, blend and kind. Textures are uploaded premultiplied, once per source.
 */
export function createWebGLSpritePass(
  gl: WebGLRenderingContext,
  compile: (vertex: string, fragment: string) => WebGLProgram | null,
  useAttributes: (...slots: number[]) => void,
) {
  const program = compile(VERTEX_SHADER, FRAGMENT_SHADER);
  if (!program) return null;
  const positionUv = gl.getAttribLocation(program, "a_position_uv");
  const tint = gl.getAttribLocation(program, "a_tint");
  const resolution = gl.getUniformLocation(program, "u_resolution");
  const sampler = gl.getUniformLocation(program, "u_texture");
  const straight = gl.getUniformLocation(program, "u_straight");
  const radial = gl.getUniformLocation(program, "u_radial");
  const inner = gl.getUniformLocation(program, "u_inner");
  const feather = gl.getUniformLocation(program, "u_feather");
  const time = gl.getUniformLocation(program, "u_time");
  const vertexBuffer = gl.createBuffer();
  const indexBuffer = gl.createBuffer();
  if (positionUv < 0 || tint < 0 || !resolution || !sampler || !straight || !radial || !inner || !feather || !vertexBuffer || !indexBuffer) {
    gl.deleteProgram(program);
    return null;
  }
  const indices = new Uint16Array(MAX_BATCH_QUADS * 6);
  for (let quad = 0, vertex = 0; quad < MAX_BATCH_QUADS; quad += 1, vertex += 4) {
    indices.set([vertex, vertex + 1, vertex + 2, vertex + 2, vertex + 1, vertex + 3], quad * 6);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.useProgram(program);
  gl.uniform1i(sampler, 0);
  const hud = createWebGLHudInstances(gl, compile);

  const textures = new Map<SpriteSource, SpriteTexture>();
  let textureBytes = 0;
  // What the textures cost, for the developer readout (window.__worldSprites.textures).
  const stats = { uploads: 0, uploadedBytes: 0, evictions: 0, bytes: () => textureBytes, count: () => textures.size, budget: TEXTURE_BUDGET_BYTES };
  const reserve = createSpriteTextureBudget(textures, stats, MAX_TEXTURE_COUNT, gl.getParameter(gl.MAX_TEXTURE_SIZE), forget);
  let white: WebGLTexture | null = null;
  let frame = 0;
  let allocated = false;
  // Whether this browser uploads an ImageBitmap with its colour already multiplied by its alpha (Chrome does);
  // measured once on a half-transparent pixel, and assumed until then.
  let bitmapsPremultiplied = true;
  probeBitmapAlpha();

  function probeBitmapAlpha() {
    if (typeof createImageBitmap !== "function" || typeof document === "undefined") return;
    const source = document.createElement("canvas");
    source.width = source.height = 1;
    const paint = source.getContext("2d");
    if (!paint) return;
    paint.fillStyle = "rgba(255, 0, 0, .5)";
    paint.fillRect(0, 0, 1, 1);
    createImageBitmap(source).then(bitmap => {
      if (gl.isContextLost()) { bitmap.close(); return; }
      const texture = gl.createTexture(), framebuffer = gl.createFramebuffer();
      try {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
          const pixel = new Uint8Array(4);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          if (pixel[3] > 0) bitmapsPremultiplied = pixel[0] < 192;
        }
      } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(framebuffer);
        gl.deleteTexture(texture);
        bitmap.close();
      }
      for (const [key, entry] of textures) if (isImageBitmap(key)) entry.straight = !bitmapsPremultiplied;
    }, () => {});
  }

  function setFilter(smooth: boolean) {
    const filter = smooth ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** The one-pixel white texture solid quads are drawn with, made the first time one is. */
  function bindWhite() {
    if (!white) {
      white = gl.createTexture();
      if (!white) throw new Error("Could not create the world sprites' white texture");
      gl.bindTexture(gl.TEXTURE_2D, white);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
      setFilter(false);
      allocated = true;
    } else gl.bindTexture(gl.TEXTURE_2D, white);
  }

  /** Binds a source's texture with the filter asked for, uploading it the first time. */
  function bindSource(source: SpriteSource, smooth: boolean) {
    let entry = textures.get(source);
    const version = canvasVersion(source);
    if (!entry || entry.version !== version) {
      const [width, height] = sourceDimensions(source);
      const bytes = width * height * 4;
      if (entry && (entry.width !== width || entry.bytes !== bytes)) {
        forget(source, entry);
        entry = undefined;
      }
      // An ImageBitmap ignores the unpack flags and arrives as the browser keeps it (see probeBitmapAlpha).
      const bitmap = isImageBitmap(source);
      const texture = entry?.texture ?? gl.createTexture();
      if (!texture) throw new Error("Could not create a world sprite texture");
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (entry?.smooth !== smooth) setFilter(smooth);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !bitmap);
      try {
        if (entry) {
          // Repainting the minimap or a label page needs no new storage.
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
          entry.version = version;
          entry.smooth = smooth;
        } else {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
          allocated = true;
          entry = { texture, smooth, straight: bitmap && !bitmapsPremultiplied, usedAt: frame, version, width, bytes };
          textures.set(source, entry);
          textureBytes += bytes;
        }
      } catch (error) {
        if (!entry) gl.deleteTexture(texture);
        throw error;
      } finally {
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      }
      stats.uploads += 1;
      stats.uploadedBytes += bytes;
    } else {
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      if (entry.smooth !== smooth) { setFilter(smooth); entry.smooth = smooth; }
    }
    entry.usedAt = frame;
    return entry;
  }

  function forget(source: SpriteSource, entry: SpriteTexture) {
    gl.deleteTexture(entry.texture);
    textures.delete(source);
    textureBytes -= entry.bytes;
  }

  /**
   * The stencil state for a step of a path (sprite-recorder.ts STENCIL). The low seven bits count the fill; the top
   * bit marks pixels its soft edge has drawn, so overlapping edges draw once.
   */
  function useStencil(step: number) {
    if (!step) {
      gl.disable(gl.STENCIL_TEST);
      gl.colorMask(true, true, true, true);
      return;
    }
    gl.enable(gl.STENCIL_TEST);
    if (step === STENCIL.nonzero || step === STENCIL.evenodd || step === STENCIL.union) {
      gl.colorMask(false, false, false, false);
      gl.stencilMask(0x7f);
      gl.stencilFunc(gl.ALWAYS, 0, 0xff);
      if (step === STENCIL.evenodd) gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
      // Any piece marks a pixel, whichever way it winds; one mark is all a union needs.
      else if (step === STENCIL.union) {
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      } else {
        gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
        gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
      }
      return;
    }
    gl.colorMask(true, true, true, true);
    if (step === STENCIL.edge) {
      gl.stencilMask(0x80);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
    } else {
      gl.stencilMask(0xff);
      gl.stencilFunc(gl.NOTEQUAL, 0, 0x7f);
      gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO);
    }
  }

  /** Returns false before drawing if this recording needs the Canvas path. */
  function draw(recording: SpriteRecording, backingWidth: number, backingHeight: number, gameTime = 0) {
    frame += 1;
    allocated = false;
    if (!reserve(recording.batches, frame)) return false;
    if (!recording.quads) return true;
    if (recording.hud) {
      if (!hud) return false;
      hud.upload(recording.hud, recording.batches, backingWidth, backingHeight);
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    const vertexQuads = recording.quads - (recording.hud?.count ?? 0);
    if (vertexQuads) gl.bufferData(gl.ARRAY_BUFFER, recording.vertices.subarray(0, vertexQuads * SPRITE_VERTEX_FLOATS * 4), gl.STREAM_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    useAttributes(positionUv, tint);
    const stride = SPRITE_VERTEX_FLOATS * 4;
    gl.uniform2f(resolution, backingWidth, backingHeight);
    gl.uniform1f(time, gameTime);
    // Paths mark the stencil buffer; it starts each frame clear.
    if (recording.batches.some(batch => batch.stencil)) {
      gl.stencilMask(0xff);
      gl.clearStencil(0);
      gl.clear(gl.STENCIL_BUFFER_BIT);
    }
    let stencilNow = 0;
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    let blend = "";
    let straightNow = -1, radialNow = -1, innerNow = -1, featherNow = -1;
    let scissorNow: readonly number[] | null = null;
    let firstQuad = -MAX_BATCH_QUADS;
    let bound: SpriteSource | null | undefined;
    let smooth = false;
    let hudCount = 0, hudRun = 0;
    let drawingHud = false;
    for (const batch of recording.batches) {
      if (batch.hudFirst !== undefined && batch.hudFirst < hudCount) continue;
      if (batch.blend !== blend) {
        blend = batch.blend;
        if (blend === "add") gl.blendFunc(gl.ONE, gl.ONE);
        else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      if (batch.scissor !== scissorNow) {
        scissorNow = batch.scissor;
        if (!scissorNow) gl.disable(gl.SCISSOR_TEST);
        else {
          // The scissor counts rows from the bottom.
          const [left, top, right, bottom] = scissorNow;
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(left, backingHeight - bottom, right - left, bottom - top);
        }
      }
      if (batch.stencil !== stencilNow) { useStencil(batch.stencil); stencilNow = batch.stencil; }
      if (batch.hudFirst !== undefined) {
        hudCount += hud!.draw(hudRun++, bindSource);
        drawingHud = true;
        bound = undefined;
        continue;
      }
      if (drawingHud) {
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
        drawingHud = false;
      }
      // Shape, clip and blend changes often split runs of the same image.
      let straightBatch = straightNow;
      if (bound !== batch.source || (bound && smooth !== batch.smooth)) {
        bound = batch.source;
        smooth = batch.smooth;
        if (bound) straightBatch = bindSource(bound, smooth).straight ? 1 : 0;
        else { bindWhite(); straightBatch = 0; }
      }
      const portal = batch.fx?.mode === GPU_FX_MODE.portalVortex ? batch.fx : null;
      const radialBatch = portal ? portal.mode : batch.shape ? (batch.shape.kind === "ellipse" ? 8 : 7) : batch.linear ? 3 : batch.ring ? 2 : batch.radial === null ? 0 : 1;
      const innerBatch = portal?.extra ?? batch.shape?.rx ?? batch.ring?.[0] ?? batch.radial;
      const featherBatch = portal?.phase ?? batch.shape?.ry ?? batch.ring?.[1];
      if (straightBatch !== straightNow) { gl.uniform1f(straight, straightBatch); straightNow = straightBatch; }
      if (radialBatch !== radialNow) { gl.uniform1f(radial, radialBatch); radialNow = radialBatch; }
      if (innerBatch !== null && innerBatch !== innerNow) { gl.uniform1f(inner, innerBatch); innerNow = innerBatch; }
      if (featherBatch !== undefined && featherBatch !== featherNow) { gl.uniform1f(feather, featherBatch); featherNow = featherBatch; }
      // Keep the vertex layout stable across sprites. Advancing the index
      // offset avoids making WebKit validate two new pointers per batch.
      // Rebase both pointers together before a 16-bit index would wrap.
      const first = batch.first - hudCount;
      if (first + batch.count > firstQuad + MAX_BATCH_QUADS) {
        firstQuad = first;
        const offset = firstQuad * 4 * stride;
        gl.vertexAttribPointer(positionUv, 4, gl.FLOAT, false, stride, offset);
        gl.vertexAttribPointer(tint, 4, gl.FLOAT, false, stride, offset + 16);
      }
      gl.drawElements(gl.TRIANGLES, batch.count * 6, gl.UNSIGNED_SHORT, (first - firstQuad) * 6 * Uint16Array.BYTES_PER_ELEMENT);
    }
    if (stencilNow) useStencil(0);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    // A failed small actor upload also sets an error without throwing. Check
    // once per allocation frame, never per sprite or on ordinary cache hits.
    if (allocated) {
      const error = gl.getError();
      if (error !== gl.NO_ERROR) throw new Error(`World sprites failed (WebGL 0x${error.toString(16)})`);
    }
    return true;
  }

  return {
    slots: [positionUv, tint],
    hudInstances: Boolean(hud),
    draw,
    stats,
    /** Forgets every uploaded texture (the layer's tiles were dropped, or its context went). */
    clear() {
      for (const entry of textures.values()) gl.deleteTexture(entry.texture);
      textures.clear();
      textureBytes = 0;
      if (white) gl.deleteTexture(white);
      white = null;
    },
    textureCount: () => textures.size,
  };
}

export type WebGLSpritePass = NonNullable<ReturnType<typeof createWebGLSpritePass>>;
