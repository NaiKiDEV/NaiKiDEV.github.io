export interface AxisRange {
  readonly lo: number;
  readonly hi: number;
  readonly ticks: readonly number[];
}

export function axisRange(values: readonly number[], step: number): AxisRange {
  const lo = Math.floor(Math.min(...values) / step + 1e-9) * step;
  const hi = Math.ceil(Math.max(...values) / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let i = 0; lo + i * step <= hi + step / 2; i++) ticks.push(Number((lo + i * step).toFixed(6)));
  return { lo, hi: Math.max(hi, lo + step), ticks };
}

export function onAxis(range: AxisRange, value: number, x: number, width: number): number {
  return x + ((value - range.lo) / (range.hi - range.lo)) * width;
}

export interface Stacked {
  readonly x: number;
  readonly level: number;
}

function stackDots(values: readonly number[], range: AxisRange, x: number, width: number, pitch: number): Stacked[] {
  const heights = new Map<number, number>();
  const order = values.map((_, i) => i).sort((a, b) => values[b] - values[a]);
  const out: Stacked[] = values.map(() => ({ x: 0, level: 0 }));
  for (const i of order) {
    const bin = Math.round((onAxis(range, values[i], x, width) - x) / pitch);
    const level = heights.get(bin) ?? 0;
    heights.set(bin, level + 1);
    out[i] = { x: x + bin * pitch, level };
  }
  return out;
}

export function fitDots(values: readonly number[], range: AxisRange, x: number, width: number, largest: number, room: number): { pitch: number; dots: Stacked[] } {
  for (let pitch = largest; ; pitch--) {
    const dots = stackDots(values, range, x, width, pitch);
    const deepest = Math.max(...dots.map((d) => d.level)) + 1;
    if (deepest * pitch <= room || pitch <= 5) return { pitch, dots };
  }
}
