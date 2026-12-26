import { COLS, NOISE_SIZE, ROWS, windTexture } from "./cloudspire-field";
import * as source from "./cloudspire-glsl";

function setup(gl: WebGLRenderingContext) {
  function compile(stage: number, text: string) {
    const shader = gl.createShader(stage);
    if (!shader) throw Error("Cloudspire shader allocation failed");
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    return shader;
  }
  const vertex = compile(gl.VERTEX_SHADER, source.vertex);
  function program(text: string) {
    const p = gl.createProgram();
    if (!p) throw Error("Cloudspire program allocation failed");
    const fs = compile(gl.FRAGMENT_SHADER, text);
    gl.attachShader(p, vertex);
    gl.attachShader(p, fs);
    gl.bindAttribLocation(p, 0, "point");
    gl.linkProgram(p);
    gl.deleteShader(fs);
    return p;
  }
  const programs = [source.motion, source.transport, source.display].map(program);
  gl.deleteShader(vertex);
  const [motion, transport, display] = programs.map(p => {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p) ?? "Cloudspire link failed");
    gl.useProgram(p);
    const location = (name: string) => gl.getUniformLocation(p, name);
    gl.uniform1i(location("noiseMap"), 0);
    gl.uniform1i(location("flow"), 1);
    gl.uniform1i(location("medium"), 2);
    return { program: p, data: location("fog[0]"), flip: location("flip"), axis: location("axis") };
  });
  function texture(width: number, height: number, pixels: Uint8Array | null = null) {
    const tex = gl.createTexture();
    if (!tex) throw Error("Cloudspire texture allocation failed");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const wrap = pixels ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return tex;
  }
  const noise = texture(NOISE_SIZE, NOISE_SIZE, windTexture());
  function surface() {
    const tex = texture(COLS, ROWS), target = gl.createFramebuffer();
    if (!target) throw Error("Cloudspire framebuffer allocation failed");
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error("Cloudspire framebuffer unavailable");
    return { tex, target };
  }
  let flow = surface(), next = surface(), mass = surface(), scratch = surface();
  const triangle = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 2, 0, 0, 2]), gl.STATIC_DRAW);
  const wasEnabled = gl.getVertexAttrib(0, gl.VERTEX_ATTRIB_ARRAY_ENABLED);
  function bind(slot: number, tex: WebGLTexture) {
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }
  let fresh = true;
  return (data: Float32Array) => {
    if (fresh) { data[13] = 0; fresh = false; }
    gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
    if (!wasEnabled) gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND);
    if (data[13] >= 0) {
      gl.viewport(0, 0, COLS, ROWS);
      bind(0, noise);
      bind(1, flow.tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, next.target);
      gl.useProgram(motion.program);
      gl.uniform1f(motion.flip, 1);
      gl.uniform4fv(motion.data, data);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const temp = flow; flow = next; next = temp;
      bind(1, flow.tex);
      gl.useProgram(transport.program);
      gl.uniform1f(transport.flip, 1);
      gl.uniform4fv(transport.data, data);
      const passes = data[13] === 0 ? 1 : 2;
      for (let axis = 0; axis < passes; axis++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, scratch.target);
        bind(2, mass.tex);
        gl.uniform1f(transport.axis, axis);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const swap = mass; mass = scratch; scratch = swap;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    }
    bind(2, mass.tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(display.program);
    gl.uniform4fv(display.data, data);
    gl.uniform1f(display.flip, -1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    if (!wasEnabled) gl.disableVertexAttribArray(0);
  };
}

export function createFogGL() {
  let context: WebGLRenderingContext | undefined, paint: ReturnType<typeof setup> | undefined;
  return (gl: WebGLRenderingContext, data: Float32Array) => {
    if (gl !== context) {
      context = gl;
      paint = undefined;
      try { paint = setup(gl); }
      catch (error) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.activeTexture(gl.TEXTURE0);
        console.warn("Cloudspire using software fog", error);
      }
    }
    paint?.(data);
    return Boolean(paint);
  };
}
