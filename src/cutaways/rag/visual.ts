import "./visual.css";
import type { Visual, VisualHost } from "../kit/types";
import { onStageOpen, stageVisible } from "../../lib/stage.ts";
import corpusFile from "./data/corpus.json";
import variantsFile from "./data/variants.json";
import { createControls, el, type Control } from "./controls.ts";
import { loadCorpus, type CorpusFile, type VariantsFile } from "./data.ts";
import { DocumentView } from "./document-view.ts";
import { IndexView } from "./index-view.ts";
import { Ink, type Rect } from "./ink.ts";
import { createLegend } from "./legend.ts";
import { easeInOut, lerp, motionSettings } from "./motion.ts";
import { fitCanvas, palette } from "./palette.ts";
import { PathView } from "./path-view.ts";
import { DEFAULTS, RagEngine, type Run, type Settings } from "./pipeline.ts";
import type { ListId, RagPreset, ViewId } from "./preset.ts";
import { PromptView } from "./prompt-view.ts";
import { rankingLists } from "./ranking-layout.ts";
import { RankingView } from "./ranking-view.ts";
import { LIST_LABEL, SCORE_LABEL, chunkLabel, chunkText, formatScore, headingPath, listOf, openDocument, type ViewState } from "./scene.ts";
import type { Hit, ShowMode, View } from "./view.ts";

export interface RagOptions {
  readonly controls?: readonly Control[];
  readonly defaults?: Partial<Settings>;
  readonly ks?: readonly number[];
  readonly budgets?: readonly number[];
}

interface Flight {
  readonly from: Rect;
  readonly to: Rect;
}

const FLIGHT = 560;
const SWITCH = 320;

export function createRagVisual(options: RagOptions = {}): Visual<RagPreset> {
  const corpus = loadCorpus(corpusFile as unknown as CorpusFile, variantsFile as unknown as VariantsFile);
  const engine = new RagEngine(corpus);
  const controls = new Set(options.controls ?? []);
  const compare = controls.has("search") || controls.has("rerank");
  motionSettings.still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let host: VisualHost | null = null;
  let settings: Settings = { ...DEFAULTS, ...options.defaults };
  let run: Run | null = null;
  let view: ViewId = "path";
  let pair: readonly ListId[] | null = null;
  let doc: number | null = null;
  let hover: number | null = null;
  let termRank: number | null = null;
  let compact = false;
  let width = 0;
  let height = 0;
  let raf = 0;
  let owed = false;
  let switched = -Infinity;
  let flights: Flight[] = [];
  const terms = new Set<string>();
  const sized = new Set<ViewId>();

  const frame = el("div", "rag-frame");
  const root = el("div", "rag");
  frame.append(root);
  const stage = el("div", "rag-stage");
  stage.id = "rag-stage";
  stage.setAttribute("role", "tabpanel");
  const canvas = el("canvas", "rag-canvas");
  canvas.setAttribute("role", "img");
  const shelf = el("div", "rag-shelf");
  shelf.setAttribute("role", "group");
  shelf.setAttribute("aria-label", "Document");
  const books = corpus.docs.map((d, i) => {
    const b = el("button", "rag-book");
    b.type = "button";
    b.setAttribute("aria-label", d.title);
    b.addEventListener("click", () => openDoc(i));
    shelf.append(b);
    return b;
  });
  stage.append(canvas, shelf);

  const ctx = canvas.getContext("2d")!;
  const ink = new Ink(ctx, palette());
  const views: Record<ViewId, View> = {
    path: new PathView(),
    corpus: new DocumentView(ink),
    index: new IndexView(),
    ranking: new RankingView((id) => engine.index(id)),
    prompt: new PromptView(ink),
  };

  const panel = createControls({
    corpus,
    controls,
    ks: options.ks ?? [3, 5, 8],
    budgets: options.budgets ?? [300, 600, 1000],
    onSettings: (next) => {
      settings = { ...settings, ...next };
      if (next.search !== undefined || next.rerank !== undefined) pair = null;
      if (next.question !== undefined) doc = null;
      hover = null;
      run = null;
      render(next.question !== undefined && view === "prompt" ? "play" : "update");
      if (next.question !== undefined) announce();
    },
    onView: (id) => {
      if (id !== view) switchTo(id, "enter");
    },
    onReplay: () => render("play"),
  });
  const legend = createLegend(compare);
  const readout = el("div", "rag-readout");
  const metrics = el("p", "rag-line rag-metrics");
  const metricNodes = ["recall", "first-relevant", "similarity"].map((term) => {
    const node = el("span", "rag-metric");
    const key = el("span", "rag-mkey");
    const value = el("span", "rag-mval");
    node.append(key, value);
    metrics.append(node);
    return { term, node, key, value };
  });
  const hoverLine = el("p", "rag-line rag-hoverline");
  readout.append(metrics, hoverLine);
  root.append(...panel.nodes, stage, legend.node, readout);
  root.classList.toggle("has-extra", panel.nodes.length > 2);

  const current = (): Run => (run ??= engine.run(settings));

  function lists(): readonly ListId[] {
    const all = rankingLists(current(), compare);
    if (!compact || !compare) return compact && all.length > 2 ? all.slice(0, 2) : all;
    if (pair) return pair;
    if (settings.rerank) return all;
    return settings.search === "hybrid" ? ["vector", "fused"] : ["keyword", "vector"];
  }

  function hovered(): number | null {
    if (hover !== null) return hover;
    return termRank === null ? null : (current().final[termRank - 1]?.chunk ?? null);
  }

  function state(): ViewState {
    const r = current();
    return { corpus, run: r, lists: lists(), doc: doc ?? openDocument(r), hover: hovered(), terms };
  }

  function fit(): void {
    const v = views[view];
    if (!sized.has(view)) {
      v.resize(width, height, compact);
      sized.add(view);
    }
  }

  function size(): void {
    const tall = Math.round(views[view].extent());
    ink.dpr = fitCanvas(canvas, width, tall);
    canvas.style.height = `${tall}px`;
  }

  function draw(): void {
    raf = 0;
    if (!width || !height) return;
    const now = performance.now();
    const v = views[view];
    ink.begin(ink.dpr, width, canvas.height / ink.dpr);
    const shown = motionSettings.still ? 1 : Math.min(1, (now - switched) / SWITCH);
    ink.fade(shown, () => v.draw(ink, now));
    const t = (now - switched) / FLIGHT;
    if (t < 1 && flights.length) {
      const e = easeInOut(Math.max(0, t));
      const { p } = ink;
      ink.fade(t < 0.75 ? 1 : (1 - t) * 4, () => {
        for (const f of flights) {
          const r: Rect = { x: lerp(f.from.x, f.to.x, e), y: lerp(f.from.y, f.to.y, e), w: lerp(f.from.w, f.to.w, e), h: lerp(f.from.h, f.to.h, e) };
          ink.fill(r, p.rgba(p.cyan, 0.16));
          ink.box(r, p.cyan, [], 1.4);
        }
      });
    } else flights = [];
    if (v.busy(now) || shown < 1 || flights.length) queue();
  }

  function queue(): void {
    if (!raf) raf = requestAnimationFrame(draw);
  }

  function describe(): void {
    const r = current();
    const { recall, settings: s } = r;
    const best = r.top[0];
    const values: readonly (readonly [string, string])[] = [
      [`Recall@${s.k}`, recall.total ? `${recall.found} of ${recall.total} ${recall.total === 1 ? "passage" : "passages"}` : "none in corpus"],
      ["First relevant", r.firstRelevant !== null ? `rank ${r.firstRelevant}` : "none"],
      ["Top similarity", best ? r.similarity[best.chunk].toFixed(3) : ""],
    ];
    metricNodes.forEach((m, i) => {
      m.key.textContent = values[i][0];
      m.value.textContent = values[i][1];
      m.node.classList.toggle("is-token", terms.has(m.term));
    });
    const chunk = hovered();
    if (chunk === null || !r.variant.chunks[chunk]) {
      hoverLine.textContent = "";
      return;
    }
    const all: readonly ListId[] = compare ? ["keyword", "vector", ...(r.lists.fused ? (["fused"] as const) : []), ...(r.lists.reranked ? (["reranked"] as const) : [])] : ["vector"];
    const ranks = all.map((id) => {
      const at = listOf(r, id).find((x) => x.chunk === chunk);
      return at ? `${LIST_LABEL[id]} rank ${at.rank}, ${SCORE_LABEL[id]} ${formatScore(id, at.score)}` : `${LIST_LABEL[id]}, ${id === "keyword" ? "no match" : "not a candidate"}`;
    });
    hoverLine.textContent = `${chunkLabel(corpus, r.variant, chunk)}. ${headingPath(corpus, r.variant, chunk)}. ${ranks.join("; ")}. ${chunkText(corpus, r.variant, chunk)}`;
  }

  function refresh(): void {
    views[view].touch(state());
    describe();
    queue();
  }

  function render(mode: ShowMode): void {
    if (!width || !height) return;
    fit();
    const seen = stageVisible() && !document.hidden;
    owed = !seen && mode === "play";
    const v = state();
    views[view].show(v, performance.now(), seen && !(motionSettings.still && mode === "play") ? mode : "enter");
    size();
    if (compact && view === "corpus") {
      const at = (views.corpus as DocumentView).focusAt();
      if (at !== null) stage.scrollTop = at;
    } else stage.scrollTop = 0;
    panel.sync(settings, view);
    legend.show(view);
    books.forEach((b, i) => b.setAttribute("aria-pressed", String(i === v.doc)));
    root.dataset.view = view;
    canvas.setAttribute("aria-label", views[view].describe());
    describe();
    if (seen) queue();
    else draw();
  }

  function anchors(): Map<number, Rect> {
    const out = new Map<number, Rect>();
    if (!run) return out;
    for (const r of run.top) {
      const at = views[view].anchor(r.chunk);
      if (at) out.set(r.chunk, { ...at, y: at.y - stage.scrollTop });
    }
    return out;
  }

  function switchTo(id: ViewId, mode: ShowMode, before = anchors(), variant = run?.variant): void {
    view = id;
    render(mode);
    const same = variant === current().variant;
    flights = [];
    switched = performance.now();
    if (!same || motionSettings.still || (mode === "play" && (id === "path" || id === "prompt"))) return;
    for (const r of current().top) {
      const from = before.get(r.chunk);
      const to = views[id].anchor(r.chunk);
      if (from && to) flights.push({ from, to });
    }
    queue();
  }

  function openDoc(i: number): void {
    doc = i;
    if (view === "corpus") render("update");
    else switchTo("corpus", "enter");
  }

  function announce(): void {
    const { question, recall } = current();
    host?.announce(recall.total ? `${question.text} ${recall.found} of ${recall.total} relevant passages in the top ${settings.k}.` : `${question.text} No passage in the corpus answers it.`);
  }

  function apply(preset: RagPreset): void {
    const base: Settings = { ...DEFAULTS, ...options.defaults };
    const pick = <K extends keyof Settings>(key: K): Settings[K] => (preset[key as keyof RagPreset] as Settings[K] | undefined) ?? base[key];
    const before = anchors();
    const variant = run?.variant;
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
    pair = preset.pair ?? null;
    doc = null;
    hover = null;
    run = null;
    const next = preset.emphasis;
    const fresh = next !== view || !width;
    const plays = next === "path" || next === "prompt" || (fresh && next !== "corpus");
    if (fresh) switchTo(next, plays ? "play" : "enter", before, variant);
    else render(plays ? "play" : "update");
  }

  function pointer(e: PointerEvent | MouseEvent): Hit | null {
    const box = canvas.getBoundingClientRect();
    return views[view].hit(e.clientX - box.left, e.clientY - box.top);
  }

  const setHover = (chunk: number | null): void => {
    if (chunk === hover) return;
    hover = chunk;
    refresh();
  };

  const opens = (hit: Hit | null): number | null => (hit && hit.doc !== null && (view === "path" || view === "corpus") && !(view === "corpus" && hit.doc === state().doc) ? hit.doc : null);

  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const hit = pointer(e);
    canvas.style.cursor = opens(hit) === null ? "" : "pointer";
    setHover(hit?.chunk ?? null);
  });
  canvas.addEventListener("pointerleave", () => setHover(null));
  canvas.addEventListener("click", (e) => {
    const hit = pointer(e);
    const target = opens(hit);
    if (target !== null) openDoc(target);
    else setHover(hit?.chunk ?? null);
  });

  function resize(): void {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h || (w === width && h === height)) return;
    width = w;
    height = h;
    compact = frame.clientWidth < 560;
    sized.clear();
    render("enter");
  }

  return {
    mount(h) {
      host = h;
      h.root.append(frame);
      new ResizeObserver(resize).observe(stage);
      void document.fonts?.ready.then(() => {
        ink.forget();
        sized.clear();
        if (width) render("enter");
      });
      onStageOpen(() => {
        if (owed) render("play");
        else queue();
      });
      resize();
    },
    apply,
    focus(ids, on) {
      for (const id of ids) {
        const rank = /^rank:(\d+)$/.exec(id);
        if (rank) termRank = on ? Number(rank[1]) : null;
        else if (on) terms.add(id);
        else terms.delete(id);
      }
      if (width) refresh();
    },
  };
}
