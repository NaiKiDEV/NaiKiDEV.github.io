export type V3 = readonly [number, number, number];

export interface Grid {
  readonly cols: number;
  readonly rows: number;
  at(p: V3): readonly [number, number];
  of(col: number, row: number): V3 | null;
}

export function product(v: readonly number[]): number {
  return v.reduce((a, b) => a * b, 1);
}

export function gridOf(n: V3, wide = 0): Grid {
  if (n[1] === 1 && n[2] === 1 && (wide > 0 || n[0] > 8)) {
    const cols = wide || 2 ** Math.ceil(Math.log2(Math.sqrt(n[0])));
    return {
      cols,
      rows: Math.ceil(n[0] / cols),
      at: (p) => [p[0] % cols, Math.floor(p[0] / cols)],
      of: (c, r) => (c >= 0 && r >= 0 && c < cols && r * cols + c < n[0] ? [r * cols + c, 0, 0] : null),
    };
  }
  return {
    cols: n[0],
    rows: n[1] * n[2],
    at: (p) => [p[0], p[2] * n[1] + p[1]],
    of: (c, r) => (c >= 0 && r >= 0 && c < n[0] && r < n[1] * n[2] ? [c, r % n[1], Math.floor(r / n[1])] : null),
  };
}

export function groupOf(id: V3, size: V3): V3 {
  return [Math.floor(id[0] / size[0]), Math.floor(id[1] / size[1]), Math.floor(id[2] / size[2])];
}

export function localOf(id: V3, size: V3): V3 {
  return [id[0] % size[0], id[1] % size[1], id[2] % size[2]];
}

export function indexOf(p: V3, n: V3): number {
  return p[0] + n[0] * (p[1] + n[1] * p[2]);
}

export function placeOf(index: number, n: V3): V3 {
  return [index % n[0], Math.floor(index / n[0]) % n[1], Math.floor(index / (n[0] * n[1]))];
}

export function compose(group: V3, local: V3, size: V3): V3 {
  return [group[0] * size[0] + local[0], group[1] * size[1] + local[1], group[2] * size[2] + local[2]];
}

export function within(id: V3, dispatch: V3, size: V3): V3 {
  const at = (i: 0 | 1 | 2): number => Math.max(0, Math.min(dispatch[i] * size[i] - 1, id[i]));
  return [at(0), at(1), at(2)];
}

export interface Wait {
  readonly start: number;
  readonly reach: number;
  readonly leave: number;
}

export interface Timeline {
  readonly lanes: readonly Wait[];
  readonly last: number;
  readonly opened: number;
  readonly events: number;
}

export function timeline(marks: Uint32Array, offset: number, size: number): Timeline | null {
  const lanes: Wait[] = [];
  let last = 0;
  let opened = Infinity;
  let events = 0;
  for (let i = 0; i < size; i++) {
    const start = marks[offset + i * 3]!;
    const reach = marks[offset + i * 3 + 1]!;
    const leave = marks[offset + i * 3 + 2]!;
    if (!start || !reach || !leave) return null;
    lanes.push({ start, reach, leave });
    last = Math.max(last, reach);
    opened = Math.min(opened, leave);
    events = Math.max(events, start, reach, leave);
  }
  return { lanes, last, opened, events };
}

export function sharedReads(reads: ArrayLike<number>): boolean[] {
  const seen = new Map<number, number>();
  for (let i = 0; i < reads.length; i++) seen.set(reads[i]!, (seen.get(reads[i]!) ?? 0) + 1);
  return Array.from(reads, (v) => (seen.get(v) ?? 0) > 1);
}

export function foldWidths(count: number): number[] {
  const out = [count];
  while (out[out.length - 1]! > 1) out.push(Math.floor(out[out.length - 1]! / 2));
  return out;
}

export function foldPath(index: number, count: number): number[] {
  return foldWidths(count).map((w) => index % w);
}

export function scanOffsets(count: number): number[] {
  const out: number[] = [];
  for (let o = 1; o < count; o *= 2) out.push(o);
  return out;
}

export function scanSpan(index: number, step: number): readonly [number, number] {
  return [Math.max(0, index - 2 ** step + 1), index];
}

export interface Compaction {
  readonly kept: readonly boolean[];
  readonly place: readonly number[];
  readonly count: number;
}

export function compact(values: ArrayLike<number>, over: number): Compaction {
  const kept = Array.from(values, (v) => v > over);
  const place: number[] = [];
  let count = 0;
  for (const k of kept) {
    place.push(count);
    if (k) count++;
  }
  return { kept, place, count };
}

export interface TileShape {
  readonly cols: number;
  readonly rows: number;
  readonly border: number;
  readonly span: number;
}

export function tileShape(dims: readonly number[], size: V3): TileShape | null {
  const cols = dims[dims.length - 1] ?? 0;
  const rows = dims[dims.length - 2] ?? 0;
  const border = (cols - size[0]) / 2;
  if (dims.length !== 2 || border < 1 || !Number.isInteger(border) || rows - size[1] !== border * 2) return null;
  return { cols, rows, border, span: border * 2 + 1 };
}

export interface ReadCosts {
  readonly direct: number;
  readonly passes: number;
  readonly tile: number;
}

export function readCosts(t: TileShape, size: V3): ReadCosts {
  return { direct: t.span * t.span, passes: t.span * 2, tile: (t.cols * t.rows) / (size[0] * size[1]) };
}

export function ordinal(n: number): string {
  const tens = n % 100;
  const end = tens > 10 && tens < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${end}`;
}

export interface Subgroup {
  readonly first: number;
  readonly width: number;
  readonly lanes: readonly (number | null)[];
  readonly sides: readonly number[];
}

export function subgroupsOf(data: Uint32Array, count: number): Subgroup[] {
  const found = new Map<number, { width: number; lanes: (number | null)[]; sides: number[] }>();
  for (let i = 0; i < count; i++) {
    const [key, lane, width, side] = [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!, data[i * 4 + 3]!];
    if (!key || !width) continue;
    let g = found.get(key);
    if (!g) {
      g = { width, lanes: Array<number | null>(width).fill(null), sides: Array<number>(width).fill(0) };
      found.set(key, g);
    }
    g.lanes[lane] = i;
    g.sides[lane] = side;
  }
  return [...found].sort((a, b) => a[0] - b[0]).map(([key, g]) => ({ first: key - 1, ...g }));
}

export function idleLanes(groups: readonly Subgroup[]): number {
  return groups.reduce((n, g) => n + g.lanes.filter((l) => l === null).length, 0);
}

export function otherBranch(code: string): string | null {
  const next = code.replace(/\b(\w+)\s*\/\s*32u\s*==\s*0u/, "$1 % 2u == 0u");
  return next === code ? null : next;
}
