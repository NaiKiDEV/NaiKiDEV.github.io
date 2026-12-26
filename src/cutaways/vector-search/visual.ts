import "./visual.css";
import type { Visual, VisualHost } from "../kit/types";
import { HALF, QUERIES, type Point } from "./data.ts";
import { DetailView } from "./detail-view.ts";
import { TASKS, curves, spreads } from "./lab.ts";
import { PlaneView } from "./plane-view.ts";
import { PlotView, type Line } from "./plot-view.ts";
import { MODES, MODE_LABEL, SETTINGS, type Mode, type Setting, type VectorPreset } from "./preset.ts";
import { currentDot, curveOf, needs, shoot, type Setup, type Shot } from "./scene.ts";
import { Sheet } from "./sheet.ts";
import { Queue } from "./task.ts";

const SLICE = 4;

const DURATION: Record<Mode, number> = { exact: 650, ivf: 750, graph: 900, hnsw: 1000, quantised: 650, filtered: 800, updated: 800 };

const FLOOR: Record<Mode, number> = { exact: 0.7, ivf: 0.7, graph: 0.7, hnsw: 0.7, quantised: 0, filtered: 0, updated: 0.7 };

const SVG = "http://www.w3.org/2000/svg";

type Icon = "true" | "missed" | "returned" | "compared" | "searched" | "route" | "code" | "match" | "added" | "deleted" | "start";

const ICONS: Record<Icon, string> = {
  true: '<circle cx="7" cy="7" r="4.6" fill="none" stroke="var(--text)" stroke-width="1.2"/>',
  missed: '<circle cx="7" cy="7" r="4.6" fill="none" stroke="var(--coral)" stroke-width="1.7" stroke-dasharray="2.5 2"/>',
  returned: '<circle cx="7" cy="7" r="3.2" fill="var(--cyan)"/>',
  compared: '<circle cx="7" cy="7" r="2.2" fill="var(--accent)"/>',
  searched: '<path d="M2 3.5 9 1.5l3.5 6-4 5H3z" fill="rgb(255 178 62 / 0.18)" stroke="var(--accent)"/>',
  route: '<path d="M1.5 11 5 6l4 1.5L12.5 3" fill="none" stroke="var(--text)" stroke-width="1.5"/>',
  start: '<rect x="3.5" y="3.5" width="7" height="7" fill="none" stroke="var(--text)" stroke-width="1.2"/>',
  code: '<path d="m4 4 6 6m0-6-6 6" stroke="var(--violet)" stroke-width="1.3"/>',
  match: '<circle cx="7" cy="7" r="2.6" fill="var(--text)"/>',
  added: '<rect x="4.8" y="4.8" width="4.4" height="4.4" fill="var(--lime)"/>',
  deleted: '<path d="m4.5 4.5 5 5m0-5-5 5" stroke="var(--muted)" stroke-width="1.1"/>',
};

const EXTRA: Record<Mode | "walked", readonly (readonly [Icon, string])[]> = {
  exact: [],
  ivf: [["searched", "Cell searched"]],
  graph: [
    ["start", "Start"],
    ["route", "Route"],
  ],
  hnsw: [
    ["start", "Start"],
    ["route", "Route"],
  ],
  quantised: [["code", "Position of a code"]],
  filtered: [["match", "Matches the filter"]],
  updated: [
    ["added", "Added"],
    ["deleted", "Deleted"],
    ["searched", "Cell searched"],
  ],
  walked: [
    ["added", "Added"],
    ["deleted", "Deleted"],
    ["start", "Start"],
    ["route", "Route"],
  ],
};

function el<T extends keyof HTMLElementTagNameMap>(tag: T, cls?: string, text?: string): HTMLElementTagNameMap[T] {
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

function key(icon: Icon, label: string): HTMLElement {
  const node = el("span", "vs-key");
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 14 14");
  svg.innerHTML = ICONS[icon];
  node.append(svg, label);
  return node;
}

function tabs(label: string, options: Setting["options"]): { group: HTMLElement; buttons: HTMLButtonElement[] } {
  const group = el("div", "vs-tabs");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  const buttons = options.map((o) => {
    const b = button("cw-tab", o.label);
    b.dataset.id = o.id;
    b.setAttribute("aria-pressed", "false");
    group.append(b);
    return b;
  });
  return { group, buttons };
}

function createVectorVisual(): Visual<VectorPreset> {
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let host: VisualHost | null = null;
  let mode: Mode = "exact";
  let query: Point = { x: 0, y: 0 };
  let next = 0;
  let shot: Shot | null = null;
  let shotKey = "";
  let started = 0;
  let raf = 0;
  let waitingToPlay = false;
  let lastKey = 0;
  const chosen = Object.fromEntries(MODES.map((m) => [m, SETTINGS[m].map((s) => s.options[0]!.id)])) as Record<Mode, [string, string]>;
  const focus = new Set<string>();

  const root = el("div", "vs");
  const grid = el("div", "vs-grid");
  root.append(grid);

  const bar = el("div", "vs-bar");
  const modes = tabs("Search", MODES.map((m) => ({ id: m, label: MODE_LABEL[m] })));
  modes.group.className = "vs-modes";
  const actions = el("div", "vs-actions");
  const again = button("cw-btn", "Search again");
  const another = button("cw-btn", "Next query");
  actions.append(again, another);
  bar.append(modes.group, actions);

  const settings = el("div", "vs-settings");
  const pairs = MODES.map((m) => {
    const pair = el("div", "vs-pair");
    const buttons = SETTINGS[m].map((s, i) => {
      const row = el("div", "vs-row");
      const { group, buttons: options } = tabs(s.label, s.options);
      row.append(el("span", "vs-row-label", s.label), group);
      pair.append(row);
      for (const b of options) {
        b.addEventListener("click", () => {
          chosen[m][i] = b.dataset.id!;
          refresh(true);
        });
      }
      return options;
    });
    settings.append(pair);
    return { mode: m, pair, buttons };
  });

  const main = el("div", "vs-main");
  const canvas = el("canvas", "vs-main-canvas");
  canvas.setAttribute("role", "img");
  const area = el("div", "vs-area");
  area.dataset.floating = "";
  const handle = button("vs-handle", "");
  area.append(handle);
  main.append(canvas, area);

  const legend = el("div", "vs-legend");
  legend.setAttribute("aria-hidden", "true");
  const keys = el("div", "vs-keys");
  keys.append(key("true", "True neighbour"), key("missed", "Missed"), key("returned", "Returned"), key("compared", "Compared"));
  const extra = el("div", "vs-extra");
  const extras = ([...MODES, "walked"] as const).map((m) => {
    const group = el("div", "vs-keys");
    group.append(...EXTRA[m].map(([icon, label]) => key(icon, label)));
    extra.append(group);
    return { mode: m, group };
  });
  legend.append(keys, extra);

  const plotCanvas = el("canvas", "vs-plot-canvas");
  plotCanvas.setAttribute("role", "img");

  const readout = el("div", "vs-readout");
  const cell = (label: string): HTMLElement => {
    const c = el("p", "vs-cell");
    const v = el("span", "vs-cell-value");
    c.append(el("span", "vs-cell-label", label), " ", v);
    readout.append(c);
    return v;
  };
  const distancesOut = cell("Distances");
  const recallOut = cell("Recall");
  const averageOut = cell("Average");
  averageOut.parentElement!.firstElementChild!.append(el("span", "vs-wide", " recall"));

  grid.append(bar, settings, main, legend, plotCanvas, readout);

  const sheet = new Sheet(canvas);
  const plane = new PlaneView(sheet);
  const detail = new DetailView(sheet);
  const plot = new PlotView(plotCanvas);
  const queue = new Queue(TASKS, SLICE, () => ready());

  const setup = (): Setup => ({ mode, a: chosen[mode][0], b: chosen[mode][1] });

  function progress(now: number): number {
    if (!started) return 1;
    return Math.min(1, Math.max(0, (now - started) / DURATION[mode]));
  }

  function lineLabel(s: Setup): string {
    if (s.mode === "ivf") return `IVF, ${s.a} lists`;
    if (s.mode === "graph") return `Graph, ${SETTINGS.graph[0].options.find((o) => o.id === s.a)!.label.toLowerCase()}`;
    if (s.mode === "hnsw") return `HNSW, ${s.a} links`;
    if (s.mode === "quantised") return `${SETTINGS.quantised[0].options.find((o) => o.id === s.a)!.label} code`;
    return "Exact";
  }

  function drawPlot(): void {
    const s = setup();
    const others: Line[] = [
      { label: "Exact", dots: mode === "exact" ? null : [{ id: "", recall: 1, distances: 1200 }] },
      { label: "IVF", dots: mode === "ivf" || (mode === "updated" && s.a === "ivf") ? null : curves.ivf["36"].value },
      { label: "HNSW", dots: mode === "hnsw" || (mode === "updated" && s.a === "hnsw") ? null : curves.hnsw["6"].value },
    ];
    const joined = mode !== "filtered" && mode !== "updated";
    const names = new Map(SETTINGS[mode][mode === "filtered" ? 0 : 1].options.map((o) => [o.id, o.label]));
    plot.draw({
      line: { label: lineLabel(s), dots: curveOf(s).value },
      joined,
      names,
      current: currentDot(s),
      others: mode === "filtered" ? [] : others,
      floor: FLOOR[mode],
      queries: QUERIES.length,
      focus,
    });
    const now = curveOf(s).value?.find((d) => d.id === currentDot(s));
    averageOut.textContent = now ? now.recall.toFixed(3) : "-";
    plotCanvas.setAttribute("aria-label", now ? `Average recall ${now.recall.toFixed(3)} for ${Math.round(now.distances)} distances per query` : "Recall against distances computed");
  }

  function draw(now: number): void {
    const p = progress(now);
    if (p >= 1) started = 0;
    sheet.clear();
    if (shot && sheet.width > 40) {
      plane.draw(shot, shotKey, p, focus);
      const { box } = plane;
      const gap = sheet.width < 480 ? 12 : 22;
      detail.draw({ x: box.w + gap, y: 0, w: sheet.width - box.w - gap, h: sheet.height }, { shot, spreads: spreads.value, progress: p, focus });
    }
    const scanned = shot ? Math.round(shot.distances * p) : 0;
    const full = shot?.codes ? Math.min(shot.codes.rescored, Math.max(0, scanned - shot.vectors.count)) : 0;
    const coded = (scanned - full).toLocaleString("en-US");
    const narrow = sheet.width < 480;
    if (!shot?.codes) distancesOut.textContent = coded;
    else distancesOut.textContent = `${coded}${narrow ? "" : " by code"}${full ? ` + ${full}${narrow ? "" : " full"}` : ""}`;
    recallOut.textContent = shot && p >= 1 ? shot.recall.toFixed(1) : "-";
  }

  function frame(now: number): void {
    raf = 0;
    draw(now);
    if (started) raf = requestAnimationFrame(frame);
  }

  function schedule(): void {
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function describe(): void {
    if (!shot) return;
    canvas.setAttribute(
      "aria-label",
      `${MODE_LABEL[mode]} search among ${shot.vectors.count} vectors. ${shot.distances} distances computed, ${shot.hits.length} vectors returned, recall ${shot.recall.toFixed(1)}`,
    );
    handle.setAttribute("aria-label", `Query vector at ${query.x.toFixed(0)}, ${query.y.toFixed(0)}. Move it with the arrow keys`);
  }

  function controls(): void {
    for (const b of modes.buttons) b.setAttribute("aria-pressed", String(b.dataset.id === mode));
    for (const p of pairs) {
      p.pair.classList.toggle("is-on", p.mode === mode);
      p.buttons.forEach((row, i) => row.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === chosen[p.mode][i]))));
    }
    const keyed = mode === "updated" && chosen.updated[0] === "hnsw" ? "walked" : mode;
    for (const e of extras) e.group.classList.toggle("is-on", e.mode === keyed);
    handle.style.transform = `translate(${plane.px(query.x)}px, ${plane.py(query.y)}px)`;
  }

  function refresh(play: boolean): void {
    const s = setup();
    queue.first(...needs(s), curveOf(s));
    const made = shoot(s, query);
    controls();
    if (made) {
      shot = made;
      shotKey = s.mode === "ivf" || s.mode === "quantised" || s.mode === "graph" || s.mode === "hnsw" ? `${s.mode}-${s.a}` : `${s.mode}-${s.a}-${s.b}`;
      waitingToPlay = false;
      if (!play || still) started = 0;
      else started = performance.now();
      describe();
    } else {
      shot = null;
      started = 0;
      waitingToPlay = play;
    }
    drawPlot();
    schedule();
  }

  function ready(): void {
    if (!shot) refresh(waitingToPlay);
    else {
      drawPlot();
      if (mode === "exact") schedule();
    }
  }

  function moveTo(p: Point): void {
    query = p;
    refresh(false);
  }

  function report(): void {
    if (shot) host?.announce(`${shot.distances} distances computed, recall ${shot.recall.toFixed(1)}`);
  }

  for (const b of modes.buttons) {
    b.addEventListener("click", () => {
      mode = b.dataset.id as Mode;
      refresh(true);
      report();
    });
  }
  again.addEventListener("click", () => {
    refresh(true);
    report();
  });
  another.addEventListener("click", () => {
    query = QUERIES[next % QUERIES.length]!;
    next++;
    refresh(true);
    report();
  });

  let dragging = false;
  const point = (e: PointerEvent): Point => {
    const rect = canvas.getBoundingClientRect();
    return plane.toPlane(e.clientX - rect.left, e.clientY - rect.top);
  };
  area.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    area.setPointerCapture(e.pointerId);
    moveTo(point(e));
    handle.focus({ preventScroll: true });
    e.preventDefault();
  });
  area.addEventListener("pointermove", (e) => {
    if (dragging) moveTo(point(e));
  });
  const release = (): void => {
    if (!dragging) return;
    dragging = false;
    report();
  };
  area.addEventListener("pointerup", release);
  area.addEventListener("pointercancel", release);
  handle.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 5 : 1;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!by) return;
    e.preventDefault();
    const edge = HALF - 1;
    const hold = (v: number): number => Math.max(-edge, Math.min(edge, v));
    moveTo({ x: hold(query.x + by[0]!), y: hold(query.y + by[1]!) });
    window.clearTimeout(lastKey);
    lastKey = window.setTimeout(report, 500);
  });

  function resize(): void {
    const rect = main.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    sheet.resize(rect.width, rect.height);
    const side = Math.floor(Math.min(rect.height, rect.width * (rect.width < 480 ? 0.665 : 0.7)));
    plane.place({ x: 0, y: 0, w: side, h: side });
    area.style.width = `${side}px`;
    area.style.height = `${side}px`;
    plot.resize();
    controls();
    drawPlot();
    draw(performance.now());
  }

  return {
    mount(h) {
      host = h;
      h.root.append(root);
      new ResizeObserver(resize).observe(root);
      void document.fonts?.ready.then(() => {
        drawPlot();
        schedule();
      });
      resize();
      queue.start();
    },
    apply(preset) {
      mode = preset.mode;
      chosen[mode] = [preset.a, preset.b];
      query = { x: preset.query[0], y: preset.query[1] };
      refresh(true);
    },
    focus(ids, on) {
      for (const id of ids) {
        if (on) focus.add(id);
        else focus.delete(id);
      }
      drawPlot();
      schedule();
    },
  };
}

export const visual = createVectorVisual();
