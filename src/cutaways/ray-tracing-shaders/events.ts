export const NONE = 0xffffffff;

export const EVENT = {
  start: 1,
  direction: 2,
  box: 3,
  triangle: 4,
  call: 5,
  accept: 6,
  end: 7,
  report: 8,
  payload: 9,
  surface: 10,
} as const;

export interface TraceEvent {
  readonly kind: number;
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly v: readonly [number, number, number, number];
}

export const EVENT_WORDS = 8;

export function unpackEvents(buffer: ArrayBuffer, first: number, count: number): TraceEvent[] {
  const u = new Uint32Array(buffer);
  const f = new Float32Array(buffer);
  return Array.from({ length: count }, (_, i) => {
    const o = first + i * EVENT_WORDS;
    return { kind: u[o]!, a: u[o + 1]!, b: u[o + 2]!, c: u[o + 3]!, v: [f[o + 4]!, f[o + 5]!, f[o + 6]!, f[o + 7]!] };
  });
}
