import "./visual.css";
import type { Visual, VisualHost } from "../kit/types";
import { count, requestText, routeText, shardList, summaryText } from "./describe.ts";
import { CUSTOMERS, dateText } from "./orders.ts";
import type { ShardingPreset } from "./preset.ts";
import { REQUESTS, allows, replay, type RequestId, type Scenario, type Snapshot, type Step } from "./session.ts";
import { StageView } from "./stage-view.ts";
import { KEYS, PLACEMENTS, type KeyId, type PlacementId } from "./store.ts";

const KEY_LABEL: Record<KeyId, string> = {
  time: "Order time",
  customer: "Customer",
  split: "Customer and suffix",
};

const PLACEMENT_LABEL: Record<PlacementId, string> = {
  range: "Ranges",
  modulo: "Hash modulo N",
  logical: "Logical shards",
};

const REQUEST_LABEL: Record<RequestId, string> = {
  small: "Small customer",
  large: "Largest customer",
  dates: "One week",
  id: "One order",
  latest: "Latest 20",
  transfer: "Change owner",
};

export const TERMS = ["key", "router", "map", "shards", "last", "asked", "largest-shard", "order", "largest", "fresh", "moved", "read", "returned", "even"] as const;

const GLYPHS: readonly { term: string; label: string; svg: string }[] = [
  { term: "order", label: "Order", svg: '<circle cx="6" cy="6" r="1.8" fill="currentColor" stroke="none"/>' },
  { term: "largest", label: "Largest customer", svg: '<circle cx="6" cy="6" r="3.2" fill="currentColor" stroke="none"/>' },
  { term: "fresh", label: "New", svg: '<path d="M2.6 6h6.8M6 2.6v6.8"/>' },
  { term: "moved", label: "Moved", svg: '<circle cx="6" cy="6" r="2.8"/>' },
  { term: "read", label: "Read", svg: '<path d="M3 3h6v6H3z"/>' },
  { term: "returned", label: "Returned", svg: '<path d="M2.5 2.5h7v7h-7z" fill="currentColor" stroke="none"/>' },
  { term: "even", label: "Even share", svg: '<path d="M0 6h5M7 6h5"/>' },
];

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

function group<T extends string>(label: string, ids: readonly T[], text: Record<T, string>): { row: HTMLElement; buttons: HTMLButtonElement[] } {
  const row = el("div", "sh-row");
  const tabs = el("div", "sh-tabs");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", label);
  const buttons = ids.map((id) => {
    const b = button("cw-tab", text[id]);
    b.dataset.id = id;
    b.setAttribute("aria-pressed", "false");
    tabs.append(b);
    return b;
  });
  row.append(el("span", "sh-label", label), tabs);
  return { row, buttons };
}

export function createShardingVisual(): Visual<ShardingPreset> {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let host: VisualHost | null = null;
  let base: Scenario = { key: "customer", placement: "modulo", shards: 5, steps: [], request: null };
  let scenario = base;
  let snapshot: Snapshot = replay(scenario);
  let onScreen = false;
  let raf = 0;
  let pointed: number | null = null;
  const tokens = new Set<string>();

  const root = el("div", "sh");
  const grid = el("div", "sh-grid");
  root.append(grid);

  const bar = el("div", "sh-bar");
  const write = button("cw-btn", "Write orders");
  const add = button("cw-btn", "Add shard");
  const remove = button("cw-btn", "Remove shard");
  const reset = button("cw-btn", "Reset");
  bar.append(write, add, remove, reset);

  const controls = el("div", "sh-controls");
  const keyRow = group("Shard key", KEYS, KEY_LABEL);
  const placementRow = group("Placement", PLACEMENTS, PLACEMENT_LABEL);
  const requestRow = group("Request", REQUESTS, REQUEST_LABEL);
  requestRow.row.classList.add("sh-requests");
  controls.append(keyRow.row, placementRow.row, requestRow.row);

  const router = el("div", "sh-router");
  const routerText = el("div", "sh-router-text");
  const requestOut = el("p", "sh-request");
  const routeOut = el("p", "sh-route");
  routerText.append(requestOut, routeOut);
  router.append(el("span", "sh-label", "Router"), routerText);

  const stage = el("div", "sh-stage");
  const canvas = el("canvas", "sh-canvas");
  canvas.setAttribute("role", "img");
  const tip = el("div", "sh-tip");
  tip.dataset.floating = "";
  tip.setAttribute("aria-hidden", "true");
  tip.hidden = true;
  stage.append(canvas, tip);

  const legend = el("div", "sh-legend");
  legend.setAttribute("aria-hidden", "true");
  const keys = GLYPHS.map(({ term, label, svg }) => {
    const item = el("span", `sh-key sh-key-${term}`);
    item.dataset.term = term;
    item.innerHTML = `<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3">${svg}</svg>`;
    item.append(el("span", undefined, label));
    legend.append(item);
    return item;
  });

  const readout = el("div", "sh-readout");
  const cell = (label: string): HTMLElement => {
    const c = el("p", "sh-cell");
    const v = el("span", "sh-value");
    c.append(el("span", "sh-cell-label", label), v);
    readout.append(c);
    return v;
  };
  const askedOut = cell("Shards asked");
  const readOut = cell("Rows read");
  const returnedOut = cell("Returned");
  const movedOut = cell("Moved");

  grid.append(bar, controls, router, stage, legend, readout);

  const view = new StageView(canvas);

  function text(): void {
    const { outcome } = snapshot;
    requestOut.textContent = requestText(snapshot);
    routeOut.textContent = routeText(snapshot);
    askedOut.textContent = outcome ? `${outcome.asked.length} of ${snapshot.store.shards.length}` : "none";
    readOut.textContent = count(outcome?.read.size ?? 0);
    returnedOut.textContent = count(outcome?.returned.size ?? 0);
    movedOut.textContent = `${count(snapshot.moved.size)} of ${count(snapshot.rows)}`;
    write.disabled = !allows(scenario, "write");
    add.disabled = !allows(scenario, "add");
    remove.disabled = !allows(scenario, "remove");
    for (const b of keyRow.buttons) b.setAttribute("aria-pressed", String(b.dataset.id === scenario.key));
    for (const b of placementRow.buttons) b.setAttribute("aria-pressed", String(b.dataset.id === scenario.placement));
    for (const b of requestRow.buttons) b.setAttribute("aria-pressed", String(b.dataset.id === scenario.request));
    canvas.setAttribute("aria-label", summaryText(snapshot));
  }

  function draw(now: number): void {
    view.draw(now, tokens, pointed);
  }

  function tick(now: number): void {
    raf = 0;
    draw(now);
    if (view.busy(now)) raf = requestAnimationFrame(tick);
  }

  function redraw(): void {
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function change(next: Scenario, animate: boolean): void {
    scenario = next;
    snapshot = replay(scenario);
    hideTip();
    text();
    view.show(snapshot, animate && onScreen && !reduced && !document.hidden ? performance.now() : null);
    redraw();
  }

  function step(kind: Step): void {
    if (!allows(scenario, kind)) return;
    change({ ...scenario, steps: [...scenario.steps, kind] }, true);
    const n = snapshot.store.shards.length;
    host?.announce(
      kind === "write"
        ? `${snapshot.written.size} new orders. ${snapshot.store.shards.map((s, i) => `Shard ${i + 1}: ${s.written}`).join(", ")}`
        : `${n} shards. ${count(snapshot.moved.size)} of ${count(snapshot.rows)} rows moved`,
    );
  }

  function hideTip(): void {
    tip.hidden = true;
    pointed = null;
  }

  function point(e: PointerEvent): void {
    const box = canvas.getBoundingClientRect();
    const found = view.busy(performance.now()) ? null : view.hit(e.clientX - box.left, e.clientY - box.top);
    if (!found) {
      if (pointed !== null) {
        hideTip();
        redraw();
      }
      return;
    }
    if (found.order.id === pointed) return;
    pointed = found.order.id;
    const { order } = found;
    tip.textContent = `Order ${order.id}\n${CUSTOMERS[order.customer]}\n${dateText(order.time)}, ${(order.amount / 100).toFixed(2)} EUR`;
    tip.hidden = false;
    const left = Math.min(Math.max(0, found.x + 12), box.width - tip.offsetWidth);
    const above = found.y - tip.offsetHeight - 10;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(above < 0 ? found.y + 12 : above)}px)`;
    redraw();
  }

  write.addEventListener("click", () => step("write"));
  add.addEventListener("click", () => step("add"));
  remove.addEventListener("click", () => step("remove"));
  reset.addEventListener("click", () => {
    change(base, true);
    host?.announce(`Reset to ${snapshot.store.shards.length} shards`);
  });
  for (const b of keyRow.buttons) b.addEventListener("click", () => change({ ...scenario, key: b.dataset.id as KeyId }, true));
  for (const b of placementRow.buttons) b.addEventListener("click", () => change({ ...scenario, placement: b.dataset.id as PlacementId }, true));
  for (const b of requestRow.buttons) {
    b.addEventListener("click", () => {
      const id = b.dataset.id as RequestId;
      change({ ...scenario, request: scenario.request === id ? null : id }, true);
      const { outcome } = snapshot;
      host?.announce(outcome ? `${requestText(snapshot)}: ${shardList(outcome.asked)} asked, ${outcome.read.size} rows read, ${outcome.returned.size} returned` : "No request");
    });
  }
  canvas.addEventListener("pointermove", point);
  canvas.addEventListener("pointerdown", point);
  canvas.addEventListener("pointerleave", () => {
    hideTip();
    redraw();
  });

  return {
    mount(h) {
      host = h;
      h.root.append(root);
      text();
      const resize = (): void => {
        hideTip();
        view.resize();
        view.show(snapshot, null);
        draw(performance.now());
      };
      new ResizeObserver(resize).observe(stage);
      new IntersectionObserver((entries) => {
        onScreen = entries[entries.length - 1]!.isIntersecting;
      }).observe(root);
      void document.fonts?.ready.then(resize);
      resize();
    },
    apply(preset) {
      base = {
        key: preset.key,
        placement: preset.placement,
        shards: preset.shards ?? 5,
        steps: preset.steps ?? [],
        request: preset.request ?? null,
      };
      change(base, true);
    },
    focus(ids, on) {
      for (const id of ids) {
        if (on) tokens.add(id);
        else tokens.delete(id);
      }
      keyRow.row.classList.toggle("is-lit", tokens.has("key"));
      router.classList.toggle("is-lit", tokens.has("router"));
      for (const k of keys) k.classList.toggle("is-lit", tokens.has(k.dataset.term!));
      redraw();
    },
  };
}

export const visual = createShardingVisual();
