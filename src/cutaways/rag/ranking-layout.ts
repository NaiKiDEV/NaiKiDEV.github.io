import type { Run } from "./pipeline.ts";
import type { ListId } from "./preset.ts";
import type { Ranked } from "./rank.ts";
import { finalList } from "./scene.ts";

export interface Column {
  readonly list: ListId;
  readonly x: number;
  readonly w: number;
  readonly wide: boolean;
}

export interface Slot {
  readonly chunk: number;
  readonly rank: number;
  readonly score: number;
  readonly row: number;
}

export const EDGE = 5;

export function rankingLists(run: Run, compare: boolean): ListId[] {
  const { search, rerank } = run.settings;
  if (rerank) return [search === "hybrid" ? "fused" : search, "reranked"];
  if (search === "hybrid") return ["keyword", "fused", "vector"];
  return compare ? ["keyword", "vector"] : [search];
}

export function columnsOf(lists: readonly ListId[], final: ListId, width: number, compact: boolean): Column[] {
  const gap = compact ? 24 : 42;
  const others = lists.length - 1;
  const narrow = Math.round(compact ? 118 : others === 1 ? 178 : 136);
  const wide = width - EDGE * 2 - others * (narrow + gap);
  const target = lists.includes(final) ? final : lists[lists.length - 1];
  let x = EDGE;
  return lists.map((list) => {
    const w = list === target ? wide : narrow;
    const column = { list, x, w, wide: list === target };
    x += w + gap;
    return column;
  });
}

export function slotsOf(list: readonly Ranked[], rows: number, relevant: ReadonlySet<number>): Slot[] {
  const shown = list.slice(0, rows);
  const first = list.find((r) => relevant.has(r.chunk));
  if (first && first.rank > rows) shown[rows - 1] = first;
  return shown.map((r, row) => ({ chunk: r.chunk, rank: r.rank, score: r.score, row }));
}

export function sourcesOf(run: Run, list: ListId): ListId[] {
  if (list === "fused") return ["keyword", "vector"];
  if (list === "reranked") return [run.settings.search === "hybrid" ? "fused" : run.settings.search];
  return [];
}

export function cutAfter(run: Run, list: ListId): number | null {
  if (list === finalList(run)) return run.settings.k;
  if (run.settings.rerank && sourcesOf(run, "reranked").includes(list)) return Math.max(run.settings.candidates, run.settings.k);
  return null;
}
