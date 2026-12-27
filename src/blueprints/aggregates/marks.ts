import { svg } from "../kit/sheets";

export type Glyph = "pass" | "fail" | "open";

const SHAPES: Readonly<Record<Glyph, string>> = {
  pass: "M0.5 4.6L3.2 7.4L8.2 1.2",
  fail: "M1 1L7.6 7.6M7.6 1L1 7.6",
  open: "M4.2 0.8A3.4 3.4 0 1 1 4.19 0.8Z",
};

const TONES: Readonly<Record<Glyph, string>> = { pass: "ok", fail: "fail", open: "event" };

export const glyphTone = (g: Glyph): string => TONES[g];

export function glyph(kind: Glyph, x: number, y: number): SVGPathElement {
  const el = svg("path", { d: SHAPES[kind], transform: `translate(${x} ${y})`, fill: "none", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" });
  el.dataset.tone = TONES[kind];
  el.style.stroke = "var(--tone)";
  return el;
}

const stores = new WeakMap<SVGGElement, unknown>();

export function once<T>(host: SVGGElement, make: () => T): T {
  if (!stores.has(host)) stores.set(host, make());
  return stores.get(host) as T;
}

export function tint(el: SVGElement, tone: string | undefined): void {
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
}

export function flash(host: SVGGElement, box: { x: number; y: number; w: number; h: number }, tone: string | undefined): void {
  const el = svg("rect", { class: "bp-wash", x: box.x, y: box.y, width: box.w, height: box.h });
  tint(el, tone);
  host.prepend(el);
  el.animate([{ opacity: 0.34 }, { opacity: 0.34, offset: 0.25 }, { opacity: 0 }], { duration: 1300, easing: "ease-out" }).onfinish = () => el.remove();
}

export function appear(el: SVGElement, ms = 360): void {
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: "ease-out" });
}
