import { ink } from "../palette.ts";
import type { PainterSpec } from "../painter.ts";
import type { ResolvedScene } from "../preset.ts";
import type { Targets } from "./targets.ts";

export type PictureMode = "points" | "coverage" | "shaded" | "depth" | "layers" | "order" | "waves" | "holes" | "hidden";

const MODES: Record<PictureMode, number> = { points: 0, coverage: 3, shaded: 4, depth: 5, layers: 6, order: 8, waves: 9, holes: 10, hidden: 11 };

export const PICTURE_CODE: PainterSpec = {
  textures: ["float", "depth", "uint", "float", "uint", "uint", "uint"],
  values: 10,
  code: `fn inside(c: vec2i) -> bool {
  let size = vec2i(textureDimensions(tex0));
  return all(c >= vec2i(0)) && all(c < size);
}

fn tag_at(c: vec2i) -> u32 {
  return textureLoad(tex5, c, 0).x;
}

fn tile(f: vec2f, scale: f32) -> f32 {
  if (scale < 3.6 * P.values[2].w) {
    return 1.0;
  }
  let gap = 0.5 / scale * max(1.0, P.values[2].w);
  let edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
  return select(0.0, 1.0, edge > gap);
}

fn coverage(c: vec2i, f: vec2f, scale: f32, screen: vec2f) -> vec4f {
  let tag = tag_at(c);
  let centre = length(f - 0.5) * scale;
  if (tag == 0u) {
    if (scale < 3.0) {
      return vec4f(0.0);
    }
    return tint(P.values[4].rgb, 0.17 * clamp(P.values[2].w * 0.75 - centre + 0.5, 0.0, 1.0));
  }
  let id = tag >> 1u;
  let front = (tag & 1u) == 1u;
  let step = f32((id * 7u) % 5u) * 0.055;
  var o = tint(P.values[4].rgb, 0.24 + step);
  if (!front) {
    o = tint(P.values[9].rgb, 0.2 + step);
    o = over(tint(P.values[9].rgb, 0.4 * hatch(screen, 4.0 * P.values[2].w, 1.0 * P.values[2].w)), o);
  }
  if (P.values[0].w > 0.5 && f32(id) == P.values[0].w) {
    o = tint(P.values[6].rgb, 0.62);
  }
  return o * tile(f, scale);
}

fn shaded(c: vec2i, f: vec2f, scale: f32) -> vec4f {
  let s = textureLoad(tex3, c, 0);
  if (textureLoad(tex4, c, 0).x == 0u) {
    return vec4f(0.0);
  }
  return vec4f(s.rgb, 1.0) * tile(f, scale);
}

fn view_depth(d: f32) -> f32 {
  let near = P.values[1].x;
  let far = P.values[1].y;
  let z = near * far / max(far - d * (far - near), 0.0001);
  return clamp((z - P.values[1].z) / (P.values[1].w - P.values[1].z), 0.0, 1.0);
}

fn depths(c: vec2i, f: vec2f, scale: f32, screen: vec2f) -> vec4f {
  let total = textureLoad(tex4, c, 0).x;
  let passed = textureLoad(tex2, c, 0).x;
  if (total == 0u) {
    return vec4f(0.0);
  }
  let d = textureLoad(tex1, c, 0);
  var o = vec4f(P.values[4].rgb * (0.9 - 0.74 * view_depth(d)), 1.0);
  if (d >= 1.0) {
    o = tint(P.values[4].rgb, 0.12);
  }
  if (total > passed) {
    let lines = hatch(screen, 4.0 * P.values[2].w, 1.5 * P.values[2].w);
    o = over(tint(P.values[5].rgb, 0.3 + 0.7 * lines), o);
  }
  return o * tile(f, scale);
}

fn layers(c: vec2i, f: vec2f, scale: f32, whole: f32) -> vec4f {
  let count = f32(textureLoad(tex2, c, 0).x);
  let q = abs(f - 0.5);
  let far = mix(length(q), max(q.x, q.y), whole);
  let reach = mix(min(0.5, 0.17 + 0.1 * count), 0.5 + 0.5 / scale, whole);
  let color = textureLoad(tex0, c, 0).rgb;
  if (count == 0.0) {
    return vec4f(color, 1.0) * whole * tile(f, scale);
  }
  return vec4f(color, 1.0) * clamp((reach - far) * scale + 0.5, 0.0, 1.0) * mix(1.0, tile(f, scale), whole);
}

fn ordered(c: vec2i, f: vec2f, scale: f32) -> vec4f {
  let w = textureLoad(tex6, c, 0);
  if (w.x == 0u) {
    return vec4f(0.0);
  }
  let shown = f32(w.x) <= P.values[0].y * f32(P.values[3].w);
  let far = length(f - 0.5);
  let color = textureLoad(tex3, c, 0).rgb;
  let reach = select(0.12, 0.44, shown);
  let a = clamp((reach - far) * scale + 0.5, 0.0, 1.0);
  return select(tint(P.values[4].rgb, 0.4 * a), vec4f(color, 1.0) * a, shown);
}

fn wave_key(c: vec2i) -> u32 {
  if (!inside(c)) {
    return 0u;
  }
  return textureLoad(tex6, c, 0).y;
}

fn waves(c: vec2i, f: vec2f, scale: f32, screen: vec2f) -> vec4f {
  let w = textureLoad(tex6, c, 0);
  if (w.y == 0u) {
    return vec4f(0.0);
  }
  let mask = (w.z >> 16u) & 15u;
  let side = (w.z >> 20u) & 15u;
  let tone = select(P.values[7].rgb, P.values[8].rgb, side == 1u);
  var o = tint(tone, 0.6);
  if (mask == 3u) {
    o = over(tint(P.values[5].rgb, 0.95 * hatch(screen, 4.0 * P.values[2].w, 1.25 * P.values[2].w)), o);
  }
  let line = 0.65 * P.values[2].w / scale;
  let picked = w.y == u32(P.values[3].z);
  var edge = false;
  edge = edge || (f.x < line && wave_key(c + vec2i(-1, 0)) != w.y);
  edge = edge || (f.x > 1.0 - line && wave_key(c + vec2i(1, 0)) != w.y);
  edge = edge || (f.y < line && wave_key(c + vec2i(0, -1)) != w.y);
  edge = edge || (f.y > 1.0 - line && wave_key(c + vec2i(0, 1)) != w.y);
  if (picked) {
    o = tint(P.values[6].rgb, 0.92);
  }
  if (edge) {
    o = vec4f(0.05, 0.055, 0.065, 1.0);
  }
  return o;
}

fn picture(p: vec2f, screen: vec2f, scale: f32) -> vec4f {
  let c = vec2i(floor(p));
  if (!inside(c)) {
    return vec4f(0.0);
  }
  let f = fract(p);
  let mode = i32(P.values[0].x);
  let under = P.values[0].z;
  if (mode == 3) {
    return coverage(c, f, scale, screen);
  }
  if (mode == 4) {
    let s = shaded(c, f, scale);
    return over(s, coverage(c, f, scale, screen) * under);
  }
  if (mode == 5) {
    return depths(c, f, scale, screen);
  }
  if (mode == 6) {
    return layers(c, f, scale, P.values[0].y) * (1.0 - P.values[2].x);
  }
  if (mode == 8) {
    return ordered(c, f, scale);
  }
  if (mode == 9) {
    return waves(c, f, scale, screen);
  }
  let passed = textureLoad(tex2, c, 0).x;
  if (mode == 10 && tag_at(c) != 0u && passed == 0u) {
    return tint(P.values[5].rgb, 0.12 + 0.7 * hatch(screen, 5.0 * P.values[2].w, 1.2 * P.values[2].w));
  }
  let total = textureLoad(tex4, c, 0).x;
  if (mode == 11 && total > passed) {
    let lost = f32(total - passed);
    return tint(P.values[5].rgb, 0.95 * hatch(screen, 7.0 * P.values[2].w, (0.4 + 0.62 * lost) * P.values[2].w)) * (1.0 - P.values[2].x);
  }
  return vec4f(0.0);
}`,
};

export interface PictureLook {
  readonly mode: PictureMode;
  readonly dpr: number;
  readonly amount?: number;
  readonly under?: number;
  readonly triangle?: number;
  readonly wave?: number;
  readonly count?: number;
  readonly depths?: readonly [number, number];
  readonly alpha?: number;
}

export function pictureValues(look: PictureLook, scene: ResolvedScene): number[][] {
  const { near, far } = scene.camera;
  const [low, high] = look.depths ?? [near, far];
  return [
    [MODES[look.mode], look.amount ?? 0, look.under ?? 0, (look.triangle ?? -1) + 1],
    [near, far, low, high],
    [1 - (look.alpha ?? 1), 0, 0, look.dpr],
    [0, 0, look.wave ?? 0, look.count ?? 0],
    ink("text"),
    ink("coral"),
    ink("cyan"),
    ink("sand"),
    ink("blue"),
    ink("violet"),
  ];
}

export function pictureTextures(color: Targets, waves: GPUTextureView, parts: { shade?: Targets; tags?: Targets; passed?: Targets; total?: Targets } = {}): GPUTextureView[] {
  const passed = parts.passed ?? color;
  return [color.colorView, passed.passed.depth, passed.passed.stencil, (parts.shade ?? color).shadeView, (parts.total ?? parts.shade ?? color).total.stencil, (parts.tags ?? color).tagsView, waves];
}
