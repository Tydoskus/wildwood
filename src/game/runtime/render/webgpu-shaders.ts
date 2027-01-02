/**
 * WGSL shaders for WildStat's unified single-pass WebGPU world renderer:
 * 1. Ground tile array (1 instanced draw call for all visible 640x640 static tiles)
 * 2. Instanced rotated sprites (Lava Lake rocks & projectiles, expanded in vertex shader)
 * 3. Instanced color quads (particles, expanded in vertex shader)
 * 4. Multi-texture world sprite & NanoVG stencil path pass (up to 8 textures + both samplers per draw)
 */

/** Max distinct textures bound simultaneously in one multi-texture sprite draw call. */
export const WEBGPU_SPRITE_TEXTURE_SLOTS = 8;

export const GROUND_TILE_WGSL = /* wgsl */ `
struct FrameUniform {
  resolution: vec2<f32>,
  _pad: vec2<f32>,
};

struct TileInstance {
  rect: vec4<f32>,
  layer: u32,
  _p0: u32,
  _p1: u32,
  _p2: u32,
};

@group(0) @binding(0) var<uniform> u_frame: FrameUniform;
@group(0) @binding(1) var<storage, read> u_tiles: array<TileInstance>;
@group(0) @binding(2) var u_sampler: sampler;
@group(0) @binding(3) var u_textures: texture_2d_array<f32>;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) @interpolate(flat) layer: u32,
};

const CORNERS = array<vec2<f32>, 6>(
  vec2<f32>(0.0, 0.0),
  vec2<f32>(1.0, 0.0),
  vec2<f32>(0.0, 1.0),
  vec2<f32>(0.0, 1.0),
  vec2<f32>(1.0, 0.0),
  vec2<f32>(1.0, 1.0),
);

@vertex
fn vs_main(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VsOut {
  let tile = u_tiles[ii];
  let corner = CORNERS[vi];
  let screen = select(tile.rect.xy, tile.rect.zw, corner > vec2<f32>(0.5));
  let clip = screen / u_frame.resolution * 2.0 - 1.0;
  var out: VsOut;
  out.pos = vec4<f32>(clip.x, -clip.y, 0.0, 1.0);
  out.uv = corner;
  out.layer = tile.layer;
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  return textureSampleLevel(u_textures, u_sampler, in.uv, i32(in.layer), 0.0);
}
`;

export const INSTANCED_SPRITE_WGSL = /* wgsl */ `
struct FrameUniform {
  resolution: vec2<f32>,
  _pad: vec2<f32>,
};

struct SpriteInstance {
  rect: vec4<f32>,
  rotation: f32,
  tex_slot: u32,
  _p0: u32,
  _p1: u32,
};

@group(0) @binding(0) var<uniform> u_frame: FrameUniform;
@group(0) @binding(1) var<storage, read> u_sprites: array<SpriteInstance>;
@group(0) @binding(2) var u_sampler: sampler;
@group(1) @binding(0) var t0: texture_2d<f32>;
@group(1) @binding(1) var t1: texture_2d<f32>;
@group(1) @binding(2) var t2: texture_2d<f32>;
@group(1) @binding(3) var t3: texture_2d<f32>;
@group(1) @binding(4) var t4: texture_2d<f32>;
@group(1) @binding(5) var t5: texture_2d<f32>;
@group(1) @binding(6) var t6: texture_2d<f32>;
@group(1) @binding(7) var t7: texture_2d<f32>;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) @interpolate(flat) tex_slot: u32,
};

const CORNERS = array<vec2<f32>, 6>(
  vec2<f32>(0.0, 0.0),
  vec2<f32>(1.0, 0.0),
  vec2<f32>(0.0, 1.0),
  vec2<f32>(0.0, 1.0),
  vec2<f32>(1.0, 0.0),
  vec2<f32>(1.0, 1.0),
);

@vertex
fn vs_main(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VsOut {
  let s = u_sprites[ii];
  let corner = CORNERS[vi];
  var screen: vec2<f32>;
  if (s.rotation == 0.0) {
    screen = s.rect.xy + corner * s.rect.zw;
  } else {
    let half = s.rect.zw * 0.5;
    let center = s.rect.xy + half;
    let local = (corner - 0.5) * s.rect.zw;
    let c = cos(s.rotation);
    let sn = sin(s.rotation);
    screen = center + vec2<f32>(local.x * c - local.y * sn, local.x * sn + local.y * c);
  }
  let clip = screen / u_frame.resolution * 2.0 - 1.0;
  var out: VsOut;
  out.pos = vec4<f32>(clip.x, -clip.y, 0.0, 1.0);
  out.uv = corner;
  out.tex_slot = s.tex_slot;
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  switch (in.tex_slot) {
    case 0u: { return textureSampleLevel(t0, u_sampler, in.uv, 0.0); }
    case 1u: { return textureSampleLevel(t1, u_sampler, in.uv, 0.0); }
    case 2u: { return textureSampleLevel(t2, u_sampler, in.uv, 0.0); }
    case 3u: { return textureSampleLevel(t3, u_sampler, in.uv, 0.0); }
    case 4u: { return textureSampleLevel(t4, u_sampler, in.uv, 0.0); }
    case 5u: { return textureSampleLevel(t5, u_sampler, in.uv, 0.0); }
    case 6u: { return textureSampleLevel(t6, u_sampler, in.uv, 0.0); }
    default: { return textureSampleLevel(t7, u_sampler, in.uv, 0.0); }
  }
}
`;

export const COLOR_QUAD_WGSL = /* wgsl */ `
struct FrameUniform {
  resolution: vec2<f32>,
  _pad: vec2<f32>,
};

struct ColorQuad {
  rect: vec4<f32>,
  color: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u_frame: FrameUniform;
@group(0) @binding(1) var<storage, read> u_quads: array<ColorQuad>;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) color: vec4<f32>,
};

const CORNERS = array<vec2<f32>, 6>(
  vec2<f32>(0.0, 0.0),
  vec2<f32>(1.0, 0.0),
  vec2<f32>(0.0, 1.0),
  vec2<f32>(0.0, 1.0),
  vec2<f32>(1.0, 0.0),
  vec2<f32>(1.0, 1.0),
);

@vertex
fn vs_main(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VsOut {
  let q = u_quads[ii];
  let screen = q.rect.xy + CORNERS[vi] * q.rect.zw;
  let clip = screen / u_frame.resolution * 2.0 - 1.0;
  var out: VsOut;
  out.pos = vec4<f32>(clip.x, -clip.y, 0.0, 1.0);
  out.color = q.color;
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  return in.color;
}
`;

/**
 * Multi-texture recorded sprite, procedural portal, live Galaxy material,
 * biome grading, wind-sway foliage, and stencil-path pass.
 *
 * QuadMeta.flags bit layout:
 * - bits 0..2: texture slot (0..7)
 * - bit 3:     sampler (0 = nearest, 1 = linear)
 * - bits 4..6: mode (0 = texture/solid, 1 = radial ramp, 2 = antialiased circle/ring,
 *                    3 = linear ramp, 4 = procedural portal vortex, 5 = Galaxy cosmic parallax,
 *                    6 = Diamond Galaxy cosmic parallax, 7 = solid rectangle or ellipse)
 * - bit 7:     wind sway (sways top two corners of foliage sprites in vertex shader)
 * - bit 8:     skip biome color grading (HUD/text/glows)
 * - bit 9:     straight alpha (1 if texture needs rgb *= a; 0 for premultiplied)
 *
 * Bit 10 selects a packed HUD region (hud-instances.ts). Ordinary instances
 * store their dense vertex-buffer quad index in the upper 16 bits.
 */
export const WORLD_SPRITE_WGSL = /* wgsl */ `
struct PassUniform {
  resolution: vec2<f32>,
  time: f32,
  zoom: f32,
  camera: vec2<f32>,
  dpr: f32,
  wind_enabled: f32,
  biome_tint: vec4<f32>,
};

struct SpriteVertex {
  pos_uv: vec4<f32>,
  tint: vec4<f32>,
};

struct QuadMeta {
  flags: u32,
  param0: u32,
  param1: u32,
  param2: f32,
};

@group(0) @binding(0) var<uniform> u_pass: PassUniform;
@group(0) @binding(1) var<storage, read> u_vertices: array<SpriteVertex>;
@group(0) @binding(2) var<storage, read> u_meta: array<QuadMeta>;
@group(0) @binding(3) var s_nearest: sampler;
@group(0) @binding(4) var s_linear: sampler;

@group(1) @binding(0) var t0: texture_2d<f32>;
@group(1) @binding(1) var t1: texture_2d<f32>;
@group(1) @binding(2) var t2: texture_2d<f32>;
@group(1) @binding(3) var t3: texture_2d<f32>;
@group(1) @binding(4) var t4: texture_2d<f32>;
@group(1) @binding(5) var t5: texture_2d<f32>;
@group(1) @binding(6) var t6: texture_2d<f32>;
@group(1) @binding(7) var t7: texture_2d<f32>;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) tint: vec4<f32>,
  @location(2) @interpolate(flat) flags: u32,
  @location(3) @interpolate(flat) param0: f32,
  @location(4) @interpolate(flat) param1: f32,
  @location(5) @interpolate(flat) param2: f32,
};

const QUAD_CORNERS = array<u32, 6>(0u, 1u, 2u, 2u, 1u, 3u);

@vertex
fn vs_main(@builtin(vertex_index) vi: u32, @builtin(instance_index) instance: u32) -> VsOut {
  let m = u_meta[instance];
  let corner = QUAD_CORNERS[vi];
  var out: VsOut;
  if ((m.flags & 1024u) != 0u) {
    let xy = bitcast<i32>(m.param0);
    let origin = vec2f(f32((xy << 16u) >> 16u), f32(xy >> 16u));
    let size = vec2f(f32((m.flags >> 11u) & 2047u) + 1.0, f32(m.flags >> 22u) + 1.0);
    let delta = size * vec2f(f32(corner & 1u), f32(corner >> 1u));
    let src = vec2u(m.param1 & 65535u, m.param1 >> 16u);
    let uv_scale = vec2f(src >> vec2u(12u)) * (1.0 / 1024.0);
    let clip_xy = (origin + delta) / u_pass.resolution * 2.0 - 1.0;
    out.pos = vec4f(clip_xy.x, -clip_xy.y, 0.0, 1.0);
    out.uv = (vec2f(src & vec2u(4095u)) + delta) * uv_scale;
    out.tint = vec4f(m.param2);
    out.flags = m.flags & 1023u;
    return out;
  }
  let quad_index = m.flags >> 16u;
  let v = u_vertices[quad_index * 4u + corner];
  var param0 = bitcast<f32>(m.param0);
  var param1 = bitcast<f32>(m.param1);
  var screen = v.pos_uv.xy;
  if ((m.flags & 128u) != 0u && u_pass.wind_enabled > 0.5 && (corner == 0u || corner == 1u)) {
    let t = u_pass.time;
    let sway = (sin(t * 1.75 + param1) + sin(t * 3.15 + param1 * 1.7) * 0.35) * param0;
    screen.x = screen.x + sway * u_pass.zoom * u_pass.dpr;
  }
  let clip = screen / u_pass.resolution * 2.0 - 1.0;
  let mode = (m.flags >> 4u) & 7u;
  if (mode == 5u || mode == 6u) {
    // Pass zoom-invariant world-space quad size so Galaxy/Diamond Galaxy runs in item-local UV space
    // instead of sampling world coordinates (which looked like a window into a stationary backdrop while walking).
    let v0 = u_vertices[quad_index * 4u + 0u];
    let v1 = u_vertices[quad_index * 4u + 1u];
    let v2 = u_vertices[quad_index * 4u + 2u];
    let world_scale = max(u_pass.dpr * u_pass.zoom, 0.001);
    param0 = length(v1.pos_uv.xy - v0.pos_uv.xy) / world_scale;
    param1 = length(v2.pos_uv.xy - v0.pos_uv.xy) / world_scale;
  }
  out.pos = vec4<f32>(clip.x, -clip.y, 0.0, 1.0);
  out.uv = v.pos_uv.zw;
  out.tint = v.tint;
  out.flags = m.flags & 1023u;
  out.param0 = param0;
  out.param1 = param1;
  out.param2 = m.param2;
  return out;
}

fn sample_slot(slot: u32, smooth_filter: bool, uv: vec2<f32>) -> vec4<f32> {
  if (smooth_filter) {
    switch (slot) {
      case 0u: { return textureSampleLevel(t0, s_linear, uv, 0.0); }
      case 1u: { return textureSampleLevel(t1, s_linear, uv, 0.0); }
      case 2u: { return textureSampleLevel(t2, s_linear, uv, 0.0); }
      case 3u: { return textureSampleLevel(t3, s_linear, uv, 0.0); }
      case 4u: { return textureSampleLevel(t4, s_linear, uv, 0.0); }
      case 5u: { return textureSampleLevel(t5, s_linear, uv, 0.0); }
      case 6u: { return textureSampleLevel(t6, s_linear, uv, 0.0); }
      default: { return textureSampleLevel(t7, s_linear, uv, 0.0); }
    }
  }
  switch (slot) {
    case 0u: { return textureSampleLevel(t0, s_nearest, uv, 0.0); }
    case 1u: { return textureSampleLevel(t1, s_nearest, uv, 0.0); }
    case 2u: { return textureSampleLevel(t2, s_nearest, uv, 0.0); }
    case 3u: { return textureSampleLevel(t3, s_nearest, uv, 0.0); }
    case 4u: { return textureSampleLevel(t4, s_nearest, uv, 0.0); }
    case 5u: { return textureSampleLevel(t5, s_nearest, uv, 0.0); }
    case 6u: { return textureSampleLevel(t6, s_nearest, uv, 0.0); }
    default: { return textureSampleLevel(t7, s_nearest, uv, 0.0); }
  }
}

fn hash21(p: vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(123.34, 456.21));
  q = q + vec2<f32>(dot(q, q + vec2<f32>(45.32, 45.32)));
  return fract(q.x * q.y);
}

fn value_noise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2<f32>(1.0, 0.0));
  let c = hash21(i + vec2<f32>(0.0, 1.0));
  let d = hash21(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbm2(p: vec2<f32>) -> f32 {
  let n1 = value_noise(p);
  let n2 = value_noise(p * 2.07 + vec2<f32>(11.3, 5.7));
  let n3 = value_noise(p * 4.11 + vec2<f32>(23.1, 17.9));
  return n1 * 0.56 + n2 * 0.30 + n3 * 0.14;
}

fn star_layer(p: vec2<f32>, t: f32, diamond: bool) -> f32 {
  let cell = floor(p);
  let local = fract(p) - vec2<f32>(0.5, 0.5);
  let rnd = hash21(cell);
  if (rnd < 0.78) { return 0.0; }
  let offset = vec2<f32>(hash21(cell + vec2<f32>(7.1, 3.3)) - 0.5, hash21(cell + vec2<f32>(2.9, 9.7)) - 0.5) * 0.52;
  let d = local - offset;
  let twinkle = 0.58 + 0.42 * sin(t * (2.2 + rnd * 3.0) + rnd * 42.0);
  if (diamond) {
    let manhattan = abs(d.x) + abs(d.y);
    let spark = smoothstep(0.20, 0.02, manhattan);
    let cross = smoothstep(0.032, 0.0, min(abs(d.x), abs(d.y))) * smoothstep(0.32, 0.0, length(d));
    return (spark + cross * 0.85) * twinkle;
  }
  let dot_star = smoothstep(0.14, 0.02, length(d));
  let glint = smoothstep(0.026, 0.0, min(abs(d.x), abs(d.y))) * smoothstep(0.24, 0.0, length(d)) * 0.55;
  return (dot_star + glint) * twinkle;
}

fn portal_vortex_color(uv: vec2<f32>, tint: vec4<f32>, is_void: bool, phase: f32) -> vec4<f32> {
  let p = (uv - vec2<f32>(0.5, 0.52)) * vec2<f32>(2.0, 2.0);
  let r = length(p * vec2<f32>(1.04, 0.92));
  let angle = atan2(p.y, p.x);
  let t = u_pass.time;
  // Sample wobble noise in rotated Cartesian coordinates (never raw atan2) so there is zero
  // branch-cut seam along the negative X-axis.
  let spin = t * 0.36 + phase;
  let cs = cos(spin);
  let sn = sin(spin);
  let rp = vec2<f32>(p.x * cs - p.y * sn, p.x * sn + p.y * cs);
  let wobble = value_noise(rp * 2.5 + vec2<f32>(phase, -t * 0.45)) * 0.52;
  let twist = angle + 4.2 / (r + 0.30) - t * 0.85 + phase;
  let arm1 = 0.5 + 0.5 * sin(twist * 3.0 + wobble * 3.0);
  let arm2 = 0.5 + 0.5 * sin(twist * 5.0 - r * 5.0 + t * 0.62);
  let wisp = pow(clamp(arm1 * 0.65 + arm2 * 0.35, 0.0, 1.0), 1.55);
  let core = smoothstep(0.08, 0.54, r);
  let rim = smoothstep(0.60, 0.98, r) * 0.55;
  let bottom_fade = smoothstep(1.0, 0.88, uv.y);
  let side_fade = smoothstep(0.0, 0.03, uv.x) * smoothstep(1.0, 0.97, uv.x);
  // Keep 100% opaque across the entire inner arch opening while clipping the outer top corners behind the keystone.
  let top_arch = select(1.0, smoothstep(1.18, 1.02, length((uv - vec2<f32>(0.5, 0.45)) * vec2<f32>(2.0, 2.0))), uv.y < 0.45);
  let mask = bottom_fade * side_fade * top_arch;
  let base = tint.rgb / max(tint.a, 0.001);
  var rgb: vec3<f32>;
  if (is_void) {
    let deep = vec3<f32>(0.03, 0.03, 0.06);
    let mist = vec3<f32>(0.58, 0.54, 0.72);
    let bright = vec3<f32>(0.90, 0.88, 0.98);
    rgb = mix(deep, mist, wisp * core * 0.85) + bright * pow(wisp, 3.0) * core * 0.65 + mist * rim * 0.38;
  } else {
    let deep = base * 0.14;
    let bright = mix(base, vec3<f32>(1.0, 1.0, 1.0), 0.72);
    rgb = mix(deep, base, (0.28 + wisp * 0.72) * core) + bright * (pow(wisp, 2.8) * core * 0.85 + rim * 0.45);
  }
  let alpha = clamp(mask * tint.a, 0.0, 1.0);
  return vec4<f32>(rgb * alpha, alpha);
}

fn galaxy_material(texel: vec4<f32>, uv: vec2<f32>, quad_size: vec2<f32>, tint: vec4<f32>, diamond: bool) -> vec4<f32> {
  if (texel.a < 0.01) { return vec4<f32>(0.0); }
  let base_rgb = texel.rgb / max(texel.a, 0.001);
  let lum = dot(base_rgb, vec3<f32>(0.299, 0.587, 0.114));
  let outline_mask = smoothstep(0.14, 0.27, lum);
  let t = u_pass.time;
  // Sample in item-local UV space scaled by the sprite's zoom-invariant world size so the cosmos
  // rides on each armor/weapon piece while drifting over time instead of sliding with player movement.
  let local_pos = (uv * quad_size + quad_size * 0.07) * 0.032;
  let n_a = fbm2(local_pos + vec2<f32>(t * 0.07, t * 0.03));
  let n_b = fbm2(local_pos * 1.65 + vec2<f32>(-t * 0.09, t * 0.05) + vec2<f32>(4.2, 8.7));
  let s1 = star_layer(local_pos * 3.1 + vec2<f32>(t * 0.18, -t * 0.07), t, diamond);
  let s2 = star_layer(local_pos * 5.2 + vec2<f32>(-t * 0.12, t * 0.11), t * 1.3, diamond);
  var cosmic: vec3<f32>;
  if (diamond) {
    let deep = vec3<f32>(0.04, 0.15, 0.28);
    let mid = vec3<f32>(0.24, 0.58, 0.88);
    let cyan = vec3<f32>(0.58, 0.88, 1.0);
    let prism = vec3<f32>(0.85, 0.96, 1.0);
    cosmic = mix(deep, mid, smoothstep(0.25, 0.78, n_a));
    cosmic = mix(cosmic, cyan, smoothstep(0.45, 0.82, n_b) * 0.78);
    cosmic = cosmic + prism * (s1 * 1.05 + s2 * 0.85) + cyan * smoothstep(0.58, 0.92, lum) * 0.26;
  } else {
    let deep = vec3<f32>(0.02, 0.02, 0.09);
    let indigo = vec3<f32>(0.22, 0.16, 0.62);
    let magenta = vec3<f32>(0.82, 0.24, 0.78);
    let cyan = vec3<f32>(0.20, 0.64, 0.94);
    cosmic = mix(deep, indigo, smoothstep(0.22, 0.72, n_a));
    cosmic = mix(cosmic, magenta, smoothstep(0.46, 0.82, n_b) * 0.82);
    cosmic = mix(cosmic, cyan, smoothstep(0.58, 0.86, n_a * n_b * 1.9) * 0.65);
    cosmic = cosmic + vec3<f32>(0.96, 0.92, 1.0) * (s1 * 0.95 + s2 * 0.75) + vec3<f32>(0.66, 0.70, 1.0) * smoothstep(0.58, 0.92, lum) * 0.18;
  }
  let shaded = cosmic * (0.58 + lum * 0.62);
  let final_rgb = mix(base_rgb, shaded, outline_mask);
  let alpha = texel.a * tint.a;
  return vec4<f32>(final_rgb * alpha, alpha);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let slot = in.flags & 7u;
  let smooth_filter = (in.flags & 8u) != 0u;
  let mode = (in.flags >> 4u) & 7u;
  let skip_grade = (in.flags & 256u) != 0u;
  let straight = (in.flags & 512u) != 0u;

  if (mode == 4u) {
    return portal_vortex_color(in.uv, in.tint, in.param0 > 0.5, in.param1);
  }
  if (mode == 5u || mode == 6u) {
    let raw = sample_slot(slot, smooth_filter, in.uv);
    return galaxy_material(raw, in.uv, vec2<f32>(in.param0, in.param1), in.tint, mode == 6u);
  }

  var texel: vec4<f32>;
  if (mode == 7u) {
    let half_size = vec2<f32>(in.param0, in.param1);
    if (in.param2 > 0.5) {
      // Signed distance near the ellipse edge from its implicit gradient.
      let q = in.uv / half_size;
      let distance_px = (1.0 - dot(q, q)) / max(2.0 * length(q / half_size), 0.000001);
      texel = vec4<f32>(clamp(distance_px + 0.5, 0.0, 1.0));
    } else {
      let area = clamp(half_size - abs(in.uv) + vec2<f32>(0.5), vec2<f32>(0.0), min(2.0 * half_size, vec2<f32>(1.0)));
      texel = vec4<f32>(area.x * area.y);
    }
  } else if (mode == 3u) {
    let ramp_u = (clamp(in.uv.x, 0.0, 1.0) * 255.0 + 0.5) / 256.0;
    texel = sample_slot(slot, true, vec2<f32>(ramp_u, 0.5));
  } else if (mode == 2u) {
    let d = length(in.uv);
    var coverage = clamp((1.0 - d) / in.param1 + 0.5, 0.0, 1.0);
    if (in.param0 > 0.0) {
      coverage = coverage * clamp((d - in.param0) / in.param1 + 0.5, 0.0, 1.0);
    }
    texel = vec4<f32>(coverage);
  } else if (mode == 1u) {
    let t = clamp((length(in.uv) - in.param0) / (1.0 - in.param0), 0.0, 1.0);
    let ramp_u = (t * 255.0 + 0.5) / 256.0;
    texel = sample_slot(slot, true, vec2<f32>(ramp_u, 0.5));
  } else {
    texel = sample_slot(slot, smooth_filter, in.uv);
    if (straight) {
      texel = vec4<f32>(texel.rgb * texel.a, texel.a);
    }
    if (!skip_grade && u_pass.biome_tint.a > 0.001) {
      let strength = min(0.32, u_pass.biome_tint.a * (1.0 + in.param2));
      let grade = mix(vec3<f32>(1.0, 1.0, 1.0), u_pass.biome_tint.rgb, strength);
      texel = vec4<f32>(texel.rgb * grade, texel.a);
    }
  }
  return texel * in.tint;
}
`;
