import type { Effect } from "./effects.ts";
import { generationOf, indexOf, type Entity } from "./entity.ts";
import { Flights, litBy, type Paint, type Point, type View } from "./paint.ts";
import type { Ink } from "./palette.ts";
import { clamp, easeInOut, num, type Pen, type Rect } from "./pen.ts";
import { GAUGES } from "./scene.ts";
import { SparseStorage, type SparseSet } from "./sparse.ts";
import { LOOKUP, READ, SKIP, VISIT, WRITE } from "./trace.ts";
import { currentStop } from "./walk.ts";

export interface Band {
  readonly set: SparseSet;
  readonly x: number;
  readonly w: number;
  readonly sparseY: number;
  readonly denseY: number;
  readonly valuesY: number;
  readonly denseH: number;
  readonly valuesH: number;
  readonly slot: number;
  readonly cell: number;
  readonly top: number;
}

const ROOMS = [16, 32, 48, 64, 96, 128, 192, 256, 288, 320, 384, 512, 768, 1024];
const SPARSE_H = 7;
const FAST = 420;
const TOUCH = 900;

export function roomFor(n: number): number {
  return ROOMS.find((r) => r >= n) ?? n;
}

export class SetsView implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  only: ReadonlySet<number> | null = null;
  private bands: Band[] = [];
  private readonly rooms = new Map<number, number>();
  private readonly flights = new Flights<string>();
  private touched = new Map<number, number>();
  private ghosts: { at: Point; start: number; length: number }[] = [];

  private room(id: number, n: number): number {
    const kept = this.rooms.get(id) ?? 0;
    const room = kept >= n && n > kept * 0.4 ? kept : roomFor(n);
    this.rooms.set(id, room);
    return room;
  }

  private layout(p: Paint): void {
    const s = p.runner.world.storage;
    const sets = s instanceof SparseStorage ? s.sets.filter((x) => !this.only || this.only.has(x.type.id)) : [];
    const axis = 20;
    const each = Math.min(150, (this.rect.h - axis) / Math.max(1, sets.length));
    const label = p.narrow ? 54 : 82;
    const denseH = each < 50 ? 11 : 13;
    const valuesH = each < 50 ? 10 : 13;
    const x = this.rect.x + label;
    const w = this.rect.w - label;
    const slot = w / (Math.ceil(p.runner.world.entities.size / 10) * 10);
    this.bands = sets.map((set, i) => {
      const top = this.rect.y + axis + i * each;
      const sparseY = top + 2;
      const denseY = Math.max(sparseY + SPARSE_H + 8, top + each - (each < 50 ? 4 : 9) - (valuesH + 1) - denseH);
      return { set, x, w, sparseY, denseY, valuesY: set.type.tag ? denseY : denseY + denseH + 1, denseH, valuesH, slot, cell: Math.min(24, w / this.room(set.type.id, set.length + 1)), top };
    });
  }

  private denseX(b: Band, at: number): number {
    return b.x + at * b.cell;
  }

  private slotX(b: Band, entity: Entity): number {
    return b.x + (indexOf(entity) + 0.5) * b.slot;
  }

  anchor(p: Paint, e: Entity): Point | null {
    const id = [...(p.shown?.ran.touches.drivers ?? [])][0];
    const b = this.bands.find((x) => x.set.type.id === id);
    const at = b?.set.position(e) ?? -1;
    return b && at >= 0 ? { x: this.denseX(b, at) + b.cell / 2, y: b.denseY + 6 } : null;
  }

  effect(p: Paint, e: Effect, at: number, length: number): void {
    if (p.fast && !(e.command.kind === "add" || e.command.kind === "remove")) return;
    const travel = p.fast ? FAST : length * 0.5;
    for (const shift of e.shifts) {
      const lane = (shift.from ?? shift.to)!.lane;
      const b = this.bands.find((x) => x.set.type.id === lane);
      if (!b) continue;
      if (!p.fast && (e.command.kind === "add" || e.command.kind === "remove")) this.touched.set(lane, at);
      if (shift.to) this.flights.send(`${lane}:${shift.entity}`, { x: this.slotX(b, shift.entity) - b.cell / 2, y: b.sparseY }, at, travel);
      else if (shift.from) this.ghosts.push({ at: { x: this.denseX(b, shift.from.at), y: b.denseY }, start: at, length: travel });
      if (shift.filled) this.flights.send(`${lane}:${shift.filled.entity}`, { x: this.denseX(b, shift.filled.from), y: b.denseY }, at + travel * 0.6, travel);
    }
  }

  busy(now: number): boolean {
    this.ghosts = this.ghosts.filter((g) => now < g.start + g.length);
    for (const [lane, at] of this.touched) if (now > at + TOUCH) this.touched.delete(lane);
    return this.flights.busy(now) || this.ghosts.length > 0 || this.touched.size > 0;
  }

  settle(): void {
    this.flights.clear();
    this.touched.clear();
    this.ghosts = [];
  }

  draw(pen: Pen, p: Paint): void {
    this.layout(p);
    const first = this.bands[0];
    if (!first) return;
    this.axis(pen, p, first);
    const stop = p.shown?.running ? currentStop(p.shown.ran.walks, p.shown.rows) : null;
    const driver = stop ? this.bands.find((b) => b.set.type.id === stop.lane) : null;
    const current = driver && stop ? (driver.set.dense[stop.at] ?? null) : null;
    for (const b of this.bands) this.band(pen, p, b, current);
    if (p.selected !== null) this.follow(pen, p.selected, "pick", null);
    else if (p.occupant !== null) this.follow(pen, p.occupant, "pick", [3, 3]);
    if (driver && stop && current !== null) this.look(pen, p, driver, stop.at, current);
  }

  private axis(pen: Pen, p: Paint, b: Band): void {
    const y = this.rect.y + 11;
    pen.text(p.narrow ? "Index" : "Entity index", this.rect.x, y, "muted");
    const size = p.runner.world.entities.size;
    const step = p.narrow ? 100 : 50;
    for (let i = 0; i <= size; i += step) {
      const x = b.x + (i + 0.5) * b.slot;
      pen.line(x, y + 3, x, y + 7, "strong");
      if (p.selected !== null && Math.abs(indexOf(p.selected) - i) * b.slot < 26) continue;
      pen.text(String(i), i === 0 ? b.x : x, y, "muted", 1, "mono", i === 0 ? "left" : "center");
    }
  }

  private band(pen: Pen, p: Paint, b: Band, current: Entity | null): void {
    const { ctx } = pen;
    const { set } = b;
    const { type } = set;
    const flags = p.shown?.ran.touches.cells.get(type.id);
    const driving = p.shown?.ran.touches.drivers.has(type.id) ?? false;
    const involved = !p.shown || driving || Boolean(flags?.size);
    const token = p.types.has(type.id);
    const a = involved || token ? 1 : 0.5;
    const nameY = b.sparseY + 9;
    const touch = this.touched.get(type.id);
    if (touch !== undefined) pen.fill(this.rect.x - 4, b.top, this.rect.w + 8, b.valuesY + (type.tag ? b.denseH : b.valuesH) + 1 - b.top, "text", 0.16 * (1 - clamp((p.now - touch) / TOUCH)));
    pen.text(type.name, this.rect.x, nameY, token ? "pick" : "text", a, "strong");
    const count = p.narrow ? String(set.length) : `${set.length} ${set.length === 1 ? "entry" : "entries"}`;
    pen.text(count, this.rect.x, nameY + 15, "muted", 1, "mono");

    pen.fill(b.x, b.sparseY, p.runner.world.entities.size * b.slot, SPARSE_H, "text", 0.05);
    const listed = p.tokens.has("id");
    pen.fill(b.x, b.denseY, set.length * b.cell, b.denseH, listed ? "pick" : "text", listed ? 0.4 : (token ? 0.16 : 0.1) * a);
    ctx.fillStyle = pen.inks.of(token ? "pick" : "text", 0.62 * a);
    const sw = Math.max(1, b.slot - 0.5);
    for (let at = 0; at < set.length; at++) ctx.fillRect(this.slotX(b, set.dense[at] ?? 0) - sw / 2, b.sparseY, sw, SPARSE_H);

    const top = b.sparseY + SPARSE_H + 1;
    const wires = (wanted: (e: Entity) => boolean, ink: Ink, alpha: number, width = 1): void => {
      ctx.strokeStyle = pen.inks.of(ink, alpha);
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let at = 0; at < set.length; at++) {
        const e = set.dense[at] ?? 0;
        if (!wanted(e)) continue;
        ctx.moveTo(this.slotX(b, e), top);
        ctx.lineTo(this.entryX(b, e, at, p.now) + b.cell / 2, b.denseY - 1);
      }
      ctx.stroke();
    };
    wires(() => true, token ? "pick" : "text", clamp(9 / Math.max(20, set.length), 0.09, 0.4) * (token ? 2 : 1) * a);
    const world = p.runner.world;
    const seen = new Set<Entity>();
    if (flags) for (const e of flags.keys()) if (this.isPassed(p, e)) seen.add(e);
    if (seen.size && !driving) wires((e) => seen.has(e) && ((flags!.get(e) ?? 0) & LOOKUP) > 0, "lookup", clamp(24 / seen.size, 0.35, 0.9), 1.2);
    if (flags && !driving) {
      for (const e of seen) if ((flags.get(e) ?? 0) & LOOKUP) pen.fill(this.slotX(b, e) - 1.5, b.sparseY - 1, 3, SPARSE_H + 2, "lookup");
    }

    const gauge = GAUGES.get(type.id)?.[0];
    for (let at = 0; at < set.length; at++) {
      const e = set.dense[at] ?? 0;
      const f = this.flights.at(`${type.id}:${e}`, p.now);
      const x = this.denseX(b, at);
      const k = f ? easeInOut(f.t) : 1;
      const dx = f ? f.from.x + (x - f.from.x) * k : x;
      const dy = f ? f.from.y + (b.denseY - f.from.y) * k : b.denseY;
      const mark = seen.has(e) ? (flags?.get(e) ?? 0) : 0;
      const w = Math.max(1, b.cell - (b.cell > 3 ? 1 : 0.4));
      const ink: Ink = mark & WRITE ? "write" : mark & READ ? "read" : mark & LOOKUP ? "lookup" : "text";
      pen.fill(dx, dy, w, b.denseH, mark & (VISIT | LOOKUP) ? (driving ? "text" : "lookup") : "text", (f ? 0.85 : mark & (VISIT | LOOKUP) ? (driving ? 0.6 : 0.45) : 0.24) * a);
      if (b.cell >= 21.5) pen.text(String(indexOf(e)), dx + b.cell / 2, dy + 10.5, f || (mark && driving) ? "bg" : "text", f || (mark && driving) ? 1 : 0.8 * a, "mono", "center");
      if (type.tag || !gauge || (f && f.t < 0.8)) continue;
      const v = clamp(((set.fields[0]?.[at] ?? 0) - gauge.low) / (gauge.high - gauge.low));
      const lit = (mark & (READ | WRITE)) > 0;
      const height = Math.max(1.5, v * b.valuesH);
      pen.fill(x, b.valuesY + b.valuesH - height, w, height, mark & SKIP && !lit ? "muted" : lit ? ink : "text", (lit ? 1 : 0.52) * a);
    }
    pen.line(b.x, b.valuesY + (type.tag ? b.denseH : b.valuesH) + 1.5, b.x + b.w, b.valuesY + (type.tag ? b.denseH : b.valuesH) + 1.5, "line", 1);
    for (const g of this.ghosts) {
      if (g.at.y !== b.denseY) continue;
      const t = clamp((p.now - g.start) / g.length);
      pen.box(g.at.x, g.at.y, Math.max(3, b.cell), b.denseH, "text", 1 - t, 1, [2, 2]);
    }
    if (current !== null && world.alive(current) && !driving && flags?.has(current)) this.slotMark(pen, b, current);
  }

  private isPassed(p: Paint, e: Entity): boolean {
    if (!p.shown?.running) return true;
    const lit = litBy(p, p.runner.world, e);
    if (lit === "passed" || lit === "skipped") return true;
    if (lit === "ahead") return false;
    const stop = currentStop(p.shown.ran.walks, p.shown.rows);
    const driver = stop && this.bands.find((b) => b.set.type.id === stop.lane);
    const at = driver ? driver.set.position(e) : -1;
    return at >= 0 && at <= stop!.at;
  }

  private entryX(b: Band, e: Entity, at: number, now: number): number {
    const x = this.denseX(b, at);
    const f = this.flights.at(`${b.set.type.id}:${e}`, now);
    return f ? f.from.x + (x - f.from.x) * easeInOut(f.t) : x;
  }

  private slotMark(pen: Pen, b: Band, e: Entity): void {
    pen.box(this.slotX(b, e) - 4, b.sparseY - 3, 8, SPARSE_H + 6, "lookup", 1, 1.5);
  }

  private look(pen: Pen, p: Paint, driver: Band, at: number, entity: Entity): void {
    const x0 = this.denseX(driver, at) + driver.cell / 2;
    pen.box(this.denseX(driver, at) - 1.5, driver.denseY - 2, driver.cell + 3, driver.denseH + 4, "text", 1, 1.6);
    for (const b of this.bands) {
      if (b === driver || !(p.shown?.ran.touches.flags(b.set.type.id, entity) ?? 0)) continue;
      const x1 = this.slotX(b, entity);
      const down = b.top > driver.top;
      const y0 = down ? driver.valuesY + driver.valuesH + 2 : driver.sparseY - 2;
      const y1 = down ? b.sparseY - 3 : b.sparseY + SPARSE_H + 3;
      pen.line(x0, y0, x1, y1, "lookup", 1, 1.6);
      const pos = b.set.position(entity);
      if (pos >= 0) pen.line(x1, b.sparseY + SPARSE_H + 2, this.denseX(b, pos) + b.cell / 2, b.denseY - 1, "lookup", 1, 1.8);
    }
  }

  private follow(pen: Pen, e: Entity, ink: "pick", dash: readonly number[] | null): void {
    const first = this.bands[0]!;
    const last = this.bands[this.bands.length - 1]!;
    const x = this.slotX(first, e);
    pen.line(x, this.rect.y + 14, x, last.sparseY + SPARSE_H, ink, 0.55, 1, dash ?? [1, 3]);
    pen.text(String(indexOf(e)), x, this.rect.y + 11, ink, 1, "monoStrong", "center");
    for (const b of this.bands) {
      const at = b.set.position(e);
      if (at < 0) continue;
      pen.fill(x - 2, b.sparseY - 2, 4, SPARSE_H + 4, ink);
      pen.line(x, b.sparseY + SPARSE_H + 2, this.denseX(b, at) + b.cell / 2, b.denseY - 1, ink, 1, 1.5, dash);
      const w = Math.max(5, b.cell + 1);
      pen.box(this.denseX(b, at) + b.cell / 2 - w / 2, b.denseY - 1.5, w, (b.set.type.tag ? 0 : b.valuesH + 1) + b.denseH + 3, ink, 1, 1.5, dash);
    }
  }

  private at(x: number, y: number): { band: Band; lane: "sparse" | "dense"; index: number } | null {
    for (const band of this.bands) {
      if (x < band.x) continue;
      if (y >= band.sparseY - 3 && y <= band.sparseY + SPARSE_H + 3) return { band, lane: "sparse", index: Math.floor((x - band.x) / band.slot) };
      if (y >= band.denseY && y <= band.valuesY + band.valuesH) {
        const index = Math.floor((x - band.x) / band.cell);
        return index < band.set.length ? { band, lane: "dense", index } : null;
      }
    }
    return null;
  }

  pick(p: Paint, x: number, y: number): Entity | null {
    const hit = this.at(x, y);
    if (!hit) return null;
    if (hit.lane === "dense") return hit.band.set.dense[hit.index] ?? null;
    for (let d = 0; d < 3; d++) {
      for (const i of [hit.index - d, hit.index + d]) {
        const e = i >= 0 ? p.runner.world.entities.current(i) : null;
        if (e !== null && hit.band.set.has(e)) return e;
      }
    }
    return null;
  }

  describe(_: Paint, x: number, y: number): string {
    const hit = this.at(x, y);
    if (!hit) return "";
    const { set } = hit.band;
    if (hit.lane === "sparse") {
      const at = set.sparse[hit.index] ?? -1;
      return at >= 0 ? `${set.type.name}, sparse slot ${hit.index}: position ${at}` : `${set.type.name}, sparse slot ${hit.index}: empty`;
    }
    const e = set.dense[hit.index] ?? 0;
    const values = set.type.fields.map((f, i) => `${f} ${num(set.fields[i]?.[hit.index] ?? 0)}`).join(", ");
    return `${set.type.name}, position ${hit.index}: index ${indexOf(e)}, generation ${generationOf(e)}${values ? `, ${values}` : ""}`;
  }
}
