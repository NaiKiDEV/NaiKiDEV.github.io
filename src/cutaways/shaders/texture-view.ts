import { BUFFER, type Gpu } from "./gpu.ts";
import { ink } from "./palette.ts";
import { Painter } from "./painter.ts";
import type { Backing } from "./pictures.ts";
import type { Box } from "./sheet.ts";

const CODE = `fn blended(p: vec2f, last: vec2i) -> vec3f {
  let at = vec2i(floor(p));
  let f = p - floor(p);
  let a = textureLoad(tex0, clamp(at, vec2i(0), last), 0).rgb;
  let b = textureLoad(tex0, clamp(at + vec2i(1, 0), vec2i(0), last), 0).rgb;
  let c = textureLoad(tex0, clamp(at + vec2i(0, 1), vec2i(0), last), 0).rgb;
  let d = textureLoad(tex0, clamp(at + vec2i(1, 1), vec2i(0), last), 0).rgb;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

fn picture(at_view: vec2f, screen: vec2f, scale: f32) -> vec4f {
  let size = vec2f(textureDimensions(tex0));
  var p = at_view;
  if (P.values[3].y > 0.5) {
    p = p - floor(p / size) * size;
  }
  if (p.x < 0.0 || p.y < 0.0 || p.x >= size.x || p.y >= size.y) {
    return vec4f(0.0);
  }
  let level = i32(P.values[3].x);
  let c = vec2i(p / size * vec2f(textureDimensions(tex0, level)));
  var color = vec4f(textureLoad(tex0, c, level).rgb, 1.0);
  if (P.values[3].z > 0.5) {
    color = vec4f(blended(p - 0.5, vec2i(size) - 1), 1.0);
  }
  let tile = P.values[0].xy;
  if (tile.x <= 0.0) {
    return color;
  }
  let at = vec2u(p / tile);
  let f = p / tile - vec2f(at);
  let rank = f32(data[at.x + at.y * u32(P.values[0].z)]);
  let line = P.values[1].y / (tile * scale);
  let edge = f.x < line.x || f.y < line.y;
  let shown = P.values[1].x - rank;
  if (rank == 0.0 || shown < 0.0) {
    return tint(P.values[2].rgb, select(0.1, 0.0, edge));
  }
  let fresh = clamp(1.0 - shown / max(P.values[1].z, 1.0), 0.0, 1.0);
  let base = over(tint(P.values[2].rgb, 0.55 * fresh), color);
  return base * select(1.0, 0.35, edge && P.values[1].w > 0.5);
}`;

export interface TextureLook {
  readonly size: readonly [number, number];
  readonly level?: number;
  readonly tile?: readonly [number, number];
  readonly across?: number;
  readonly revealed?: number;
  readonly fresh?: number;
  readonly grid?: boolean;
  readonly repeat?: boolean;
  readonly smooth?: boolean;
  readonly dpr: number;
}

export class TextureView {
  private readonly painter: Painter;
  private readonly none: GPUBuffer;

  private constructor(painter: Painter, none: GPUBuffer) {
    this.painter = painter;
    this.none = none;
  }

  static async create(gpu: Gpu, backing: Backing = {}): Promise<TextureView> {
    const painter = await Painter.create(gpu, { code: CODE, textures: ["float"], buffer: true, values: 4 }, backing);
    return new TextureView(painter, gpu.device.createBuffer({ size: 16, usage: BUFFER.STORAGE }));
  }

  begin(order: GPUBuffer | null): void {
    this.painter.begin();
    this.painter.feed(order ?? this.none);
  }

  draw(pass: GPURenderPassEncoder, box: Box, view: GPUTextureView, look: TextureLook, source?: Box): void {
    this.painter.draw(
      pass,
      box,
      source ?? { x: 0, y: 0, w: look.size[0], h: look.size[1] },
      [
        [look.tile?.[0] ?? 0, look.tile?.[1] ?? 0, look.across ?? 1, 0],
        [look.revealed ?? 1e9, look.dpr, look.fresh ?? 1, look.grid ? 1 : 0],
        ink("cyan"),
        [look.level ?? 0, look.repeat ? 1 : 0, look.smooth ? 1 : 0, 0],
      ],
      [view],
    );
  }

  flush(): void {
    this.painter.flush();
  }
}
