import { svg } from "./sheets.ts";
import type { CellTone } from "./types.ts";

type Attrs = Readonly<Record<string, string | number>>;

export interface TextLook {
  readonly end?: boolean;
  readonly middle?: boolean;
  readonly tone?: CellTone;
  readonly title?: boolean;
  readonly name?: string;
}

const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";

const drawn = new WeakMap<SVGGElement, Map<string, SVGElement>>();

export class Pen {
  readonly host: SVGGElement;
  readonly moving: boolean;
  private readonly known: Map<string, SVGElement>;
  private readonly used = new Set<string>();

  constructor(host: SVGGElement, moving: boolean) {
    this.host = host;
    this.moving = moving;
    this.known = drawn.get(host) ?? new Map();
    drawn.set(host, this.known);
  }

  has(key: string): boolean {
    return this.known.has(key);
  }

  put<K extends keyof SVGElementTagNameMap>(tag: K, key: string, attrs: Attrs, text?: string): SVGElementTagNameMap[K] {
    let el = this.known.get(key) as SVGElementTagNameMap[K] | undefined;
    if (!el) {
      el = svg(tag);
      this.known.set(key, el);
      this.host.append(el);
    }
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
    if (text !== undefined && el.textContent !== text) el.textContent = text;
    this.used.add(key);
    return el;
  }

  group(key: string, attrs: Attrs = {}): Pen {
    return new Pen(this.put("g", key, attrs), this.moving);
  }

  text(key: string, x: number, y: number, value: string, look: TextLook = {}): SVGTextElement {
    const el = this.put("text", key, { x, y, "text-anchor": look.end ? "end" : look.middle ? "middle" : "start", class: look.title ? "bp-part-title" : (look.name ?? "") }, value);
    if (look.tone) el.dataset.tone = look.tone;
    else delete el.dataset.tone;
    return el;
  }

  line(key: string, d: string, style: string, tone?: CellTone): SVGPathElement {
    const el = this.put("path", key, { d, style: `fill:none;${style}` });
    if (tone) el.dataset.tone = tone;
    else delete el.dataset.tone;
    return el;
  }

  wash(key: string, x: number, y: number, w: number, h: number, tone?: CellTone): void {
    const fresh = !this.has(key);
    const el = this.put("rect", key, { class: "bp-wash", x, y, width: w, height: h });
    if (tone) el.dataset.tone = tone;
    else delete el.dataset.tone;
    if (this.moving && !fresh) el.animate([{ opacity: tone && tone !== "strong" ? 0.24 : 0.12 }, { opacity: 0 }], { duration: 700, easing: "ease-out" });
  }

  enter(el: SVGElement, dx: number, dy: number): void {
    if (this.moving) el.animate([{ opacity: 0, transform: `translate(${dx}px, ${dy}px)` }, { opacity: 1, transform: "translate(0px, 0px)" }], { duration: 340, easing: EASE_OUT });
  }

  grow(el: SVGElement, from: "left" | "right"): void {
    if (!this.moving) return;
    el.style.transformBox = "fill-box";
    el.style.transformOrigin = from === "left" ? "0 50%" : "100% 50%";
    el.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 380, easing: EASE_OUT });
  }

  sweep(): void {
    for (const [key, el] of this.known) {
      if (this.used.has(key)) continue;
      el.remove();
      this.known.delete(key);
    }
  }
}

export interface Line {
  readonly key: string;
  readonly cells: readonly string[];
  readonly tones?: readonly (CellTone | undefined)[];
}

export interface Stop {
  readonly x: number;
  readonly end?: boolean;
}

export function lines(pen: Pen, name: string, at: { x: number; y: number; w: number; pitch: number }, stops: readonly Stop[], rows: readonly Line[], before: readonly Line[] | undefined): void {
  const old = new Map((before ?? []).map((row) => [row.key, row]));
  rows.forEach((row, i) => {
    const y = at.y + i * at.pitch;
    const was = old.get(row.key);
    const tone = row.tones?.findLast((t) => t && t !== "muted");
    if (before && JSON.stringify(was) !== JSON.stringify(row)) pen.wash(`${name}-wash-${i}`, at.x - 3, y, at.w + 6, at.pitch, tone);
    else pen.put("rect", `${name}-wash-${i}`, { class: "bp-wash", x: at.x - 3, y, width: at.w + 6, height: at.pitch });
    stops.forEach((stop, n) => pen.text(`${name}-${i}-${n}`, at.x + stop.x, y + at.pitch - 4, row.cells[n] ?? "", { end: stop.end, tone: row.tones?.[n] }));
  });
}
