
import { Vector3, type Camera } from "three";
import type { InspectorContent, LabelKind, LabelSource, OverlayApi, PreviewAction, ScreenInsets } from "./types";

const NARROW_QUERY = "(max-width: 820px)";
const FOLLOW_RATE = 9;
const RANK: Readonly<Record<LabelKind, number>> = { piece: 50, chamber: 40, flow: 30, mark: 20, inside: 10 };
const RANK_OPENED_INSIDE = 90;
const RANK_FOCUSED = 100;
const SHOWN_BY_DEFAULT: Readonly<Record<LabelKind, boolean>> = { piece: true, chamber: true, mark: true, flow: false, inside: false };
const CLEARANCE = 4;
const DOT = 2.5;
const GAP = 44;
const DRIFT = 80;
const SHOULDER = 16;
const LEADER_GAP = 8;
const FADE_MS = 300;
const MAX_EXCLUSIONS = 8;

type Box = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };
type Follower = Point & { ready: boolean };

interface Slot {
  readonly source: LabelSource;
  readonly el: HTMLElement;
  readonly isPiece: boolean;
  w: number;
  h: number;
  ox: number;
  oy: number;
  x: number;
  y: number;
  flipped: boolean;
  candidate: boolean;
  opacity: number;
  on: boolean;
  rank: number;
  shown: boolean;
  reachable: boolean;
  hiddenAt: number;
  wx: number;
  wy: number;
  wOpacity: number;
  wOn: boolean;
  wShown: boolean;
  wReachable: boolean;
  wFlipped: boolean;
}

interface Leader extends Follower {
  readonly group: SVGGElement | null;
  readonly path: SVGPathElement | null;
  readonly dot: SVGCircleElement | null;
  shown: boolean;
  drawn: [vertical: boolean, sx: number, sy: number, bend: number, ex: number, ey: number];
}

const newBox = (): Box => ({ x: 0, y: 0, w: 0, h: 0 });
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const crisp = (v: number): number => Math.round(v) + 0.5;
const tenth = (v: number): number => Math.round(v * 10) / 10;

function readBox(el: Element | null, out: Box): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  out.x = r.left;
  out.y = r.top;
  out.w = r.width;
  out.h = r.height;
  return r.width > 0 && r.height > 0;
}

function overlapsRect(x: number, y: number, w: number, h: number, bx: number, by: number, bw: number, bh: number, margin: number): boolean {
  return x - margin < bx + bw && x + w + margin > bx && y - margin < by + bh && y + h + margin > by;
}

function overlaps(x: number, y: number, w: number, h: number, b: Box, margin: number): boolean {
  return overlapsRect(x, y, w, h, b.x, b.y, b.w, b.h, margin);
}

const scratch = new Vector3();

function project(point: Vector3, camera: Camera, width: number, height: number, out: Point): boolean {
  scratch.copy(point).project(camera);
  if (scratch.z > 1 || scratch.z < -1) return false;
  out.x = (scratch.x * 0.5 + 0.5) * width;
  out.y = (-scratch.y * 0.5 + 0.5) * height;
  return true;
}

function createLeader(root: HTMLElement, name: string): Leader {
  const group = root.querySelector<SVGGElement>(`[data-leader="${name}"]`);
  return { group, path: group?.querySelector("path") ?? null, dot: group?.querySelector("circle") ?? null, shown: false, ready: false, x: 0, y: 0, drawn: [false, NaN, NaN, NaN, NaN, NaN] };
}

function follow(f: Follower, x: number, y: number, k: number): void {
  const t = f.ready ? k : 1;
  f.x += (x - f.x) * t;
  f.y += (y - f.y) * t;
  f.ready = true;
}

function hideLeader(leader: Leader): void {
  leader.ready = false;
  if (!leader.shown) return;
  leader.shown = false;
  leader.group?.classList.remove("is-shown");
}

function drawLeader(leader: Leader, vertical: boolean, sx: number, sy: number, bend: number): void {
  const ex = tenth(leader.x);
  const ey = tenth(leader.y);
  const last = leader.drawn;
  if (last[0] !== vertical || last[1] !== sx || last[2] !== sy || last[3] !== bend || last[4] !== ex || last[5] !== ey) {
    leader.drawn = [vertical, sx, sy, bend, ex, ey];
    leader.path?.setAttribute("d", `M${sx} ${sy}${vertical ? "V" : "H"}${bend}L${ex} ${ey}`);
    leader.dot?.setAttribute("cx", String(ex));
    leader.dot?.setAttribute("cy", String(ey));
  }
  if (leader.shown) return;
  leader.shown = true;
  leader.group?.classList.add("is-shown");
}

function syncClass(el: Element, name: string, on: boolean, was: boolean): boolean {
  if (on !== was) el.classList.toggle(name, on);
  return on;
}

function leaderFromTop(leader: Leader, block: Box): void {
  const sy = crisp(block.y - LEADER_GAP);
  const sx = crisp(clamp(leader.x, block.x + 12, block.x + block.w - 12));
  const bend = sy - SHOULDER;
  if (leader.y > bend - 8) {
    hideLeader(leader);
    return;
  }
  drawLeader(leader, true, sx, sy, bend);
}

function createLabelElement(source: LabelSource): HTMLElement {
  const isPiece = source.kind === "piece";
  const el = document.createElement(isPiece ? "button" : "div");
  el.className = `label label-${source.kind}`;
  if (el instanceof HTMLButtonElement) {
    el.type = "button";
    el.dataset.piece = source.id;
    el.setAttribute("aria-expanded", "false");
    el.setAttribute("aria-controls", "scene-inspector");
  } else {
    el.setAttribute("aria-hidden", "true");
  }
  const span = (className: string, textContent: string): HTMLSpanElement => Object.assign(document.createElement("span"), { className, textContent });
  el.append(span("label-name", source.text.label));
  if (source.text.sub) el.append(span("label-sub", source.text.sub));
  return el;
}

function newSlot(source: LabelSource, el: HTMLElement): Slot {
  const state = { w: 0, h: 0, ox: 0, oy: 0, x: 0, y: 0, flipped: false, candidate: false, opacity: 0, on: false, rank: 0, shown: false, reachable: true, hiddenAt: -Infinity };
  const written = { wx: NaN, wy: NaN, wOpacity: -1, wOn: false, wShown: false, wReachable: true, wFlipped: false };
  return { source, el, isPiece: source.kind === "piece", ...state, ...written };
}

function setOffsets(s: Slot): void {
  const kind = s.source.kind;
  s.ox = kind === "piece" ? (s.flipped ? DOT - s.w : -DOT) : kind === "chamber" ? 0 : -s.w / 2;
  s.oy = kind === "flow" ? -s.h * 1.4 : -s.h / 2;
}

function contentOrder(root: HTMLElement): Map<string, number> {
  try {
    const data = JSON.parse(root.querySelector("#scene-data")?.textContent ?? "{}") as { nodes?: { id: string }[] };
    return new Map((data.nodes ?? []).map((n, i) => [n.id, i]));
  } catch {
    return new Map();
  }
}

function required<T extends Element>(root: HTMLElement, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`scene overlay markup is missing ${selector}`);
  return el;
}

export function createOverlay(root: HTMLElement): OverlayApi {
  const layer = required<HTMLElement>(root, "[data-labels]");
  const site = required<HTMLElement>(root, "[data-site]");
  const lede = required<HTMLElement>(root, "[data-lede]");
  const ledeHead = required<HTMLElement>(root, "[data-lede-head]");
  const slotEl = required<HTMLElement>(root, "[data-slot]");
  const rail = required<HTMLElement>(root, "[data-rail]");
  const railDecisions = required<HTMLElement>(root, "[data-rail-decisions]");
  const railPreview = required<HTMLElement>(root, "[data-rail-preview]");
  const ticks = required<HTMLElement>(root, "[data-ticks]");
  const inspector = required<HTMLElement>(root, "[data-inspector]");
  const details = root.querySelector<HTMLElement>(".details");
  const live = root.querySelector<HTMLElement>("[data-live]");
  const iLabel = required<HTMLElement>(inspector, "[data-i-label]");
  const iSub = inspector.querySelector<HTMLElement>("[data-i-sub]");
  const iNote = inspector.querySelector<HTMLElement>("[data-i-note]");
  const iInside = inspector.querySelector<HTMLElement>("[data-i-inside]");
  const chapterButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-chapter]"));
  const restLayer = root.querySelector<HTMLElement>('[data-layer="rest"]');
  const decisionLayers = chapterButtons.map((_, i) => root.querySelector<HTMLElement>(`[data-layer="${i}"]`));
  const previewButton = (action: PreviewAction): HTMLButtonElement | null => root.querySelector(`button[data-preview="${action}"]`);
  const order = contentOrder(root);

  const listeners = new AbortController();
  const { signal } = listeners;
  const narrowQuery = window.matchMedia(NARROW_QUERY);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let chapterHandler: (index: number | null) => void = () => {};
  let chapterPreviewHandler: (index: number | null) => void = () => {};
  let inspectHandler: (id: string | null) => void = () => {};
  let hoverHandler: (id: string | null) => void = () => {};
  let previewHandler: (action: PreviewAction) => void = () => {};

  let openChapter: number | null = null;
  let chapterAnchor: Vector3 | null = null;
  let inspectorContent: InspectorContent | null = null;
  let previewState: { index: number; count: number; alt: string } | null = null;
  let returnFocus: HTMLElement | null = null;


  const ui = {
    narrow: narrowQuery.matches,
    vw: 0,
    vh: 0,
    edge: 16,
    colRight: 0,
    headerBottom: 0,
    headBottom: 0,
    railTop: 0,
    slotTop: 0,
    title: { x: 0, y: 0, ok: false },
    layer: newBox(),
    inspectorW: 0,
    inspectorH: 0,
    nameMid: 0,
    inspectorBox: newBox(),
  };
  const block = { x: 0, y: 0, ready: false, side: 1, wx: NaN, wy: NaN };
  const exclusions: Box[] = Array.from({ length: MAX_EXCLUSIONS }, newBox);
  let exclusionCount = 0;
  let dirty = true;
  let labelsDirty = true;

  let slots: Slot[] = [];
  let ranked: Slot[] = [];
  let placed: Slot[] = [];
  let focusedSlot: Slot | null = null;

  function measureLabels(): void {
    labelsDirty = false;
    for (const s of slots) {
      s.w = s.el.offsetWidth;
      s.h = s.el.offsetHeight;
      setOffsets(s);
    }
  }

  function measureTitle(): void {
    ui.title.ok = false;
    const layerEl = openChapter === null ? null : decisionLayers[openChapter];
    if (!layerEl) return;
    readBox(layerEl, ui.layer);
    const parent = layerEl.offsetParent;
    const drift = parent ? ui.layer.y - (parent.getBoundingClientRect().top + parent.clientTop + layerEl.offsetTop) : 0;
    ui.layer.y -= drift;
    if (ui.narrow) return;
    const rects = layerEl.querySelector("[data-layer-title] span")?.getClientRects();
    const last = rects?.[rects.length - 1];
    if (!last) return;
    ui.title.x = last.right;
    ui.title.y = last.top - drift + last.height / 2;
    ui.title.ok = true;
  }

  function measureInspector(): void {
    if (!inspectorContent) return;
    ui.inspectorW = inspector.offsetWidth;
    ui.inspectorH = inspector.offsetHeight;
    ui.nameMid = iLabel.offsetTop + iLabel.offsetHeight / 2;
    if (ui.narrow) readBox(inspector, ui.inspectorBox);
  }

  function measure(): void {
    dirty = false;
    const wasNarrow = ui.narrow;
    ui.narrow = narrowQuery.matches;
    if (wasNarrow !== ui.narrow) {
      inspector.style.transform = "";
      block.ready = false;
    }
    ui.vw = root.clientWidth;
    ui.vh = root.clientHeight;
    if (labelsDirty) measureLabels();

    let n = 0;
    const add = (el: Element | null): void => {
      if (n < MAX_EXCLUSIONS && readBox(el, exclusions[n])) n++;
    };
    add(site);
    add(rail);
    add(details);
    if (ui.narrow) {
      add(ledeHead);
      if (!inspectorContent) add(openChapter === null ? restLayer : decisionLayers[openChapter]);
    } else {
      add(lede);
    }
    exclusionCount = n;

    ui.headerBottom = site.getBoundingClientRect().bottom;
    ui.headBottom = ledeHead.getBoundingClientRect().bottom;
    ui.colRight = lede.getBoundingClientRect().right;
    const railBox = rail.getBoundingClientRect();
    ui.railTop = railBox.top;
    ui.edge = ui.narrow ? 16 : railBox.left;
    ui.slotTop = slotEl.getBoundingClientRect().top;
    measureTitle();
    measureInspector();
  }

  const remeasure = (): void => {
    labelsDirty = true;
    dirty = true;
  };
  const resizeObserver = new ResizeObserver(remeasure);
  resizeObserver.observe(root);
  narrowQuery.addEventListener("change", remeasure, { signal });
  document.fonts?.addEventListener("loadingdone", remeasure, { signal });
  void document.fonts?.ready.then(remeasure);


  function setLabels(sources: readonly LabelSource[]): void {
    const made = sources.map((source) => newSlot(source, createLabelElement(source)));
    const rank = (s: Slot): number => (s.isPiece ? (order.get(s.source.id) ?? order.size) : order.size + 1);
    const domOrder = made.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i);
    domOrder.forEach(({ s }, i) => (s.el.dataset.index = String(i)));
    slots = domOrder.map(({ s }) => s);
    layer.replaceChildren(...slots.map((s) => s.el));
    ranked = slots.slice();
    placed = new Array<Slot>(slots.length);
    focusedSlot = null;
    labelsDirty = true;
    dirty = true;
  }

  const insideExtent = { minX: 0, maxX: 0, any: false };

  function flip(s: Slot, width: number): void {
    const overflows = s.x - DOT + s.w > width - 6;
    const roomBack = s.x - DOT + s.w < width - 32;
    if (s.flipped ? roomBack : overflows) {
      s.flipped = !s.flipped;
      setOffsets(s);
    }
  }

  function inView(s: Slot, width: number, height: number): boolean {
    const x = s.x + s.ox;
    const y = s.y + s.oy;
    return x >= 2 && y >= 2 && x + s.w <= width - 2 && y + s.h <= height - 2;
  }

  function projectLabels(camera: Camera, width: number, height: number, emphasis: ReadonlyMap<string, number>, hidden: ReadonlySet<string>): void {
    insideExtent.any = false;
    for (const s of slots) {
      const kind = s.source.kind;
      const inFront = project(s.source.anchor, camera, width, height, s);
      const strength = emphasis.get(s.source.id);
      const blocked = !inFront || hidden.has(s.source.id);
      const focused = s === focusedSlot;
      const wanted = strength === undefined ? SHOWN_BY_DEFAULT[kind] : strength > 0.05;
      if (s.isPiece) flip(s, width);
      s.reachable = !blocked;
      s.candidate = !blocked && (wanted || focused) && (focused || inView(s, width, height));
      s.opacity = focused || strength === undefined ? 1 : Math.min(1, 0.35 + strength);
      s.on = (strength ?? 0) > 0.6;
      const openedInside = kind === "inside" && inspectorContent !== null && (strength ?? 0) > 0.5;
      s.rank = focused ? RANK_FOCUSED : openedInside ? RANK_OPENED_INSIDE : RANK[kind] + (strength ?? 0.5);
      if (openedInside && s.candidate) {
        const left = s.x + s.ox;
        insideExtent.minX = insideExtent.any ? Math.min(insideExtent.minX, left) : left;
        insideExtent.maxX = insideExtent.any ? Math.max(insideExtent.maxX, left + s.w) : left + s.w;
        insideExtent.any = true;
      }
    }
  }

  const inspectorZone = newBox();
  let inspectorZoneOn = false;

  function underFixedUi(x: number, y: number, w: number, h: number, margin: number): boolean {
    for (let i = 0; i < exclusionCount; i++) if (overlaps(x, y, w, h, exclusions[i], margin)) return true;
    return inspectorZoneOn && overlaps(x, y, w, h, inspectorZone, margin);
  }

  function declutter(now: number): void {
    for (let i = 1; i < ranked.length; i++) {
      const s = ranked[i];
      let j = i - 1;
      while (j >= 0 && ranked[j].rank < s.rank) {
        ranked[j + 1] = ranked[j];
        j--;
      }
      ranked[j + 1] = s;
    }
    let count = 0;
    for (const s of ranked) {
      let show = s.candidate;
      if (show && s.rank < RANK_FOCUSED) {
        const margin = s.shown ? -1 : CLEARANCE;
        const x = s.x + s.ox;
        const y = s.y + s.oy;
        show = !underFixedUi(x, y, s.w, s.h, margin);
        for (let i = 0; show && i < count; i++) {
          const p = placed[i];
          if (overlapsRect(x, y, s.w, s.h, p.x + p.ox, p.y + p.oy, p.w, p.h, margin)) show = false;
        }
      }
      if (s.shown && !show) s.hiddenAt = now;
      s.shown = show;
      if (show) placed[count++] = s;
    }
  }

  function writeLabels(now: number): void {
    for (const s of slots) {
      const opacity = s.shown ? s.opacity : 0;
      if (opacity !== s.wOpacity) {
        s.el.style.opacity = String(opacity);
        s.wOpacity = opacity;
      }
      if (s.shown || now - s.hiddenAt < FADE_MS) {
        const x = tenth(s.x + s.ox);
        const y = tenth(s.y + s.oy);
        if (x !== s.wx || y !== s.wy) {
          s.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
          s.wx = x;
          s.wy = y;
        }
      }
      s.wFlipped = syncClass(s.el, "is-flipped", s.flipped, s.wFlipped);
      s.wOn = syncClass(s.el, "is-on", s.on, s.wOn);
      s.wShown = syncClass(s.el, "is-shown", s.shown, s.wShown);
      if (s.isPiece && s.reachable !== s.wReachable) {
        s.el.tabIndex = s.reachable ? 0 : -1;
        if (s.reachable) s.el.removeAttribute("aria-hidden");
        else s.el.setAttribute("aria-hidden", "true");
        s.wReachable = s.reachable;
      }
    }
  }

  let pointerHover: string | null = null;
  let focusHover: string | null = null;
  let hovered: string | null = null;
  function emitHover(): void {
    const next = pointerHover ?? focusHover;
    if (next === hovered) return;
    hovered = next;
    hoverHandler(next);
  }
  const pieceOf = (target: EventTarget | null): HTMLElement | null =>
    target instanceof Element ? target.closest<HTMLElement>("[data-piece]") : null;

  layer.addEventListener("click", (e) => {
    const id = pieceOf(e.target)?.dataset.piece;
    if (id) inspectHandler(inspectorContent?.id === id ? null : id);
  }, { signal });
  layer.addEventListener("pointerover", (e) => {
    pointerHover = pieceOf(e.target)?.dataset.piece ?? null;
    emitHover();
  }, { signal });
  layer.addEventListener("pointerout", (e) => {
    if (pieceOf(e.relatedTarget) === pieceOf(e.target)) return;
    pointerHover = null;
    emitHover();
  }, { signal });
  layer.addEventListener("focusin", (e) => {
    const el = pieceOf(e.target);
    focusedSlot = el ? (slots[Number(el.dataset.index)] ?? null) : null;
    focusHover = el?.dataset.piece ?? null;
    emitHover();
  }, { signal });
  layer.addEventListener("focusout", () => {
    focusedSlot = null;
    focusHover = null;
    emitHover();
  }, { signal });


  const chapterLeader = createLeader(root, "chapter");
  const inspectorLeader = createLeader(root, "inspector");
  const pt: Point = { x: 0, y: 0 };

  function placeChapterLeader(camera: Camera, width: number, height: number, k: number): void {
    if (openChapter === null || !chapterAnchor || inspectorContent || !project(chapterAnchor, camera, width, height, pt)) {
      hideLeader(chapterLeader);
      return;
    }
    follow(chapterLeader, pt.x, pt.y, k);
    if (ui.narrow) {
      leaderFromTop(chapterLeader, ui.layer);
      return;
    }
    const sx = crisp(ui.title.x + LEADER_GAP);
    const bend = crisp(Math.max(sx + SHOULDER, ui.colRight + SHOULDER));
    if (!ui.title.ok || chapterLeader.x < bend + 8) {
      hideLeader(chapterLeader);
      return;
    }
    drawLeader(chapterLeader, false, sx, crisp(ui.title.y), bend);
  }

  function inspectorTarget(ax: number, ay: number): void {
    const w = ui.inspectorW;
    const h = ui.inspectorH;
    const minX = ui.colRight + 24;
    const maxX = ui.vw - ui.edge - w;
    const right = Math.max(ax, insideExtent.any ? insideExtent.maxX : ax) + GAP;
    const left = Math.min(ax, insideExtent.any ? insideExtent.minX : ax) - GAP - w;
    const roomRight = maxX - right;
    const roomLeft = left - minX;
    if (roomRight < 0 && roomLeft < 0) block.side = roomRight >= roomLeft ? 1 : -1;
    else if (block.side > 0 ? roomRight < 0 : roomLeft < 0) block.side = -block.side;
    const drift = Math.min(Math.max(0, block.side > 0 ? roomRight : roomLeft) / 2, DRIFT);
    pt.x = clamp(block.side > 0 ? right + drift : left - drift, minX, Math.max(minX, maxX));
    pt.y = clamp(ay - ui.nameMid, ui.headerBottom + 12, Math.max(ui.headerBottom + 12, ui.railTop - 40 - h));
  }

  function placeInspector(camera: Camera, width: number, height: number, k: number): void {
    inspectorZoneOn = false;
    if (!inspectorContent) {
      hideLeader(inspectorLeader);
      return;
    }
    if (!project(inspectorContent.anchor, camera, width, height, pt)) {
      hideLeader(inspectorLeader);
      inspector.classList.remove("is-placing");
      return;
    }
    follow(inspectorLeader, pt.x, pt.y, k);
    const ax = inspectorLeader.x;
    const ay = inspectorLeader.y;
    if (ui.narrow) {
      Object.assign(inspectorZone, ui.inspectorBox);
      inspectorZoneOn = true;
      leaderFromTop(inspectorLeader, ui.inspectorBox);
      inspector.classList.remove("is-placing");
      return;
    }
    inspectorTarget(ax, ay);
    follow(block, pt.x, pt.y, k);
    const x = Math.round(block.x);
    const y = Math.round(block.y);
    if (x !== block.wx || y !== block.wy) {
      inspector.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      block.wx = x;
      block.wy = y;
    }
    inspector.classList.remove("is-placing");
    const w = ui.inspectorW;
    inspectorZone.x = x - 12;
    inspectorZone.y = y - 12;
    inspectorZone.w = w + 24;
    inspectorZone.h = ui.inspectorH + 24;
    inspectorZoneOn = true;

    if (ax > x - 4 && ax < x + w + 4 && ay > y - 4 && ay < y + ui.inspectorH + 4) {
      hideLeader(inspectorLeader);
      return;
    }
    const facesRight = ax > x + w / 2;
    const sx = crisp(facesRight ? x + w + LEADER_GAP : x - LEADER_GAP);
    const bend = crisp(sx + (facesRight ? SHOULDER : -SHOULDER));
    drawLeader(inspectorLeader, false, sx, crisp(y + ui.nameMid), bend);
  }

  let lastTime = performance.now();

  function place(camera: Camera, width: number, height: number, emphasis: ReadonlyMap<string, number>, hidden: ReadonlySet<string>): void {
    if (dirty) measure();
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * FOLLOW_RATE);
    projectLabels(camera, width, height, emphasis, hidden);
    placeInspector(camera, width, height, k);
    declutter(now);
    writeLabels(now);
    placeChapterLeader(camera, width, height, k);
  }


  function showLayer(index: number | null): void {
    restLayer?.classList.toggle("is-shown", index === null);
    decisionLayers.forEach((el, i) => el?.classList.toggle("is-shown", i === index));
  }

  function revealInRail(button: HTMLElement | undefined): void {
    if (!button || !ui.narrow) return;
    const row = railDecisions;
    const left = button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2;
    row.scrollTo({ left: Math.max(0, left), behavior: reducedMotion ? "auto" : "smooth" });
  }

  function setChapter(index: number | null, anchor?: Vector3 | null): void {
    const changed = index !== openChapter;
    openChapter = index;
    chapterAnchor = index === null ? null : (anchor ?? null);
    showLayer(index);
    chapterButtons.forEach((b, i) => b.setAttribute("aria-expanded", String(i === index)));
    root.classList.toggle("has-chapter", index !== null);
    if (changed && index !== null) revealInRail(chapterButtons[index]);
    if (index === null) hideLeader(chapterLeader);
    dirty = true;
  }

  chapterButtons.forEach((button, i) => {
    button.addEventListener("click", () => chapterHandler(openChapter === i ? null : i), { signal });
    button.addEventListener("pointerenter", () => chapterPreviewHandler(i), { signal });
    button.addEventListener("pointerleave", () => chapterPreviewHandler(null), { signal });
    button.addEventListener("focus", () => chapterPreviewHandler(i), { signal });
    button.addEventListener("blur", () => chapterPreviewHandler(null), { signal });
  });


  inspector.querySelector("[data-close]")?.addEventListener("click", () => inspectHandler(null), { signal });

  function fillInspector(content: InspectorContent): void {
    iLabel.textContent = content.label;
    if (iSub) {
      iSub.textContent = content.sub ?? "";
      iSub.hidden = !content.sub;
    }
    if (iNote) {
      iNote.textContent = content.note ?? "";
      iNote.hidden = !content.note;
    }
    iInside?.replaceChildren(...content.inside.map((name) => Object.assign(document.createElement("li"), { textContent: name })));
  }

  function closeInspector(closedId: string, hadFocus: boolean): void {
    hideLeader(inspectorLeader);
    block.ready = false;
    if (!hadFocus) {
      returnFocus = null;
      return;
    }
    if (!returnFocus) {
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    const label = slots.find((s) => s.isPiece && s.source.id === closedId);
    if (label) {
      label.reachable = label.wReachable = true;
      label.el.tabIndex = 0;
      label.el.removeAttribute("aria-hidden");
    }
    const target = label?.el ?? (returnFocus?.isConnected ? returnFocus : null);
    returnFocus = null;
    target?.focus({ preventScroll: true });
  }

  function setInspector(content: InspectorContent | null): void {
    const previous = inspectorContent;
    inspectorContent = content;
    root.classList.toggle("has-inspector", content !== null);
    layer.querySelectorAll<HTMLElement>("[data-piece]").forEach((b) => b.setAttribute("aria-expanded", String(b.dataset.piece === content?.id)));
    dirty = true;
    if (!content) {
      const hadFocus = inspector.contains(document.activeElement);
      inspector.hidden = true;
      if (previous) closeInspector(previous.id, hadFocus);
      return;
    }
    fillInspector(content);
    if (!previous) inspector.classList.add("is-placing");
    inspector.hidden = false;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !inspector.contains(active)) {
      returnFocus = active;
      iLabel.focus({ preventScroll: true });
    }
  }


  for (const action of ["open", "prev", "next", "close"] as const) {
    previewButton(action)?.addEventListener("click", () => previewHandler(action), { signal });
  }
  window.addEventListener("keydown", (e) => {
    if (!previewState || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    previewHandler(e.key === "ArrowLeft" ? "prev" : "next");
  }, { signal });

  function setTicks(index: number, count: number): void {
    if (ticks.childElementCount !== count) {
      ticks.replaceChildren(...Array.from({ length: count }, () => document.createElement("span")));
    }
    Array.from(ticks.children).forEach((t, i) => t.classList.toggle("is-active", i === index));
  }

  function setPreview(state: { index: number; count: number; alt: string } | null): void {
    const wasOpen = previewState !== null;
    const focusInRail = rail.contains(document.activeElement);
    previewState = state;
    root.classList.toggle("has-preview", state !== null);
    railDecisions.hidden = state !== null;
    railPreview.hidden = state === null;
    if (live) live.textContent = state?.alt ?? "";
    if (state) {
      setTicks(state.index, state.count);
      if (!wasOpen && (focusInRail || document.activeElement === document.body)) previewButton("next")?.focus({ preventScroll: true });
    } else if (wasOpen && (focusInRail || document.activeElement === document.body)) {
      previewButton("open")?.focus({ preventScroll: true });
    }
    dirty = true;
  }


  function insets(): ScreenInsets {
    measure();
    if (ui.narrow) {
      return { left: 0, right: 0, top: Math.round(ui.headBottom), bottom: Math.round(ui.vh - ui.slotTop) };
    }
    return { left: Math.round(ui.colRight), right: 0, top: Math.round(ui.headerBottom), bottom: Math.round(ui.vh - ui.railTop) };
  }

  return {
    setLabels,
    place,
    setChapter,
    setInspector,
    setPreview,
    insets,
    onChapter: (h) => (chapterHandler = h),
    onChapterPreview: (h) => (chapterPreviewHandler = h),
    onInspect: (h) => (inspectHandler = h),
    onHover: (h) => (hoverHandler = h),
    onPreview: (h) => (previewHandler = h),
    dispose() {
      setPreview(null);
      setInspector(null);
      setChapter(null, null);
      listeners.abort();
      resizeObserver.disconnect();
      chapterHandler = () => {};
      chapterPreviewHandler = () => {};
      inspectHandler = () => {};
      hoverHandler = () => {};
      previewHandler = () => {};
    },
  };
}
