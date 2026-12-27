import { ArchetypeStorage, type Table } from "./archetype.ts";
import type { Effect } from "./effects.ts";
import { indexOf, type Entity } from "./entity.ts";
import { accessOf, litBy, type Paint, type Point, type View } from "./paint.ts";
import { GLYPH_NAMES, clamp, glyphOf, type Glyph, type Pen, type Rect } from "./pen.ts";
import { C, TYPES } from "./scene.ts";
import { queriesOf } from "./matrix-view.ts";
import type { Query } from "./storage.ts";
import { currentStop } from "./walk.ts";

const ORDER: readonly Glyph[] = ["unit", "burning", "hot", "cooled", "emitter"];

export interface TableMatch {
  readonly table: Table;
  readonly matches: boolean;
  readonly missing: ReadonlySet<number>;
  readonly blocked: ReadonlySet<number>;
}

export function matchTables(tables: readonly Table[], queries: readonly Query[]): TableMatch[] {
  return tables.map((table) => {
    const tries = queries.map((q) => ({
      missing: new Set(q.all.filter((c) => !table.has.has(c.id)).map((c) => c.id)),
      blocked: new Set((q.none ?? []).filter((c) => table.has.has(c.id)).map((c) => c.id)),
    }));
    const hit = tries.find((t) => !t.missing.size && !t.blocked.size);
    const near = hit ?? tries.reduce((a, b) => (b.missing.size + b.blocked.size < a.missing.size + a.blocked.size ? b : a), tries[0] ?? { missing: new Set<number>(), blocked: new Set<number>() });
    return { table, matches: Boolean(hit), ...near };
  });
}

export class MatchView implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  withQuery = false;
  private spots: { entity: Entity; x: number; y: number }[] = [];
  private pitch = 9;
  private flashes = new Map<number, number>();

  effect(p: Paint, e: Effect, at: number): void {
    if (p.fast) return;
    for (const s of e.shifts) if (s.to) this.flashes.set(s.to.lane, at);
  }

  busy(now: number): boolean {
    for (const [lane, at] of this.flashes) if (now > at + 400) this.flashes.delete(lane);
    return this.flashes.size > 0;
  }

  settle(): void {
    this.flashes.clear();
  }

  draw(pen: Pen, p: Paint): void {
    const storage = p.runner.world.storage;
    if (!(storage instanceof ArchetypeStorage)) return;
    const { rect } = this;
    const narrow = p.narrow;
    const left = narrow ? 0 : 92;
    const col = narrow ? 17 : 27;
    const x0 = rect.x + left;
    const dotsX = x0 + TYPES.length * col + (narrow ? 34 : 40);
    const dotsW = rect.x + rect.w - dotsX;
    const head = 48;
    const queries = this.withQuery && p.shown ? queriesOf(p, p.shown.system) : [];
    const lines = this.withQuery ? 2 : 0;
    const lineH = 20;
    const tables = [...storage.tables].sort((a, b) => ORDER.indexOf(glyphOf((t) => a.has.has(t.id))) - ORDER.indexOf(glyphOf((t) => b.has.has(t.id))));
    const top = rect.y + head + lines * lineH + (lines ? 10 : 2);
    const each = Math.min(76, (rect.y + rect.h - top) / Math.max(1, tables.length));
    const tall = !narrow && each >= 38;
    const most = Math.max(1, ...tables.map((t) => t.length), 128);
    let pitch = 14;
    while (pitch > 4 && Math.floor(dotsW / pitch) * Math.floor((each - 8) / pitch) < most) pitch -= 0.25;
    this.pitch = pitch;
    this.spots = [];

    TYPES.forEach((t, i) => pen.slanted(t.name, x0 + (i + 0.5) * col + 3, rect.y + head - 7, p.types.has(t.id) ? "pick" : "text"));
    pen.line(rect.x, rect.y + head - 1, rect.x + rect.w, rect.y + head - 1, "strong");
    queries.forEach((q, i) => this.query(pen, p, q, i, x0, col, rect.y + head + (i + 0.5) * lineH + 1));
    if (lines) pen.line(rect.x, top - 5, rect.x + rect.w, top - 5, "strong");

    const stop = p.shown?.running ? currentStop(p.shown.ran.walks, p.shown.rows) : null;
    const judged = matchTables(tables, queries);
    judged.forEach((m, i) => {
      const y = top + i * each;
      const t = m.table;
      const on = !queries.length || m.matches;
      const a = on ? 1 : 0.42;
      const mid = y + each / 2;
      const glyph = glyphOf((c) => t.has.has(c.id));
      const flash = this.flashes.get(t.id);
      if (flash !== undefined) pen.fill(rect.x - 4, y + 2, rect.w + 8, each - 4, "text", 0.12 * (1 - clamp((p.now - flash) / 400)));
      if (!narrow) {
        pen.text(GLYPH_NAMES[glyph], rect.x, tall ? mid - 1 : mid + 4, on ? "text" : "muted", 1, on ? "strong" : "sans");
        if (tall) pen.text(`${t.length} ${t.length === 1 ? "row" : "rows"}`, rect.x, mid + 14, "muted", 1, "mono");
      }
      TYPES.forEach((c, k) => {
        const x = x0 + k * col + 2;
        const size = Math.min(col - 4, 20);
        const cy = mid - size / 2;
        const token = p.types.has(c.id);
        if (t.has.has(c.id)) {
          const fire = c === C.Burning || c === C.Hot;
          if (!c.tag) pen.fill(x, cy, size, size, token ? "pick" : fire ? "fire" : "text", (token ? 0.7 : 0.42) * a);
          pen.box(x, cy, size, size, token ? "pick" : fire ? "fire" : "text", a, 1);
          if (m.blocked.has(c.id)) pen.cross(x + size / 2, mid, size / 2 + 1, "text", 1, 2);
        } else if (m.missing.has(c.id)) pen.box(x, cy, size, size, "text", 0.85, 1.2, [2, 3]);
        else pen.dot(x + size / 2, mid, 1, "muted", 0.7);
      });
      if (!tall) pen.text(String(t.length), dotsX - (narrow ? 8 : 12), mid + 4, "muted", 1, "mono", "right");
      this.dots(pen, p, t, glyph, dotsX, mid, dotsW, stop && stop.lane === t.id ? stop.at : -1, on);
      pen.line(rect.x, Math.round(y + each) - 0.5, rect.x + rect.w, Math.round(y + each) - 0.5, "line");
    });
  }

  private query(pen: Pen, p: Paint, q: Query, index: number, x0: number, col: number, mid: number): void {
    const system = p.shown!.system;
    if (index === 0 && !p.narrow) pen.text(system.name, this.rect.x, mid + 4, "text", 1, "strong");
    const at = (id: number): number => x0 + (id + 0.5) * col - 0.5;
    const ids = [...q.all, ...(q.none ?? [])].map((c) => c.id);
    pen.line(at(Math.min(...ids)), mid, at(Math.max(...ids)), mid, "text", 0.5);
    for (const c of q.all) {
      pen.dot(at(c.id), mid, 6, "bg");
      pen.mark(accessOf(system, c) ?? "need", at(c.id), mid);
    }
    for (const c of q.none ?? []) {
      pen.dot(at(c.id), mid, 6, "bg");
      pen.mark("none", at(c.id), mid);
    }
    const words = `${q.all.map((c) => c.name).join(", ")}${q.none?.length ? `, without ${q.none.map((c) => c.name).join(", ")}` : ""}${q.changed?.length ? `, if ${q.changed.map((c) => c.name).join(", ")} changed` : ""}`;
    const x = x0 + TYPES.length * col + (p.narrow ? 14 : 40);
    if (!p.narrow || pen.measure(words) < this.rect.x + this.rect.w - x) pen.text(words, x, mid + 4, "text");
  }

  private dots(pen: Pen, p: Paint, t: Table, glyph: Glyph, x: number, mid: number, w: number, at: number, on: boolean): void {
    const per = Math.max(1, Math.floor(w / this.pitch));
    const r = this.pitch * 0.5;
    const world = p.runner.world;
    const y = mid - (Math.ceil(t.length / per) * this.pitch) / 2;
    let mine: Point | null = null;
    for (let row = 0; row < t.length; row++) {
      const e = t.entities[row] ?? 0;
      const cx = x + ((row % per) + 0.5) * this.pitch;
      const cy = y + (Math.floor(row / per) + 0.5) * this.pitch;
      this.spots.push({ entity: e, x: cx, y: cy });
      const lit = this.withQuery ? litBy(p, world, e) : "passed";
      const a = !on ? 0.4 : lit === "passed" ? 1 : lit === "ahead" ? 0.55 : lit === "skipped" ? 0.55 : 0.4;
      pen.glyph(glyph, cx, cy, r, a);
      if (e === p.selected) {
        pen.box(cx - r - 1, cy - r - 1, r * 2 + 2, r * 2 + 2, "pick", 1, 1.6);
        mine = { x: cx, y: cy };
      } else if (e === p.hovered) pen.box(cx - r - 1, cy - r - 1, r * 2 + 2, r * 2 + 2, "text", 1, 1);
      if (row === at) {
        pen.fill(cx - 1, cy - r - 4, 2, r * 2 + 8, "text");
        pen.fill(x, cy + r + 1, cx - x, 1, "text", 0.7);
      }
    }
    if (!mine || p.narrow) return;
    const label = String(indexOf(p.selected!));
    const half = pen.measure(label, "monoStrong") / 2;
    pen.fill(mine.x - half - 2, mine.y - r - 15, half * 2 + 4, 13, "bg", 0.9);
    pen.text(label, mine.x, mine.y - r - 5, "pick", 1, "monoStrong", "center");
  }

  anchor(_: Paint, e: Entity): Point | null {
    return this.spots.find((s) => s.entity === e) ?? null;
  }

  pick(_: Paint, x: number, y: number): Entity | null {
    const r = Math.max(5, this.pitch * 0.6);
    return this.spots.find((s) => Math.abs(s.x - x) <= r && Math.abs(s.y - y) <= r)?.entity ?? null;
  }
}
