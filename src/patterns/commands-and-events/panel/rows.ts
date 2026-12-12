import { commandQueued, commandSettled, commandStarted, eventFailed, is, stateChanged, type Status } from "../example/kernel/store";
import type { Entry } from "../example/kernel/timeline";

export type RowKind = "command" | "event" | "state";

export interface Row {
  readonly id: number;
  readonly kind: RowKind;
  readonly store: string;
  readonly name: string;
  readonly text: string;
  readonly parent: number | null;
  readonly depth: number;
  readonly index: number;
  readonly at: number;
  readonly failed: boolean;
}

export interface Run {
  readonly queued: number;
  readonly ahead: number;
  readonly started: number | null;
  readonly settled: number | null;
  readonly status: Status | null;
  readonly startedAt: number | null;
  readonly settledAt: number | null;
}

export type Phase = "waiting" | "running" | Status;

export interface Derived {
  readonly rows: readonly Row[];
  readonly runs: ReadonlyMap<number, Run>;
  readonly children: ReadonlyMap<number, readonly number[]>;
  readonly byId: ReadonlyMap<number, Row>;
}

const MAX_TEXT = 90;

function isPlain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function compact(value: unknown): string {
  if (value === undefined || value === null) return "none";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.length === 0 ? "empty" : value.map(compact).join(", ");
  if (isPlain(value)) {
    const parts = Object.entries(value).map(([k, v]) => (isPlain(v) || Array.isArray(v) ? `${k} (${compact(v)})` : `${k} ${compact(v)}`));
    return parts.length === 0 ? "empty" : parts.join(", ");
  }
  return String(value);
}

function clip(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 3)}...` : text;
}

export function changes(prev: unknown, next: unknown): string[] {
  if (!isPlain(prev) || !isPlain(next)) return [`${compact(prev)} to ${compact(next)}`];
  const keys = [...new Set([...Object.keys(prev), ...Object.keys(next)])];
  return keys.flatMap((key) => {
    const a = prev[key];
    const b = next[key];
    if (a === b) return [];
    if (isPlain(a) && isPlain(b)) return changes(a, b).map((c) => `${key}.${c}`);
    if (Array.isArray(a) && Array.isArray(b)) return [`${key} ${a.length} to ${b.length} items`];
    return [`${key} ${compact(a)} to ${compact(b)}`];
  });
}

function stateText(prev: unknown, next: unknown): string {
  const diff = changes(prev, next);
  if (diff.length > 0) return clip(diff.join(", "));
  if (!isPlain(next)) return clip(compact(next));
  const same = Object.entries(next).filter(([key, value]) => isPlain(prev) && prev[key] !== value);
  return clip(same.map(([key, value]) => `${key} ${compact(value)}`).join(", "));
}

function payload(data: unknown): string {
  return data === undefined ? "" : clip(compact(data));
}

export function derive(entries: readonly Entry[]): Derived {
  const rows: Row[] = [];
  const runs = new Map<number, Run>();
  const children = new Map<number, number[]>();
  const byId = new Map<number, Row>();

  function add(row: Omit<Row, "depth">): void {
    const parent = row.parent === null ? undefined : byId.get(row.parent);
    const full: Row = { ...row, depth: parent ? parent.depth + 1 : 0 };
    rows.push(full);
    byId.set(full.id, full);
    if (parent) children.set(parent.id, [...(children.get(parent.id) ?? []), full.id]);
  }

  function update(id: number, patch: Partial<Run>): void {
    const run = runs.get(id);
    if (run) runs.set(id, { ...run, ...patch });
  }

  entries.forEach((entry, index) => {
    const { event: e, store, at } = entry;
    const base = { store, index, at, failed: false };
    if (is(e, commandQueued)) {
      const c = e.data;
      add({ ...base, id: c.id, kind: "command", name: c.name, text: payload(c.data), parent: c.causedBy });
      const ahead = (entry.waiting[store] ?? 1) - 1 + (entry.running[store] ? 1 : 0);
      runs.set(c.id, { queued: index, ahead, started: null, settled: null, status: null, startedAt: null, settledAt: null });
    } else if (is(e, commandStarted)) {
      update(e.data.id, { started: index, startedAt: at });
    } else if (is(e, commandSettled)) {
      update(e.data.command.id, { settled: index, settledAt: at, status: e.data.status });
    } else if (is(e, stateChanged)) {
      add({ ...base, id: e.id, kind: "state", name: "state", text: stateText(e.data.prev, e.data.next), parent: e.causedBy });
    } else if (is(e, eventFailed)) {
      add({ ...base, id: e.id, kind: "event", name: `${e.data.event.def.name} failed`, text: "", parent: e.causedBy, failed: true });
    } else {
      add({ ...base, id: e.id, kind: "event", name: e.def.name, text: payload(e.data), parent: e.causedBy });
    }
  });

  return { rows, runs, children, byId };
}

export function phaseAt(run: Run | undefined, cursor: number): Phase | null {
  if (!run) return null;
  if (run.settled !== null && run.settled <= cursor && run.status) return run.status;
  if (run.started !== null && run.started <= cursor) return "running";
  return "waiting";
}

export function chainOf(derived: Derived, id: number): Set<number> {
  const chain = new Set<number>();
  for (let row = derived.byId.get(id); row; row = row.parent === null ? undefined : derived.byId.get(row.parent)) {
    chain.add(row.id);
  }
  const down = [id];
  while (down.length > 0) {
    const next = down.pop() ?? 0;
    chain.add(next);
    down.push(...(derived.children.get(next) ?? []));
  }
  return chain;
}
