import { toEncoded, toLinear } from "./halftone.ts";
import { useFigureState } from "../kit/flags";
import type { Mistake } from "./mistakes.ts";
import { INK, PAPER } from "./paint.ts";

function channels(hex: string): number[] {
  return [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255));
}

const INK_LIGHT = channels(INK);
const PAPER_LIGHT = channels(PAPER);

export function flatTone(coverage: number): string {
  const mixed = PAPER_LIGHT.map((p, k) => Math.round(toEncoded(p + coverage * ((INK_LIGHT[k] ?? p) - p)) * 255));
  return `rgb(${mixed.join(" ")})`;
}

export const percent = (value: number): string => `${(value * 100).toFixed(1)}%`;

export function points(value: number): string {
  const rounded = (Math.abs(value) * 100).toFixed(1);
  if (rounded === "0.0") return "0.0";
  return `${value < 0 ? "-" : "+"}${rounded}`;
}

export const prefersStill = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const MISTAKES: readonly Mistake[] = ["linear-radius", "linear-blend", "unrotated", "no-diagonal", "no-moveto", "gamma"];

export const FIGURE = "halftone";

export function useMistake(): Mistake | null {
  const { flags } = useFigureState(FIGURE);
  return MISTAKES.find((mistake) => flags[mistake]) ?? null;
}
