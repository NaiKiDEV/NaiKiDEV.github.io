import { gapFor, type Spacing } from "../../../pattern-kit/spread.ts";
import type { Entry } from "../example/kernel/timeline.ts";
import type { Derived } from "./rows.ts";

export interface Run {
  readonly id: number;
  readonly lane: number;
  readonly name: string;
  readonly queued: number;
  readonly started: number | null;
  readonly settled: number | null;
  readonly failed: boolean;
  readonly named: boolean;
  readonly level: number;
}

export interface Mark {
  readonly id: number;
  readonly lane: number;
  readonly at: number;
  readonly failed: boolean;
}

export interface Wire {
  readonly id: number;
  readonly fromLane: number;
  readonly toLane: number;
  readonly at: number;
  readonly to: number;
  readonly level: number;
}

export interface StripModel {
  readonly xs: readonly number[];
  readonly runs: readonly Run[];
  readonly events: readonly Mark[];
  readonly changes: readonly Mark[];
  readonly wires: readonly Wire[];
  readonly width: number;
}

export interface StripScale {
  readonly step: number;
  readonly perMs: number;
  readonly char: number;
}

const QUIET_MS = 14;
const BUSY_CAP = 160;
const IDLE_CAP = 14;
const LEVELS = 3;

function positions(entries: readonly Entry[], scale: StripScale): number[] {
  const busy: Spacing = { ...scale, quiet: QUIET_MS, cap: BUSY_CAP };
  const idle: Spacing = { ...busy, cap: IDLE_CAP };
  let x = 0;
  return entries.map((entry, i) => {
    const last = entries[i - 1];
    const works = last ? Object.values(last.running).some((c) => c !== null) : false;
    x += scale.step + (last ? gapFor(entry.at - last.at, works ? busy : idle).gap : 0);
    return x;
  });
}

export function buildStrip(entries: readonly Entry[], derived: Derived, stores: readonly string[], scale: StripScale): StripModel {
  const xs = positions(entries, scale);
  const x = (index: number): number => xs[index] ?? 0;
  const runs: Run[] = [];
  const events: Mark[] = [];
  const changes: Mark[] = [];
  const wires: Wire[] = [];
  const ends = stores.map(() => -Infinity);
  for (const row of derived.rows) {
    const lane = stores.indexOf(row.store);
    const at = x(row.index);
    if (row.kind !== "command") {
      (row.kind === "event" ? events : changes).push({ id: row.id, lane, at, failed: row.failed });
      continue;
    }
    const run = derived.runs.get(row.id);
    if (!run) continue;
    const started = run.started === null ? null : x(run.started);
    const labelAt = started ?? at;
    const named = labelAt > (ends[lane] ?? 0);
    if (named) ends[lane] = labelAt + row.name.length * scale.char + 8;
    const level = Math.min(Math.max(run.ahead - 1, 0), LEVELS - 1);
    runs.push({ level, id: row.id, lane, name: row.name, queued: at, started, settled: run.settled === null ? null : x(run.settled), failed: run.status === "failed" || run.status === "invalid", named });
    const cause = row.parent === null ? undefined : derived.byId.get(row.parent);
    if (cause) wires.push({ id: row.id, fromLane: stores.indexOf(cause.store), toLane: lane, at: x(cause.index), to: at, level });
  }
  return { xs, runs, events, changes, wires, width: (xs.at(-1) ?? 0) + scale.step * 2 };
}

export function nearest(model: StripModel, derived: Derived, stores: readonly string[], x: number, lane: number): number | null {
  let best: number | null = null;
  let closest = Infinity;
  for (const row of derived.rows) {
    const run = derived.runs.get(row.id);
    const from = model.xs[row.index] ?? 0;
    const to = run ? (model.xs[run.settled ?? row.index] ?? from) : from;
    const across = x < from ? from - x : x > to ? x - to : 0;
    const distance = across + Math.abs(stores.indexOf(row.store) - lane) * 14 + (run && across === 0 ? 3 : 0);
    if (distance >= closest) continue;
    closest = distance;
    best = row.id;
  }
  return best;
}
