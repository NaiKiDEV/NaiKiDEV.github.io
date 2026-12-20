import type { Entity } from "./entity.ts";
import { C, H, W } from "./scene.ts";
import type { World } from "./world.ts";
import { palette, type Palette } from "./palette.ts";

export interface WorldPaint {
  readonly world: World;
  readonly selected: Entity | null;
  readonly ghost: { x: number; y: number } | null;
  readonly visited: ReadonlyMap<Entity, number> | null;
  readonly focusTypes: ReadonlySet<number>;
  readonly hovered: Entity | null;
}

export class WorldView {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private colors: Palette;
  private scale = 1;
  private ox = 0;
  private oy = 0;
  private width = 0;
  private height = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D context");
    this.ctx = ctx;
    this.colors = palette();
  }

  resize(): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (w === this.canvas.width && h === this.canvas.height) return false;
    this.canvas.width = w;
    this.canvas.height = h;
    this.width = rect.width;
    this.height = rect.height;
    this.scale = Math.min(rect.width / W, rect.height / H);
    this.ox = (rect.width - W * this.scale) / 2;
    this.oy = (rect.height - H * this.scale) / 2;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.colors = palette();
    return true;
  }

  private sx(x: number): number {
    return this.ox + x * this.scale;
  }

  private sy(y: number): number {
    return this.oy + y * this.scale;
  }

  draw(p: WorldPaint): void {
    const { ctx, colors } = this;
    const s = this.scale;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.ox, this.oy, W * s, H * s);
    ctx.clip();
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 40; x < W; x += 40) {
      ctx.moveTo(Math.round(this.sx(x)) + 0.5, this.oy);
      ctx.lineTo(Math.round(this.sx(x)) + 0.5, this.oy + H * s);
    }
    for (let y = 40; y < H; y += 40) {
      ctx.moveTo(this.ox, Math.round(this.sy(y)) + 0.5);
      ctx.lineTo(this.ox + W * s, Math.round(this.sy(y)) + 0.5);
    }
    ctx.stroke();

    const world = p.world;
    const visited = p.visited;
    const focus = p.focusTypes;
    const lit = (entity: Entity): boolean => !visited || visited.has(entity);
    const focused = (entity: Entity): boolean => {
      if (!focus.size) return false;
      for (const id of focus) {
        const type = world.types[id];
        if (type && world.storage.has(entity, type)) return true;
      }
      return false;
    };
    const dim = (entity: Entity): number => (focus.size ? (focused(entity) ? 1 : 0.28) : lit(entity) ? 1 : 0.28);

    world.query({ all: [C.Position, C.Lifetime] }, (row) => {
      const e = row.entity;
      const hot = world.storage.has(e, C.Hot);
      const life = row.get(C.Lifetime, "left");
      ctx.globalAlpha = dim(e) * (hot ? 1 : Math.max(0.25, Math.min(1, life / 1.2)) * 0.8);
      ctx.fillStyle = hot ? colors.accent : colors.muted;
      const size = hot ? 2.4 : 1.8;
      ctx.fillRect(this.sx(row.get(C.Position, "x")) - size / 2, this.sy(row.get(C.Position, "y")) - size / 2, size, size);
    });
    ctx.globalAlpha = 1;

    world.query({ all: [C.Position, C.Emitter] }, (row) => {
      const x = this.sx(row.get(C.Position, "x"));
      const y = this.sy(row.get(C.Position, "y"));
      const a = row.get(C.Emitter, "angle");
      ctx.globalAlpha = dim(row.entity);
      ctx.strokeStyle = colors.sand;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x - 4.5, y - 4.5, 9, 9);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
      ctx.lineTo(x + Math.cos(a) * 13, y + Math.sin(a) * 13);
      ctx.stroke();
    });

    const r = Math.max(4, 5.2 * s);
    world.query({ all: [C.Position, C.Health, C.Heading] }, (row) => {
      const e = row.entity;
      const x = this.sx(row.get(C.Position, "x"));
      const y = this.sy(row.get(C.Position, "y"));
      const heading = row.get(C.Heading, "angle");
      const health = Math.max(0, Math.min(100, row.get(C.Health, "value")));
      const burning = world.storage.has(e, C.Burning);
      ctx.globalAlpha = dim(e);
      ctx.fillStyle = colors.bg;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (health > 0) {
        ctx.fillStyle = burning ? colors.coralWash : colors.textWash;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * health) / 100);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = burning ? colors.coral : colors.text;
      ctx.lineWidth = burning ? 1.6 : 1.1;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(heading) * r, y + Math.sin(heading) * r);
      ctx.lineTo(x + Math.cos(heading) * (r + 4), y + Math.sin(heading) * (r + 4));
      ctx.stroke();
      if (burning) {
        ctx.fillStyle = colors.accent;
        const t = (world.tick * 0.37 + e) % 6;
        for (let i = 0; i < 3; i++) {
          const a = -Math.PI / 2 + (i - 1) * 0.6;
          const d = r + 2 + ((t + i * 2) % 6) * 0.7;
          ctx.fillRect(x + Math.cos(a) * d - 1, y + Math.sin(a) * d - 1, 2, 2);
        }
      }
    });
    ctx.globalAlpha = 1;

    const ring = (x: number, y: number, dashed: boolean, color: string): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.setLineDash(dashed ? [3, 3] : []);
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x - 17, y);
      ctx.lineTo(x - 13, y);
      ctx.moveTo(x + 13, y);
      ctx.lineTo(x + 17, y);
      ctx.moveTo(x, y - 17);
      ctx.lineTo(x, y - 13);
      ctx.moveTo(x, y + 13);
      ctx.lineTo(x, y + 17);
      ctx.stroke();
    };
    if (p.hovered !== null && p.hovered !== p.selected && world.alive(p.hovered) && world.has(p.hovered, C.Position)) {
      ctx.globalAlpha = 0.55;
      ring(this.sx(world.get(p.hovered, C.Position, "x")), this.sy(world.get(p.hovered, C.Position, "y")), false, colors.text);
      ctx.globalAlpha = 1;
    }
    if (p.selected !== null && world.alive(p.selected) && world.has(p.selected, C.Position)) {
      ring(this.sx(world.get(p.selected, C.Position, "x")), this.sy(world.get(p.selected, C.Position, "y")), false, colors.cyan);
    } else if (p.ghost) {
      ring(this.sx(p.ghost.x), this.sy(p.ghost.y), true, colors.cyan);
    }
    ctx.restore();
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(this.ox) + 0.5, Math.round(this.oy) + 0.5, Math.round(W * s) - 1, Math.round(H * s) - 1);
  }

  pick(world: World, clientX: number, clientY: number): Entity | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left - this.ox) / this.scale;
    const y = (clientY - rect.top - this.oy) / this.scale;
    const reach = 14 / this.scale;
    let best: Entity | null = null;
    let score = Infinity;
    world.query({ all: [C.Position] }, (row) => {
      const dx = row.get(C.Position, "x") - x;
      const dy = row.get(C.Position, "y") - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > reach) return;
      const bias = world.storage.has(row.entity, C.Health) ? 6 : world.storage.has(row.entity, C.Emitter) ? 5 : 0;
      if (d - bias < score) {
        score = d - bias;
        best = row.entity;
      }
    });
    return best;
  }

  position(world: World, entity: Entity): { x: number; y: number } | null {
    return world.alive(entity) && world.has(entity, C.Position) ? { x: world.get(entity, C.Position, "x"), y: world.get(entity, C.Position, "y") } : null;
  }
}
