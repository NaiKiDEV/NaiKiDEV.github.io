import type { Spacing } from "../spread.ts";
import type { Size } from "../use-size.ts";
import { LANE_COUNT } from "./model.ts";

export interface Frame {
  readonly width: number;
  readonly height: number;
  readonly narrow: boolean;
  readonly head: number;
  readonly lanes: readonly number[];
  readonly font: number;
  readonly landing: number;
  readonly spacing: Spacing;
}

const NARROW = 430;
const TALL = 330;
const MONO_RATIO = 0.6;
const STEP_HEAD = 14;

export function frameOf({ width, height }: Size): Frame {
  const narrow = width < NARROW;
  const tall = height >= TALL;
  const first = narrow ? 44 : 86;
  const last = narrow ? first + 22 * (LANE_COUNT - 1) : width - Math.min(226, width * 0.33);
  const lanes = Array.from({ length: LANE_COUNT }, (_, i) => Math.round(first + ((last - first) * i) / (LANE_COUNT - 1)) + 0.5);
  return {
    width,
    height,
    narrow,
    head: narrow ? STEP_HEAD * LANE_COUNT + 8 : tall ? 30 : 26,
    lanes,
    font: tall && !narrow ? 12 : 11.5,
    landing: tall && !narrow ? 12 : 9.5,
    spacing: narrow ? { step: 21, perMs: 0.15, quiet: 12, cap: 80 } : tall ? { step: 25, perMs: 0.19, quiet: 12, cap: 110 } : { step: 18, perMs: 0.1, quiet: 12, cap: 56 },
  };
}

export function headAt(frame: Frame, lane: number): number {
  return frame.narrow ? 13 + lane * STEP_HEAD : frame.head / 2 + 4;
}

export function clip(text: string, room: number, font: number): string {
  const fits = Math.floor(room / (font * MONO_RATIO));
  return text.length <= fits ? text : `${text.slice(0, Math.max(fits - 3, 1)).trimEnd()}...`;
}
