import { partState } from "./record.ts";
import type { Cell, CellsPart, DrawPart, LinePart, Part, Row, RowsPart } from "./types.ts";

const SVG = "http://www.w3.org/2000/svg";
const ROW = 15;
const HEAD = 15;
const TITLE = 16;
const LINE = 16;
const GAP = 9;
const CHAR = 6.62;

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Readonly<Record<string, string | number>> = {}, text?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  if (text !== undefined) el.textContent = text;
  return el;
}

function tone(el: SVGElement, value: string | undefined): void {
  if (value) el.dataset.tone = value;
  else delete el.dataset.tone;
}

function rowsHeight(part: RowsPart, count: number): number {
  const labelled = part.columns.some((c) => c.label);
  return (part.title || part.count ? TITLE : 0) + (labelled ? HEAD : 0) + count * ROW;
}

function cellsHeight(part: CellsPart, w: number): number {
  const gap = part.gap ?? 3;
  const per = perLine(part, w);
  const lines = Math.max(1, Math.ceil(part.cells.length / per));
  return (part.title || part.count ? TITLE : 0) + lines * (part.size.h + gap) - gap;
}

function perLine(part: CellsPart, w: number): number {
  const gap = part.gap ?? 3;
  return part.per ?? Math.max(1, Math.floor((w + gap) / (part.size.w + gap)));
}

export interface Placed {
  readonly part: Part;
  readonly y: number;
  readonly h: number;
  readonly rows: number;
}

export function layoutParts(parts: readonly Part[], w: number, h: number): Placed[] {
  const wanted = parts.map((part) => {
    if (part.kind === "line") return LINE;
    if (part.kind === "draw") return part.h;
    if (part.kind === "cells") return cellsHeight(part, w);
    return rowsHeight(part, part.max ?? part.rows.length);
  });
  const fixed = parts.reduce((sum, part, i) => sum + (part.kind === "rows" ? 0 : wanted[i]!), 0) + GAP * Math.max(0, parts.length - 1);
  let room = h - fixed;
  const flexible = parts.map((part, i) => ({ i, want: wanted[i]!, part })).filter((x) => x.part.kind === "rows");
  const given = new Map<number, number>();
  [...flexible]
    .sort((a, b) => a.want - b.want)
    .forEach((x, done) => {
      const share = room / (flexible.length - done);
      const height = Math.max(0, Math.min(x.want, share));
      given.set(x.i, height);
      room -= height;
    });
  let y = 0;
  return parts.map((part, i) => {
    const height = given.get(i) ?? wanted[i]!;
    const rows = part.kind === "rows" ? Math.max(0, Math.floor((height - rowsHeight(part, 0) + 0.5) / ROW)) : 0;
    const placed = { part, y, h: height, rows };
    y += height + GAP;
    return placed;
  });
}

interface Drawn {
  readonly el: SVGGElement;
  state: string;
  w: number;
  rows: number;
  y: number;
  before: unknown;
}

interface Item {
  readonly el: SVGGElement;
  x: number;
  y: number;
  state: string;
}

export class Sheet {
  readonly el: SVGGElement;
  private readonly clip: SVGRectElement;
  private readonly drawn = new Map<string, Drawn>();
  private readonly items = new Map<string, Item>();
  private readonly name: string;

  constructor(host: SVGGElement, id: string) {
    this.name = id;
    const clipId = `bp-clip-${id}`;
    const path = svg("clipPath", { id: clipId });
    this.clip = svg("rect", { x: -3, y: -4 });
    path.append(this.clip);
    this.el = svg("g", { class: "bp-sheet-body", "clip-path": `url(#${clipId})` });
    host.replaceChildren(path, this.el);
  }

  resize(w: number, h: number): void {
    this.clip.setAttribute("width", String(Math.max(0, w + 6)));
    this.clip.setAttribute("height", String(Math.max(0, h + 6)));
  }

  show(parts: readonly Part[], w: number, h: number, animate: boolean): void {
    const placed = layoutParts(parts, w, h);
    const keep = new Set<string>();
    for (const p of placed) {
      const key = `${p.part.kind}:${p.part.id}`;
      keep.add(key);
      let drawn = this.drawn.get(key);
      const fresh = !drawn;
      if (!drawn) {
        drawn = { el: svg("g", { class: `bp-part bp-part-${p.part.kind}` }), state: "", w: 0, rows: 0, y: p.y, before: undefined };
        this.drawn.set(key, drawn);
        this.el.append(drawn.el);
      }
      drawn.el.setAttribute("transform", `translate(0 ${p.y})`);
      const state = partState(p.part);
      if (state === drawn.state && drawn.w === w && drawn.rows === p.rows) continue;
      this.paint(key, drawn, p, w, animate && !fresh);
      drawn.state = state;
      drawn.w = w;
      drawn.rows = p.rows;
    }
    for (const [key, drawn] of this.drawn) {
      if (keep.has(key)) continue;
      drawn.el.remove();
      this.drawn.delete(key);
      for (const id of [...this.items.keys()]) if (id.startsWith(`${key}/`)) this.items.delete(id);
    }
    if (import.meta.env?.DEV) this.check(placed, h);
  }

  clear(): void {
    this.el.replaceChildren();
    this.drawn.clear();
    this.items.clear();
  }

  private check(placed: readonly Placed[], h: number): void {
    const last = placed[placed.length - 1];
    if (last && last.y + last.h > h + 2) console.warn(`Blueprint piece ${this.name}: its parts need ${Math.round(last.y + last.h)}px and it has ${Math.round(h)}px`);
    for (const { part } of placed) {
      if (part.kind !== "rows") continue;
      for (const row of part.rows)
        row.cells.forEach((text, i) => {
          const column = part.columns[i];
          if (column && text.length * CHAR > column.w + 2) console.warn(`Blueprint piece ${this.name}, ${part.id}: "${text}" is wider than its ${column.w}px column`);
        });
    }
  }

  private paint(key: string, drawn: Drawn, p: Placed, w: number, animate: boolean): void {
    const { part } = p;
    if (part.kind === "line") this.paintLine(drawn, part, w, animate);
    else if (part.kind === "draw") this.paintDraw(drawn, part, w, animate);
    else if (part.kind === "cells") this.paintCells(key, drawn, part, w, animate);
    else this.paintRows(key, drawn, part, p.rows, w, animate);
  }

  private title(drawn: Drawn, part: RowsPart | CellsPart, w: number): number {
    if (!part.title && !part.count) return 0;
    let title = drawn.el.querySelector<SVGTextElement>(":scope > .bp-part-title");
    let count = drawn.el.querySelector<SVGTextElement>(":scope > .bp-part-count");
    if (!title || !count) {
      title = svg("text", { class: "bp-part-title", x: 0, y: 10 });
      count = svg("text", { class: "bp-part-count", y: 10, "text-anchor": "end" });
      drawn.el.append(title, count);
    }
    title.textContent = part.title ?? "";
    count.setAttribute("x", String(w));
    count.textContent = part.count ?? "";
    return TITLE;
  }

  private paintLine(drawn: Drawn, part: LinePart, w: number, animate: boolean): void {
    let text = drawn.el.querySelector<SVGTextElement>(".bp-line-text");
    let value = drawn.el.querySelector<SVGTextElement>(".bp-line-value");
    if (!text || !value) {
      text = svg("text", { class: "bp-line-text", x: 0, y: 11 });
      value = svg("text", { class: "bp-line-value", y: 11, "text-anchor": "end" });
      drawn.el.append(svg("rect", { class: "bp-wash", x: -3, y: 0, height: LINE, width: w + 6 }), text, value);
    }
    text.textContent = part.text;
    value.setAttribute("x", String(w));
    value.textContent = part.value ?? "";
    tone(part.value === undefined ? text : value, part.tone);
    if (animate) this.wash(drawn.el, part.tone);
  }

  private paintDraw(drawn: Drawn, part: DrawPart, w: number, animate: boolean): void {
    part.draw(drawn.el, w, part.h, animate ? drawn.before : undefined);
    drawn.before = part.state;
  }

  private paintRows(key: string, drawn: Drawn, part: RowsPart, rows: number, w: number, animate: boolean): void {
    let top = this.title(drawn, part, w);
    const labelled = part.columns.some((c) => c.label);
    const xs: number[] = [];
    let x = 0;
    for (const c of part.columns) {
      xs.push(c.end ? x + c.w : x);
      x += c.w;
    }
    if (labelled) {
      let head = drawn.el.querySelector<SVGGElement>(":scope > .bp-rows-head");
      if (!head) {
        head = svg("g", { class: "bp-rows-head" });
        drawn.el.append(head);
      }
      head.replaceChildren(
        ...part.columns.map((c, i) => svg("text", { x: xs[i]!, y: top + 9, "text-anchor": c.end ? "end" : "start" }, c.label ?? "")),
        svg("line", { x1: 0, x2: w, y1: top + 13.5, y2: top + 13.5 }),
      );
      top += HEAD;
    }
    const shown = part.keep === "first" ? part.rows.slice(0, rows) : part.rows.slice(Math.max(0, part.rows.length - rows));
    this.reconcile(
      `${key}/`,
      drawn.el,
      shown.map((row, i) => ({ key: row.key, x: 0, y: top + i * ROW, state: JSON.stringify(row), tone: row.tone, fill: (el) => this.fillRow(el, row, part, xs, w) })),
      animate,
    );
  }

  private fillRow(el: SVGGElement, row: Row, part: RowsPart, xs: readonly number[], w: number): void {
    const wash = el.querySelector<SVGRectElement>(".bp-wash") ?? svg("rect", { class: "bp-wash", x: -3, y: 0, height: ROW, width: w + 6 });
    const cells = part.columns.map((c, i) => svg("text", { class: "bp-cell", x: xs[i]!, y: 11, "text-anchor": c.end ? "end" : "start" }, row.cells[i] ?? ""));
    el.replaceChildren(wash, ...cells);
    if (row.struck) el.append(svg("line", { class: "bp-strike", x1: 0, x2: w, y1: 7.5, y2: 7.5 }));
    el.classList.toggle("is-struck", Boolean(row.struck));
    el.classList.toggle("is-open", Boolean(row.open));
    tone(el, row.tone);
  }

  private paintCells(key: string, drawn: Drawn, part: CellsPart, w: number, animate: boolean): void {
    const top = this.title(drawn, part, w);
    const gap = part.gap ?? 3;
    const per = perLine(part, w);
    this.reconcile(
      `${key}/`,
      drawn.el,
      part.cells.map((cell, i) => ({
        key: cell.key,
        x: (i % per) * (part.size.w + gap),
        y: top + Math.floor(i / per) * (part.size.h + gap),
        state: JSON.stringify(cell),
        tone: cell.tone,
        fill: (el) => this.fillCell(el, cell, part.size),
      })),
      animate,
    );
  }

  private fillCell(el: SVGGElement, cell: Cell, size: { w: number; h: number }): void {
    const { w, h } = size;
    const fill = cell.fill ?? "empty";
    const wash = el.querySelector<SVGRectElement>(".bp-wash") ?? svg("rect", { class: "bp-wash", x: -2, y: -2, width: w + 4, height: h + 4 });
    const box = svg("rect", { class: "bp-square", x: 0.5, y: 0.5, width: w - 1, height: h - 1, rx: 1 });
    el.replaceChildren(wash, box);
    if (fill === "half") el.append(svg("rect", { x: 0.5, y: 0.5, width: w - 1, height: h - 1, fill: `url(#bp-dots-${cell.tone ?? "muted"})` }));
    if (fill === "cross") el.append(svg("path", { class: "bp-cross", d: `M3 3L${w - 3} ${h - 3}M${w - 3} 3L3 ${h - 3}` }));
    if (cell.text) el.append(svg("text", { class: "bp-square-text", x: w / 2, y: h / 2 + 4, "text-anchor": "middle" }, cell.text));
    el.dataset.fill = fill;
    tone(el, cell.tone);
  }

  private reconcile(
    prefix: string,
    host: SVGGElement,
    next: readonly { key: string; x: number; y: number; state: string; tone?: string; fill: (el: SVGGElement) => void }[],
    animate: boolean,
  ): void {
    const keep = new Set<string>();
    for (const item of next) {
      const id = prefix + item.key;
      keep.add(id);
      const old = this.items.get(id);
      if (!old) {
        const el = svg("g", { class: "bp-item", transform: `translate(${item.x} ${item.y})` });
        item.fill(el);
        host.append(el);
        this.items.set(id, { el, x: item.x, y: item.y, state: item.state });
        if (animate) {
          el.animate([{ opacity: 0, transform: `translate(${item.x}px, ${item.y - 7}px)` }, { opacity: 1, transform: `translate(${item.x}px, ${item.y}px)` }], { duration: 320, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
          this.wash(el, item.tone);
        }
        continue;
      }
      if (old.x !== item.x || old.y !== item.y) {
        old.el.setAttribute("transform", `translate(${item.x} ${item.y})`);
        if (animate) old.el.animate([{ transform: `translate(${old.x}px, ${old.y}px)` }, { transform: `translate(${item.x}px, ${item.y}px)` }], { duration: 320, easing: "cubic-bezier(0.65, 0, 0.35, 1)" });
        old.x = item.x;
        old.y = item.y;
      }
      if (old.state !== item.state) {
        item.fill(old.el);
        old.state = item.state;
        if (animate) this.wash(old.el, item.tone);
      }
    }
    for (const [id, old] of this.items) {
      if (!id.startsWith(prefix) || keep.has(id)) continue;
      this.items.delete(id);
      if (!animate) {
        old.el.remove();
        continue;
      }
      const leave = old.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out" });
      leave.onfinish = () => old.el.remove();
      leave.oncancel = () => old.el.remove();
    }
  }

  private wash(el: SVGGElement, value: string | undefined): void {
    const rect = el.querySelector<SVGRectElement>(".bp-wash");
    if (!rect) return;
    if (value) rect.dataset.tone = value;
    else delete rect.dataset.tone;
    rect.animate([{ opacity: 0.34 }, { opacity: 0.34, offset: 0.25 }, { opacity: 0 }], { duration: 1300, easing: "ease-out" });
  }
}
