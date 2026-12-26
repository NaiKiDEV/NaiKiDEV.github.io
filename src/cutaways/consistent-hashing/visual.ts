import "./visual.css";
import type { Visual, VisualHost } from "../kit/types";
import {
  FEWEST,
  KEYS,
  NAMES,
  RANGE,
  REQUESTS,
  busiest,
  createView,
  evenShare,
  forMethod,
  loads,
  nodesAfter,
  type Change,
  type View,
} from "./cluster.ts";
import { drawColumns, type ColumnsPaint } from "./columns-view.ts";
import { draw, nearest, type Paint } from "./drawing.ts";
import { ROWS, count, explain } from "./explain.ts";
import { drawMoves } from "./moves-view.ts";
import { METHODS, type Method, type Settings } from "./placement.ts";
import type { HashPreset, Measure, Panel, Term } from "./preset.ts";
import { Surface } from "./surface.ts";

const METHOD_LABEL: Record<Method, string> = {
  modulo: "Modulo",
  ring: "Ring",
  rendezvous: "Rendezvous",
  jump: "Jump",
  slots: "Slots",
};

const DRAWING_LABEL: Record<Method, string> = {
  modulo: "Keys by hash and node",
  ring: "Hash ring",
  rendezvous: "Keys by hash and node",
  jump: "Keys by hash and node",
  slots: "Slot table",
};

const LARGE = "B";
const POINTS = ["1", "10", "100", "1000"] as const;
const LIMITS = ["0", "1.25", "1.1"] as const;
const SIZES = ["", LARGE] as const;
const COPIES = ["1", "2", "3"] as const;
const PANELS: readonly Panel[] = ["drawing", "key", "moves"];
const PANEL_LABEL: Record<Panel, string> = { drawing: "Drawing", key: "Key", moves: "Moves" };
const CHANGE_MS = 750;
const WALK_MS = 520;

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

interface Group {
  readonly row: HTMLElement;
  readonly buttons: readonly HTMLButtonElement[];
}

function group(cls: string, long: string, short: string, ids: readonly string[], text: (id: string) => string): Group {
  const row = el("div", `ch-row ${cls}`);
  const name = el("span", "ch-row-label");
  name.append(el("span", "ch-long", long), el("span", "ch-short", short));
  const tabs = el("div", "ch-tabs");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", long);
  const buttons = ids.map((id) => {
    const b = button("cw-tab", text(id));
    b.dataset.id = id;
    b.setAttribute("aria-pressed", "false");
    tabs.append(b);
    return b;
  });
  row.append(name, tabs);
  return { row, buttons };
}

function press(buttons: readonly HTMLButtonElement[], id: string, usable = true): void {
  for (const b of buttons) {
    b.setAttribute("aria-pressed", String(usable && b.dataset.id === id));
    b.disabled = !usable;
  }
}

function onPress(buttons: readonly HTMLButtonElement[], act: (id: string) => void): void {
  for (const b of buttons) b.addEventListener("click", () => act(b.dataset.id!));
}

function set(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function ease(x: number): number {
  return 1 - (1 - x) ** 3;
}

export function createHashVisual(): Visual<HashPreset> {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let host: VisualHost | null = null;
  let method: Method = "ring";
  let points = 1;
  let limit = 0;
  let large: string | null = null;
  let copies = 1;
  let history: Change[] = [];
  let key = 0;
  let picked: string | null = null;
  let measure: Measure = "keys";
  let panel: Panel = "drawing";
  let view: View = createView([], settings());
  let changedAt = -Infinity;
  let walkedAt = -Infinity;
  let raf = 0;
  const tokens = new Set<Term>();

  function settings(): Settings {
    return { method, points, limit, large, copies };
  }

  const root = el("div", "ch");
  const grid = el("div", "ch-grid");
  root.append(grid);

  const bar = el("div", "ch-bar");
  const addButton = button("cw-btn", "Add F");
  const removeButton = button("cw-btn", "Remove A");
  const nextKey = button("cw-btn", "Next key");
  const summary = el("span", "ch-summary");
  bar.append(addButton, removeButton, nextKey, summary);

  const controls = el("div", "ch-controls");
  const methodRow = group("ch-method", "Method", "Method", METHODS, (m) => METHOD_LABEL[m as Method]);
  const pointsRow = group("", "Points per node", "Points", POINTS, (p) => p);
  const limitRow = group("", "Load limit", "Limit", LIMITS, (l) => (l === "0" ? "None" : `${l} x`));
  const sizeRow = group("", "Node sizes", "Sizes", SIZES, (s) => (s ? `${s} double` : "Equal"));
  const copiesRow = group("", "Copies per key", "Copies", COPIES, (c) => c);
  controls.append(methodRow.row, pointsRow.row, limitRow.row, sizeRow.row, copiesRow.row);

  const panelRow = el("div", "ch-panels");
  panelRow.setAttribute("role", "group");
  panelRow.setAttribute("aria-label", "View");
  const panelButtons = PANELS.map((p) => {
    const b = button("cw-tab", PANEL_LABEL[p]);
    b.dataset.id = p;
    panelRow.append(b);
    return b;
  });

  const main = el("div", "ch-main");
  const drawingBox = el("div", "ch-drawing");
  const drawingCanvas = el("canvas", "ch-canvas ch-drawing-canvas");
  drawingCanvas.setAttribute("role", "img");
  drawingBox.append(drawingCanvas);

  const keyBox = el("section", "ch-key");
  const keyHead = el("p", "ch-head");
  const keyName = el("span", "ch-key-name");
  keyHead.append(el("span", "ch-title", "Key"), keyName);
  const rows = Array.from({ length: ROWS }, () => {
    const row = el("p", "ch-calc");
    const label = el("span", "ch-calc-label");
    const meter = el("span", "ch-calc-meter");
    meter.setAttribute("aria-hidden", "true");
    const value = el("span", "ch-calc-value");
    row.append(label, " ", meter, value);
    return { row, label, meter, value };
  });
  keyBox.append(keyHead, ...rows.map((r) => r.row));

  const movesBox = el("section", "ch-moves");
  const movesHead = el("p", "ch-head");
  const movesTitle = el("span", "ch-title", "Keys before and after");
  movesHead.append(movesTitle);
  const movesCanvas = el("canvas", "ch-canvas ch-moves-canvas");
  movesCanvas.setAttribute("role", "img");
  const movesHold = el("div", "ch-moves-hold");
  movesHold.append(movesCanvas);
  movesBox.append(movesHead, movesHold);
  main.append(drawingBox, keyBox, movesBox);

  const legend = el("div", "ch-legend");
  legend.setAttribute("aria-hidden", "true");
  legend.append(
    el("span", "ch-mark ch-mark-key", "Key"),
    el("span", "ch-mark ch-mark-own", "Followed key"),
    el("span", "ch-mark ch-mark-moved", "Moved"),
    el("span", "ch-mark ch-mark-held", "Held before"),
    el("span", "ch-mark ch-mark-full", "Passed a full node"),
  );

  const chart = el("section", "ch-chart");
  const chartHead = el("div", "ch-chart-head");
  const measureRow = el("div", "ch-measure");
  measureRow.setAttribute("role", "group");
  measureRow.setAttribute("aria-label", "Per node");
  const measureButtons = (["keys", "requests"] as const).map((m) => {
    const b = button("cw-tab", m === "keys" ? "Keys" : "Requests");
    b.dataset.id = m;
    measureRow.append(b);
    return b;
  });
  measureRow.append(el("span", "ch-per", "per node"));
  const evenOut = el("span", "ch-level ch-level-even");
  const limitOut = el("span", "ch-level ch-level-limit");
  const unitOut = el("span", "ch-unit");
  chartHead.append(measureRow, evenOut, limitOut, unitOut);
  const columnsHold = el("div", "ch-columns-hold");
  const columnsCanvas = el("canvas", "ch-canvas ch-columns-canvas");
  columnsCanvas.setAttribute("role", "img");
  columnsHold.append(columnsCanvas);
  const names = el("div", "ch-names");
  names.setAttribute("role", "group");
  names.setAttribute("aria-label", "Highlight a node");
  const nameButtons = NAMES.map((n) => {
    const b = button("ch-name", "");
    b.dataset.id = n;
    b.style.setProperty("--node", `var(--ch-${n.toLowerCase()})`);
    const letter = el("span", "ch-name-letter", n);
    const value = el("span", "ch-name-value");
    b.append(letter, " ", value);
    names.append(b);
    return { b, value };
  });
  chart.append(chartHead, columnsHold, names);

  const readout = el("div", "ch-readout");
  const cell = (label: string, unit = "", size = ""): HTMLElement => {
    const c = el("p", "ch-cell");
    const v = el("span", "ch-cell-value");
    c.append(el("span", "ch-cell-label", label), " ", v);
    if (size) v.classList.add(size);
    if (unit) c.append(el("span", "ch-cell-unit", unit));
    readout.append(c);
    return v;
  };
  const movedOut = cell("Moved");
  const betweenOut = cell("Between nodes that stayed", "", "is-count");
  const busiestOut = cell("Busiest node", "even share", "is-short");

  grid.append(bar, controls, panelRow, main, legend, chart, readout);

  const drawing = new Surface(drawingCanvas);
  const movesSurface = new Surface(movesCanvas);
  const columnsSurface = new Surface(columnsCanvas);

  function amounts(): readonly number[] | undefined {
    return measure === "requests" ? REQUESTS : undefined;
  }

  function total(): number {
    return measure === "requests" ? REQUESTS.reduce((a, b) => a + b, 0) : view.total;
  }

  function target(): string {
    const { nodes } = view.after;
    if (method === "jump") return nodes[nodes.length - 1]!;
    return picked && nodes.includes(picked) ? picked : busiest(view.after).node;
  }

  function newcomer(): string | null {
    if (view.after.nodes.length >= NAMES.length) return null;
    return NAMES.find((n) => !view.after.nodes.includes(n)) ?? null;
  }

  const has = (term: Term): boolean => tokens.has(term);
  const lit = (terms: readonly Term[]): number => (tokens.size === 0 || terms.some(has) ? 1 : 0.28);
  const inRange = (i: number): boolean => has("range") && i >= RANGE.from && i < RANGE.to;

  function paint(now: number): Paint {
    return {
      view,
      key,
      picked,
      t: ease(Math.min(1, Math.max(0, (now - changedAt) / CHANGE_MS))),
      walk: ease(Math.min(1, Math.max(0, (now - walkedAt) / WALK_MS))),
      has,
      lit,
      inRange,
    };
  }

  function frame(): void {
    raf = 0;
    const now = performance.now();
    const p = paint(now);
    draw(drawing, p);
    drawMoves(movesSurface, { view, picked, focused: has("moves"), alpha: lit(["moves", "moved"]), t: p.t });
    const chartPaint: ColumnsPaint = { view, amounts: amounts(), total: total(), key, picked, t: p.t, has, lit };
    const used = drawColumns(columnsSurface, chartPaint);
    const noun = measure === "requests" ? "request" : copies > 1 && view.total > KEYS.length ? "copy" : "key";
    const plural = noun === "copy" ? "copies" : `${noun}s`;
    if (used) set(unitOut, `1 dot is ${used.unit} ${used.unit === 1 ? noun : plural}`);
    if (p.t < 1 || p.walk < 1) queue();
  }

  function queue(): void {
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function play(change: boolean, walk: boolean): void {
    const now = performance.now();
    if (change) changedAt = reduced ? -Infinity : now;
    if (walk) walkedAt = reduced ? -Infinity : now + (change ? 200 : 0);
  }

  function render(): void {
    const { after, change, moves } = view;
    const settled = settings();
    const ring = method === "ring";
    const weighted = ring || method === "rendezvous" || method === "slots";
    const copied = ring || method === "rendezvous";
    press(methodRow.buttons, method);
    press(pointsRow.buttons, String(points), ring);
    press(limitRow.buttons, String(limit), ring);
    press(sizeRow.buttons, large ?? "", weighted);
    press(copiesRow.buttons, String(copies), copied);
    press(panelButtons, panel);
    press(measureButtons, measure);
    root.dataset.panel = panel;
    root.dataset.measure = measure;
    root.classList.toggle("is-limited", ring && limit > 0);
    root.classList.toggle("is-changed", Boolean(change));

    const add = newcomer();
    addButton.disabled = !add;
    set(addButton, add ? `Add ${add}` : "Add node");
    removeButton.disabled = after.nodes.length <= FEWEST;
    set(removeButton, `Remove ${target()}`);
    set(summary, `${after.nodes.length} nodes, ${count(KEYS.length)} keys`);

    const load = loads(after, amounts());
    const sum = total();
    const amount = (n: number): string => (measure === "requests" ? `${(n / 1000).toFixed(1)}k` : count(n));
    for (const { b, value } of nameButtons) {
      const id = b.dataset.id!;
      const here = after.nodes.includes(id);
      b.disabled = !here;
      b.setAttribute("aria-pressed", String(picked === id));
      set(value, here ? amount(load.get(id)!) : "");
    }
    const plain = after.nodes.find((n) => n !== large) ?? after.nodes[0]!;
    const twice = weighted && large && after.nodes.includes(large) ? `, ${large} ${amount(evenShare(after, large, sum))}` : "";
    set(evenOut, `Even share ${amount(evenShare(after, plain, sum))}${twice}`);
    const cap = after.capacity.get(plain);
    set(limitOut, cap ? `Limit ${count(cap)}` : "Limit none");
    evenOut.classList.toggle("is-focus", has("even"));
    limitOut.classList.toggle("is-focus", has("limit"));

    set(keyName, KEYS[key]!.name);
    explain(view, key).forEach((r, i) => {
      const row = rows[i]!;
      set(row.label, r.label);
      set(row.value, r.value);
      row.row.dataset.tone = r.tone ?? "";
      row.meter.style.setProperty("--w", r.meter === undefined ? "0" : r.meter.toFixed(3));
    });
    keyBox.classList.toggle("is-focus", has("calc"));
    movesBox.classList.toggle("is-focus", has("moves"));

    const peak = busiest(after, amounts());
    set(movedOut, `${count(moves.length)} of ${count(view.total)}`);
    set(betweenOut, count(view.between));
    set(busiestOut, `${peak.node}, ${peak.ratio.toFixed(2)} x`);
    set(movesTitle, view.total > KEYS.length ? "Copies before and after" : "Keys before and after");

    const changed = change ? `, after ${change.type === "add" ? "adding" : "removing"} ${change.node}, ${count(moves.length)} moved` : "";
    drawingCanvas.setAttribute(
      "aria-label",
      `${DRAWING_LABEL[settled.method]}: ${count(KEYS.length)} keys on ${after.nodes.length} nodes${changed}. ${KEYS[key]!.name} is on ${after.holders[key]!.join(", ")}`,
    );
    movesCanvas.setAttribute(
      "aria-label",
      change ? `Keys before and after: ${count(view.total - moves.length)} stayed, ${count(moves.length)} moved` : `Keys before and after: no change yet`,
    );
    columnsCanvas.setAttribute(
      "aria-label",
      `${measure === "keys" ? "Keys" : "Requests"} per node: ${after.nodes.map((n) => `${n} ${count(load.get(n)!)}`).join(", ")}`,
    );
    queue();
  }

  function rebuild(change: boolean): void {
    view = createView(history, settings());
    if (picked && !view.after.nodes.includes(picked)) picked = null;
    play(change, true);
    render();
  }

  function alter(change: Change): void {
    history = [...history, change];
    rebuild(true);
    host?.announce(
      `${change.type === "add" ? "Added" : "Removed"} ${change.node}, ${count(view.moves.length)} of ${count(view.total)} moved, ${count(view.between)} between nodes that stayed`,
    );
  }

  function choose(next: Method): void {
    if (next === method) return;
    method = next;
    history = forMethod(history, settings());
    rebuild(true);
  }

  addButton.addEventListener("click", () => {
    const node = newcomer();
    if (node) alter({ type: "add", node });
  });
  removeButton.addEventListener("click", () => {
    if (nodesAfter(history).length > FEWEST) alter({ type: "remove", node: target() });
  });
  nextKey.addEventListener("click", () => {
    key = (key + 1) % KEYS.length;
    play(false, true);
    render();
    host?.announce(`${KEYS[key]!.name} is on ${view.after.holders[key]!.join(", ")}`);
  });
  onPress(methodRow.buttons, (id) => choose(id as Method));
  onPress(pointsRow.buttons, (id) => {
    points = Number(id);
    rebuild(false);
  });
  onPress(limitRow.buttons, (id) => {
    limit = Number(id);
    if (limit) copies = 1;
    rebuild(false);
  });
  onPress(sizeRow.buttons, (id) => {
    large = id || null;
    rebuild(false);
  });
  onPress(copiesRow.buttons, (id) => {
    copies = Number(id);
    if (copies > 1) limit = 0;
    rebuild(false);
  });
  onPress(panelButtons, (id) => {
    panel = id as Panel;
    render();
  });
  onPress(measureButtons, (id) => {
    measure = id as Measure;
    render();
  });
  for (const { b } of nameButtons) {
    b.addEventListener("click", () => {
      picked = picked === b.dataset.id ? null : b.dataset.id!;
      render();
    });
  }
  drawingCanvas.addEventListener("click", (e) => {
    const box = drawingCanvas.getBoundingClientRect();
    key = nearest(drawing, paint(performance.now()), e.clientX - box.left, e.clientY - box.top);
    play(false, true);
    render();
    host?.announce(`${KEYS[key]!.name} is on ${view.after.holders[key]!.join(", ")}`);
  });

  function resize(): void {
    drawing.resize();
    movesSurface.resize();
    columnsSurface.resize();
    if (raf) cancelAnimationFrame(raf);
    frame();
  }

  function apply(preset: HashPreset): void {
    const before = method;
    method = preset.method;
    points = preset.points ?? 100;
    limit = preset.limit ?? 0;
    large = preset.large ?? null;
    copies = preset.copies ?? 1;
    history = preset.change ? [preset.change] : [];
    picked = null;
    measure = preset.measure ?? "keys";
    panel = preset.panel ?? "drawing";
    const found = preset.key ? KEYS.findIndex((k) => k.name === preset.key) : -1;
    if (found >= 0) key = found;
    rebuild(Boolean(preset.change) || before !== method);
  }

  return {
    mount(h) {
      host = h;
      h.root.append(root);
      new ResizeObserver(resize).observe(root);
      void document.fonts?.ready.then(queue);
      render();
      resize();
    },
    apply,
    focus(ids, on) {
      for (const id of ids) {
        if (on) tokens.add(id as Term);
        else tokens.delete(id as Term);
      }
      render();
    },
  };
}

export const visual = createHashVisual();
