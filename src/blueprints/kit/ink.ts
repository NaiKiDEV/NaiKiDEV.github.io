import { svg } from "./sheets";
import type { CellFill, CellTone } from "./types";

type Attrs = Readonly<Record<string, string | number>>;

const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
const kept = new WeakMap<SVGGElement, Map<string, SVGElement>>();

export class Ink {
  readonly animate: boolean;
  private readonly host: SVGGElement;
  private readonly known: Map<string, SVGElement>;
  private readonly used = new Set<string>();

  constructor(host: SVGGElement, animate: boolean) {
    this.host = host;
    this.animate = animate;
    this.known = kept.get(host) ?? new Map();
    kept.set(host, this.known);
  }

  put<K extends keyof SVGElementTagNameMap>(key: string, tag: K, attrs: Attrs, tone?: CellTone): SVGElementTagNameMap[K] {
    this.used.add(key);
    let el = this.known.get(key) as SVGElementTagNameMap[K] | undefined;
    if (!el) {
      el = svg(tag);
      this.known.set(key, el);
      this.host.append(el);
    }
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
    if (tone) el.dataset.tone = tone;
    else delete el.dataset.tone;
    return el;
  }

  text(key: string, x: number, y: number, value: string, options: { tone?: CellTone; end?: boolean; middle?: boolean; title?: boolean; size?: number; italic?: boolean } = {}): SVGTextElement {
    const { tone, end, middle, title, size, italic } = options;
    const style = `${size ? `font-size:${size}px;` : ""}${italic ? "font-style:italic;" : ""}`;
    const el = this.put(key, "text", { x, y, "text-anchor": end ? "end" : middle ? "middle" : "start", class: title ? "bp-part-title" : "", style }, tone);
    if (el.textContent !== value) el.textContent = value;
    return el;
  }

  line(key: string, d: string, options: { tone?: CellTone; dash?: string; width?: number; faint?: boolean } = {}): SVGPathElement {
    const { tone, dash, width, faint } = options;
    return this.put(key, "path", { d, fill: "none", style: `stroke:var(--tone, ${faint ? "var(--line)" : "var(--line-strong)"});stroke-width:${width ?? 1};stroke-dasharray:${dash ?? "none"}` }, tone);
  }

  square(key: string, x: number, y: number, w: number, h: number, fill: CellFill, tone?: CellTone): void {
    const el = this.put(key, "g", { class: "bp-item", transform: `translate(${x} ${y})` }, tone);
    const state = `${w}/${h}/${fill}/${tone ?? ""}`;
    if (el.dataset.state === state) return;
    el.dataset.state = state;
    el.dataset.fill = fill;
    el.replaceChildren(svg("rect", { class: "bp-square", x: 0.5, y: 0.5, width: w - 1, height: h - 1, rx: 1 }));
    if (fill === "half") el.append(svg("rect", { x: 0.5, y: 0.5, width: w - 1, height: h - 1, fill: `url(#bp-dots-${tone ?? "muted"})` }));
    if (fill === "cross") el.append(svg("path", { class: "bp-cross", d: `M2.5 2.5L${w - 2.5} ${h - 2.5}M${w - 2.5} 2.5L2.5 ${h - 2.5}` }));
  }

  wash(key: string, x: number, y: number, w: number, h: number, changed: boolean, tone?: CellTone): void {
    const el = this.put(key, "rect", { x, y, width: w, height: h, class: "bp-wash" }, tone);
    if (changed && this.animate) el.animate([{ opacity: 0.34 }, { opacity: 0.34, offset: 0.25 }, { opacity: 0 }], { duration: 1300, easing: "ease-out" });
  }

  arrive(key: string, dx: number, dy: number): void {
    if (this.animate) this.known.get(key)?.animate([{ opacity: 0, translate: `${dx}px ${dy}px` }, { opacity: 1, translate: "0 0" }], { duration: 420, easing: EASE });
  }

  trace(key: string): void {
    const el = this.known.get(key);
    if (!this.animate || !(el instanceof SVGPathElement)) return;
    const length = el.getTotalLength();
    el.animate([{ strokeDasharray: `${length}`, strokeDashoffset: length }, { strokeDasharray: `${length}`, strokeDashoffset: 0 }], { duration: 420, easing: EASE });
  }

  done(): void {
    for (const [key, el] of this.known) {
      if (this.used.has(key)) continue;
      el.remove();
      this.known.delete(key);
    }
  }
}
