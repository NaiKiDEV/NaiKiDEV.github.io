import { ArchetypeStorage, type Column, type Table } from "./archetype.ts";
import type { Effect, Place } from "./effects.ts";
import { generationOf, indexOf, type Entity } from "./entity.ts";
import { Flights, accessOf, litBy, type Paint, type Point, type View } from "./paint.ts";
import type { Ink } from "./palette.ts";
import { GLYPH_NAMES, clamp, easeInOut, glyphOf, num, type Glyph, type Pen, type Rect } from "./pen.ts";
import { C, GAUGES } from "./scene.ts";
import { currentStop, reached } from "./walk.ts";

export interface Slab {
  readonly table: Table;
  readonly glyph: Glyph;
  readonly x: number;
  readonly top: number;
  readonly idW: number;
  readonly colW: number;
  readonly rowH: number;
  readonly rows: number;
  readonly w: number;
}

interface Ghost {
  readonly rect: Rect;
  readonly start: number;
  readonly length: number;
}

const ORDER: readonly Glyph[] = ["unit", "burning", "hot", "cooled", "emitter"];
const FAST = 420;

export function slabs(tables: readonly Table[], rect: Rect, narrow: boolean, unitsOnly: boolean): Slab[] {
  const kinds = tables
    .map((table) => ({ table, glyph: glyphOf((t) => table.has.has(t.id)) }))
    .filter((t) => !unitsOnly || t.table.has.has(C.Health.id))
    .sort((a, b) => ORDER.indexOf(a.glyph) - ORDER.indexOf(b.glyph) || a.table.id - b.table.id);
  const main = kinds.filter((k) => k.glyph !== "emitter");
  const side = kinds.filter((k) => k.glyph === "emitter");
  const head = narrow ? 58 : 62;
  const gap = narrow ? 7 : unitsOnly ? 90 : 20;
  const wide = narrow ? 12 : 30;
  const thin = narrow ? 8 : 12;
  const idOf = (g: Glyph): number => (g === "hot" || g === "cooled" ? thin : wide);
  const columns = main.reduce((n, k) => n + k.table.columns.length, 0);
  const overhang = narrow ? 26 : 30;
  const free = rect.w - main.reduce((n, k) => n + idOf(k.glyph), 0) - gap * (main.length - 1) - overhang;
  const colW = Math.min(unitsOnly ? 58 : 60, free / Math.max(1, columns));
  const room = rect.h - head;
  const unitRow = Math.min(15, room / (unitsOnly && rect.h < 320 ? 26 : 32));
  const out: Slab[] = [];
  let x = rect.x;
  for (const { table, glyph } of main) {
    const spark = glyph === "hot" || glyph === "cooled";
    const rows = spark ? Math.max(128, table.length) : Math.max(1, Math.floor(room / unitRow));
    const idW = idOf(glyph);
    const w = idW + table.columns.length * colW;
    out.push({ table, glyph, x, top: rect.y + head, idW, colW, rowH: spark ? room / rows : unitRow, rows, w });
    x += w + gap;
  }
  const under = out.find((s) => s.glyph === "burning");
  for (const { table, glyph } of side) {
    if (!under) continue;
    const top = under.top + Math.max(16, under.table.length + 1) * unitRow + head + 4;
    if (top + table.length * unitRow > rect.y + rect.h) continue;
    out.push({ table, glyph, x: under.x, top, idW: under.idW, colW, rowH: unitRow, rows: table.length, w: under.idW + table.columns.length * colW });
  }
  return out;
}

export class TablesView implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  unitsOnly = false;
  origin: (e: Effect) => Point | null = () => null;
  private laid: Slab[] = [];
  private readonly flights = new Flights<Entity>();
  private ghosts: Ghost[] = [];
  private holes: { place: Place; until: number }[] = [];
  private fresh = new Map<Entity, { type: number; start: number }>();

  private tables(p: Paint): readonly Table[] {
    const s = p.runner.world.storage;
    return s instanceof ArchetypeStorage ? s.tables : [];
  }

  anchor(p: Paint, e: Entity): Point | null {
    const s = p.runner.world.storage;
    const at = s instanceof ArchetypeStorage ? s.locate(e) : null;
    const r = at && this.spot({ lane: at.table.id, at: at.row });
    return r && { x: r.x + r.w * 0.5, y: r.y + r.h / 2 };
  }

  private spot(place: Place): Rect | null {
    const s = this.laid.find((l) => l.table.id === place.lane);
    return s ? { x: s.x, y: s.top + place.at * s.rowH, w: s.w, h: s.rowH } : null;
  }

  effect(p: Paint, e: Effect, at: number, length: number): void {
    for (const shift of e.shifts) {
      const from = shift.from && this.spot(shift.from);
      const crossing = shift.from !== null && shift.to !== null;
      if (p.fast && !(crossing && p.runner.world.storage.has(shift.entity, C.Health))) continue;
      const travel = p.fast ? FAST : length * (shift.filled ? 0.52 : 0.8);
      const start = shift.to ? (from ?? this.origin(e)) : null;
      if (start) this.flights.send(shift.entity, start, at, travel);
      else if (from) this.ghosts.push({ rect: from, start: at, length: travel * 0.8 });
      if (e.command.kind === "add" && shift.to) this.fresh.set(shift.entity, { type: e.command.type.id, start: at + travel });
      if (shift.filled && shift.from) {
        const last = this.spot({ lane: shift.from.lane, at: shift.filled.from });
        const wait = travel * (crossing ? 0.95 : 0.7);
        if (last) this.flights.send(shift.filled.entity, last, at + wait, p.fast ? FAST * 0.7 : length * 0.42);
        this.holes.push({ place: shift.from, until: at + wait + (p.fast ? FAST * 0.7 : length * 0.42) });
      }
    }
  }

  busy(now: number): boolean {
    this.ghosts = this.ghosts.filter((g) => now < g.start + g.length);
    this.holes = this.holes.filter((h) => now < h.until);
    for (const [e, f] of this.fresh) if (now > f.start + 500) this.fresh.delete(e);
    return this.flights.busy(now) || this.ghosts.length > 0 || this.holes.length > 0 || this.fresh.size > 0;
  }

  settle(): void {
    this.flights.clear();
    this.fresh.clear();
    this.ghosts = [];
    this.holes = [];
  }

  draw(pen: Pen, p: Paint): void {
    this.laid = slabs(this.tables(p), this.rect, p.narrow, this.unitsOnly);
    const flying: { slab: Slab; row: number; at: Point }[] = [];
    for (const slab of this.laid) this.table(pen, p, slab, flying);
    for (const h of this.holes) {
      const r = this.spot(h.place);
      if (r) pen.box(r.x, r.y, r.w, Math.max(3, r.h), "muted", 0.9, 1, [3, 3]);
    }
    for (const g of this.ghosts) {
      const t = clamp((p.now - g.start) / g.length);
      if (t >= 1) continue;
      pen.fill(g.rect.x, g.rect.y, g.rect.w * (1 - t), Math.max(2, g.rect.h - 1), "text", 0.5 * (1 - t));
    }
    for (const f of flying) {
      const entity = f.slab.table.entities[f.row] ?? 0;
      const h = Math.max(4, f.slab.rowH);
      const mine = entity === p.selected;
      pen.fill(f.at.x, f.at.y, f.slab.w, h, "bg", 1);
      this.row(pen, p, f.slab, f.row, f.at.x, f.at.y, 1);
      pen.box(f.at.x - 1, f.at.y - 1, f.slab.w + 2, h + 2, mine ? "pick" : "text", mine ? 1 : 0.75, mine ? 1.6 : 1);
    }
  }

  private heading(pen: Pen, p: Paint, s: Slab, matched: boolean): void {
    const base = s.top - 6;
    const titleY = s.top - (p.narrow ? 46 : 50);
    pen.glyph(s.glyph, s.x + 5, titleY - 4, 6);
    const ink: Ink = matched ? "text" : "muted";
    if (p.narrow) {
      const spark = s.glyph === "hot" || s.glyph === "cooled";
      const tight = spark && 14 + pen.measure(GLYPH_NAMES.hot, "sans") > s.w + 4;
      pen.text(tight ? GLYPH_NAMES[s.glyph].split(" ")[0] : GLYPH_NAMES[s.glyph], s.x + 14, titleY, ink, 1, "sans");
    } else {
      const name = GLYPH_NAMES[s.glyph];
      pen.text(name, s.x + 15, titleY, ink, 1, "strong");
      pen.text(`${s.table.length} ${s.table.length === 1 ? "row" : "rows"}`, s.x + 21 + pen.measure(name, "strong"), titleY, "muted", 1, "mono");
    }
    s.table.columns.forEach((c, i) => {
      const access = p.shown && matched ? accessOf(p.shown.system, c.type) : null;
      const ink: Ink = p.types.has(c.type.id) ? "pick" : (access ?? "text");
      pen.slanted(c.type.name, s.x + s.idW + (i + 0.5) * s.colW + 3, base, ink, matched || p.types.has(c.type.id) ? 1 : 0.6);
    });
    if (!p.narrow && s.table.has.has(C.Hot.id)) pen.slanted("Hot", s.x + s.w + 5, base, p.types.has(C.Hot.id) ? "pick" : "muted");
    if (!p.narrow && s.idW >= 22) pen.slanted("Id", s.x + s.idW / 2 + 1, base, p.tokens.has("id") ? "pick" : "muted");
    pen.line(s.x, s.top - 1.5, s.x + s.w, s.top - 1.5, matched ? "muted" : "strong", 1, 1);
    if (s.table.has.has(C.Hot.id)) pen.line(s.x + s.w, s.top - 1.5, s.x + s.w + 9, s.top - 1.5, "muted", 0.8, 1, [2, 2]);
  }

  private table(pen: Pen, p: Paint, s: Slab, flying: { slab: Slab; row: number; at: Point }[]): void {
    const { ctx } = pen;
    const t = s.table;
    const matched = !p.shown || p.shown.ran.touches.tables.has(t.id);
    this.heading(pen, p, s, matched);
    const bottom = s.top + Math.min(t.capacity, s.rows) * s.rowH;
    ctx.strokeStyle = pen.inks.of("strong", 0.8);
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const x of [s.x + 0.5, s.x + s.w - 0.5]) {
      ctx.moveTo(x, s.top + t.length * s.rowH);
      ctx.lineTo(x, bottom);
    }
    if (t.capacity <= s.rows) {
      ctx.moveTo(s.x, bottom - 0.5);
      ctx.lineTo(s.x + s.w, bottom - 0.5);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    const h = t.length * s.rowH;
    pen.fill(s.x, s.top, s.w, h, "text", matched ? 0.05 : 0.025);
    t.columns.forEach((c, i) => {
      if (p.types.has(c.type.id)) pen.fill(s.x + s.idW + i * s.colW, s.top, s.colW, h, "pick", 0.14);
    });
    if (p.tokens.has("id")) pen.fill(s.x, s.top, s.idW, h, "pick", 0.18);
    const reach = p.shown && matched ? (p.shown.running ? reached(p.shown.ran.walks, t.id, p.shown.rows) : t.length) : 0;
    if (p.shown && matched) this.tint(pen, p, s, reach);

    let selectedRow = -1;
    let occupantRow = -1;
    let hoveredRow = -1;
    for (let row = 0; row < t.length; row++) {
      const e = t.entities[row] ?? 0;
      const y = s.top + row * s.rowH;
      const f = this.flights.at(e, p.now);
      if (f) {
        const k = easeInOut(f.t);
        flying.push({ slab: s, row, at: { x: f.from.x + (s.x - f.from.x) * k, y: f.from.y + (y - f.from.y) * k } });
        pen.fill(s.x, y, s.w, s.rowH, "bg", 0.9);
        continue;
      }
      if (p.targets?.has(e)) pen.fill(s.x, y, s.w, s.rowH, "pick", 0.3);
      if (e === p.selected) selectedRow = row;
      if (e === p.occupant) occupantRow = row;
      if (e === p.hovered) hoveredRow = row;
      this.row(pen, p, s, row, s.x, y, matched ? 1 : 0.62);
    }
    if (s.rowH >= 5) {
      ctx.strokeStyle = pen.inks.of("bg", 1);
      ctx.beginPath();
      for (let row = 1; row < t.length; row++) {
        const y = s.top + row * s.rowH - 0.5;
        ctx.moveTo(s.x, y);
        ctx.lineTo(s.x + s.w, y);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = pen.inks.of("bg", 1);
    ctx.lineWidth = p.narrow ? 1 : 2;
    ctx.beginPath();
    for (let i = 0; i < t.columns.length; i++) {
      const x = s.x + s.idW + i * s.colW;
      ctx.moveTo(x, s.top);
      ctx.lineTo(x, s.top + h);
    }
    ctx.stroke();

    if (p.shown?.running && matched) this.head(pen, p, s, t);
    if (hoveredRow >= 0 && hoveredRow !== selectedRow) this.outline(pen, s, hoveredRow, "text", null);
    if (occupantRow >= 0) this.outline(pen, s, occupantRow, "pick", [3, 2]);
    if (selectedRow >= 0) this.outline(pen, s, selectedRow, "pick", null);
  }

  private tint(pen: Pen, p: Paint, s: Slab, reach: number): void {
    const shown = p.shown!;
    if (!reach) return;
    const visited = shown.ran.touches.cells;
    s.table.columns.forEach((c, i) => {
      const access = accessOf(shown.system, c.type);
      if (!access || !visited.has(c.type.id)) return;
      const x = s.x + s.idW + i * s.colW;
      if (shown.system.name === "Flee") return;
      pen.fill(x, s.top, s.colW, reach * s.rowH, access, access === "write" ? 0.2 : 0.17);
    });
  }

  private head(pen: Pen, p: Paint, s: Slab, t: Table): void {
    const shown = p.shown!;
    const stop = currentStop(shown.ran.walks, shown.rows);
    if (!stop || stop.lane !== t.id) return;
    const y = s.top + (stop.at + 1) * s.rowH;
    pen.fill(s.x - 5, y - 1, s.w + 10, 2, "text", 0.8);
    t.columns.forEach((c, i) => {
      const access = accessOf(shown.system, c.type);
      if (access) pen.fill(s.x + s.idW + i * s.colW, y - 2, s.colW, 4, access);
    });
  }

  private outline(pen: Pen, s: Slab, row: number, ink: "pick" | "text", dash: readonly number[] | null): void {
    const h = Math.max(4, s.rowH);
    const y = s.top + (row + 0.5) * s.rowH - h / 2;
    pen.box(s.x - 1.5, y - 1.5, s.w + 3, h + 3, ink, 1, 1.6, dash);
    if (s.idW >= 22 && s.rowH >= 10.4) return;
    const label = String(indexOf(s.table.entities[row] ?? 0));
    const w = pen.measure(label, "monoStrong");
    const lx = Math.max(this.rect.x, s.x - w - 5);
    pen.fill(lx - 2, y - 5, w + 4, 13, "bg", 0.85);
    pen.text(label, lx, y + 6, ink, 1, "monoStrong");
  }

  private row(pen: Pen, p: Paint, s: Slab, row: number, x: number, y: number, alpha: number): void {
    const t = s.table;
    const e = t.entities[row] ?? 0;
    const h = s.rowH >= 5 ? s.rowH - 1 : s.rowH;
    const shown = p.shown;
    const lit = shown ? litBy(p, p.runner.world, e) : "outside";
    if (s.rowH >= 10.4 && s.idW >= 22) pen.text(String(indexOf(e)), x + s.idW - 5, y + h / 2 + 4, e === p.selected ? "pick" : "text", e === p.selected ? 1 : 0.72 * alpha, "mono", "right");
    else pen.fill(x + clamp(indexOf(e) / 320) * (s.idW - 3), y, 2, Math.max(1, h), "text", 0.55 * alpha);
    const fresh = this.fresh.get(e);
    t.columns.forEach((c, i) => {
      const cx = x + s.idW + i * s.colW;
      const flags = shown && lit !== "outside" && lit !== "ahead" ? shown.ran.touches.flags(c.type.id, e) : 0;
      const access = flags & 4 ? "write" : flags & 2 ? "read" : null;
      if (access && shown?.system.name === "Flee") pen.fill(cx, y, s.colW, h, access, 0.24);
      if (fresh?.type === c.type.id) {
        const age = (p.now - fresh.start) / 500;
        if (age < 0) return;
        pen.fill(cx, y, s.colW * clamp(age * 2.5), h, "fire", 0.7 * (1 - clamp(age)));
      }
      this.cell(pen, c, row, cx + 2, y, s.colW - 4, h, access ?? "text", access ? 1 : (shown && shown.running ? 0.42 : 0.6) * alpha);
    });
  }

  private cell(pen: Pen, c: Column, row: number, x: number, y: number, w: number, h: number, ink: Ink, alpha: number): void {
    const gauges = GAUGES.get(c.type.id) ?? [];
    const each = w / gauges.length;
    gauges.forEach((g, i) => {
      const v = clamp(((c.fields[i]?.[row] ?? 0) - g.low) / (g.high - g.low));
      const gx = x + i * each;
      if (g.kind === "bar") pen.fill(gx, y + h * 0.2, Math.max(1, v * (each - 2)), Math.max(1, h * 0.6), ink, alpha * 0.9);
      else pen.fill(gx + v * (each - 4), y, 2.4, Math.max(1, h), ink, alpha);
    });
  }

  private at(x: number, y: number): { slab: Slab; row: number } | null {
    for (const slab of this.laid) {
      if (x < slab.x || x > slab.x + slab.w || y < slab.top) continue;
      const row = Math.floor((y - slab.top) / slab.rowH);
      if (row < slab.table.length) return { slab, row };
    }
    return null;
  }

  pick(_: Paint, x: number, y: number): Entity | null {
    const hit = this.at(x, y);
    return hit ? (hit.slab.table.entities[hit.row] ?? null) : null;
  }

  describe(_: Paint, x: number, y: number): string {
    const hit = this.at(x, y);
    if (!hit) return "";
    const { slab, row } = hit;
    const e = slab.table.entities[row] ?? 0;
    const i = Math.floor((x - slab.x - slab.idW) / slab.colW);
    const c = x < slab.x + slab.idW ? undefined : slab.table.columns[i];
    if (!c) return `Row ${row}: index ${indexOf(e)}, generation ${generationOf(e)}`;
    return `Row ${row}, ${c.type.name}: ${c.type.fields.map((f, k) => `${f} ${num(c.fields[k]?.[row] ?? 0)}`).join(", ")}`;
  }
}
