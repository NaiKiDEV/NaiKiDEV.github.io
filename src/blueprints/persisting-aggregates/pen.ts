import { svg } from "../kit/sheets";
import type { CellTone } from "../kit/types";

export const CHAR = 6.62;
export const LINE = "var(--line-strong)";

export type Glyph = "pass" | "fail" | "open";

const GLYPHS: Readonly<Record<Glyph, readonly [string, string]>> = {
  pass: ["M0.5 4.6L3.2 7.4L8.2 1.2", "var(--bp-ok)"],
  fail: ["M1 1L7.6 7.6M7.6 1L1 7.6", "var(--bp-fail)"],
  open: ["M1 4.2H7.6", "var(--muted)"],
};

interface Ink {
  readonly tone?: CellTone | undefined;
  readonly sans?: boolean;
  readonly struck?: boolean;
}

export function words(x: number, y: number, text: string, { tone, sans, struck }: Ink = {}): SVGElement[] {
  const el = svg("text", { x, y: y + 3.8 }, text);
  if (tone) el.dataset.tone = tone;
  if (sans) el.style.fontFamily = "var(--sans)";
  if (!struck || !text) return [el];
  return [el, svg("line", { class: "bp-strike", x1: x - 1, x2: x + text.length * CHAR + 1, y1: y, y2: y })];
}

export const title = (x: number, y: number, text: string): SVGElement => svg("text", { class: "bp-part-title", x, y: y + 3.8 }, text);

export function glyph(kind: Glyph, x: number, y: number): SVGElement {
  const [d, stroke] = GLYPHS[kind];
  return svg("path", { d, transform: `translate(${x} ${y - 4.2})`, fill: "none", stroke, "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" });
}

export const box = (x: number, y: number, w: number, h: number, stroke = LINE, rx = 0): SVGRectElement => svg("rect", { x, y, width: w, height: h, rx, fill: "none", stroke });

const PAD = 5;
const STRUCT_H = 15;

export const fieldWidth = (text: string): number => text.length * CHAR + PAD * 2;

export const structWidth = (fields: readonly string[]): number => fields.reduce((sum, text) => sum + fieldWidth(text), 0);

export function struct(x: number, y: number, fields: readonly string[], tone?: CellTone): SVGElement[] {
  const stroke = tone === "write" ? "var(--bp-write)" : LINE;
  const parts: SVGElement[] = [];
  let at = x;
  fields.forEach((text, i) => {
    if (i > 0) parts.push(svg("line", { x1: at, x2: at, y1: y - STRUCT_H / 2, y2: y + STRUCT_H / 2, stroke }));
    parts.push(...words(at + PAD, y, text, { tone }));
    at += fieldWidth(text);
  });
  return [box(x, y - STRUCT_H / 2, at - x, STRUCT_H, stroke, 5), ...parts];
}

export interface Area {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly tone?: CellTone | undefined;
}

export function flash(host: SVGGElement, areas: readonly Area[]): void {
  if (areas.length === 0) return;
  const layer = svg("g");
  for (const { x, y, w, h, tone } of areas) {
    const el = svg("rect", { x, y, width: w, height: h });
    el.style.fill = "var(--tone, var(--text))";
    if (tone) el.dataset.tone = tone;
    layer.append(el);
  }
  layer.style.opacity = "0";
  host.prepend(layer);
  layer.animate([{ opacity: 0.34 }, { opacity: 0.34, offset: 0.25 }, { opacity: 0 }], { duration: 1200, easing: "ease-out" }).onfinish = () => layer.remove();
}

export function appear(host: SVGGElement, items: readonly SVGElement[]): void {
  if (items.length === 0) return;
  const layer = svg("g");
  layer.append(...items);
  host.append(layer);
  layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: "ease-out" });
}

export function changedKeys<T extends { readonly key: string }>(before: readonly T[] | undefined, now: readonly T[]): Set<string> {
  if (!before) return new Set();
  const old = new Map(before.map((x) => [x.key, JSON.stringify(x)]));
  return new Set(now.filter((x) => old.get(x.key) !== JSON.stringify(x)).map((x) => x.key));
}
