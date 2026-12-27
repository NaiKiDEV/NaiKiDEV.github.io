import { commandQueued, is, stateChanged, type StoreEvent } from "../example/kernel/store.ts";
import type { Entry } from "../example/kernel/timeline.ts";
import { compact, phaseAt, type Derived, type Phase, type Row, type Run } from "./rows.ts";

export interface Origin {
  readonly id: number;
  readonly store: string;
  readonly event: string;
}

export interface Slip {
  readonly id: number;
  readonly store: string;
  readonly name: string;
  readonly text: string;
  readonly phase: Phase;
  readonly place: number;
  readonly origin: Origin | null;
  readonly took: number | null;
}

export interface StateRow {
  readonly key: string;
  readonly field: string;
  readonly name: string;
  readonly count: number | null;
  readonly text: string;
  readonly slot: number;
  readonly held: boolean;
  readonly changed: boolean;
}

export interface Emitted {
  readonly id: number;
  readonly name: string;
}

export interface Bench {
  readonly store: string;
  readonly waiting: readonly Slip[];
  readonly handling: Slip | null;
  readonly previous: Slip | null;
  readonly event: Emitted | null;
  readonly state: readonly StateRow[];
}

function originOf(row: Row, derived: Derived): Origin | null {
  const cause = row.parent === null ? undefined : derived.byId.get(row.parent);
  return cause && cause.kind === "event" ? { id: cause.id, store: cause.store, event: cause.name } : null;
}

function slipOf(row: Row, run: Run, cursor: number, place: number, derived: Derived): Slip {
  const phase = phaseAt(run, cursor) ?? "waiting";
  const done = phase !== "waiting" && phase !== "running";
  const took = done && run.startedAt !== null && run.settledAt !== null ? run.settledAt - run.startedAt : null;
  return { id: row.id, store: row.store, name: row.name, text: row.text, phase, place, origin: originOf(row, derived), took };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stateRows(value: unknown, order: readonly string[]): StateRow[] {
  if (!isRecord(value)) return [];
  const rows: StateRow[] = [];
  let slot = 0;
  const holding = typeof value.holding === "string" ? value.holding : null;
  const add = (row: Partial<StateRow> & Pick<StateRow, "key" | "field">, at: number): void => {
    rows.push({ name: "", count: null, text: "", held: false, changed: false, slot: at, ...row });
  };
  for (const [field, v] of Object.entries(value)) {
    if (isRecord(v)) {
      const keys = Object.keys(v);
      if (keys.length === 0) add({ key: field, field, text: "empty" }, slot);
      for (const key of keys) {
        const at = order.indexOf(key);
        add({ key: `${field}.${key}`, field, name: key, count: Number(v[key]), held: key === holding }, slot + (at < 0 ? order.length : at));
      }
      slot += order.length;
      continue;
    }
    if (Array.isArray(v)) {
      const items = v.slice(-2) as unknown[];
      if (items.length === 0) add({ key: field, field, text: "empty" }, slot);
      items.forEach((item, i) => add({ key: `${field}.${v.length - items.length + i}`, field, text: isRecord(item) && typeof item.text === "string" ? item.text : compact(item) }, slot + i));
      slot += 2;
      continue;
    }
    add({ key: field, field, text: compact(v) }, slot);
    slot += 1;
  }
  return rows;
}

function marked(rows: readonly StateRow[], before: readonly StateRow[]): StateRow[] {
  const was = new Map(before.map((row) => [row.key, row]));
  return rows.map((row) => {
    const old = was.get(row.key);
    return { ...row, changed: !old || old.count !== row.count || old.text !== row.text };
  });
}

function isOwn(e: StoreEvent, derived: Derived): boolean {
  return derived.byId.get(e.id)?.kind === "event";
}

export function benchesAt(entries: readonly Entry[], derived: Derived, cursor: number, stores: readonly string[], initial: Readonly<Record<string, unknown>>, order: readonly string[]): Bench[] {
  const entry = entries[cursor];
  const states = entry?.states ?? initial;
  const before = entries[cursor - 1]?.states ?? initial;
  return stores.map((store) => {
    const waiting: Slip[] = [];
    let handling: Slip | null = null;
    let previous: Slip | null = null;
    for (const row of derived.rows) {
      const run = row.kind === "command" && row.store === store ? derived.runs.get(row.id) : undefined;
      if (!run || run.queued > cursor) continue;
      if (phaseAt(run, cursor) === "waiting") {
        waiting.push(slipOf(row, run, cursor, waiting.length, derived));
      } else {
        previous = handling;
        handling = slipOf(row, run, cursor, 0, derived);
      }
    }
    let event: Emitted | null = null;
    for (const row of derived.rows) {
      if (row.index > cursor) break;
      if (row.kind === "event" && row.store === store) event = { id: row.id, name: row.name };
    }
    const rows = stateRows(states[store], order);
    const changing = entry?.store === store && is(entry.event, stateChanged);
    return { store, waiting, handling, previous, event, state: changing ? marked(rows, stateRows(before[store], order)) : rows };
  });
}

export function peaks(entries: readonly Entry[], order: readonly string[]): ReadonlyMap<string, number> {
  const top = new Map<string, number>();
  for (const entry of entries) {
    if (!is(entry.event, stateChanged)) continue;
    for (const row of stateRows(entry.states[entry.store], order)) {
      if (row.count !== null) top.set(`${entry.store}.${row.key}`, Math.max(top.get(`${entry.store}.${row.key}`) ?? 0, row.count));
    }
  }
  return top;
}

export function lengthOf(entry: Entry, derived: Derived): number {
  if (is(entry.event, commandQueued)) return 180;
  if (is(entry.event, stateChanged)) return 110;
  return isOwn(entry.event, derived) ? 120 : 80;
}
