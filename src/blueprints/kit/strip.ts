import { busySpans, lanesOf, type Tape } from "./record.ts";
import { svg } from "./sheets.ts";

export interface StripHooks {
  readonly seek: (t: number) => void;
  readonly name: (piece: string) => string;
}

const TOP = 9;
const RIGHT = 8;
const LINE = 12.5;

export class Strip {
  private readonly root: SVGSVGElement;
  private readonly hooks: StripHooks;
  private tape: Tape | null = null;
  private t = 0;
  private w = 0;
  private h = 0;
  private left = 0;
  private names = new Map<string, { el: SVGElement; y: number }>();
  private crowded = false;
  private named = "";
  private readonly head: SVGGElement;
  private readonly body: SVGGElement;
  private readonly clip: SVGRectElement;

  constructor(root: SVGSVGElement, hooks: StripHooks) {
    this.root = root;
    this.hooks = hooks;
    const path = svg("clipPath", { id: "bp-strip-past" });
    this.clip = svg("rect", { x: 0, y: 0, width: 0, height: 0 });
    path.append(this.clip);
    this.body = svg("g");
    this.head = svg("g", { class: "bp-strip-head" });
    root.replaceChildren(path, this.body, this.head);
    new ResizeObserver(() => this.resize()).observe(root);
    let dragging = false;
    const at = (e: PointerEvent): void => {
      const box = root.getBoundingClientRect();
      this.hooks.seek(this.timeAt(e.clientX - box.left));
    };
    root.addEventListener("pointerdown", (e) => {
      if (!this.tape || e.button !== 0) return;
      dragging = true;
      root.setPointerCapture(e.pointerId);
      at(e);
    });
    root.addEventListener("pointermove", (e) => {
      if (dragging) at(e);
    });
    const end = (): void => {
      dragging = false;
    };
    root.addEventListener("pointerup", end);
    root.addEventListener("pointercancel", end);
  }

  load(tape: Tape | null): void {
    this.tape = tape;
    this.t = 0;
    this.draw();
  }

  seek(t: number): void {
    this.t = t;
    const x = this.x(t);
    this.clip.setAttribute("width", String(Math.max(0, x)));
    this.head.setAttribute("transform", `translate(${x} 0)`);
    this.nameLanes();
  }

  private nameLanes(): void {
    if (!this.crowded || !this.tape) return;
    let now = this.tape.hops[0];
    for (const hop of this.tape.hops) if (hop.t0 <= this.t && (!now || hop.t0 >= now.t0)) now = hop;
    const key = now ? `${now.from}>${now.to}` : "none";
    if (key === this.named) return;
    this.named = key;
    const shown: number[] = [];
    const first = now ? [now.to, now.from] : [];
    for (const id of [...first, ...this.names.keys()]) {
      const lane = this.names.get(id);
      if (!lane || shown.includes(lane.y)) continue;
      const fits = shown.every((y) => Math.abs(y - lane.y) >= LINE);
      if (fits) shown.push(lane.y);
    }
    for (const lane of this.names.values()) lane.el.classList.toggle("is-hidden", !shown.includes(lane.y));
  }

  private resize(): void {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.draw();
  }

  private x(t: number): number {
    const length = this.tape?.length || 1;
    return this.left + (t / length) * Math.max(0, this.w - this.left - RIGHT);
  }

  private timeAt(x: number): number {
    const length = this.tape?.length ?? 0;
    const span = Math.max(1, this.w - this.left - RIGHT);
    return Math.max(0, Math.min(length, ((x - this.left) / span) * length));
  }

  private draw(): void {
    const { tape, w, h } = this;
    this.root.classList.toggle("is-empty", !tape);
    if (!tape || w === 0) {
      this.body.replaceChildren();
      this.head.replaceChildren();
      return;
    }
    this.left = w < 480 ? 106 : 128;
    const lanes = lanesOf(tape);
    const pitch = Math.max(6, Math.min(24, (h - TOP * 2) / Math.max(1, lanes.length - 1)));
    const top = Math.max(TOP, (h - pitch * (lanes.length - 1)) / 2);
    const y = new Map(lanes.map((id, i) => [id, top + i * pitch]));
    this.crowded = pitch < LINE;
    this.named = "";
    this.names = new Map(
      lanes.map((id) => [id, { el: svg("text", { class: "bp-strip-name", x: 0, y: (y.get(id) ?? 0) + 4 }, this.hooks.name(id)), y: y.get(id) ?? 0 }]),
    );
    const labels = lanes.flatMap((id) => [
      this.names.get(id)!.el,
      svg("line", { class: "bp-strip-lane", x1: this.left, x2: w - RIGHT, y1: y.get(id) ?? 0, y2: y.get(id) ?? 0 }),
    ]);
    const marks = (): SVGElement[] => [
      ...busySpans(tape).map((b) => {
        const el = svg("line", { class: "bp-strip-busy", x1: this.x(b.t0), x2: this.x(b.t1), y1: y.get(b.piece) ?? 0, y2: y.get(b.piece) ?? 0 });
        el.dataset.tone = b.tone;
        return el;
      }),
      ...tape.hops.map((hop) => {
        const el = svg("line", { class: `bp-strip-hop${hop.call ? "" : " is-event"}${hop.back ? " is-back" : ""}`, x1: this.x(hop.t0), x2: this.x(hop.t1), y1: y.get(hop.from) ?? 0, y2: y.get(hop.to) ?? 0 });
        el.dataset.tone = hop.tone;
        return el;
      }),
      ...tape.hops.map((hop) => {
        const el = svg("circle", { class: "bp-strip-stop", cx: this.x(hop.t1), cy: y.get(hop.to) ?? 0, r: 1.9 });
        el.dataset.tone = hop.tone;
        return el;
      }),
      ...tape.faults.map((f) => {
        const cx = this.x(f.t);
        const cy = y.get(f.piece) ?? 0;
        const el = svg("path", { class: "bp-strip-fault", d: `M${cx - 4} ${cy - 4}L${cx + 4} ${cy + 4}M${cx + 4} ${cy - 4}L${cx - 4} ${cy + 4}` });
        el.dataset.tone = "fail";
        return el;
      }),
    ];
    const future = svg("g", { class: "bp-strip-future" });
    future.append(...marks());
    const past = svg("g", { "clip-path": "url(#bp-strip-past)" });
    past.append(...marks());
    this.body.replaceChildren(...labels, future, past);
    this.clip.setAttribute("height", String(h));
    this.head.replaceChildren(svg("line", { x1: 0, x2: 0, y1: 2, y2: h - 2 }), svg("path", { d: "M-4 0H4L0 5Z" }));
    this.seek(this.t);
  }
}
