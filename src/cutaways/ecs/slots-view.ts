import type { Effect } from "./effects.ts";
import { generationOf, indexOf, type Entity } from "./entity.ts";
import type { Paint, View } from "./paint.ts";
import { clamp, type Pen, type Rect } from "./pen.ts";
import type { World } from "./world.ts";

export type SlotState = "live" | "pending" | "free" | "unused";

export function slotState(world: World, index: number): SlotState {
  if (index >= world.entities.size) return "unused";
  const e = world.entities.current(index);
  if (e === null) return "free";
  return world.pending.has(e) ? "pending" : "live";
}

export function idShown(p: Paint): Entity | null {
  return p.kept ?? [...p.runner.world.pending][0] ?? null;
}

export class SlotsView implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  private flashes = new Map<number, number>();
  private grid = { x: 0, y: 0, pitch: 10, per: 60 };

  effect(_: Paint, e: Effect, at: number): void {
    if (e.command.kind === "spawn" || e.command.kind === "despawn") this.flashes.set(indexOf(e.command.entity), at);
  }

  busy(now: number): boolean {
    for (const [i, at] of this.flashes) if (now > at + 500) this.flashes.delete(i);
    return this.flashes.size > 0;
  }

  settle(): void {
    this.flashes.clear();
  }

  draw(pen: Pen, p: Paint): void {
    const { rect } = this;
    const kept = idShown(p);
    const narrow = p.narrow;
    const top = rect.y;
    if (kept !== null) this.id(pen, p, kept, top);
    const index = kept === null ? 0 : indexOf(kept);
    const n = narrow ? 5 : 7;
    const y1 = top + (narrow ? 46 : 58);
    const w = rect.w / n;
    const h = narrow ? 42 : 54;
    const first = Math.max(0, index - Math.floor(n / 2));
    for (let i = 0; i < n; i++) this.slot(pen, p, first + i, rect.x + i * w, y1, w - 5, h, first + i === index && kept !== null, kept);
    const gy = y1 + h + (narrow ? 12 : 18);
    this.all(pen, p, gy, rect.y + rect.h - gy, index, kept !== null, first, n);
  }

  private id(pen: Pen, p: Paint, kept: Entity, y: number): void {
    const { rect } = this;
    const world = p.runner.world;
    const index = indexOf(kept);
    const generation = generationOf(kept);
    const w = p.narrow ? 62 : 92;
    const h = p.narrow ? 34 : 42;
    const token = p.tokens.has("id");
    pen.fill(rect.x, y, w * 2, h, "pick", token ? 0.24 : 0.12);
    pen.box(rect.x, y, w, h, "pick", 1, 1.4);
    pen.box(rect.x + w, y, w, h, "pick", 1, 1.4);
    pen.text("Index", rect.x + 7, y + 13, "muted");
    pen.text(p.narrow ? "Gen." : "Generation", rect.x + w + 7, y + 13, "muted");
    pen.text(String(index), rect.x + 7, y + h - 6, "pick", 1, "monoStrong");
    pen.text(String(generation), rect.x + w + 7, y + h - 6, "pick", 1, "monoStrong");
    const state = slotState(world, index);
    const now = world.entities.generations[index] ?? 0;
    const x = rect.x + w * 2 + (p.narrow ? 10 : 18);
    const title = world.pending.has(kept) ? "Reserved" : world.alive(kept) ? "Current" : "Stale";
    const detail =
      title === "Reserved" ? (p.narrow ? "no components yet" : "The id is valid, but it has no components until the sync point") : title === "Current" ? `slot ${index} is at generation ${now}` : `slot ${index} is at generation ${now}${state === "free" ? " and free" : ""}`;
    pen.text(title, x, y + h / 2 - 3, title === "Stale" ? "text" : "text", 1, "strong");
    pen.text(detail, x, y + h / 2 + 13, "muted");
  }

  private slot(pen: Pen, p: Paint, index: number, x: number, y: number, w: number, h: number, mine: boolean, kept: Entity | null): void {
    const world = p.runner.world;
    const state = slotState(world, index);
    const generation = world.entities.generations[index] ?? 0;
    const flash = this.flashes.get(index);
    const live = state === "live";
    if (live) pen.fill(x, y, w, h, "text", 0.09);
    if (flash !== undefined) pen.fill(x, y, w, h, "text", 0.35 * (1 - clamp((p.now - flash) / 500)));
    pen.box(x, y, w, h, mine ? "pick" : live ? "text" : "strong", mine ? 1 : live ? 0.6 : 1, mine ? 1.6 : 1, live ? null : [3, 3]);
    pen.text(String(index), x + 6, y + 14, mine ? "pick" : "muted", 1, "mono");
    if (state === "unused") return;
    const differs = mine && kept !== null && generationOf(kept) !== generation;
    pen.text(p.narrow ? `gen ${generation}` : `generation ${generation}`, x + 6, y + h - 8, differs ? "pick" : "text", 1, differs ? "strong" : "sans");
    if (!p.narrow) pen.text(state === "pending" ? "reserved" : state, x + w - 6, y + 14, live ? "text" : "muted", 0.9, "sans", "right");
  }

  private all(pen: Pen, p: Paint, y: number, h: number, index: number, marked: boolean, first: number, n: number): void {
    const { rect } = this;
    const world = p.runner.world;
    const size = world.entities.size;
    const room = Math.max(300, size);
    let pitch = p.narrow ? 14 : 22;
    while (pitch > 4 && Math.floor(rect.w / pitch) * Math.floor(h / pitch) < room) pitch -= 0.25;
    const per = Math.floor(rect.w / pitch);
    this.grid = { x: rect.x, y, pitch, per };
    const most = 8;
    for (let i = 0; i < size; i++) {
      const x = rect.x + ((i % per) + 0.5) * pitch;
      const cy = y + (Math.floor(i / per) + 0.5) * pitch;
      const state = slotState(world, i);
      const r = pitch * (0.13 + 0.3 * clamp((world.entities.generations[i] ?? 0) / most));
      const flash = this.flashes.get(i);
      if (flash !== undefined) pen.ring(x, cy, r + 2 + 4 * clamp((p.now - flash) / 500), "text", 1 - clamp((p.now - flash) / 500));
      if (state === "live") pen.dot(x, cy, r, "text", 0.85);
      else pen.ring(x, cy, r, state === "pending" ? "pick" : "muted", 0.9, 1);
      if (i === index && marked) pen.box(x - pitch / 2, cy - pitch / 2, pitch, pitch, "pick", 1, 1.6);
    }
    const from = rect.x + (first % per) * pitch;
    const row = y + Math.floor(first / per) * pitch;
    if (Math.floor(first / per) === Math.floor((first + n - 1) / per)) pen.box(from - 1, row - 1, n * pitch + 2, pitch + 2, "muted", 0.8, 1, [2, 2]);
  }

  pick(p: Paint, x: number, y: number): Entity | null {
    const { grid } = this;
    if (y < grid.y || x < grid.x) return null;
    const i = Math.floor((y - grid.y) / grid.pitch) * grid.per + Math.floor((x - grid.x) / grid.pitch);
    const e = p.runner.world.entities.current(i);
    return e !== null && !p.runner.world.pending.has(e) ? e : null;
  }
}
