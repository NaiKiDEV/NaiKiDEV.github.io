import { measureInk, traceDot } from "./halftone.ts";
import { drawImageStage, imageLayout, type ImageLayout } from "./image-draw.ts";
import { coverageAt, forEachDot, meanLight, mixedSizes, nearestDot, readingAt, screenOf, sizesOf, type Screen, type Sizes } from "./image-model.ts";
import { drawWith, type Mistake } from "./mistakes.ts";
import { INK, fitCanvas } from "./paint.ts";
import { drawCover, drawSample } from "./sample.ts";
import { easeInOut, easeOut, play, type Stop } from "./tween.ts";

const SCREEN_MS = 340;
const PICTURE_MS = 620;
const SMOOTH: readonly (Mistake | null)[] = [null, "gamma", "linear-radius", "linear-blend"];

export interface ImageProps {
  readonly image: ImageBitmap | null;
  readonly cell: number;
  readonly mistake: Mistake | null;
}

export interface ImageView {
  update(props: ImageProps): void;
  reveal(): void;
  resize(): void;
  point(x: number, y: number): void;
  step(dx: number, dy: number): void;
  dispose(): void;
}

interface Options {
  readonly canvas: HTMLCanvasElement;
  readonly still: () => boolean;
  readonly onTones: (source: number, halftone: number) => void;
}

export function createImageView({ canvas, still, onTones }: Options): ImageView {
  const source = document.createElement("canvas");
  const ink = document.createElement("canvas");
  let props: ImageProps | null = null;
  let layout: ImageLayout | null = null;
  let screen: Screen | null = null;
  let sizes: Sizes = new Map();
  let sourceTone = 0;
  let spot = { u: 0.335, v: 0.56 };
  let hidden = true;
  let frame = 0;
  let stop: Stop = () => {};

  function paintSource(): void {
    if (!props || !layout) return;
    const { width, height } = layout.source;
    const ctx = fitCanvas(source, width, height, true);
    if (props.image) drawCover(ctx, props.image, width, height);
    else drawSample(ctx, width, height);
    sourceTone = meanLight(ctx);
  }

  function compose(): void {
    if (!screen || !layout) return;
    const { width, height } = screen.grid;
    const ctx = fitCanvas(canvas, canvas.clientWidth, canvas.clientHeight);
    const reading = readingAt(screen, spot.u * width, spot.v * height);
    drawImageStage(ctx, layout, { screen, reading, source, ink });
  }

  function paintDots(next: Sizes): void {
    if (!screen) return;
    const { grid } = screen;
    const ctx = fitCanvas(ink, grid.width, grid.height, true);
    sizes = next;
    ctx.fillStyle = INK;
    ctx.beginPath();
    forEachDot(screen, next, (dot, size) => {
      if (size > 0) traceDot(ctx, grid, dot, size);
    });
    ctx.fill();
    compose();
  }

  function settle(): void {
    if (!screen) return;
    const now = screen;
    const ctx = fitCanvas(ink, now.grid.width, now.grid.height, true);
    ctx.fillStyle = INK;
    drawWith(ctx, now.grid, (x, y) => coverageAt(now, x, y), now.mistake);
    sizes = sizesOf(now);
    onTones(sourceTone, measureInk(ctx));
    compose();
  }

  function measureLayout(): boolean {
    if (!canvas.clientWidth || !canvas.clientHeight) return false;
    layout = imageLayout(canvas.clientWidth, canvas.clientHeight);
    return true;
  }

  function screenFor(cell: number): Screen | null {
    if (!props || !layout) return null;
    return screenOf(source, layout.source.width, layout.source.height, cell, props.mistake);
  }

  function fade(from: Sizes, ms: number): void {
    stop();
    screen = screenFor(props?.cell ?? 0);
    const to = screen;
    if (!to || still() || !SMOOTH.includes(to.mistake)) return settle();
    stop = play(ms, (t) => (t < 1 ? paintDots(mixedSizes(from, to, easeOut(t))) : settle()));
  }

  function zoomTo(from: number, to: number): void {
    stop();
    if (still()) {
      screen = screenFor(to);
      return settle();
    }
    stop = play(SCREEN_MS, (t) => {
      screen = screenFor(from + (to - from) * easeInOut(t));
      if (screen && t < 1) paintDots(sizesOf(screen));
      else settle();
    });
  }

  function composeSoon(): void {
    if (frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      compose();
    });
  }

  function redraw(): void {
    if (hidden || !measureLayout()) return;
    stop();
    paintSource();
    screen = screenFor(props?.cell ?? 0);
    settle();
  }

  return {
    update(next) {
      const before = props;
      props = next;
      if (hidden || !screen) return;
      if (before?.image !== next.image) {
        paintSource();
        fade(sizes, PICTURE_MS);
      } else if (before.cell !== next.cell) zoomTo(screen.grid.cell, next.cell);
      else if (before.mistake !== next.mistake) fade(sizes, PICTURE_MS);
    },
    reveal() {
      if (!hidden) return;
      hidden = false;
      if (!measureLayout()) return;
      paintSource();
      fade(new Map(), PICTURE_MS);
    },
    resize: redraw,
    point(x, y) {
      if (!layout) return;
      const over = [layout.source, layout.halftone].find((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);
      if (!over) return;
      spot = { u: (x - over.x) / over.width, v: (y - over.y) / over.height };
      composeSoon();
    },
    step(dx, dy) {
      if (!screen) return;
      const { grid } = screen;
      const here = nearestDot(grid, spot.u * grid.width, spot.v * grid.height);
      const reach = grid.cell * Math.SQRT2;
      const clamp = (value: number, limit: number) => Math.min(Math.max(value, 0), limit - 0.01);
      const next = nearestDot(grid, clamp(here.x + dx * reach, grid.width), clamp(here.y + dy * reach, grid.height));
      spot = { u: next.x / grid.width, v: next.y / grid.height };
      composeSoon();
    },
    dispose() {
      stop();
      cancelAnimationFrame(frame);
    },
  };
}
