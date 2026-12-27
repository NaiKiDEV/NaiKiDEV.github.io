import { CHUNKINGS } from "./chunkings.ts";
import type { SearchMode, Settings } from "./pipeline.ts";
import type { ViewId } from "./preset.ts";
import type { Order } from "./prompt.ts";
import type { Corpus } from "./types.ts";

export type Control = "chunking" | "search" | "rerank" | "budget" | "order";

const VIEWS: readonly { readonly id: ViewId; readonly label: string }[] = [
  { id: "path", label: "Path" },
  { id: "corpus", label: "Document" },
  { id: "index", label: "Vector index" },
  { id: "ranking", label: "Ranking" },
  { id: "prompt", label: "Prompt" },
];

const SEARCH_LABEL: Record<SearchMode, string> = { vector: "Vector", keyword: "Keyword", hybrid: "Hybrid" };
const ORDER_LABEL: Record<Order, string> = { rank: "By rank", document: "By document", edges: "Best at the ends" };

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(cls: string, text: string): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  return b;
}

function picker(label: string, cls: string, options: readonly { readonly id: string; readonly label: string }[], onPick: (id: string) => void): { field: HTMLElement; select: HTMLSelectElement } {
  const field = el("label", `rag-field ${cls}`);
  field.append(el("span", "rag-flabel", label));
  const select = el("select", "rag-select");
  for (const option of options) {
    const o = el("option", undefined, option.label);
    o.value = option.id;
    select.append(o);
  }
  select.addEventListener("change", () => onPick(select.value));
  const box = el("span", "rag-selectbox");
  box.append(select);
  field.append(box);
  return { field, select };
}

interface Group {
  readonly node: HTMLElement;
  mark(id: string): void;
}

function group(label: string, name: string, options: readonly { readonly id: string; readonly label: string }[], onPick: (id: string) => void): Group {
  const node = el("div", "rag-group");
  node.setAttribute("role", "group");
  node.setAttribute("aria-label", name);
  node.append(el("span", "rag-flabel", label));
  const buttons = options.map((o) => {
    const b = button("cw-tab rag-tab", o.label);
    b.addEventListener("click", () => onPick(o.id));
    node.append(b);
    return b;
  });
  return {
    node,
    mark(id) {
      options.forEach((o, i) => buttons[i].setAttribute("aria-pressed", String(o.id === id)));
    },
  };
}

export interface ControlOptions {
  readonly corpus: Corpus;
  readonly controls: ReadonlySet<Control>;
  readonly ks: readonly number[];
  readonly budgets: readonly number[];
  onSettings(next: Partial<Settings>): void;
  onView(id: ViewId): void;
  onReplay(): void;
}

export interface Controls {
  readonly nodes: readonly HTMLElement[];
  sync(settings: Settings, view: ViewId): void;
}

export function createControls(o: ControlOptions): Controls {
  const syncs: ((s: Settings) => void)[] = [];
  const bar = el("div", "rag-bar");
  const question = picker("Question", "rag-qfield", o.corpus.questions.map((q) => ({ id: q.id, label: q.text })), (id) => o.onSettings({ question: id }));
  const top = group("Top", "Number of chunks retrieved", o.ks.map((k) => ({ id: String(k), label: String(k) })), (id) => o.onSettings({ k: Number(id) }));
  bar.append(question.field, top.node);
  syncs.push((s) => {
    question.select.value = s.question;
    top.mark(String(s.k));
  });

  const row = el("div", "rag-bar rag-views");
  const list = el("div", "rag-group");
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", "Drawing");
  const tabs = VIEWS.map((v) => {
    const b = button("cw-tab rag-tab", v.label);
    b.setAttribute("role", "tab");
    b.setAttribute("aria-controls", "rag-stage");
    b.addEventListener("click", () => o.onView(v.id));
    list.append(b);
    return b;
  });
  const replay = button("cw-btn rag-replay", "Play again");
  replay.addEventListener("click", () => o.onReplay());
  row.append(list, replay);

  const extra = el("div", "rag-bar rag-extra");
  if (o.controls.has("chunking")) {
    const c = picker("Chunking", "rag-cfield", CHUNKINGS.map((x) => ({ id: x.id, label: x.label })), (id) => o.onSettings({ chunking: id }));
    extra.append(c.field);
    syncs.push((s) => (c.select.value = s.chunking));
  }
  if (o.controls.has("search")) {
    const g = group("Search", "Search", (["vector", "keyword", "hybrid"] as const).map((id) => ({ id, label: SEARCH_LABEL[id] })), (id) => o.onSettings({ search: id as SearchMode }));
    extra.append(g.node);
    syncs.push((s) => g.mark(s.search));
  }
  if (o.controls.has("rerank")) {
    const b = button("cw-tab rag-tab", "Reranker");
    let on = false;
    b.addEventListener("click", () => o.onSettings({ rerank: !on }));
    const g = el("div", "rag-group");
    g.append(b);
    extra.append(g);
    syncs.push((s) => {
      on = s.rerank;
      b.setAttribute("aria-pressed", String(on));
    });
  }
  if (o.controls.has("budget")) {
    const g = group("Budget", "Token budget", o.budgets.map((n) => ({ id: String(n), label: n.toLocaleString("en-US") })), (id) => o.onSettings({ budget: Number(id) }));
    extra.append(g.node);
    syncs.push((s) => g.mark(String(s.budget)));
  }
  if (o.controls.has("order")) {
    const g = group("Order", "Order of sources", (["rank", "document", "edges"] as const).map((id) => ({ id, label: ORDER_LABEL[id] })), (id) => o.onSettings({ order: id as Order }));
    extra.append(g.node);
    syncs.push((s) => g.mark(s.order));
  }

  return {
    nodes: extra.childElementCount ? [bar, row, extra] : [bar, row],
    sync(settings, view) {
      for (const fn of syncs) fn(settings);
      VIEWS.forEach((v, i) => tabs[i].setAttribute("aria-selected", String(v.id === view)));
    },
  };
}
