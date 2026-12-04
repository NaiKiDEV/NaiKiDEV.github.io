import "./pointer.css";

export type TypeTarget = HTMLInputElement | HTMLTextAreaElement;

interface Point {
  readonly x: number;
  readonly y: number;
}

interface PointerState {
  readonly cursor: HTMLElement;
  readonly caret: HTMLElement;
  at: Point | null;
  hideTimer: number;
  shown: boolean;
}

const GLIDE_BASE_MS = 260;
const GLIDE_PER_PX = 0.55;
const GLIDE_MAX_MS = 720;
const PRESS_MS = 110;
const RELEASE_MS = 150;
const KEY_MS = 52;
const KEY_JITTER_MS = 26;
const CLEAR_MS = 120;
const AFTER_TYPE_MS = 160;
const IDLE_HIDE_MS = 1600;
const REVEAL_MS = 320;
const EDGE = 12;
const EASE = "cubic-bezier(0.45, 0, 0.2, 1)";

const states = new WeakMap<HTMLElement, PointerState>();
const SVG_NS = "http://www.w3.org/2000/svg";

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = window.setTimeout(done, ms);
    function done(): void {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

function drawCursor(): HTMLElement {
  const cursor = document.createElement("div");
  cursor.className = "kit-pointer";
  cursor.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 20 24");
  svg.setAttribute("class", "kit-pointer-arrow");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M2.5 1.8 L2.5 19.6 L7.1 15.4 L10.2 22.1 L13.3 20.7 L10.3 14.1 L16.6 14.1 Z");
  svg.append(path);
  const ring = document.createElement("span");
  ring.className = "kit-pointer-ring";
  cursor.append(ring, svg);
  return cursor;
}

function stateOf(root: HTMLElement): PointerState {
  const existing = states.get(root);
  if (existing?.cursor.isConnected && existing.caret.isConnected) return existing;
  const cursor = drawCursor();
  const caret = document.createElement("span");
  caret.className = "kit-caret";
  caret.setAttribute("aria-hidden", "true");
  root.append(cursor, caret);
  const state: PointerState = { cursor, caret, at: null, hideTimer: 0, shown: false };
  states.set(root, state);
  return state;
}

function scaleOf(root: HTMLElement): number {
  const width = root.getBoundingClientRect().width;
  return root.offsetWidth > 0 && width > 0 ? width / root.offsetWidth : 1;
}

function local(root: HTMLElement, x: number, y: number): Point {
  const box = root.getBoundingClientRect();
  const k = scaleOf(root);
  return { x: (x - box.left) / k, y: (y - box.top) / k };
}

function place(el: HTMLElement, p: Point): string {
  const value = `translate(${p.x}px, ${p.y}px)`;
  el.style.transform = value;
  return value;
}

function scroller(root: HTMLElement, target: HTMLElement): HTMLElement | null {
  for (let el = target.parentElement; el && el !== root; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight) return el;
  }
  return null;
}

async function reveal(root: HTMLElement, target: HTMLElement, signal: AbortSignal, reduced: boolean): Promise<void> {
  const box = scroller(root, target);
  if (!box) return;
  const view = box.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const k = scaleOf(root);
  let delta = 0;
  if (rect.bottom > view.bottom - EDGE) delta = (rect.bottom - view.bottom + EDGE * 2) / k;
  else if (rect.top < view.top + EDGE) delta = (rect.top - view.top - EDGE * 2) / k;
  if (delta === 0) return;
  box.scrollBy({ top: delta, behavior: reduced ? "auto" : "smooth" });
  if (!reduced) await wait(REVEAL_MS, signal);
}

function show(state: PointerState, root: HTMLElement): void {
  window.clearTimeout(state.hideTimer);
  if (!state.at) {
    state.at = { x: root.offsetWidth * 0.72, y: root.offsetHeight * 0.86 };
    place(state.cursor, state.at);
  }
  if (!state.shown) {
    state.shown = true;
    state.cursor.classList.add("is-shown");
  }
}

function idle(state: PointerState): void {
  window.clearTimeout(state.hideTimer);
  state.hideTimer = window.setTimeout(() => hidePointer(state.cursor.parentElement), IDLE_HIDE_MS);
}

async function glide(state: PointerState, to: Point, signal: AbortSignal): Promise<void> {
  const from = state.at ?? to;
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  state.at = to;
  const end = place(state.cursor, to);
  if (distance < 1) return;
  const duration = Math.min(GLIDE_BASE_MS + distance * GLIDE_PER_PX, GLIDE_MAX_MS);
  const animation = state.cursor.animate([{ transform: `translate(${from.x}px, ${from.y}px)` }, { transform: end }], { duration, easing: EASE });
  const stop = (): void => animation.cancel();
  signal.addEventListener("abort", stop, { once: true });
  await animation.finished.catch(() => undefined);
  signal.removeEventListener("abort", stop);
}

async function approach(root: HTMLElement, target: HTMLElement, at: (box: DOMRect) => Point, signal: AbortSignal): Promise<PointerState | null> {
  const state = stateOf(root);
  show(state, root);
  const box = target.getBoundingClientRect();
  const point = at(box);
  await glide(state, local(root, point.x, point.y), signal);
  return signal.aborted || !target.isConnected ? null : state;
}

async function press(state: PointerState, signal: AbortSignal): Promise<void> {
  state.cursor.classList.add("is-down");
  await wait(PRESS_MS, signal);
  state.cursor.classList.remove("is-down");
  state.cursor.classList.remove("is-clicked");
  void state.cursor.offsetWidth;
  state.cursor.classList.add("is-clicked");
}

function setValue(input: TypeTarget, value: string): void {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

let measure: CanvasRenderingContext2D | null = null;

function caretAt(root: HTMLElement, state: PointerState, input: TypeTarget): void {
  const style = getComputedStyle(input);
  measure ??= document.createElement("canvas").getContext("2d");
  if (!measure) return;
  measure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const k = scaleOf(root);
  const box = input.getBoundingClientRect();
  const text = measure.measureText(input.value).width;
  const left = parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
  const inner = box.width / k - left - parseFloat(style.paddingRight);
  const x = box.left + (left + Math.min(text, inner) - input.scrollLeft) * k;
  const height = parseFloat(style.fontSize) * 1.25;
  const y = box.top + (box.height / k / 2 - height / 2) * k;
  state.caret.style.height = `${height}px`;
  place(state.caret, local(root, x, y));
}

export function hidePointer(root: HTMLElement | null): void {
  if (!root) return;
  const state = states.get(root);
  if (!state) return;
  window.clearTimeout(state.hideTimer);
  state.shown = false;
  state.cursor.classList.remove("is-shown", "is-down", "is-clicked");
  state.caret.classList.remove("is-shown");
}

function offscreen(root: HTMLElement): boolean {
  const host = root.closest<HTMLElement>(".win") ?? root;
  const style = getComputedStyle(host);
  const box = host.getBoundingClientRect();
  return style.visibility === "hidden" || Number(style.opacity) < 0.05 || box.width === 0 || box.height === 0;
}

export async function pressWith(root: HTMLElement, target: HTMLElement, signal: AbortSignal, reduced: boolean): Promise<void> {
  if (signal.aborted || !target.isConnected) return;
  if (reduced || offscreen(root)) {
    target.click();
    return;
  }
  signal.addEventListener("abort", () => hidePointer(root), { once: true });
  await reveal(root, target, signal, reduced);
  const state = await approach(root, target, (b) => ({ x: b.left + b.width * 0.58, y: b.top + b.height * 0.55 }), signal);
  if (!state) return;
  target.classList.add("is-pressed");
  await press(state, signal);
  if (!signal.aborted && target.isConnected) target.click();
  await wait(RELEASE_MS, signal);
  target.classList.remove("is-pressed");
  idle(state);
}

export async function typeWith(root: HTMLElement, input: TypeTarget, text: string, signal: AbortSignal, reduced: boolean): Promise<void> {
  if (signal.aborted || !input.isConnected) return;
  if (reduced || offscreen(root)) {
    setValue(input, text);
    return;
  }
  signal.addEventListener("abort", () => hidePointer(root), { once: true });
  await reveal(root, input, signal, reduced);
  const state = await approach(root, input, (b) => ({ x: b.right - Math.min(28, b.width * 0.2), y: b.top + b.height * 0.62 }), signal);
  if (!state) return;
  await press(state, signal);
  input.classList.add("is-typing");
  caretAt(root, state, input);
  state.caret.classList.add("is-shown");
  if (input.value) {
    await wait(CLEAR_MS, signal);
    setValue(input, "");
    caretAt(root, state, input);
  }
  state.caret.classList.add("is-busy");
  for (let i = 1; i <= text.length && !signal.aborted && input.isConnected; i += 1) {
    setValue(input, text.slice(0, i));
    caretAt(root, state, input);
    await wait(KEY_MS + ((i * 7) % 5) * (KEY_JITTER_MS / 4), signal);
  }
  state.caret.classList.remove("is-busy");
  await wait(AFTER_TYPE_MS, signal);
  input.classList.remove("is-typing");
  state.caret.classList.remove("is-shown");
  idle(state);
}
