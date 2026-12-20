import "./visual.css";
import type { Visual, VisualHost } from "../kit/types";
import corpusFile from "./data/corpus.json";
import variantsFile from "./data/variants.json";
import { CHUNKINGS } from "./chunkings.ts";
import { CorpusView } from "./corpus-view.ts";
import { loadCorpus, type CorpusFile, type VariantsFile } from "./data.ts";
import { MapView } from "./map-view.ts";
import { DEFAULTS, RagEngine, type Run, type SearchMode, type Settings } from "./pipeline.ts";
import type { ListId, Panel, RagPreset } from "./preset.ts";
import type { Order } from "./prompt.ts";
import { PromptView } from "./prompt-view.ts";
import { RankingView } from "./ranking-view.ts";
import { LIST_LABEL, SCORE_LABEL, chunkLabel, chunkSegments, defaultLists, formatScore, headingPath, listOf, plainText, type ViewState } from "./scene.ts";

export type Control = "chunking" | "search" | "rerank" | "budget" | "order";

export interface RagOptions {
  readonly controls?: readonly Control[];
  readonly defaults?: Partial<Settings>;
  readonly ks?: readonly number[];
  readonly budgets?: readonly number[];
  readonly narrowPair?: boolean;
}

const ALL_LISTS: readonly ListId[] = ["keyword", "vector", "fused", "reranked"];

function pairOf(s: Settings): readonly ListId[] {
  if (s.rerank) return [s.search === "hybrid" ? "fused" : s.search, "reranked"];
  return s.search === "hybrid" ? ["vector", "fused"] : ["keyword", "vector"];
}

const PANELS: readonly { id: Panel; label: string }[] = [
  { id: "corpus", label: "Corpus" },
  { id: "index", label: "Vector index" },
  { id: "ranking", label: "Ranking" },
  { id: "prompt", label: "Prompt" },
];

const SEARCH_LABEL: Record<SearchMode, string> = { vector: "Vector", keyword: "Keyword", hybrid: "Hybrid" };
const SEARCH_NOTE: Record<SearchMode, string> = { vector: "Vector search", keyword: "Keyword search, BM25", hybrid: "Hybrid search, RRF" };
const ORDER_LABEL: Record<Order, string> = { rank: "By rank", document: "By document", edges: "Best at the ends" };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(cls: string, text: string): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  return b;
}

function chunkingNote(id: string): string {
  const spec = CHUNKINGS.find((c) => c.id === id);
  if (!spec) return "";
  if (spec.kind === "fixed") return spec.overlap ? `Fixed ${spec.size} tokens, overlap ${spec.overlap}` : `Fixed ${spec.size} tokens`;
  const base = `Sections, at most ${spec.size} tokens`;
  if (spec.headers) return `${base}, with headers`;
  if (spec.parents) return `${base}, with parents`;
  return base;
}

export function createRagVisual(options: RagOptions = {}): Visual<RagPreset> {
  const corpus = loadCorpus(corpusFile as unknown as CorpusFile, variantsFile as unknown as VariantsFile);
  const engine = new RagEngine(corpus);
  const controls = new Set(options.controls ?? []);
  const ks = options.ks ?? [3, 5, 8];
  const budgets = options.budgets ?? [300, 600, 1000];
  let host: VisualHost | null = null;
  let settings: Settings = { ...DEFAULTS, ...options.defaults };
  let run: Run = engine.run(settings);
  let presetLists: readonly ListId[] | null = null;
  let presetPair: readonly ListId[] | null = null;
  let fullInstructions = false;
  let narrow = false;
  let emphasis: Panel | null = null;
  let panel: Panel = "ranking";
  let hover: number | null = null;
  let termHover: number | null = null;
  const terms = new Set<string>();
  let queued = 0;

  const frame = el("div", "rag-frame");
  const root = el("div", "rag");
  frame.append(root);

  const bar = el("div", "rag-bar");
  const qWrap = el("label", "rag-field rag-qfield");
  qWrap.append(el("span", "rag-flabel", "Question"));
  const qSelect = el("select", "rag-select rag-question");
  for (const q of corpus.questions) {
    const o = el("option", undefined, q.text);
    o.value = q.id;
    qSelect.append(o);
  }
  const qBox = el("span", "rag-selectbox");
  qBox.append(qSelect);
  qWrap.append(qBox);
  const kGroup = el("div", "rag-group");
  kGroup.setAttribute("role", "group");
  kGroup.setAttribute("aria-label", "Number of chunks retrieved");
  kGroup.append(el("span", "rag-flabel", "Top"));
  const kButtons = ks.map((k) => {
    const b = button("cw-tab rag-tab", String(k));
    b.dataset.k = String(k);
    kGroup.append(b);
    return b;
  });
  bar.append(qWrap, kGroup);

  const bar2 = el("div", "rag-bar rag-bar2");
  let chunkSelect: HTMLSelectElement | null = null;
  const searchButtons: HTMLButtonElement[] = [];
  let rerankButton: HTMLButtonElement | null = null;
  const budgetButtons: HTMLButtonElement[] = [];
  const orderButtons: HTMLButtonElement[] = [];
  if (controls.has("chunking")) {
    const f = el("label", "rag-field");
    f.append(el("span", "rag-flabel", "Chunking"));
    chunkSelect = el("select", "rag-select rag-chunking");
    for (const c of CHUNKINGS) {
      const o = el("option", undefined, c.label);
      o.value = c.id;
      chunkSelect.append(o);
    }
    const box = el("span", "rag-selectbox");
    box.append(chunkSelect);
    f.append(box);
    bar2.append(f);
  }
  if (controls.has("search")) {
    const g = el("div", "rag-group");
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", "Search");
    g.append(el("span", "rag-flabel", "Search"));
    for (const m of ["vector", "keyword", "hybrid"] as const) {
      const b = button("cw-tab rag-tab", SEARCH_LABEL[m]);
      b.dataset.search = m;
      g.append(b);
      searchButtons.push(b);
    }
    bar2.append(g);
  }
  if (controls.has("rerank")) {
    rerankButton = button("cw-tab rag-tab", "Reranker");
    const g = el("div", "rag-group");
    g.append(rerankButton);
    bar2.append(g);
  }
  if (controls.has("budget")) {
    const g = el("div", "rag-group");
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", "Token budget");
    g.append(el("span", "rag-flabel", "Budget"));
    for (const n of budgets) {
      const b = button("cw-tab rag-tab", n.toLocaleString("en-US"));
      b.dataset.budget = String(n);
      g.append(b);
      budgetButtons.push(b);
    }
    bar2.append(g);
  }
  if (controls.has("order")) {
    const g = el("div", "rag-group");
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", "Order of sources");
    g.append(el("span", "rag-flabel", "Order"));
    for (const o of ["rank", "document", "edges"] as const) {
      const b = button("cw-tab rag-tab", ORDER_LABEL[o]);
      b.dataset.order = o;
      g.append(b);
      orderButtons.push(b);
    }
    bar2.append(g);
  }

  const tabs = el("div", "rag-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Panel");
  const tabButtons = PANELS.map((p) => {
    const b = button("cw-tab rag-tab", p.label);
    b.setAttribute("role", "tab");
    b.setAttribute("aria-controls", `rag-panel-${p.id}`);
    b.dataset.panel = p.id;
    tabs.append(b);
    return b;
  });

  function panelBox(id: Panel, label: string): { box: HTMLElement; note: HTMLElement } {
    const box = el("section", `rag-panel rag-${id}`);
    box.id = `rag-panel-${id}`;
    box.dataset.panel = id;
    const head = el("div", "rag-phead");
    const note = el("span", "rag-pnote");
    head.append(el("span", "rag-plabel", label), note);
    box.append(head);
    return { box, note };
  }

  const corpusPanel = panelBox("corpus", "Corpus");
  const corpusCanvas = el("canvas", "rag-canvas");
  corpusCanvas.setAttribute("role", "img");
  corpusPanel.box.append(corpusCanvas);

  const indexPanel = panelBox("index", "Vector index");
  const mapCanvas = el("canvas", "rag-canvas");
  mapCanvas.setAttribute("role", "img");
  indexPanel.box.append(mapCanvas);
  indexPanel.note.textContent = `2D projection of ${corpus.model.dims} dimensions`;

  const rankingPanel = panelBox("ranking", "Ranking");
  const rankingBody = el("div", "rag-ranking-body");
  rankingPanel.box.append(rankingBody);

  const promptPanel = panelBox("prompt", "Prompt");
  const promptBody = el("div", "rag-prompt-body");
  promptPanel.box.append(promptBody);

  const readout = el("div", "rag-readout");
  const metrics = el("p", "rag-line rag-metrics");
  const mRecall = el("span", "rag-metric");
  const mFirst = el("span", "rag-metric");
  const mTop = el("span", "rag-metric");
  metrics.append(mRecall, mFirst, mTop);
  const hoverLine = el("p", "rag-line rag-hoverline");
  readout.append(metrics, hoverLine);

  root.append(bar, bar2, tabs, corpusPanel.box, indexPanel.box, rankingPanel.box, promptPanel.box, readout);
  root.classList.toggle("has-bar2", bar2.childElementCount > 0);

  const corpusView = new CorpusView(corpusCanvas);
  const mapView = new MapView(mapCanvas);
  const rankingView = new RankingView(rankingBody);
  const promptView = new PromptView(promptBody);

  function recompute(): void {
    run = engine.run(settings);
  }

  function lists(): readonly ListId[] {
    if (options.narrowPair && narrow) return presetPair ?? pairOf(settings);
    if (presetLists) return presetLists;
    return controls.has("search") || controls.has("rerank") ? ALL_LISTS : defaultLists(run);
  }

  function state(): ViewState {
    return { corpus, run, lists: lists(), hover: hover ?? termHover, terms, fullInstructions };
  }

  function metric(node: HTMLElement, key: string, value: string, token: boolean): void {
    node.replaceChildren(el("span", "rag-mkey", key), el("span", "rag-mval", value));
    node.classList.toggle("is-token", token);
  }

  function describeHover(v: ViewState): void {
    const i = v.hover;
    if (i === null || !run.variant.chunks[i]) {
      hoverLine.textContent = "";
      return;
    }
    const ranks: string[] = [];
    for (const id of v.lists) {
      const r = listOf(run, id).find((x) => x.chunk === i);
      ranks.push(r ? `${LIST_LABEL[id]} rank ${r.rank}, ${SCORE_LABEL[id]} ${formatScore(id, r.score)}` : `${LIST_LABEL[id]}, ${id === "keyword" ? "no match" : "not a candidate"}`);
    }
    if (!v.lists.includes("vector")) ranks.push(`similarity ${run.similarity[i].toFixed(3)}`);
    hoverLine.textContent = `${chunkLabel(corpus, run.variant, i)}. ${headingPath(corpus, run.variant, i)}. ${ranks.join("; ")}. ${plainText(chunkSegments(corpus, run.variant, i))}`;
  }

  function render(): void {
    queued = 0;
    const v = state();
    corpusView.draw(v);
    mapView.draw(v);
    rankingView.update(v);
    promptView.update(v);
    const k = settings.k;
    const r = run.recall;
    metric(mRecall, `Recall@${k}`, r.total ? `${r.found} of ${r.total} ${r.total === 1 ? "passage" : "passages"}` : "none in corpus", terms.has("recall"));
    metric(mFirst, "First relevant", run.firstRelevant !== null ? `rank ${run.firstRelevant}` : "none", terms.has("first-relevant"));
    const best = run.top[0];
    metric(mTop, "Top similarity", best ? run.similarity[best.chunk].toFixed(3) : "", terms.has("similarity"));
    describeHover(v);
    corpusPanel.note.textContent = chunkingNote(settings.chunking);
    rankingPanel.note.textContent = `${SEARCH_NOTE[settings.search]}${settings.rerank ? ", reranked" : ""}`;
    qSelect.value = settings.question;
    if (chunkSelect) chunkSelect.value = settings.chunking;
    for (const b of kButtons) b.setAttribute("aria-pressed", String(Number(b.dataset.k) === k));
    for (const b of searchButtons) b.setAttribute("aria-pressed", String(b.dataset.search === settings.search));
    rerankButton?.setAttribute("aria-pressed", String(settings.rerank));
    for (const b of budgetButtons) b.setAttribute("aria-pressed", String(Number(b.dataset.budget) === settings.budget));
    for (const b of orderButtons) b.setAttribute("aria-pressed", String(b.dataset.order === settings.order));
    for (const b of tabButtons) b.setAttribute("aria-selected", String(b.dataset.panel === panel));
    root.dataset.panel = panel;
    if (v.lists.length >= 3) root.dataset.wide = "";
    else delete root.dataset.wide;
    if (emphasis) root.dataset.emphasis = emphasis;
    else delete root.dataset.emphasis;
    for (const p of PANELS) root.classList.toggle(`is-${p.id}-token`, terms.has(p.id));
    corpusCanvas.setAttribute("aria-label", `${corpus.docs.length} documents split into ${run.variant.chunks.length} chunks`);
    mapCanvas.setAttribute("aria-label", `Chunk embeddings and the query vector, projected to two dimensions`);
  }

  function queue(): void {
    if (!queued) queued = requestAnimationFrame(render);
  }

  function change(next: Partial<Settings>, resetLists = false): void {
    settings = { ...settings, ...next };
    if (resetLists) {
      presetLists = null;
      presetPair = null;
    }
    hover = null;
    recompute();
    render();
  }

  function announce(): void {
    const q = run.question;
    const r = run.recall;
    host?.announce(r.total ? `${q.text} ${r.found} of ${r.total} relevant passages in the top ${settings.k}.` : `${q.text} No passage in the corpus answers it.`);
  }

  qSelect.addEventListener("change", () => {
    change({ question: qSelect.value });
    announce();
  });
  chunkSelect?.addEventListener("change", () => change({ chunking: chunkSelect!.value }));
  for (const b of kButtons) b.addEventListener("click", () => change({ k: Number(b.dataset.k) }));
  for (const b of searchButtons) b.addEventListener("click", () => change({ search: b.dataset.search as SearchMode }, true));
  rerankButton?.addEventListener("click", () => change({ rerank: !settings.rerank }, true));
  for (const b of budgetButtons) b.addEventListener("click", () => change({ budget: Number(b.dataset.budget) }));
  for (const b of orderButtons) b.addEventListener("click", () => change({ order: b.dataset.order as Order }));
  for (const b of tabButtons)
    b.addEventListener("click", () => {
      panel = b.dataset.panel as Panel;
      render();
    });

  const setHover = (i: number | null): void => {
    if (i === hover) return;
    hover = i;
    queue();
  };
  rankingView.onHover = setHover;
  promptView.onHover = setHover;
  for (const [canvas, view] of [
    [corpusCanvas, corpusView],
    [mapCanvas, mapView],
  ] as const) {
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      setHover(view.hit(e.clientX, e.clientY, state()));
    });
    canvas.addEventListener("pointerleave", () => setHover(null));
    canvas.addEventListener("click", (e) => setHover(view.hit(e.clientX, e.clientY, state())));
  }

  function apply(preset: RagPreset): void {
    const base: Settings = { ...DEFAULTS, ...options.defaults };
    const pick = <K extends keyof Settings>(key: K): Settings[K] => (preset[key as keyof RagPreset] as Settings[K] | undefined) ?? base[key];
    settings = {
      question: preset.question,
      chunking: pick("chunking"),
      search: pick("search"),
      rerank: pick("rerank"),
      k: pick("k"),
      candidates: pick("candidates"),
      budget: pick("budget"),
      order: pick("order"),
      dedupe: pick("dedupe"),
      merge: pick("merge"),
      parents: pick("parents"),
      instructions: pick("instructions"),
      dates: pick("dates"),
    };
    presetLists = preset.lists ?? null;
    presetPair = preset.pair ?? null;
    fullInstructions = preset.fullInstructions ?? false;
    emphasis = preset.emphasis ?? null;
    panel = preset.panel ?? emphasis ?? "ranking";
    hover = null;
    recompute();
    render();
  }

  return {
    mount(h) {
      host = h;
      h.root.append(frame);
      const resize = (): void => {
        if (options.narrowPair) narrow = frame.clientWidth < 40 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
        corpusView.resize();
        mapView.resize();
        rankingView.resize();
        render();
      };
      new ResizeObserver(resize).observe(root);
      void document.fonts?.ready.then(resize);
      resize();
    },
    apply,
    focus(ids, on) {
      for (const id of ids) {
        if (on) terms.add(id);
        else terms.delete(id);
      }
      termHover = null;
      for (const t of terms) {
        if (!t.startsWith("rank:")) continue;
        const r = run.final[Number(t.slice(5)) - 1];
        if (r) termHover = r.chunk;
      }
      render();
    },
  };
}
