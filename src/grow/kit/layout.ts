import type { Import, Place } from "./lineage";

export interface Box {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Sized {
  readonly name: string;
  readonly lines: number;
}

export interface Layout {
  readonly boxes: readonly Box[];
  readonly ghosts: readonly Box[];
  readonly height: number;
}

export interface Grid {
  readonly narrow: boolean;
  readonly pitch: number;
  readonly pad: number;
  readonly head: number;
  readonly gapX: number;
  readonly gapY: number;
  readonly top: number;
  readonly ghost: number;
}

export type Places = Readonly<Record<string, Place>>;
export type Point = readonly [number, number];

export const WIDE: Grid = { narrow: false, pitch: 2.5, pad: 8, head: 42, gapX: 60, gapY: 18, top: 24, ghost: 5 };
export const NARROW: Grid = { narrow: true, pitch: 1.5, pad: 7, head: 41, gapX: 48, gapY: 11, top: 0, ghost: 5 };

const MAX_W = 236;
const TRACK = 8;
const ENTRY = 14;

const placeOf = (places: Places, name: string): Place => places[name] ?? { layer: 0, row: 0 };
const blockH = (grid: Grid, lines: number) => lines * grid.pitch + grid.pad * 2;

function layersOf(places: Places, names: readonly string[]): readonly number[] {
  return [...new Set(names.map((name) => placeOf(places, name).layer))].sort((a, b) => a - b);
}

function wide(grid: Grid, places: Places, files: readonly Sized[], removed: readonly string[], width: number): Layout {
  const layers = layersOf(places, files.map((f) => f.name));
  const w = Math.min(MAX_W, (width - grid.gapX * (layers.length - 1)) / layers.length);
  const ends = layers.map(() => grid.top);
  const put = (name: string, h: number): Box => {
    const layer = Math.max(0, layers.indexOf(placeOf(places, name).layer));
    const y = (ends[layer] ?? grid.top) + grid.head;
    ends[layer] = y + h + grid.gapY;
    return { name, x: layer * (w + grid.gapX), y, w, h };
  };
  const inOrder = [...files].sort((a, b) => placeOf(places, a.name).row - placeOf(places, b.name).row);
  const boxes = inOrder.map((file) => put(file.name, blockH(grid, file.lines)));
  const ghosts = removed.map((name) => put(name, grid.ghost));
  return { boxes, ghosts, height: Math.max(...ends) - grid.gapY };
}

function narrow(grid: Grid, places: Places, files: readonly Sized[], removed: readonly string[], width: number): Layout {
  const w = width - grid.gapX;
  let end = grid.top;
  const put = (name: string, h: number): Box => {
    const y = end + grid.head;
    end = y + h + grid.gapY;
    return { name, x: 0, y, w, h };
  };
  const inOrder = [...files].sort((a, b) => placeOf(places, a.name).layer - placeOf(places, b.name).layer || placeOf(places, a.name).row - placeOf(places, b.name).row);
  const boxes = inOrder.map((file) => put(file.name, blockH(grid, file.lines)));
  const ghosts = removed.map((name) => put(name, grid.ghost));
  return { boxes, ghosts, height: end - grid.gapY };
}

export function layoutOf(grid: Grid, places: Places, files: readonly Sized[], removed: readonly string[], width: number): Layout {
  return (grid.narrow ? narrow : wide)(grid, places, files, removed, width);
}

export interface Route {
  readonly key: string;
  readonly points: readonly Point[];
}

export function routeKey(edge: Import): string {
  return `${edge.from} ${edge.to}`;
}

export function routesOf(grid: Grid, places: Places, boxes: ReadonlyMap<string, Box>, imports: readonly Import[]): readonly Route[] {
  const targets = [...new Set(imports.map((edge) => edge.to))]
    .filter((name) => boxes.has(name))
    .sort((a, b) => placeOf(places, a).layer - placeOf(places, b).layer || (boxes.get(a)?.y ?? 0) - (boxes.get(b)?.y ?? 0));
  const long = new Map<string, number>();
  const layers = layersOf(places, [...boxes.keys()]);
  const column = (name: string) => layers.indexOf(placeOf(places, name).layer);
  const skipped = targets.filter((name) => imports.some((edge) => edge.to === name && column(name) > column(edge.from) + 1));
  return imports.flatMap((edge): readonly Route[] => {
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    if (!from || !to) return [];
    const y = from.y + grid.pad + (edge.line + 0.5) * grid.pitch;
    const entry = to.y - grid.head + ENTRY;
    const start = from.x + from.w;
    const key = routeKey(edge);
    if (grid.narrow) {
      const track = start + 12 + targets.indexOf(edge.to) * TRACK;
      return [{ key, points: [[start, y], [track, y], [track, entry], [to.x + to.w, entry]] }];
    }
    const siblings = targets.filter((name) => column(name) === column(edge.to));
    const track = to.x - 16 - siblings.indexOf(edge.to) * TRACK;
    if (column(edge.to) === column(edge.from) + 1) return [{ key, points: [[start, y], [track, y], [track, entry], [to.x, entry]] }];
    const nth = long.get(edge.from) ?? 0;
    long.set(edge.from, nth + 1);
    const out = start + 9 + nth * TRACK;
    const channel = 4 + skipped.indexOf(edge.to) * 6;
    return [{ key, points: [[start, y], [out, y], [out, channel], [track, channel], [track, entry], [to.x, entry]] }];
  });
}
