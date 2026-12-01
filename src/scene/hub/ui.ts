import { Vector3, type Camera } from "three";
import type { ScreenInsets } from "../types";
import type { NoteBox } from "./notes";

const NARROW_QUERY = "(max-width: 820px)";
const DOT = 2.5;
const CLEARANCE = 4;
const COLUMN_GAP = 24;
const NARROW_BOTTOM = 0.3;
const NARROW_BOTTOM_MAX = 190;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Label {
  id: string;
  el: HTMLAnchorElement;
  w: number;
  h: number;
  x: number;
  y: number;
  flipped: boolean;
  shown: boolean;
  written: string;
}

export interface HubUi {
  labels: readonly HTMLAnchorElement[];
  showLayer(id: string | null): void;
  place(camera: Camera, width: number, height: number, anchors: ReadonlyMap<string, Vector3>, active: string | null, note: NoteBox | null): void;
  insets(): ScreenInsets;
  dispose(): void;
}

const newBox = (): Box => ({ x: 0, y: 0, w: 0, h: 0 });

function readBox(el: Element | null, out: Box): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  out.x = r.left;
  out.y = r.top;
  out.w = r.width;
  out.h = r.height;
  return r.width > 0 && r.height > 0;
}

function overlaps(a: Box, b: Box, margin: number): boolean {
  return a.x - margin < b.x + b.w && a.x + a.w + margin > b.x && a.y - margin < b.y + b.h && a.y + a.h + margin > b.y;
}

export function createSlot(root: HTMLElement): (id: string | null) => boolean {
  const slot = root.querySelector<HTMLElement>("[data-slot]");
  const layers = Array.from(root.querySelectorAll<HTMLElement>("[data-layer]"));
  let shown: string | null = null;
  return (id) => {
    if (id === shown) return false;
    shown = id;
    slot?.classList.toggle("is-empty", id === null);
    for (const layer of layers) layer.classList.toggle("is-shown", layer.dataset.layer === (id ?? "rest"));
    return true;
  };
}

export function createHubUi(root: HTMLElement): HubUi {
  const site = root.querySelector<HTMLElement>("[data-site]");
  const lede = root.querySelector<HTMLElement>("[data-lede]");
  const ledeHead = root.querySelector<HTMLElement>("[data-lede-head]");
  const slot = root.querySelector<HTMLElement>("[data-slot]");
  const showSlot = createSlot(root);
  const elements = Array.from(root.querySelectorAll<HTMLAnchorElement>("[data-labels] a[data-dest]"));
  const labels: Label[] = elements.map((el) => ({ id: el.dataset.dest ?? "", el, w: 0, h: 0, x: 0, y: 0, flipped: false, shown: false, written: "" }));
  const narrowQuery = window.matchMedia(NARROW_QUERY);
  const exclusions: Box[] = [newBox(), newBox(), newBox()];
  let exclusionCount = 0;
  let dirty = true;
  const listeners = new AbortController();

  const remeasure = (): void => {
    dirty = true;
  };
  const resizeObserver = new ResizeObserver(remeasure);
  resizeObserver.observe(root);
  narrowQuery.addEventListener("change", remeasure, { signal: listeners.signal });
  void document.fonts?.ready.then(remeasure);

  function measure(): void {
    dirty = false;
    for (const l of labels) {
      l.w = l.el.offsetWidth;
      l.h = l.el.offsetHeight;
    }
    exclusionCount = 0;
    const add = (el: Element | null): void => {
      if (readBox(el, exclusions[exclusionCount])) exclusionCount++;
    };
    add(site);
    if (narrowQuery.matches) {
      add(ledeHead);
      if (!slot?.classList.contains("is-empty")) add(slot);
    } else {
      add(lede);
    }
  }

  const scratch = new Vector3();
  const box = newBox();
  const placed: Box[] = labels.map(newBox);

  function project(anchor: Vector3, camera: Camera, width: number, height: number, label: Label): boolean {
    scratch.copy(anchor).project(camera);
    if (scratch.z > 1 || scratch.z < -1) return false;
    label.x = (scratch.x * 0.5 + 0.5) * width;
    label.y = (-scratch.y * 0.5 + 0.5) * height;
    return true;
  }

  let noteBox: NoteBox | null = null;

  function place(camera: Camera, width: number, height: number, anchors: ReadonlyMap<string, Vector3>, active: string | null, note: NoteBox | null): void {
    if (dirty) measure();
    noteBox = note;
    let count = 0;
    const first = labels.find((l) => l.id === active);
    if (first) count = placeLabel(first, camera, width, height, anchors, active, count);
    for (const l of labels) if (l !== first) count = placeLabel(l, camera, width, height, anchors, active, count);
  }

  function placeLabel(l: Label, camera: Camera, width: number, height: number, anchors: ReadonlyMap<string, Vector3>, active: string | null, count: number): number {
    const anchor = anchors.get(l.id);
    const focused = document.activeElement === l.el;
    const inFront = anchor !== undefined && project(anchor, camera, width, height, l);
    if (l.flipped ? l.x - DOT + l.w < width - 32 : l.x - DOT + l.w > width - 6) l.flipped = !l.flipped;
    box.x = l.x + (l.flipped ? DOT - l.w : -DOT);
    box.y = l.y - l.h / 2;
    box.w = l.w;
    box.h = l.h;
    let show = inFront && box.x >= 2 && box.y >= 2 && box.x + box.w <= width - 2 && box.y + box.h <= height - 2;
    if (show && !focused) {
      const margin = l.shown ? -1 : CLEARANCE;
      for (let i = 0; show && i < exclusionCount; i++) if (overlaps(box, exclusions[i], margin)) show = false;
      if (show && noteBox && overlaps(box, noteBox, margin)) show = false;
      for (let i = 0; show && i < count; i++) if (overlaps(box, placed[i], margin)) show = false;
    }
    show ||= focused;
    if (show) Object.assign(placed[count++], box);
    const state = `${show ? 1 : 0}${l.flipped ? 1 : 0}${l.id === active ? 1 : 0}`;
    if (state !== l.written) {
      l.el.classList.toggle("is-shown", show);
      l.el.classList.toggle("is-flipped", l.flipped);
      l.el.classList.toggle("is-on", l.id === active);
      l.el.style.opacity = show ? "1" : "0";
      l.written = state;
    }
    l.shown = show;
    if (show) l.el.style.transform = `translate3d(${Math.round(box.x * 10) / 10}px, ${Math.round(box.y * 10) / 10}px, 0)`;
    return count;
  }

  function insets(): ScreenInsets {
    const width = root.clientWidth;
    const height = root.clientHeight;
    const top = site?.getBoundingClientRect().bottom ?? 0;
    if (narrowQuery.matches) {
      return { left: 0, right: 0, top: ledeHead?.getBoundingClientRect().bottom ?? top, bottom: Math.min(height * NARROW_BOTTOM, NARROW_BOTTOM_MAX) };
    }
    const column = lede?.getBoundingClientRect().right ?? 0;
    return { left: Math.min(column + COLUMN_GAP, width * 0.45), right: 0, top, bottom: 0 };
  }

  return {
    labels: elements,
    showLayer(id) {
      if (showSlot(id)) dirty = true;
    },
    place,
    insets,
    dispose() {
      listeners.abort();
      resizeObserver.disconnect();
    },
  };
}
