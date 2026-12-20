import { ArchetypeStorage, type Table } from "./archetype.ts";
import type { ComponentType } from "./component.ts";
import { generationOf, indexOf, type Entity } from "./entity.ts";
import { palette, type Palette } from "./palette.ts";
import { SparseStorage, type SparseSet } from "./sparse.ts";
import { ENTITY_LANE, LOOKUP, READ, SKIP, VISIT, WRITE, type Touches } from "./trace.ts";
import type { World } from "./world.ts";

export type LaneKind = "entity" | "column" | "sparse" | "dense" | "values";

export interface StoragePaint {
  readonly world: World;
  readonly touches: Touches | null;
  readonly since: number | null;
  readonly selected: Entity | null;
  readonly occupant: Entity | null;
  readonly focusTypes: ReadonlySet<number>;
  readonly idLanes: boolean;
  readonly hover: Hit | null;
}

interface LaneBox {
  readonly kind: LaneKind;
  readonly label: string;
  readonly type: ComponentType | null;
  readonly length: number;
  readonly ys: number[];
}

interface Block {
  readonly table: Table | null;
  readonly set: SparseSet | null;
  readonly top: number;
  readonly lanes: LaneBox[];
  readonly lines: number;
}

export interface Hit {
  readonly table: Table | null;
  readonly set: SparseSet | null;
  readonly lane: LaneKind;
  readonly type: ComponentType | null;
  readonly index: number;
}

const HEADER = 15;
const LINE_GAP = 5;
const BLOCK_GAP = 8;

export class StorageView {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private colors: Palette;
  private blocks: Block[] = [];
  private width = 0;
  private height = 0;
  private dpr = 1;
  private cell = 4;
  private perLine = 100;
  private labelW = 66;
  private laneH = 8;
  private last: StoragePaint | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D context");
    this.ctx = ctx;
    this.colors = palette();
  }

  private layout(world: World, width: number): number {
    const narrow = width < 420;
    this.labelW = narrow ? 52 : 66;
    this.laneH = narrow ? 7 : 8;
    const avail = Math.max(40, width - this.labelW - 4);
    const s = world.storage;
    let longest = 1;
    if (s instanceof ArchetypeStorage) for (const t of s.tables) longest = Math.max(longest, t.length);
    if (s instanceof SparseStorage) {
      for (const set of s.sets) longest = Math.max(longest, set.length, Math.min(set.sparse.length, world.entities.size));
    }
    const fit = Math.floor(avail / longest);
    this.cell = Math.max(2, Math.min(10, fit));
    this.perLine = Math.max(1, Math.floor(avail / this.cell));
    const blocks: Block[] = [];
    let y = 2;
    const add = (table: Table | null, set: SparseSet | null, lanes: Omit<LaneBox, "ys">[]): void => {
      const top = y;
      const lines = Math.max(1, ...lanes.map((l) => Math.ceil(l.length / this.perLine)));
      y += HEADER;
      const boxes: LaneBox[] = lanes.map((l) => ({ ...l, ys: [] }));
      for (let line = 0; line < lines; line++) {
        for (const b of boxes) {
          b.ys.push(y);
          y += this.laneH + 2;
        }
        if (line < lines - 1) y += LINE_GAP;
      }
      y += BLOCK_GAP;
      blocks.push({ table, set, top, lanes: boxes, lines });
    };
    if (s instanceof ArchetypeStorage) {
      for (const t of s.tables) {
        add(t, null, [{ kind: "entity", label: "entity", type: null, length: t.length }, ...t.columns.map((c) => ({ kind: "column" as const, label: c.type.name, type: c.type, length: t.length }))]);
      }
    } else if (s instanceof SparseStorage) {
      for (const set of s.sets) {
        const lanes: Omit<LaneBox, "ys">[] = [
          { kind: "sparse", label: "sparse", type: set.type, length: Math.min(set.sparse.length, world.entities.size) },
          { kind: "dense", label: "dense", type: set.type, length: set.length },
        ];
        if (!set.type.tag) lanes.push({ kind: "values", label: "values", type: set.type, length: set.length });
        add(null, set, lanes);
      }
    }
    this.blocks = blocks;
    return Math.ceil(y);
  }

  focusRange(preferSelected: boolean): { top: number; bottom: number; selected: boolean } | null {
    const p = this.last;
    if (!p) return null;
    const touches = p.touches;
    const touched = (b: Block): boolean =>
      touches !== null &&
      ((b.table !== null && touches.tables.has(b.table.id)) ||
        (b.set !== null && (touches.drivers.has(b.set.type.id) || (touches.cells.get(b.set.type.id)?.size ?? 0) > 0)));
    const holds = (b: Block): boolean => {
      const e = p.selected;
      if (e === null) return false;
      if (b.set) return b.set.position(e) >= 0;
      if (b.table) for (let row = 0; row < b.table.length; row++) if (b.table.entities[row] === e) return true;
      return false;
    };
    const held = this.blocks.filter(holds);
    let picked = preferSelected && held.length ? held : this.blocks.filter(touched);
    if (!picked.length) picked = held;
    if (!picked.length) return null;
    const bottomOf = (b: Block): number => {
      const lane = b.lanes[b.lanes.length - 1];
      return lane ? (lane.ys[lane.ys.length - 1] ?? b.top) + this.laneH : b.top + HEADER;
    };
    return { top: Math.min(...picked.map((b) => b.top)), bottom: Math.max(...picked.map(bottomOf)), selected: picked === held };
  }

  draw(p: StoragePaint): void {
    this.last = p;
    const width = this.canvas.parentElement?.clientWidth ?? 300;
    const height = this.layout(p.world, width);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (width !== this.width || height !== this.height || dpr !== this.dpr) {
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
      this.colors = palette();
    }
    const { ctx, colors } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.textBaseline = "middle";
    for (const block of this.blocks) {
      if (block.table) this.drawTable(block, block.table, p);
      else if (block.set) this.drawSet(block, block.set, p);
    }
  }

  private x(i: number): number {
    return this.labelW + (i % this.perLine) * this.cell;
  }

  private y(lane: LaneBox, i: number): number {
    return lane.ys[Math.floor(i / this.perLine)] ?? 0;
  }

  private fill(lane: LaneBox, i: number, color: string): void {
    const gap = this.cell >= 4 ? 1 : 0;
    this.ctx.fillStyle = color;
    this.ctx.fillRect(this.x(i), this.y(lane, i), this.cell - gap, this.laneH);
  }

  private outline(lane: LaneBox, i: number, color: string, span = 1, dashed = false): void {
    const gap = this.cell >= 4 ? 1 : 0;
    const x = this.x(i);
    const y = this.y(lane, i);
    const h = span === 1 ? this.laneH : (this.laneH + 2) * span - 2;
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = 1.2;
    this.ctx.setLineDash(dashed ? [2, 2] : []);
    this.ctx.strokeRect(x - 1.5, y - 1.5, this.cell - gap + 3, h + 3);
    this.ctx.setLineDash([]);
  }

  private labels(block: Block, p: StoragePaint, header: { text: string; color: string }[], right: string, matched: boolean): void {
    const { ctx, colors } = this;
    ctx.font = `500 10.5px "IBM Plex Mono", ui-monospace, monospace`;
    let x = 0;
    const y = block.top + HEADER / 2 - 1;
    for (const h of header) {
      ctx.fillStyle = h.color;
      ctx.fillText(h.text, x, y);
      x += ctx.measureText(h.text).width + 9;
    }
    ctx.font = `9.5px "IBM Plex Mono", ui-monospace, monospace`;
    ctx.fillStyle = matched ? colors.cyan : colors.muted;
    const w = ctx.measureText(right).width;
    if (x + w < this.width) ctx.fillText(right, this.width - w, y);
    for (const lane of block.lanes) {
      const focused =
        (lane.type !== null && lane.kind !== "entity" && p.focusTypes.has(lane.type.id) && block.table !== null) ||
        (p.idLanes && (lane.kind === "entity" || lane.kind === "dense"));
      ctx.fillStyle = focused ? colors.cyan : colors.muted;
      for (const ly of lane.ys) ctx.fillText(lane.label, 0, ly + this.laneH / 2);
    }
  }

  private tone(flags: number, base: string): string {
    const c = this.colors;
    if (flags & WRITE) return c.accent;
    if (flags & READ) return c.blue;
    if (flags & LOOKUP) return c.violet;
    if (flags & VISIT) return c.visit;
    if (flags & SKIP) return c.skip;
    return base;
  }

  private drawTable(block: Block, table: Table, p: StoragePaint): void {
    const { colors } = this;
    const touches = p.touches;
    const matched = touches?.tables.has(table.id) ?? false;
    const header = table.types.map((t) => ({
      text: t.name,
      color: p.focusTypes.has(t.id) ? colors.cyan : t.tag ? colors.muted : matched ? colors.text : "rgba(236,232,223,0.72)",
    }));
    this.labels(block, p, header, `${table.length} ${table.length === 1 ? "row" : "rows"}`, matched);
    const selected = p.selected;
    let selectedRow = -1;
    let occupantRow = -1;
    for (const lane of block.lanes) {
      const focused = (lane.type !== null && p.focusTypes.has(lane.type.id)) || (p.idLanes && lane.kind === "entity");
      const base = focused ? colors.cyanWash : lane.kind === "entity" ? colors.cellStrong : colors.cell;
      const col = lane.type ? table.column.get(lane.type.id) : null;
      for (let row = 0; row < table.length; row++) {
        const e = table.entities[row] ?? 0;
        if (e === selected) selectedRow = row;
        if (e === p.occupant) occupantRow = row;
        let color = base;
        if (p.since !== null && col && (col.ticks[row] ?? 0) > p.since) color = colors.lime;
        else if (touches) color = this.tone(touches.flags(lane.kind === "entity" ? ENTITY_LANE : (lane.type?.id ?? -2), e), base);
        this.fill(lane, row, color);
      }
    }
    const first = block.lanes[0];
    if (first && selectedRow >= 0) this.outline(first, selectedRow, colors.cyan, block.lanes.length);
    if (first && occupantRow >= 0) this.outline(first, occupantRow, colors.cyan, block.lanes.length, true);
    this.hoverMark(block, p, (hit) => hit.table === table);
  }

  private drawSet(block: Block, set: SparseSet, p: StoragePaint): void {
    const { ctx, colors } = this;
    const touches = p.touches;
    const driver = touches?.drivers.has(set.type.id) ?? false;
    const focused = p.focusTypes.has(set.type.id);
    this.labels(block, p, [{ text: set.type.name, color: focused ? colors.cyan : driver ? colors.text : "rgba(236,232,223,0.72)" }], `${set.length} ${set.length === 1 ? "entry" : "entries"}`, driver);
    const lanes = new Map(block.lanes.map((l) => [l.kind, l] as const));
    const sparse = lanes.get("sparse");
    const dense = lanes.get("dense");
    const values = lanes.get("values");
    const flags = touches?.cells.get(set.type.id);
    const base = focused ? colors.cyanWash : colors.cell;
    if (sparse) {
      for (let i = 0; i < sparse.length; i++) {
        const at = set.sparse[i] ?? -1;
        if (at < 0) continue;
        this.fill(sparse, i, base);
      }
      if (flags) for (const [e, f] of flags) if (f & LOOKUP && indexOf(e) < sparse.length) this.fill(sparse, indexOf(e), colors.violet);
    }
    for (let at = 0; at < set.length; at++) {
      const e = set.dense[at] ?? 0;
      const f = flags?.get(e) ?? 0;
      if (dense) this.fill(dense, at, f & VISIT ? colors.visit : p.idLanes ? colors.cyanWash : colors.cellStrong);
      if (values) {
        let color = base;
        if (p.since !== null && (set.ticks[at] ?? 0) > p.since) color = colors.lime;
        else color = this.tone(f & (READ | WRITE | SKIP), base);
        this.fill(values, at, color);
      }
    }
    const selected = p.selected;
    if (selected !== null && sparse && dense) {
      const at = set.position(selected);
      const index = indexOf(selected);
      if (at >= 0) {
        this.outline(sparse, index, colors.cyan);
        this.outline(dense, at, colors.cyan, values ? 2 : 1);
        ctx.strokeStyle = colors.cyan;
        ctx.lineWidth = 1;
        ctx.beginPath();
        const x1 = this.x(index) + this.cell / 2;
        const y1 = this.y(sparse, index) + this.laneH + 1.5;
        const x2 = this.x(at) + this.cell / 2;
        const y2 = this.y(dense, at) - 1.5;
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
    if (p.occupant !== null && sparse && dense) {
      const at = set.position(p.occupant);
      if (at >= 0) {
        this.outline(sparse, indexOf(p.occupant), colors.cyan, 1, true);
        this.outline(dense, at, colors.cyan, values ? 2 : 1, true);
      }
    }
    this.hoverMark(block, p, (hit) => hit.set === set);
  }

  private hoverMark(block: Block, p: StoragePaint, mine: (hit: Hit) => boolean): void {
    const hit = p.hover;
    if (!hit || !mine(hit)) return;
    const lane = block.lanes.find((l) => l.kind === hit.lane && (l.type?.id ?? -1) === (hit.type?.id ?? -1));
    if (lane && hit.index < lane.length) this.outline(lane, hit.index, this.colors.text);
  }

  hit(clientX: number, clientY: number): Hit | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < this.labelW) return null;
    const col = Math.floor((x - this.labelW) / this.cell);
    if (col >= this.perLine) return null;
    for (const block of this.blocks) {
      for (const lane of block.lanes) {
        for (let line = 0; line < lane.ys.length; line++) {
          const ly = lane.ys[line] ?? 0;
          if (y < ly - 1 || y > ly + this.laneH + 1) continue;
          const index = line * this.perLine + col;
          if (index >= lane.length) return null;
          return { table: block.table, set: block.set, lane: lane.kind, type: lane.type, index };
        }
      }
    }
    return null;
  }

  entityAt(hit: Hit): Entity | null {
    if (hit.table) return hit.index < hit.table.length ? (hit.table.entities[hit.index] ?? null) : null;
    if (!hit.set) return null;
    if (hit.lane === "sparse") {
      const at = hit.set.sparse[hit.index] ?? -1;
      return at >= 0 ? (hit.set.dense[at] ?? null) : null;
    }
    return hit.index < hit.set.length ? (hit.set.dense[hit.index] ?? null) : null;
  }

  describe(hit: Hit): string {
    const id = (e: Entity): string => `index ${indexOf(e)}, generation ${generationOf(e)}`;
    const nums = (type: ComponentType, read: (field: number) => number): string => type.fields.map((f, i) => `${f} ${num(read(i))}`).join(", ");
    if (hit.table) {
      const t = hit.table;
      const e = t.entities[hit.index] ?? 0;
      if (hit.lane === "entity") return `Row ${hit.index}: ${id(e)}`;
      const col = hit.type ? t.column.get(hit.type.id) : null;
      if (!col || !hit.type) return "";
      return `Row ${hit.index}, ${hit.type.name}: ${nums(hit.type, (i) => col.fields[i]?.[hit.index] ?? 0)}`;
    }
    const set = hit.set;
    if (!set) return "";
    if (hit.lane === "sparse") {
      const at = set.sparse[hit.index] ?? -1;
      return at >= 0 ? `${set.type.name} sparse ${hit.index}: dense ${at}` : `${set.type.name} sparse ${hit.index}: empty`;
    }
    const e = set.dense[hit.index] ?? 0;
    if (hit.lane === "dense") return `${set.type.name} dense ${hit.index}: ${id(e)}`;
    return `${set.type.name} dense ${hit.index}: ${nums(set.type, (i) => set.fields[i]?.[hit.index] ?? 0)}`;
  }
}

export function num(n: number): string {
  const v = Math.abs(n) < 0.05 ? 0 : n;
  return Number.isInteger(v) ? String(v) : v.toFixed(Math.abs(v) >= 100 ? 0 : 1);
}
