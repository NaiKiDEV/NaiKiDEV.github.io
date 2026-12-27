import { el } from "./dom.ts";
import { HEAD } from "./draw.ts";
import { palette, type Palette } from "./palette.ts";

export interface Painter {
  size(width: number, height: number): number;
  paint(ctx: CanvasRenderingContext2D, colors: Palette, width: number, height: number, cw: number, scroll: number, now: number): void;
  busy(now: number): boolean;
}

export class Surface {
  readonly root = el("div", "hm-body");
  readonly scroller = el("div", "hm-scroll");
  readonly space = el("div", "hm-space");
  readonly canvas = el("canvas", "hm-canvas");
  width = 0;
  height = 0;
  inset = 0;
  private content = 0;
  private top = 0;
  private cw = 6.6;
  private raf = 0;
  private colors: Palette = palette();
  private readonly ctx: CanvasRenderingContext2D;
  private readonly painter: Painter;

  constructor(painter: Painter) {
    this.painter = painter;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D context");
    this.ctx = ctx;
    this.canvas.setAttribute("role", "img");
    this.scroller.tabIndex = 0;
    this.scroller.setAttribute("role", "group");
    this.space.append(this.canvas);
    this.scroller.append(this.space);
    this.root.append(this.scroller);
    this.scroller.addEventListener(
      "scroll",
      () => {
        this.top = this.scroller.scrollTop;
        this.redraw();
      },
      { passive: true },
    );
  }

  observe(): void {
    new ResizeObserver(() => this.redrawAt()).observe(this.scroller);
    void document.fonts?.ready.then(() => this.redrawAt());
  }

  resize(): void {
    const w = this.scroller.clientWidth;
    const h = this.scroller.clientHeight;
    if (w < 2 || h < 2) return;
    this.colors = palette();
    this.width = w;
    this.height = h;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.font = `400 11px ${this.colors.mono}`;
    this.cw = this.ctx.measureText("0".repeat(20)).width / 20;
    this.fit();
  }

  private redrawAt(): void {
    this.resize();
    this.draw(performance.now());
  }

  fit(): void {
    if (this.height < 2) return;
    const need = Math.max(this.height, Math.ceil(this.painter.size(this.width, this.height)) + this.inset);
    if (need === this.content) return;
    this.content = need;
    this.space.style.height = `${need}px`;
  }

  scrollTo(y: number): void {
    const top = Math.max(0, Math.min(this.content - this.height, Math.round(y)));
    if (Math.abs(this.top - top) <= 1) return;
    this.top = top;
    this.scroller.scrollTop = top;
  }

  reveal(y: number, h: number): void {
    const { top } = this;
    if (y - HEAD < top) this.scrollTo(y - HEAD - 8);
    else if (y + h > top + this.height) this.scrollTo(y + h - this.height + 8);
  }

  get visible(): { top: number; height: number } {
    return { top: this.top, height: this.height };
  }

  redraw(): void {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.raf = 0;
    this.draw(now);
    if (this.painter.busy(now)) this.redraw();
  };

  private draw(now: number): void {
    if (this.width < 2) return;
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.ctx.globalAlpha = 1;
    this.painter.paint(this.ctx, this.colors, this.width, this.height, this.cw, this.top, now);
  }
}
