import { groupsOf, perEntity, perGroup, ticksOf, type Group, type Tick } from "./changes.ts";
import { indexOf, type Entity } from "./entity.ts";
import type { Paint, View } from "./paint.ts";
import type { Pen, Rect } from "./pen.ts";
import { C } from "./scene.ts";
import type { Query } from "./storage.ts";

const MARKS = [0, 1, 10, 100, 1000];

export class TicksView implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  private spots: { entity: Entity; x: number; y: number }[] = [];

  private query(p: Paint): { name: string; query: Query } | null {
    for (const name of [p.shown?.system.name ?? "", "Flee"]) {
      const query = p.runner.ran.get(name)?.walks.find((w) => w.query.changed?.length)?.query;
      if (query) return { name, query };
    }
    return null;
  }

  draw(pen: Pen, p: Paint): void {
    this.spots = [];
    const q = this.query(p);
    const type = q?.query.changed?.[0];
    if (!q || !type) return;
    const { rect } = this;
    const world = p.runner.world;
    const last = p.runner.last;
    const justRan = last?.kind === "system" && last.system.name === q.name;
    const since = justRan ? p.runner.ran.get(q.name)!.since : (p.runner.lastRun.get(q.name) ?? 0);
    const plotH = Math.round(p.narrow ? rect.h - 112 : rect.h * 0.54);
    const left = rect.x + (p.narrow ? 6 : 92);
    const right = rect.x + rect.w - 8;
    const now = world.tick;
    const span = Math.log10(Math.max(1000, now) + 1);
    const xOf = (tick: number): number => right - (Math.log10(now - tick + 1) / span) * (right - left);
    const top = rect.y + 20;
    const bottom = rect.y + plotH - 22;
    const edge = (xOf(since) + xOf(since + 1)) / 2;

    pen.fill(edge, top, right - edge + 6, bottom - top, "changed", 0.1);
    pen.line(edge, top - 6, edge, bottom + 5, "changed", 1, 1.6);
    pen.text(`last run of ${q.name}`, edge - 6, top - 8, "changed", 1, "sans", "right");
    pen.text("written since", Math.min(edge + 6, right + 8 - pen.measure("written since")), top - 8, "changed");
    pen.line(left, bottom, right + 6, bottom, "strong");
    for (const m of MARKS) {
      const x = xOf(now - m);
      if (x < left - 2) continue;
      pen.line(x, bottom, x, bottom + 4, "strong");
      const words = m === 1000 ? "1,000" : String(m);
      if (p.narrow && m === 1000) pen.text(`${words} ticks ago`, rect.x, bottom + 16, "muted", 1, "mono");
      else if (m > 0) pen.text(m === 1 && !p.narrow ? "1 tick ago" : words, x, bottom + 16, "muted", 1, "mono", m === 1 && !p.narrow ? "right" : "center");
    }
    pen.text("now", right + 6, bottom + 16, "muted", 1, "mono", "right");
    const rows = [
      { label: type.name, ticks: ticksOf(world, type), r: p.narrow ? 3 : 4.2 },
      { label: C.Position.name, ticks: ticksOf(world, C.Position), r: p.narrow ? 1.5 : 2 },
    ];
    const each = (bottom - top) / 2;
    rows.forEach((row, i) => this.swarm(pen, p, row, left, edge, right + 4, xOf, since, top + i * each, each, type.name === row.label));

    const groups = groupsOf(world, q.query);
    const gy = rect.y + plotH + (p.narrow ? 6 : 14);
    const gap = p.narrow ? 14 : 40;
    const half = (rect.w - gap) / 2;
    const h = rect.y + rect.h - gy;
    this.grid(pen, p, "Tick kept per entity", groups, since, { x: rect.x, y: gy, w: half, h }, false);
    this.grid(pen, p, "Tick kept per table", groups, since, { x: rect.x + half + gap, y: gy, w: half, h }, true);
  }

  private swarm(pen: Pen, p: Paint, row: { label: string; ticks: Tick[]; r: number }, left: number, edge: number, limit: number, xOf: (t: number) => number, since: number, y: number, h: number, main: boolean): void {
    const token = p.types.has(p.runner.world.types.find((t) => t.name === row.label)?.id ?? -1);
    if (!p.narrow) {
      pen.text(row.label, this.rect.x, y + h / 2 - 1, token ? "pick" : "text", 1, main ? "strong" : "sans");
      pen.text(`${row.ticks.filter((t) => t.tick > since).length} of ${row.ticks.length}`, this.rect.x, y + h / 2 + 14, "muted", 1, "mono");
    } else pen.text(row.label, left, y + 11, token ? "pick" : "text", 1, "sans");
    const stacks = new Map<number, number>();
    const step = row.r * 2 + 1.2;
    const fit = Math.max(1, Math.floor((h - (p.narrow ? 24 : 14)) / step));
    const bucketOf = (t: Tick): number => Math.round(xOf(t.tick) / step);
    const totals = new Map<number, number>();
    for (const t of row.ticks) totals.set(bucketOf(t), (totals.get(bucketOf(t)) ?? 0) + 1);
    for (const t of row.ticks) {
      const bucket = bucketOf(t);
      const n = stacks.get(bucket) ?? 0;
      stacks.set(bucket, n + 1);
      const fold = Math.floor(n / fit);
      const passes = t.tick > since;
      const room = limit - row.r - (Math.ceil(totals.get(bucket)! / fit) - 1) * step;
      const x = passes ? Math.max(edge + row.r + 2, Math.min(bucket * step, room)) + fold * step : Math.max(left + row.r, Math.min(edge - row.r - 2, bucket * step) - fold * step);
      const cy = y + h - 7 - row.r - (n % fit) * step;
      if (passes) pen.dot(x, cy, row.r, "changed");
      else pen.ring(x, cy, row.r - 0.6, "text", 0.75, 1.1);
      this.spots.push({ entity: t.entity, x, y: cy });
      if (t.entity === p.selected) {
        pen.ring(x, cy, row.r + 3, "pick", 1, 1.6);
        if (main) pen.text(String(indexOf(t.entity)), x - row.r - 7, cy + 4, "pick", 1, "monoStrong", "right");
      }
    }
  }

  private grid(pen: Pen, p: Paint, title: string, groups: readonly Group[], since: number, r: Rect, whole: boolean): void {
    const sum = whole ? perGroup(groups, since) : perEntity(groups, since);
    pen.text(title, r.x, r.y + 12, "text", 1, "strong");
    pen.text(p.narrow ? `${sum.read} read, ${sum.run} run` : `ticks read ${sum.read}, entities run ${sum.run}`, r.x, r.y + 28, "text", 1, "mono");
    let y = r.y + 40;
    const cell = Math.min(p.narrow ? 11 : 19, (r.w - 2) / 16);
    for (const g of groups) {
      const run = g.newest > since;
      if (!p.narrow) {
        pen.text(whole ? `${g.name}, ${run ? "changed" : "skipped at once"}` : g.name, r.x, y + 9, whole && run ? "changed" : "muted");
        y += 16;
      }
      const lines = Math.ceil(Math.max(1, g.rows.length) / 16);
      if (whole) pen.box(r.x - 3, y - 3, cell * 16 + 5, lines * cell + 5, run ? "changed" : "strong", 1, run ? 1.6 : 1, run ? null : [3, 3]);
      g.rows.forEach((row, i) => {
        const x = r.x + (i % 16) * cell;
        const cy = y + Math.floor(i / 16) * cell;
        const passes = whole ? run : row.tick > since;
        const own = row.tick > since;
        if (passes) pen.fill(x, cy, cell - 2, cell - 2, "changed", own ? 1 : 0.45);
        else pen.box(x, cy, cell - 2, cell - 2, "text", whole ? 0.25 : 0.55);
        if (!whole && !passes) pen.dot(x + (cell - 2) / 2, cy + (cell - 2) / 2, 1.3, "text", 0.8);
        if (row.entity === p.selected) pen.box(x - 2, cy - 2, cell + 2, cell + 2, "pick", 1, 1.6);
        this.spots.push({ entity: row.entity, x: x + cell / 2, y: cy + cell / 2 });
      });
      y += lines * cell + (p.narrow ? 8 : 14);
    }
  }

  pick(_: Paint, x: number, y: number): Entity | null {
    let best: Entity | null = null;
    let score = 9;
    for (const s of this.spots) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < score) {
        score = d;
        best = s.entity;
      }
    }
    return best;
  }
}
