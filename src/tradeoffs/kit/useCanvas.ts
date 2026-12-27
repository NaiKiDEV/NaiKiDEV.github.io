import { useEffect, useRef, type RefObject } from "react";

export interface Surface {
  readonly ctx: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
}

export type Paint = (surface: Surface) => void;

const MAX_RATIO = 2;

function fit(canvas: HTMLCanvasElement, width: number, height: number): Surface | null {
  const ctx = canvas.getContext("2d");
  if (!ctx || width === 0 || height === 0) return null;
  const ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { ctx, width, height, ratio };
}

export function useCanvas(ref: RefObject<HTMLCanvasElement | null>, paint: Paint): RefObject<() => void> {
  const latest = useRef(paint);
  latest.current = paint;
  const redraw = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let size = { width: 0, height: 0 };
    const draw = () => {
      const surface = fit(canvas, size.width, size.height);
      if (surface) latest.current(surface);
    };
    redraw.current = draw;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      size = { width: Math.round(width), height: Math.round(height) };
      draw();
    });
    observer.observe(canvas);
    void document.fonts.ready.then(draw);
    return () => {
      observer.disconnect();
      redraw.current = () => {};
    };
  }, [ref]);

  useEffect(() => {
    redraw.current();
  });

  return redraw;
}

export function sheet(surface: Surface, draw: (surface: Surface) => void): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(surface.width * surface.ratio);
  canvas.height = Math.round(surface.height * surface.ratio);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.setTransform(surface.ratio, 0, 0, surface.ratio, 0, 0);
    draw({ ...surface, ctx });
  }
  return canvas;
}

export function reveal({ ctx, height, ratio }: Surface, from: HTMLCanvasElement, width: number): void {
  const w = Math.round(width * ratio);
  if (w <= 0) return;
  ctx.drawImage(from, 0, 0, w, from.height, 0, 0, w / ratio, height);
}
