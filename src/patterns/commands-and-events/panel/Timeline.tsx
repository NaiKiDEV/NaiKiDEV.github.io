import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from "react";
import { is, stateChanged, type Command } from "../example/kernel/store";
import type { Entry, Timeline as Recorder } from "../example/kernel/timeline";
import { useSession } from "../preview/session";
import { chainOf, compact, derive, phaseAt, type Derived, type Phase, type Row } from "./rows";
import "./panel.css";

const STORES = ["cart", "stock", "notices"] as const;
const NONE: readonly Entry[] = [];
const subscribeNothing = (): (() => void) => () => undefined;

interface Point {
  readonly states: Readonly<Record<string, unknown>>;
  readonly waiting: Readonly<Record<string, number>>;
  readonly running: Readonly<Record<string, Command | null>>;
  readonly entry: Entry | null;
}

function useEntries(timeline: Recorder | null): readonly Entry[] {
  return useSyncExternalStore(timeline?.subscribe ?? subscribeNothing, timeline?.entries ?? (() => NONE), () => NONE);
}

function pointAt(entries: readonly Entry[], cursor: number, initial: Readonly<Record<string, unknown>>): Point {
  const entry = entries[cursor] ?? null;
  if (entry) return { states: entry.states, waiting: entry.waiting, running: entry.running, entry };
  return { states: initial, waiting: {}, running: {}, entry: null };
}

function statusText(phase: Phase, row: Row, derived: Derived): string {
  const run = derived.runs.get(row.id);
  if (phase === "waiting" && run && run.ahead > 0) return `waiting, ${run.ahead} ahead`;
  if (phase === "handled" && run?.startedAt != null && run.settledAt != null) return `handled in ${Math.round(run.settledAt - run.startedAt)} ms`;
  return phase;
}

function Lane({ store, point }: { readonly store: string; readonly point: Point }) {
  const running = point.running[store] ?? null;
  const waiting = point.waiting[store] ?? 0;
  return (
    <li className={`tl-lane s-${store}${running ? " is-busy" : ""}`}>
      <span className="tl-lane-name">{store}</span>
      <span className="tl-lane-now">{running ? running.name : "idle"}</span>
      <span className={waiting > 0 ? "tl-waiting is-on" : "tl-waiting"}>{waiting > 0 ? `${waiting} waiting` : "none waiting"}</span>
    </li>
  );
}

interface RowProps {
  readonly row: Row;
  readonly derived: Derived;
  readonly cursor: number;
  readonly selected: boolean;
  readonly inChain: boolean | null;
  readonly onPick: (id: number) => void;
}

function TimelineRow({ row, derived, cursor, selected, inChain, onPick }: RowProps) {
  const phase = row.kind === "command" ? phaseAt(derived.runs.get(row.id), cursor) : null;
  const future = row.index > cursor;
  const classes = [
    "tl-row",
    `k-${row.kind}`,
    `s-${row.store}`,
    phase ? `p-${phase}` : "",
    row.failed ? "p-failed" : "",
    future ? "is-future" : "",
    selected ? "is-selected" : "",
    inChain === false ? "is-off" : "",
    inChain === true ? "is-chain" : "",
  ];
  const style = { "--depth": row.depth } as CSSProperties;
  return (
    <li className={classes.filter(Boolean).join(" ")} style={style} data-row={row.id}>
      <button type="button" aria-pressed={selected} onClick={() => onPick(row.id)}>
        <span className="tl-store">{row.store}</span>
        <span className="tl-what">
          {row.kind !== "state" && <span className="tl-name">{row.name}</span>}
          {row.text && <span className="tl-text">{row.text}</span>}
        </span>
        <span className="tl-status">{phase ? statusText(phase, row, derived) : row.kind === "event" ? "event" : ""}</span>
      </button>
    </li>
  );
}

function changedKeys(entry: Entry | null, store: string): ReadonlySet<string> {
  if (!entry || entry.store !== store || !is(entry.event, stateChanged)) return new Set();
  const { prev, next } = entry.event.data as { prev: Record<string, unknown>; next: Record<string, unknown> };
  return new Set(Object.keys(next).filter((key) => prev[key] !== next[key]));
}

function StateView({ store, value, changed }: { readonly store: string; readonly value: unknown; readonly changed: ReadonlySet<string> }) {
  const fields = value !== null && typeof value === "object" ? Object.entries(value) : [["", value] as const];
  return (
    <section className={`tl-store-state s-${store}${changed.size > 0 ? " is-changed" : ""}`}>
      <h3>{store}</h3>
      <dl>
        {fields.map(([key, v]) => (
          <div key={key} className={changed.has(key) ? "is-changed" : undefined}>
            <dt>{key}</dt>
            <dd>{compact(v)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default function Timeline() {
  const session = useSession();
  const timeline = session?.timeline ?? null;
  const entries = useEntries(timeline);
  const derived = useMemo(() => derive(entries), [entries]);
  const [picked, setPicked] = useState<number | null>(null);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => setPicked(null), [timeline]);

  const selectedRow = picked === null ? undefined : derived.byId.get(picked);
  const live = !selectedRow;
  const cursor = selectedRow ? selectedRow.index : entries.length - 1;
  const point = pointAt(entries, cursor, timeline?.initial() ?? {});
  const chain = useMemo(() => (selectedRow ? chainOf(derived, selectedRow.id) : null), [derived, selectedRow]);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (live) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    el.querySelector(`[data-row="${picked}"]`)?.scrollIntoView({ block: "nearest" });
  }, [entries, live, picked]);

  function pick(id: number): void {
    setPicked((current) => (current === id ? null : id));
  }

  function move(event: KeyboardEvent<HTMLOListElement>): void {
    if (event.key === "Escape") {
      setPicked(null);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const at = selectedRow ? derived.rows.indexOf(selectedRow) : derived.rows.length;
    const next = derived.rows[Math.min(Math.max(at + (event.key === "ArrowDown" ? 1 : -1), 0), derived.rows.length - 1)];
    if (next) setPicked(next.id);
    list.current?.querySelector<HTMLButtonElement>(`[data-row="${next?.id}"] button`)?.focus({ preventScroll: true });
  }

  const stores = Object.keys(point.states).length > 0 ? Object.keys(point.states) : [...STORES];

  return (
    <div className={`tl${live ? " is-live" : " is-scrubbed"}`}>
      <ul className="tl-lanes" aria-label="Queues">
        {stores.map((store) => (
          <Lane key={store} store={store} point={point} />
        ))}
      </ul>
      <ol className="tl-list" ref={list} aria-label="Timeline" onKeyDown={move}>
        {derived.rows.map((row) => (
          <TimelineRow
            key={row.id}
            row={row}
            derived={derived}
            cursor={cursor}
            selected={row === selectedRow}
            inChain={chain ? chain.has(row.id) : null}
            onPick={pick}
          />
        ))}
      </ol>
      <div className="tl-state">
        <div className="tl-state-bar">
          <span className="tl-state-at">{selectedRow ? `State after ${selectedRow.kind === "state" ? `${selectedRow.store} changed` : selectedRow.name}` : "State now"}</span>
          <button type="button" className="tl-live" disabled={live} onClick={() => setPicked(null)}>
            Back to now
          </button>
        </div>
        <div className="tl-states">
          {stores.map((store) => (
            <StateView key={store} store={store} value={point.states[store]} changed={changedKeys(point.entry, store)} />
          ))}
        </div>
      </div>
    </div>
  );
}
