import { BufferView } from "./buffer-view.ts";
import { CostView } from "./cost-view.ts";
import type { Effect } from "./effects.ts";
import type { Entity } from "./entity.ts";
import { drawLegend, type Key } from "./legend.ts";
import { MatchView } from "./match-view.ts";
import { EntityStrip, MatrixView, queriesOf } from "./matrix-view.ts";
import type { Paint, Point, View } from "./paint.ts";
import { inside, type Pen, type Rect } from "./pen.ts";
import type { Show } from "./preset.ts";
import { SetsView } from "./sets-view.ts";
import { SlotsView } from "./slots-view.ts";
import { TablesView } from "./tables-view.ts";
import { TicksView } from "./ticks-view.ts";
import { TimelineView } from "./timeline-view.ts";
import { WorldView } from "./world-view.ts";

export type Page = "model" | "storage" | "queries" | "schedule";

const LEGEND = 18;

export class Stage {
  readonly page: Page;
  readonly world = new WorldView();
  readonly strip = new EntityStrip();
  readonly matrix = new MatrixView();
  readonly match = new MatchView();
  readonly tables = new TablesView();
  readonly sets = new SetsView();
  readonly slots = new SlotsView();
  readonly buffer = new BufferView();
  readonly ticks = new TicksView();
  readonly timeline = new TimelineView();
  readonly cost = new CostView();
  private views: View[] = [];
  private keys: readonly Key[] = [];
  private legendAt: Rect = { x: 0, y: 0, w: 1, h: LEGEND };
  width = 1;
  height = 1;

  constructor(page: Page) {
    this.page = page;
    this.matrix.mode = page === "schedule" ? "access" : "entity";
    this.tables.unitsOnly = page === "model";
    this.match.withQuery = page === "queries";
    this.buffer.origin = (r) => (r.by === null ? null : this.anchor(this.paint, r.by));
    this.tables.origin = (e) => this.source(e);
  }

  private paint: Paint | null = null;
  private queried = false;

  private anchor(p: Paint | null, e: Entity): Point | null {
    if (!p) return null;
    for (const v of this.views) {
      if (v === this.world) continue;
      const at = v.anchor?.(p, e);
      if (at) return at;
    }
    return this.has(this.world) ? this.world.anchor(p, e) : null;
  }

  private source(e: Effect): Point | null {
    const token = this.has(this.buffer) ? this.buffer.spot(e) : null;
    if (token) return token;
    return this.paint && this.has(this.world) ? this.world.anchor(this.paint, e.command.entity) : null;
  }

  has(v: View): boolean {
    return this.views.includes(v);
  }

  private set(v: View, x: number, y: number, w: number, h: number): void {
    v.rect = { x, y, w, h };
    this.views.push(v);
  }

  arrange(width: number, height: number, show: Show, sparse: boolean, narrow: boolean): void {
    this.width = width;
    this.height = height;
    this.views = [];
    this.legendAt = { x: 0, y: height - LEGEND, w: width, h: LEGEND };
    const h = height - LEGEND - 8;
    this.strip.titled = false;
    this.queried = false;
    this.sets.only = null;
    if (this.page === "model") this.model(width, h, show, narrow);
    else if (this.page === "storage") this.storage(width, h, show, sparse, narrow);
    else if (this.page === "queries") this.queries(width, h, show, sparse, narrow);
    else this.schedule(width, h, show, narrow);
  }

  private model(w: number, h: number, show: Show, narrow: boolean): void {
    if (narrow && show === "schedule") {
      this.set(this.timeline, 0, 0, w, h);
      this.keys = ["row", "idle", "waits"];
      return;
    }
    const panel = narrow ? 192 : 214;
    const ww = Math.min(w, Math.round(((h - panel) * 16) / 9));
    const wh = WorldView.height(ww);
    const top = wh + (narrow ? 12 : 20);
    this.set(this.world, Math.round((w - ww) / 2), 0, ww, wh);
    if (show === "sets") {
      this.set(this.match, 0, top - 6, w, h - top + 6);
      this.keys = ["fire", "selected"];
    } else if (show === "tables") {
      this.set(this.tables, narrow ? 0 : 20, top, narrow ? w : w - 40, h - top);
      this.keys = ["read", "write", "selected", "capacity"];
    } else if (show === "ids") {
      this.set(this.slots, 0, top, w, h - top);
      this.keys = ["selected", "live", "free", "generation"];
    } else if (show === "schedule") {
      this.set(this.timeline, 0, top, w, h - top);
      this.keys = ["row", "idle", "waits"];
    } else {
      this.strip.left = this.matrix.left = narrow ? 46 : 92;
      this.strip.right = this.matrix.right = narrow ? 14 : 78;
      const s = narrow ? 58 : 40;
      this.set(this.strip, 0, top, w, s);
      this.set(this.matrix, 0, top + s, w, h - top - s);
      this.keys = ["read", "write", "need", "none", "unmet"];
    }
  }

  private body(x: number, y: number, w: number, h: number, sparse: boolean): void {
    if (sparse) this.set(this.sets, x, y, w, h);
    else this.set(this.tables, x, y, w, h);
  }

  private inspector(x: number, y: number, w: number): void {
    this.strip.titled = true;
    this.strip.left = this.strip.right = 0;
    this.set(this.strip, x, y + 20, w, 40);
  }

  private storage(w: number, h: number, show: Show, sparse: boolean, narrow: boolean): void {
    this.keys = sparse ? ["selected", "read", "write", "lookup"] : ["selected", "read", "write", "fire", "capacity"];
    if (narrow) {
      if (show === "world") {
        const costs = 96;
        const ww = Math.min(w, Math.round((Math.max(90, h - costs - 84) * 16) / 9));
        const wh = WorldView.height(ww);
        this.set(this.world, Math.round((w - ww) / 2), 0, ww, wh);
        this.inspector(0, wh + 8, w);
        this.set(this.cost, 0, Math.min(wh + 100, h - costs), w, costs);
        this.keys = ["selected", "fire"];
      } else this.body(0, 0, w, h, sparse);
      return;
    }
    const wh = Math.round(Math.max(170, Math.min(h * 0.29, 230)));
    const ww = Math.round((wh * 16) / 9);
    this.set(this.world, 0, 0, ww, wh);
    this.inspector(ww + 24, 0, w - ww - 24);
    this.set(this.cost, ww + 24, 74, w - ww - 24, Math.min(110, wh - 74));
    this.body(0, wh + 20, w, h - wh - 20, sparse);
  }

  private queries(w: number, h: number, show: Show, sparse: boolean, narrow: boolean): void {
    if (show === "world" && narrow) {
      const wh = WorldView.height(w);
      this.set(this.world, 0, 0, w, wh);
      this.inspector(0, wh + 12, w);
      this.keys = ["selected", "fire"];
      return;
    }
    if (show === "commands") {
      const top = narrow ? 158 : Math.round(Math.min(230, h * 0.35));
      const ww = narrow ? 0 : Math.round((Math.min(top - 20, 200) * 16) / 9);
      this.set(this.buffer, 0, 0, narrow ? w : w - ww - 24, top);
      if (!narrow) this.set(this.world, w - ww, 0, ww, WorldView.height(ww));
      this.body(0, top + (narrow ? 8 : 16), w, h - top - (narrow ? 8 : 16), sparse);
      this.keys = ["spawn", "despawn", "add", "remove", "selected"];
      return;
    }
    if (show === "ids") {
      const top = narrow ? 158 : 210;
      this.set(this.buffer, 0, 0, w, top);
      this.set(this.slots, 0, top + 20, w, h - top - 20);
      this.keys = ["spawn", "selected", "live", "free", "generation"];
      return;
    }
    if (show === "changes") {
      const wh = narrow ? 0 : Math.round(h * 0.25);
      this.set(this.ticks, 0, 0, w, h - wh - (narrow ? 0 : 18));
      if (!narrow) {
        const ww = Math.round((wh * 16) / 9);
        this.set(this.world, 0, h - wh, ww, wh);
        this.inspector(ww + 24, h - wh + 20, w - ww - 24);
      }
      this.keys = ["changed", "unchanged", "selected"];
      return;
    }
    const wh = narrow ? 0 : Math.round(Math.min(h * 0.37, (w * 0.58 * 9) / 16));
    const ww = Math.round((wh * 16) / 9);
    const top = h - wh - (narrow ? 0 : 20);
    if (sparse) {
      this.queried = true;
      this.set(this.sets, 0, 0, w, top);
    } else this.set(this.match, 0, 0, w, top);
    if (!narrow) {
      this.set(this.world, 0, h - wh, ww, wh);
      this.set(this.buffer, ww + 26, h - wh, w - ww - 26, wh);
    }
    this.keys = sparse ? ["read", "write", "lookup", "selected"] : ["read", "write", "need", "none", "unmet", "selected"];
  }

  private schedule(w: number, h: number, show: Show, narrow: boolean): void {
    this.matrix.left = narrow ? 52 : 62;
    this.matrix.right = narrow ? 22 : 74;
    if (narrow) {
      if (show === "access") {
        this.set(this.matrix, 0, 0, w, h);
        this.keys = ["read", "write", "clash", "record"];
      } else if (show === "world") {
        this.set(this.world, 0, 0, w, WorldView.height(w));
        this.keys = ["selected", "fire"];
      } else {
        this.set(this.timeline, 0, 0, w, h);
        this.keys = ["row", "idle", "waits"];
      }
      return;
    }
    const top = Math.round(Math.min(356, h * 0.56));
    const mw = Math.round(w * 0.53);
    this.set(this.timeline, 0, 0, w, top);
    this.set(this.matrix, 0, top + 18, mw, h - top - 18);
    const ww = w - mw - 28;
    this.set(this.world, mw + 28, top + 18 + 49, ww, WorldView.height(ww));
    this.keys = ["row", "idle", "read", "write", "clash"];
  }

  draw(pen: Pen, p: Paint): void {
    this.paint = p;
    if (this.queried) this.sets.only = p.shown ? new Set(queriesOf(p, p.shown.system).flatMap((q) => [...q.all, ...(q.none ?? [])].map((c) => c.id))) : null;
    if (this.page === "model") this.leader(pen, p);
    for (const v of this.views) if (v !== this.buffer) v.draw(pen, p);
    if (this.has(this.buffer)) this.buffer.draw(pen, p);
    drawLegend(pen, this.keys, this.legendAt);
  }

  private leader(pen: Pen, p: Paint): void {
    const at = p.selected === null ? null : this.world.anchor(p, p.selected);
    if (!at) return;
    const floor = this.world.rect.y + this.world.rect.h;
    const to = this.has(this.strip) ? { x: 4, y: this.strip.rect.y - 2 } : this.has(this.slots) ? { x: 4, y: this.slots.rect.y } : this.has(this.tables) ? this.tables.anchor(p, p.selected!) : null;
    if (!to) return;
    const y = floor + 7;
    pen.line(at.x, at.y + 20, at.x, y, "pick", 0.7, 1, [2, 3]);
    pen.line(at.x, y, to.x, y, "pick", 0.7, 1, [2, 3]);
    pen.line(to.x, y, to.x, to.y, "pick", 0.7, 1, [2, 3]);
  }

  effect(p: Paint, e: Effect, at: number, length: number): void {
    this.paint = p;
    for (const v of this.views) v.effect?.(p, e, at, length);
  }

  busy(now: number): boolean {
    let busy = false;
    for (const v of this.views) if (v.busy?.(now)) busy = true;
    return busy;
  }

  settle(): void {
    for (const v of [this.world, this.strip, this.match, this.tables, this.sets, this.slots, this.buffer]) v.settle();
  }

  under(x: number, y: number): View | null {
    return this.views.find((v) => inside(v.rect, x, y)) ?? null;
  }

  pick(p: Paint, x: number, y: number): Entity | null {
    return this.under(x, y)?.pick?.(p, x, y) ?? null;
  }

  describe(p: Paint, x: number, y: number): string {
    return this.under(x, y)?.describe?.(p, x, y) ?? "";
  }

  systemAt(x: number, y: number): string | null {
    return this.under(x, y)?.systemAt?.(x, y) ?? null;
  }
}
