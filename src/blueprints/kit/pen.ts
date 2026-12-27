import { svg } from "./sheets";

export const INK = {
  write: "var(--bp-write)",
  read: "var(--bp-read)",
  event: "var(--bp-event)",
  fail: "var(--bp-fail)",
  ok: "var(--bp-ok)",
  text: "var(--text)",
  muted: "var(--muted)",
  line: "var(--line-strong)",
  faint: "rgb(236 232 223 / 0.16)",
  fill: "rgb(236 232 223 / 0.3)",
} as const;

export const CHAR = 6.62;
export const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
export const EASE_BOTH = "cubic-bezier(0.65, 0, 0.35, 1)";

type Attrs = Readonly<Record<string, string | number>>;

const pens = new WeakMap<SVGElement, Pen>();

export class Pen {
  readonly host: SVGElement;
  private readonly items = new Map<string, SVGElement>();
  private readonly moving = new Set<Animation>();
  private used = new Set<string>();

  constructor(host: SVGElement) {
    this.host = host;
  }

  static on(host: SVGElement, settled = false): Pen {
    let pen = pens.get(host);
    if (!pen) {
      pen = new Pen(host);
      pens.set(host, pen);
    }
    pen.used = new Set();
    if (settled) pen.settle();
    return pen;
  }

  keep(key: string): boolean {
    if (!this.items.has(key)) return false;
    this.used.add(key);
    return true;
  }

  put<K extends keyof SVGElementTagNameMap>(key: string, tag: K, attrs: Attrs, text?: string): SVGElementTagNameMap[K] {
    let el = this.items.get(key);
    if (!el) {
      el = svg(tag);
      this.items.set(key, el);
      this.host.append(el);
    }
    for (const [name, value] of Object.entries(attrs)) if (el.getAttribute(name) !== String(value)) el.setAttribute(name, String(value));
    if (text !== undefined && el.textContent !== text) el.textContent = text;
    this.used.add(key);
    return el as SVGElementTagNameMap[K];
  }

  text(key: string, x: number, y: number, text: string, tone = "", end = false): SVGTextElement {
    return this.put(key, "text", { x, y, "data-tone": tone, "text-anchor": end ? "end" : "start" }, text);
  }

  title(key: string, x: number, y: number, text: string): SVGTextElement {
    return this.put(key, "text", { class: "bp-part-title", x, y }, text);
  }

  move(el: SVGElement, frames: Keyframe[], options: KeyframeAnimationOptions): void {
    const animation = el.animate(frames, options);
    this.moving.add(animation);
    animation.onfinish = () => this.moving.delete(animation);
  }

  wash(el: SVGElement): void {
    this.move(el, [{ opacity: 0.4 }, { opacity: 0.4, offset: 0.25 }, { opacity: 0 }], { duration: 1300, easing: "ease-out" });
  }

  arrive(el: SVGElement, dx: number, dy: number, delay = 0, duration = 520): void {
    this.move(el, [{ transform: `translate(${dx}px, ${dy}px)`, opacity: 0.35 }, { transform: "none", opacity: 1 }], { duration, delay, easing: EASE_BOTH, fill: "backwards" });
  }

  private settle(): void {
    for (const animation of this.moving) animation.cancel();
    this.moving.clear();
  }

  finish(): void {
    for (const [key, el] of this.items) {
      if (this.used.has(key)) continue;
      el.remove();
      this.items.delete(key);
    }
  }
}
