import { cloudField, DEEP, FIELD_SIZE, FINE, fogMesh, IMPULSES, ROLL } from "./cloudspire-field";

const vertex = `
attribute vec2 grid;
uniform vec4 fog[${IMPULSES + 2}];
varying mediump vec4 banks;
varying mediump vec4 wisps;
void main() {
  gl_Position = vec4(grid * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  vec2 p = grid * fog[0].xy;
  vec2 bend = vec2(0.);
  float clearAir = 0.;
  float rim = 0.;
  for(int i = 2; i < ${IMPULSES + 2}; ++i) {
    vec4 wake = fog[i];
    vec2 d = (p - wake.xy) * wake.z;
    float f = max(0., 1. - dot(d,d));
    float force = abs(wake.w) * f;
    clearAir = max(clearAir, force * f);
    rim = max(rim, force * (1. - f));
    bend += f * f * (vec2(-d.y, d.x) * wake.w * 86. - d * abs(wake.w) * 48.);
  }
  banks = vec4((p + bend * .38) / vec2(${DEEP[0]}.,${DEEP[1]}.), (p + bend) / vec2(${ROLL[0]}.,${ROLL[1]}.)) + vec4(fog[0].zw, fog[1].xy);
  wisps = vec4((p + bend * 1.32) / vec2(${FINE[0]}.,${FINE[1]}.) + fog[1].zw, clearAir, rim);
}`;

const fragment = `
precision mediump float;
uniform sampler2D clouds;
varying vec4 banks;
varying vec4 wisps;
void main() {
  vec4 deep = texture2D(clouds, banks.xy);
  vec4 roll = texture2D(clouds, banks.zw + (deep.gb - .5) * .16);
  vec4 fine = texture2D(clouds, wisps.xy + (roll.bg - .5) * .14 + (deep.gb - .5) * .19);
  float density = dot(vec3(deep.r, roll.r, fine.r), vec3(.56,.33,.11)) + wisps.w * .12;
  float bank = smoothstep(.31,.74,density);
  float filaments = roll.a * .46 + fine.a * .54;
  float light = clamp(.19 + density * .54 + filaments * .42 + (deep.a - .25) * .16, 0., 1.);
  vec3 color = mix(vec3(.49,.64,.85), vec3(1.,.992,.985), light);
  float opacity = (.54 * bank + .05 * fine.r + filaments * (.15 + .13 * bank)) * (1. - .65 * wisps.z);
  gl_FragColor = vec4(color * opacity, opacity);
}`;

function setup(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  if (!program) return null;
  function attach(stage: number, source: string) {
    const shader = gl.createShader(stage);
    if (!shader || !program) return;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, vertex);
  attach(gl.FRAGMENT_SHADER, fragment);
  gl.bindAttribLocation(program, 0, "grid");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("WildStat Cloudspire fog shader failed", gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  const vertices = gl.createBuffer(), indices = gl.createBuffer(), texture = gl.createTexture();
  if (!vertices || !indices || !texture) throw new Error("Cloudspire fog allocation failed");
  const mesh = fogMesh();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FIELD_SIZE, FIELD_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, cloudField());
  if (gl.getError() !== gl.NO_ERROR) throw new Error("Cloudspire fog upload failed");
  const location = gl.getUniformLocation(program, "fog[0]");
  const count = mesh.indices.length;
  // The terrain quad leaves only its position attribute enabled.
  const wasEnabled = gl.getVertexAttrib(0, gl.VERTEX_ATTRIB_ARRAY_ENABLED);
  return (data: Float32Array) => {
    gl.useProgram(program);
    gl.uniform4fv(location, data);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    if (!wasEnabled) gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.BLEND);
    if (!wasEnabled) gl.disableVertexAttribArray(0);
  };
}

export function createFogGL() {
  let context: WebGLRenderingContext | undefined, paint: ReturnType<typeof setup>;
  return (gl: WebGLRenderingContext, data: Float32Array) => {
    if (gl !== context) {
      paint = setup(gl);
      context = gl;
    }
    paint?.(data);
    return Boolean(paint);
  };
}
