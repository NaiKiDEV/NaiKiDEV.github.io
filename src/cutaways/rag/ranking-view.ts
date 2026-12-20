import { palette, setupCanvas, type Palette } from "./palette.ts";
import type { ListId } from "./preset.ts";
import { LIST_LABEL, SCORE_LABEL, chunkLabel, chunkSegments, formatScore, listOf, renderSegments, type ViewState } from "./scene.ts";

export const ROWS = 9;

interface Row {
  readonly el: HTMLElement;
  readonly rank: HTMLElement;
  readonly name: HTMLElement;
  readonly excerpt: HTMLElement;
  readonly score: HTMLElement;
  chunk: number | null;
}

interface Column {
  readonly id: ListId;
  readonly el: HTMLElement;
  readonly unit: HTMLElement;
  readonly rows: Row[];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class RankingView {
  readonly root: HTMLElement;
  private readonly cols: HTMLElement;
  private readonly links: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private colors: Palette;
  private columns: Column[] = [];
  private key = "";
  onHover: (chunk: number | null) => void = () => {};

  constructor(root: HTMLElement) {
    this.root = root;
    this.cols = el("div", "rag-cols");
    this.links = el("canvas", "rag-links");
    this.links.setAttribute("aria-hidden", "true");
    const ctx = this.links.getContext("2d");
    if (!ctx) throw new Error("No 2D context");
    this.ctx = ctx;
    this.colors = palette();
    root.append(this.cols, this.links);
    root.addEventListener("pointerleave", () => this.onHover(null));
  }

  private build(lists: readonly ListId[]): void {
    this.cols.replaceChildren();
    this.columns = lists.map((id) => {
      const col = el("div", "rag-col");
      col.dataset.list = id;
      const head = el("div", "rag-col-head");
      const unit = el("span", "rag-col-unit", SCORE_LABEL[id]);
      head.append(el("span", "rag-col-name", LIST_LABEL[id]), unit);
      const list = el("ol", "rag-rows");
      list.setAttribute("aria-label", `${LIST_LABEL[id]} ranking`);
      const rows: Row[] = [];
      for (let i = 0; i < ROWS; i++) {
        const li = el("li", "rag-row");
        const rank = el("span", "rag-rank", String(i + 1));
        const name = el("span", "rag-name");
        const excerpt = el("span", "rag-excerpt");
        const score = el("span", "rag-score");
        li.append(rank, name, excerpt, score);
        const row: Row = { el: li, rank, name, excerpt, score, chunk: null };
        li.addEventListener("pointerenter", () => this.onHover(row.chunk));
        list.append(li);
        rows.push(row);
      }
      col.append(head, list);
      this.cols.append(col);
      return { id, el: col, unit, rows };
    });
    this.root.dataset.lists = String(lists.length);
  }

  update(v: ViewState): void {
    const key = v.lists.join(",");
    if (key !== this.key) {
      this.key = key;
      this.build(v.lists);
    }
    const { corpus, run } = v;
    const variant = run.variant;
    const top = new Set(run.top.map((r) => r.chunk));
    const k = run.settings.k;
    const s = run.settings;
    const final: ListId = s.rerank ? "reranked" : s.search === "hybrid" ? "fused" : s.search;
    const t = v.terms;
    for (const col of this.columns) {
      const list = listOf(run, col.id);
      const off = (col.id === "fused" && s.search !== "hybrid") || (col.id === "reranked" && !s.rerank);
      col.unit.textContent = off ? "off" : SCORE_LABEL[col.id];
      col.el.classList.toggle("is-off", off);
      col.el.classList.toggle("is-token", t.has(`list:${col.id}`) || t.has("ranking"));
      col.el.classList.toggle("is-final", col.id === final);
      col.rows.forEach((row, i) => {
        const r = list[i];
        row.chunk = r ? r.chunk : null;
        row.name.textContent = r ? chunkLabel(corpus, variant, r.chunk) : "";
        renderSegments(row.excerpt, r ? chunkSegments(corpus, variant, r.chunk) : []);
        row.score.textContent = r ? formatScore(col.id, r.score) : "";
        row.el.classList.toggle("is-empty", !r);
        row.el.classList.toggle("is-top", Boolean(r && top.has(r.chunk)));
        row.el.classList.toggle("is-cut", col.id === final && i === k - 1);
        row.el.classList.toggle("is-relevant", Boolean(r && run.relevant.has(r.chunk)));
        row.el.classList.toggle("is-outdated", Boolean(r && run.outdated.has(r.chunk)));
        row.el.classList.toggle("is-hover", Boolean(r && v.hover === r.chunk));
      });
    }
    this.drawLinks(v);
  }

  resize(): void {
    this.colors = palette();
  }

  private drawLinks(v: ViewState): void {
    const { ctx } = this;
    const c = this.colors;
    const { width, height } = setupCanvas(this.links, ctx);
    ctx.clearRect(0, 0, width, height);
    const live = this.columns.filter((col) => col.rows.some((r) => r.chunk !== null));
    if (live.length < 2) return;
    const box = this.links.getBoundingClientRect();
    const top = new Set(v.run.top.map((r) => r.chunk));
    for (let ci = 0; ci + 1 < live.length; ci++) {
      const a = live[ci];
      const b = live[ci + 1];
      const right = (row: Row): { x: number; y: number } => {
        const r = row.score.getBoundingClientRect();
        return { x: r.right - box.left + 3, y: r.top + r.height / 2 - box.top };
      };
      const left = (row: Row): { x: number; y: number } => {
        const r = row.rank.getBoundingClientRect();
        return { x: r.left - box.left - 3, y: r.top + r.height / 2 - box.top };
      };
      const draw = (from: { x: number; y: number }, to: { x: number; y: number }, chunk: number, stub: boolean): void => {
        const hot = v.hover === chunk;
        ctx.strokeStyle = hot ? c.text : top.has(chunk) ? c.rgba(c.cyan, 0.75) : c.rgba(c.text, 0.2);
        ctx.lineWidth = hot ? 1.5 : 1;
        ctx.setLineDash(stub ? [2, 2] : []);
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        const mid = (from.x + to.x) / 2;
        ctx.bezierCurveTo(mid, from.y, mid, to.y, to.x, to.y);
        ctx.stroke();
        ctx.setLineDash([]);
      };
      for (const ra of a.rows) {
        if (ra.chunk === null) continue;
        const rb = b.rows.find((x) => x.chunk === ra.chunk);
        const from = right(ra);
        if (rb) draw(from, left(rb), ra.chunk, false);
        else draw(from, { x: from.x + 7, y: from.y }, ra.chunk, true);
      }
      for (const rb of b.rows) {
        if (rb.chunk === null || a.rows.some((x) => x.chunk === rb.chunk)) continue;
        const to = left(rb);
        draw({ x: to.x - 7, y: to.y }, to, rb.chunk, true);
      }
    }
  }
}
