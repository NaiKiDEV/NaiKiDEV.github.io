import { useEffect, useState, type RefObject } from "react";
import { toEncoded, toLinear } from "./halftone.ts";
import { useFigureState } from "../kit/flags";
import type { Mistake } from "./mistakes.ts";

export const INK = "#ece8df";
export const PAPER = "#121416";
export const ACCENT = "#ffb23e";

export function fitCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D {
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.max(Math.round(width * ratio), 1);
  canvas.height = Math.max(Math.round(height * ratio), 1);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas is not available");
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

function channels(hex: string): number[] {
  return [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255));
}

export function flatTone(coverage: number): string {
  const ink = channels(INK);
  const paper = channels(PAPER);
  const mixed = paper.map((p, k) => Math.round(toEncoded(p + coverage * ((ink[k] ?? p) - p)) * 255));
  return `rgb(${mixed.join(" ")})`;
}

export const percent = (value: number): string => `${(value * 100).toFixed(1)}%`;

const MISTAKES: readonly Mistake[] = ["linear-radius", "linear-blend", "unrotated", "no-diagonal", "no-moveto", "gamma"];

export const FIGURE = "halftone";

export function useMistake(): Mistake | null {
  const { flags } = useFigureState(FIGURE);
  return MISTAKES.find((mistake) => flags[mistake]) ?? null;
}
