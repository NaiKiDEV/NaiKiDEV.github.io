import type { Effect } from "./effects.ts";
import { indexOf, type Entity } from "./entity.ts";
import { clamp, easeOut, type Pen, type Rect } from "./pen.ts";
import { litBy, type Lit, type Paint, type Point, type View } from "./paint.ts";
import { BURN_FOR, C, H, IGNITE_RADIUS, W } from "./scene.ts";
import type { World } from "./world.ts";

const DIM: Record<Lit, number> = { passed: 1, ahead: 0.62, skipped: 0.62, outside: 0.36 };

interface Flash extends Point {
  readonly start: number;
  readonly fire: boolean;
}

const FLASH = 520;

export class WorldView implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  private flashes: Flash[] = [];

  private get scale(): number {
    return this.rect.w / W;
  }

  static height(width: number): number {
    return Math.round((width * H) / W);
  }

  place(x: number, y: number): Point {
    return { x: this.rect.x + x * this.scale, y: this.rect.y + y * this.scale };
  }

  position(world: World, entity: Entity): { x: number; y: number } | null {
    return world.alive(entity) && world.has(entity, C.Position) ? { x: world.get(entity, C.Position, "x"), y: world.get(entity, C.Position, "y") } : null;
  }

  anchor(p: Paint, entity: Entity): Point | null {
    const at = this.position(p.runner.world, entity);
    return at && this.place(at.x, at.y);
  }

  effect(p: Paint, e: Effect, at: number): void {
    if (p.fast || !e.done) return;
    const spot = e.command.kind === "despawn" ? null : this.anchor(p, e.command.entity);
    if (spot) this.flashes.push({ ...spot, start: at, fire: e.command.kind === "add" });
  }

  busy(now: number): boolean {
    this.flashes = this.flashes.filter((f) => now < f.start + FLASH);
    return this.flashes.length > 0;
  }

  settle(): void {
    this.flashes = [];
  }

  private ground(pen: Pen): void {
    const { ctx } = pen;
    const { x, y, w, h } = this.rect;
    const s = this.scale;
    ctx.fillStyle = pen.inks.of("text", 0.16);
    for (let gx = 40; gx < W; gx += 40) for (let gy = 40; gy < H; gy += 40) ctx.fillRect(x + gx * s - 0.5, y + gy * s - 0.5, 1, 1);
    pen.box(x, y, w, h, "strong", 0.9);
    ctx.strokeStyle = pen.inks.of("strong", 1);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = 40; gx < W; gx += 40) {
      const sx = Math.round(x + gx * s) + 0.5;
      const len = gx % 160 === 0 ? 7 : 3;
      ctx.moveTo(sx, y);
      ctx.lineTo(sx, y + len);
      ctx.moveTo(sx, y + h);
      ctx.lineTo(sx, y + h - len);
    }
    for (let gy = 40; gy < H; gy += 40) {
      const sy = Math.round(y + gy * s) + 0.5;
      const len = gy % 160 === 0 ? 7 : 3;
      ctx.moveTo(x, sy);
      ctx.lineTo(x + len, sy);
      ctx.moveTo(x + w, sy);
      ctx.lineTo(x + w - len, sy);
    }
    ctx.stroke();
  }

  draw(pen: Pen, p: Paint): void {
    const { ctx } = pen;
    const { rect } = this;
    const s = this.scale;
    const world = p.runner.world;
    this.ground(pen);
    pen.clip(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);

    const alphaOf = (e: Entity): number => {
      if (p.targets) return p.targets.has(e) ? 1 : 0.3;
      if (p.types.size) {
        for (const id of p.types) {
          const type = world.types[id];
          if (type && world.storage.has(e, type)) return 1;
        }
        return 0.3;
      }
      return DIM[litBy(p, world, e)];
    };
    const moving = p.shown?.system.name === "Move";
    const igniting = p.shown?.system.name === "Ignite";

    world.query({ all: [C.Position, C.Velocity, C.Lifetime] }, (row) => {
      const e = row.entity;
      const at = this.place(row.get(C.Position, "x"), row.get(C.Position, "y"));
      const hot = world.storage.has(e, C.Hot);
      const a = alphaOf(e);
      const vx = row.get(C.Velocity, "x") * s;
      const vy = row.get(C.Velocity, "y") * s;
      if (hot) {
        ctx.strokeStyle = pen.inks.of("fire", 0.45);
        ctx.globalAlpha = a;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(at.x, at.y);
        ctx.lineTo(at.x - vx * 0.07, at.y - vy * 0.07);
        ctx.stroke();
        pen.dot(at.x, at.y, Math.max(1.1, 1.5 * s), "fire");
      } else {
        ctx.globalAlpha = a * (0.4 + 0.6 * clamp(row.get(C.Lifetime, "left") / 1.2));
        pen.dot(at.x, at.y, Math.max(0.9, 1.2 * s), "muted");
      }
      if (moving && a === 1) this.arrow(pen, at, vx, vy);
    });
    ctx.globalAlpha = 1;

    world.query({ all: [C.Position, C.Emitter] }, (row) => {
      const at = this.place(row.get(C.Position, "x"), row.get(C.Position, "y"));
      const angle = row.get(C.Emitter, "angle");
      ctx.globalAlpha = alphaOf(row.entity);
      const r = Math.max(4, 6 * s);
      pen.box(at.x - r, at.y - r, r * 2, r * 2, "sand", 1, 1.3);
      for (const spread of [-0.45, 0.45]) {
        const c = Math.cos(angle + spread);
        const q = Math.sin(angle + spread);
        pen.line(at.x + c * r * 1.7, at.y + q * r * 1.7, at.x + c * r * 3.6, at.y + q * r * 3.6, "sand", 0.7);
      }
    });

    const r = Math.max(3.6, 6.4 * s);
    world.query({ all: [C.Position, C.Velocity, C.Health, C.Heading] }, (row) => {
      const e = row.entity;
      const at = this.place(row.get(C.Position, "x"), row.get(C.Position, "y"));
      const burning = world.storage.has(e, C.Burning);
      const a = alphaOf(e);
      ctx.globalAlpha = a;
      this.unit(pen, at, r, row.get(C.Heading, "angle"), row.get(C.Health, "value"), burning ? world.storage.get(e, C.Burning, "left") : 0);
      if (moving && a === 1) this.arrow(pen, at, row.get(C.Velocity, "x") * s, row.get(C.Velocity, "y") * s, r);
      if (igniting && a === 1 && !burning) pen.ring(at.x, at.y, Math.max(r + 2, IGNITE_RADIUS * s), "read", 0.8, 1, [2, 2]);
    });
    ctx.globalAlpha = 1;

    for (const f of this.flashes) {
      const t = (p.now - f.start) / FLASH;
      if (t > 0 && t < 1) pen.ring(f.x, f.y, r + easeOut(t) * (f.fire ? 26 : 9), f.fire ? "fire" : "text", 1 - t, f.fire ? 2 : 1.2);
    }
    for (const e of p.targets ?? []) {
      const at = this.anchor(p, e);
      if (at) pen.ring(at.x, at.y, world.has(e, C.Health) ? r + 7 : 5, "pick", 1, 1.3);
    }
    this.marks(pen, p, r);
    pen.unclip();
  }

  private arrow(pen: Pen, at: Point, vx: number, vy: number, r = 0): void {
    const n = Math.hypot(vx, vy) || 1;
    const x0 = at.x + (vx / n) * r;
    const y0 = at.y + (vy / n) * r;
    pen.line(x0, y0, x0 + vx * 0.22, y0 + vy * 0.22, "read", 0.75, 1);
    if (r) pen.fill(x0 + vx * 0.22 - 1.5, y0 + vy * 0.22 - 1.5, 3, 3, "write");
  }

  private unit(pen: Pen, at: Point, r: number, heading: number, health: number, fire: number): void {
    const { ctx } = pen;
    ctx.fillStyle = pen.inks.of("bg");
    ctx.beginPath();
    ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
    ctx.fill();
    const left = clamp(health / 100);
    if (left > 0) {
      ctx.fillStyle = fire > 0 ? pen.inks.of("fire", 0.5) : pen.inks.of("text", 0.32);
      ctx.beginPath();
      ctx.moveTo(at.x, at.y);
      ctx.arc(at.x, at.y, r - 1.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
      ctx.closePath();
      ctx.fill();
    }
    pen.ring(at.x, at.y, r, fire > 0 ? "fire" : "text", 1, fire > 0 ? 1.7 : 1.1);
    pen.line(at.x + Math.cos(heading) * r, at.y + Math.sin(heading) * r, at.x + Math.cos(heading) * (r + 4), at.y + Math.sin(heading) * (r + 4), fire > 0 ? "fire" : "text", 1, 1.2);
    if (fire <= 0) return;
    const ticks = Math.ceil((fire / BURN_FOR) * 12);
    ctx.strokeStyle = pen.inks.of("fire", 0.95);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < ticks; i++) {
      const a = -Math.PI / 2 + (i / 12) * Math.PI * 2;
      ctx.moveTo(at.x + Math.cos(a) * (r + 2.5), at.y + Math.sin(a) * (r + 2.5));
      ctx.lineTo(at.x + Math.cos(a) * (r + 5), at.y + Math.sin(a) * (r + 5));
    }
    ctx.stroke();
  }

  private marks(pen: Pen, p: Paint, r: number): void {
    if (p.hovered !== null && p.hovered !== p.selected) {
      const at = this.anchor(p, p.hovered);
      if (at) this.target(pen, at, r, "text", false, null);
    }
    const at = p.selected !== null ? this.anchor(p, p.selected) : null;
    if (at) this.target(pen, at, r, "pick", false, String(indexOf(p.selected!)));
    else if (p.lost && p.kept !== null) {
      this.target(pen, this.place(p.lost.x, p.lost.y), r, "pick", true, "gone");
      const now = p.occupant !== null ? this.anchor(p, p.occupant) : null;
      if (now) this.target(pen, now, r * 0.8, "pick", false, `now ${indexOf(p.occupant!)}`);
    }
  }

  private target(pen: Pen, at: Point, r: number, ink: "pick" | "text", gone: boolean, label: string | null): void {
    const o = r + 7;
    pen.ring(at.x, at.y, o, ink, 1, 1.5, gone ? [3, 3] : null);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      pen.line(at.x + dx * (o + 1), at.y + dy * (o + 1), at.x + dx * (o + 6), at.y + dy * (o + 6), ink, 1, 1.4);
    if (!label) return;
    const w = pen.measure(label, "monoStrong");
    const right = gone ? at.x - o - 11 - w < this.rect.x : at.x + o + 10 + w < this.rect.x + this.rect.w;
    const lx = right ? at.x + o + 9 : at.x - o - 9 - w;
    const ly = clamp(at.y + (gone ? 16 : -8), this.rect.y + 14, this.rect.y + this.rect.h - 8);
    pen.fill(lx - 3, ly - 11, w + 6, 15, "bg", 0.9);
    pen.text(label, lx, ly, ink, 1, "monoStrong");
  }

  pick(p: Paint, x: number, y: number): Entity | null {
    const world = p.runner.world;
    const wx = (x - this.rect.x) / this.scale;
    const wy = (y - this.rect.y) / this.scale;
    const reach = 14 / this.scale;
    let best: Entity | null = null;
    let score = Infinity;
    world.query({ all: [C.Position] }, (row) => {
      const d = Math.hypot(row.get(C.Position, "x") - wx, row.get(C.Position, "y") - wy);
      if (d > reach) return;
      const bias = world.storage.has(row.entity, C.Health) ? 6 : world.storage.has(row.entity, C.Emitter) ? 5 : 0;
      if (d - bias < score) {
        score = d - bias;
        best = row.entity;
      }
    });
    return best;
  }
}
