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
  let screen = tile.rect.xy + corner * tile.rect.zw;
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
 * Multi-texture recorded sprite & stencil-path pass.
 *
 * QuadMeta.flags bit layout:
 * - bits 0..2: texture slot (0..7)
 * - bit 3:     sampler (0 = nearest, 1 = linear)
 * - bits 4..5: mode (0 = texture/solid, 1 = radial ramp, 2 = antialiased circle/ring, 3 = linear ramp)
 * - bit 6:     straight alpha (1 if texture needs rgb *= a; 0 for premultiplied)
 *
 * Pulls vertices directly from recording.vertices (4 vertices/quad, 8 floats/vertex)
 * with no index buffer, supporting > 65k quads cleanly.
 */
export const WORLD_SPRITE_WGSL = /* wgsl */ `
struct PassUniform {
  resolution: vec2<f32>,
  _pad: vec2<f32>,
};

struct SpriteVertex {
  pos_uv: vec4<f32>,
  tint: vec4<f32>,
};

struct QuadMeta {
  flags: u32,
  inner: f32,
  feather: f32,
  _pad: f32,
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
  @location(3) @interpolate(flat) inner: f32,
  @location(4) @interpolate(flat) feather: f32,
};

const QUAD_CORNERS = array<u32, 6>(0u, 1u, 2u, 2u, 1u, 3u);

@vertex
fn vs_main(@builtin(vertex_index) vi: u32) -> VsOut {
  let quad_index = vi / 6u;
  let corner = QUAD_CORNERS[vi % 6u];
  let v = u_vertices[quad_index * 4u + corner];
  let m = u_meta[quad_index];
  let clip = v.pos_uv.xy / u_pass.resolution * 2.0 - 1.0;
  var out: VsOut;
  out.pos = vec4<f32>(clip.x, -clip.y, 0.0, 1.0);
  out.uv = v.pos_uv.zw;
  out.tint = v.tint;
  out.flags = m.flags;
  out.inner = m.inner;
  out.feather = m.feather;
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

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let slot = in.flags & 7u;
  let smooth_filter = (in.flags & 8u) != 0u;
  let mode = (in.flags >> 4u) & 3u;
  let straight = (in.flags & 64u) != 0u;

  var texel: vec4<f32>;
  if (mode == 3u) {
    let ramp_u = (clamp(in.uv.x, 0.0, 1.0) * 255.0 + 0.5) / 256.0;
    texel = sample_slot(slot, true, vec2<f32>(ramp_u, 0.5));
  } else if (mode == 2u) {
    let d = length(in.uv);
    var coverage = clamp((1.0 - d) / in.feather + 0.5, 0.0, 1.0);
    if (in.inner > 0.0) {
      coverage = coverage * clamp((d - in.inner) / in.feather + 0.5, 0.0, 1.0);
    }
    texel = vec4<f32>(coverage);
  } else if (mode == 1u) {
    let t = clamp((length(in.uv) - in.inner) / (1.0 - in.inner), 0.0, 1.0);
    let ramp_u = (t * 255.0 + 0.5) / 256.0;
    texel = sample_slot(slot, true, vec2<f32>(ramp_u, 0.5));
  } else {
    texel = sample_slot(slot, smooth_filter, in.uv);
    if (straight) {
      texel = vec4<f32>(texel.rgb * texel.a, texel.a);
    }
  }
  return texel * in.tint;
}
`;
