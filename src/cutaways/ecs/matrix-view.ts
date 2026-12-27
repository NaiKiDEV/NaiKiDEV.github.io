import type { ComponentType } from "./component.ts";
import type { Effect } from "./effects.ts";
import { generationOf, indexOf } from "./entity.ts";
import { accessOf, type Paint, type View } from "./paint.ts";
import { clamp, easeOut, num, type Pen, type Rect } from "./pen.ts";
import { BURN_FOR, C, TYPES } from "./scene.ts";
import { conflictsOn, type System } from "./schedule.ts";
import { ENTITY_LANE } from "./trace.ts";
import type { Query } from "./storage.ts";
import type { World } from "./world.ts";

export interface Verdict {
  readonly query: Query | null;
  readonly matches: boolean;
  readonly failing: ReadonlySet<number>;
}

export function judge(world: World, has: (t: ComponentType) => boolean, queries: readonly Query[]): Verdict {
  let best: Verdict = { query: queries[0] ?? null, matches: false, failing: new Set() };
  let score = Infinity;
  for (const query of queries) {
    const failing = new Set([...query.all.filter((c) => !has(c)), ...(query.none ?? []).filter(has)].map((c) => c.id));
    if (failing.size === 0) return { query, matches: true, failing };
    const own = failing.size - query.all.filter((c) => has(c) && !world.types[c.id]?.tag).length * 0.1;
    if (own < score) {
      score = own;
      best = { query, matches: false, failing };
    }
  }
  return best;
}

export function planOrder(p: Paint): { system: System; batch: number }[] {
  return p.runner.plan.steps.flatMap((s) => (s.kind === "system" ? [{ system: s.system, batch: s.batch }] : []));
}

export function queriesOf(p: Paint, system: System): Query[] {
  return (p.runner.ran.get(system.name)?.walks ?? []).map((w) => w.query);
}

const KINDS: readonly (readonly ComponentType[])[] = [
  [C.Position, C.Velocity, C.Health, C.Heading, C.Burning],
  [C.Position, C.Velocity, C.Lifetime, C.Hot],
  [C.Position, C.Emitter],
];

export class EntityStrip implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  left = 92;
  right = 84;
  titled = false;
  private changes = new Map<number, { start: number; added: boolean }>();
  private kind: readonly ComponentType[] = KINDS[0]!;

  private column(i: number, of: number): { x: number; w: number } {
    const w = (this.rect.w - this.left - this.right) / of;
    return { x: this.rect.x + this.left + i * w, w };
  }

  private types(p: Paint): readonly ComponentType[] {
    if (!this.titled) return TYPES;
    const { selected } = p;
    const found = selected !== null && KINDS.find((k) => p.runner.world.storage.has(selected, k[k.length > 2 ? 2 : 1]!));
    if (found) this.kind = found;
    return this.kind;
  }

  effect(p: Paint, e: Effect, at: number, length: number): void {
    if (!e.done || e.command.entity !== p.kept || !("type" in e.command)) return;
    this.changes.set(e.command.type.id, { start: at + (p.fast ? 0 : length * 0.3), added: e.command.kind === "add" });
  }

  busy(now: number): boolean {
    for (const [id, c] of this.changes) if (now > c.start + 700) this.changes.delete(id);
    return this.changes.size > 0;
  }

  settle(): void {
    this.changes.clear();
  }

  draw(pen: Pen, p: Paint): void {
    const { rect } = this;
    const world = p.runner.world;
    const e = p.selected;
    const kept = p.kept;
    const types = this.types(p);
    const of = this.titled ? KINDS[0]!.length : TYPES.length;
    const labels = this.column(0, of).w >= 46;
    if (this.titled) {
      const words = kept === null ? "No entity selected" : e === null ? `Index ${indexOf(kept)}, despawned` : `Index ${indexOf(kept)}, generation ${generationOf(kept)}`;
      pen.text(words, rect.x, rect.y - 8, kept === null ? "muted" : "pick", 1, "strong");
    } else if (this.left > 60) {
      pen.text(kept === null ? "No entity" : `Index ${indexOf(kept)}`, rect.x, rect.y + 13, kept === null ? "muted" : "pick", 1, "strong");
      if (kept !== null) pen.text(e === null ? "despawned" : `generation ${generationOf(kept)}`, rect.x, rect.y + 29, p.tokens.has("id") ? "pick" : "muted", 1);
    } else if (kept !== null) pen.text(String(indexOf(kept)), rect.x, rect.y + rect.h - 4, "pick", 1, "monoStrong");
    types.forEach((type, i) => {
      const { x, w } = this.column(i, of);
      const has = e !== null && world.storage.has(e, type);
      const token = p.types.has(type.id);
      const change = this.changes.get(type.id);
      const t = change ? clamp((p.now - change.start) / 420) : 1;
      const top = labels ? rect.y : rect.y + rect.h - 15;
      const h = labels ? rect.h : 15;
      const bw = w - (labels ? 5 : 3);
      const fire = type === C.Burning || type === C.Hot;
      if (has) {
        const grown = change?.added ? easeOut(t) : 1;
        pen.fill(x, top + h * (1 - grown), bw, h * grown, fire ? "fire" : "text", fire ? 0.24 : 0.1);
        pen.box(x, top, bw, h, token ? "pick" : fire ? "fire" : "text", token || fire ? 1 : 0.6, token ? 1.6 : 1);
      } else {
        if (change && !change.added && t < 1) pen.fill(x, top + h * easeOut(t), bw, h * (1 - easeOut(t)), "fire", 0.24);
        pen.box(x, top, bw, h, token ? "pick" : "strong", 1, 1, [2, 3]);
      }
      if (!labels) {
        pen.slanted(type.name, x + bw / 2 + 2, top - 5, token ? "pick" : has ? "text" : "muted", has || token ? 1 : 0.75);
        return;
      }
      pen.text(type.name, x + 6, rect.y + 14, token ? "pick" : has ? "text" : "muted", has || token ? 1 : 0.8);
      if (!has || e === null) return;
      if (type.tag) return;
      const values = type.fields.map((f) => num(world.storage.get(e, type, f)));
      pen.text((type === C.Emitter ? values.slice(0, 2) : values).join(" "), x + 6, rect.y + 31, "text", 1, "mono");
      const share = type === C.Health ? world.storage.get(e, type, "value") / 100 : type === C.Burning ? world.storage.get(e, type, "left") / BURN_FOR : type === C.Lifetime ? world.storage.get(e, type, "left") / 3 : -1;
      if (share >= 0) pen.fill(x + 1, rect.y + h - 3, (bw - 2) * clamp(share), 2, fire ? "fire" : "text", 0.8);
    });
  }
}

export class MatrixView implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  mode: "entity" | "access" = "entity";
  left = 92;
  right = 84;
  private rows: { system: System; y: number; h: number }[] = [];

  private column(i: number): number {
    const w = (this.rect.w - this.left - this.right) / TYPES.length;
    return this.rect.x + this.left + (i + 0.5) * w - (w >= 46 ? 2.5 : 1.5);
  }

  draw(pen: Pen, p: Paint): void {
    const { rect } = this;
    const order = planOrder(p);
    const head = this.mode === "access" ? 50 : 6;
    const h = Math.min(this.mode === "access" ? 30 : 26, (rect.h - head) / Math.max(1, order.length));
    this.rows = order.map(({ system }, i) => ({ system, y: rect.y + head + i * h, h }));
    if (this.mode === "access") {
      TYPES.forEach((t, i) => pen.slanted(t.name, this.column(i) + 3, rect.y + head - 7, p.types.has(t.id) ? "pick" : "text"));
      pen.line(rect.x, rect.y + head - 1, rect.x + rect.w, rect.y + head - 1, "strong");
    }
    TYPES.forEach((t, i) => {
      const x = this.column(i);
      pen.line(x, rect.y + head, x, rect.y + head + h * order.length, p.types.has(t.id) ? "pick" : "strong", p.types.has(t.id) ? 0.9 : 0.55, 1, [1, 4]);
    });
    if (this.mode === "access") this.clashes(pen, p);
    order.forEach(({ system, batch }, i) => {
      const next = order[i + 1];
      const y = this.rows[i]!.y;
      if (this.mode === "access") this.accessRow(pen, p, system, y, h);
      else this.entityRow(pen, p, system, y, h);
      if (this.mode === "access" && next && next.batch !== batch) pen.line(rect.x, Math.round(y + h) - 0.5, rect.x + rect.w, Math.round(y + h) - 0.5, p.tokens.has("batch") ? "pick" : "line", 1);
    });
  }

  private wash(pen: Pen, p: Paint, system: System, y: number, h: number): boolean {
    const on = p.shown?.system === system || p.active.has(system.name) || p.tokens.has(`s:${system.name}`);
    if (on) pen.fill(this.rect.x - 4, y + 1, this.rect.w + 8, h - 2, "text", 0.075);
    return on;
  }

  private entityRow(pen: Pen, p: Paint, system: System, y: number, h: number): void {
    const world = p.runner.world;
    const e = p.selected;
    const mid = y + h / 2;
    const on = this.wash(pen, p, system, y, h);
    const verdict = judge(world, (t) => e !== null && world.storage.has(e, t), queriesOf(p, system));
    const { query } = verdict;
    const a = verdict.matches ? 1 : 0.46;
    pen.text(system.name, this.rect.x, mid + 4, on ? "text" : verdict.matches ? "text" : "muted", 1, on ? "strong" : "sans");
    if (!query) return;
    const ids = [...query.all, ...(query.none ?? [])].map((c) => c.id);
    const [low, high] = [Math.min(...ids), Math.max(...ids)];
    if (low !== high) pen.line(this.column(low), mid, this.column(high), mid, "text", a * 0.5);
    for (const c of query.all) {
      const x = this.column(c.id);
      const failing = verdict.failing.has(c.id);
      pen.dot(x, mid, 6, "bg");
      pen.mark(accessOf(system, c) ?? "need", x, mid, failing ? 1 : a);
      if (failing) pen.ring(x, mid, 7.5, "text", 0.85, 1.1, [2, 2]);
    }
    for (const c of query.none ?? []) {
      const x = this.column(c.id);
      pen.dot(x, mid, 6, "bg");
      pen.mark("none", x, mid, verdict.failing.has(c.id) ? 1 : a);
      if (verdict.failing.has(c.id)) pen.ring(x, mid, 7.5, "text", 0.85, 1.1, [2, 2]);
    }
    const right = this.rect.x + this.rect.w;
    if (this.right < 40) {
      if (verdict.matches) pen.dot(right - 5, mid, 3, "text");
      else pen.line(right - 8, mid, right - 2, mid, "muted");
      return;
    }
    const changed = Boolean(query.changed?.length);
    const ran = e !== null && (p.runner.ran.get(system.name)?.touches.flags(ENTITY_LANE, e) ?? 0) > 0;
    const word = !verdict.matches ? "skipped" : changed && !ran ? "no change" : "processed";
    pen.text(word, right, mid + 4, verdict.matches && !(changed && !ran) ? "text" : "muted", 1, "sans", "right");
  }

  private accessRow(pen: Pen, p: Paint, system: System, y: number, h: number): void {
    const mid = y + h / 2;
    const on = this.wash(pen, p, system, y, h);
    pen.text(system.name, this.rect.x, mid + 4, on ? "pick" : "text", 1, on ? "strong" : "sans");
    for (const c of [...system.reads, ...system.writes]) {
      pen.dot(this.column(c.id), mid, 6, "bg");
      pen.mark(accessOf(system, c) ?? "need", this.column(c.id), mid);
    }
    if (!system.commands) return;
    const x = this.rect.x + this.rect.w - (this.right < 40 ? 8 : 60);
    const token = p.tokens.has("commands");
    if (this.right >= 40) pen.text("commands", this.rect.x + this.rect.w, mid + 4, token ? "pick" : "muted", 1, "sans", "right");
    else pen.command("spawn", x, mid, token ? "pick" : "muted");
  }

  private clashes(pen: Pen, p: Paint): void {
    const { ctx } = pen;
    const focus = p.shown?.system ?? null;
    for (let i = 0; i < this.rows.length; i++) {
      for (let j = i + 1; j < this.rows.length; j++) {
        const a = this.rows[i]!;
        const b = this.rows[j]!;
        const mine = focus === a.system || focus === b.system;
        for (const c of conflictsOn(a.system, b.system)) {
          const x = this.column(c.id);
          const y0 = a.y + a.h / 2;
          const y1 = b.y + b.h / 2;
          const bulge = Math.min(17, 7 + (j - i) * 2.4) * (this.right < 40 ? 0.7 : 1);
          ctx.strokeStyle = pen.inks.of("clash", mine ? 1 : focus ? 0.38 : 0.8);
          ctx.lineWidth = mine ? 2 : 1.2;
          ctx.beginPath();
          ctx.moveTo(x + 5, y0);
          ctx.bezierCurveTo(x + bulge + 5, y0 + 2, x + bulge + 5, y1 - 2, x + 5, y1);
          ctx.stroke();
        }
      }
    }
  }

  systemAt(x: number, y: number): string | null {
    if (x < this.rect.x || x > this.rect.x + this.rect.w) return null;
    return this.rows.find((r) => y >= r.y && y < r.y + r.h)?.system.name ?? null;
  }
}
