import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { setFocus, useFigureState } from "../kit/flags";
import { fakeApi } from "./api.ts";
import { DISPATCH_FIGURE, ORDERS, SLOTS, createRig, type CellKind, type Order, type Rig, type Row, type Stage } from "./trace.ts";
import "../figures.css";
import "./thunk-middleware.css";

const CYCLE = ["shoes", "bags", "hats", "belts"];

const ORDER_LABELS: Record<Order, string> = {
  "thunk-first": "thunk first",
  "logger-first": "logger first",
};

const PARTS: Partial<Record<CellKind, string>> = {
  called: "call",
  next: "pass",
  reduced: "reducer",
  same: "reducer",
};

const SCRIPT: readonly { readonly at: number; readonly run: (rig: Rig) => void }[] = [
  { at: 400, run: (rig) => rig.dispatchThunk(rig.getState().filter.category) },
  { at: 1900, run: (rig) => rig.dispatchAction("bags") },
  { at: 2500, run: (rig) => rig.dispatchThunk("bags") },
];

const api = fakeApi((ms) => new Promise<void>((resolve) => window.setTimeout(resolve, ms)));

const EMPTY: readonly Row[] = [];

function nextCategory(rig: Rig): string {
  const current = rig.getState().filter.category;
  return CYCLE[(CYCLE.indexOf(current) + 1) % CYCLE.length];
}

function Replay({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="thk-replay" onClick={onClick} aria-label="Replay" title="Replay">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path
          d="M8 3a5 5 0 1 1-4.6 3M3 2.5v3.8h3.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

export default function DispatchFigure() {
  const figure = useFigureState(DISPATCH_FIGURE);
  const [order, setOrder] = useState<Order>("thunk-first");
  const [run, setRun] = useState(0);
  const rig = useMemo(() => createRig(order, { api }), [order, run]);
  const rows = useSyncExternalStore(rig.subscribe, rig.rows, () => EMPTY);

  useEffect(() => {
    const timers = SCRIPT.map((step) => window.setTimeout(() => step.run(rig), step.at));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [rig]);

  const hover = (part: string | undefined) =>
    part
      ? {
          onPointerEnter: () => setFocus(DISPATCH_FIGURE, part),
          onPointerLeave: () => setFocus(DISPATCH_FIGURE, null),
        }
      : {};

  const columns = ["minmax(0, 1fr)", ...rig.stages.map((stage) => (stage === "reducer" ? "var(--thk-wide)" : "var(--thk-cell)"))];
  const blanks = Math.max(0, SLOTS - rows.length);

  const cells = (row: Row | null) =>
    rig.stages.map((stage: Stage) => {
      const cell = row?.cells[stage];
      return (
        <span key={stage} role="cell" className={`thk-cell${cell ? ` is-${cell.kind}` : ""}`} {...hover(cell ? PARTS[cell.kind] : undefined)}>
          {cell?.text ?? ""}
        </span>
      );
    });

  return (
    <figure className="fig thk thk-dispatch" data-focus={figure.focus ?? undefined}>
      <div className="thk-bar">
        <div className="thk-actions">
          <button type="button" className="fig-button" onClick={() => rig.dispatchAction(nextCategory(rig))}>
            Dispatch an action
          </button>
          <button type="button" className="fig-button" onClick={() => rig.dispatchThunk(rig.getState().filter.category)}>
            Dispatch a thunk
          </button>
        </div>
        <div className="thk-tabs" role="group" aria-label="Middleware order">
          {(Object.keys(ORDERS) as Order[]).map((key) => (
            <button key={key} type="button" className="thk-tab" aria-pressed={order === key} onClick={() => setOrder(key)}>
              {ORDER_LABELS[key]}
            </button>
          ))}
        </div>
        <Replay onClick={() => setRun((count) => count + 1)} />
      </div>
      <div
        className="thk-trace"
        role="table"
        aria-label="Dispatched values"
        style={{ "--thk-columns": columns.join(" ") } as CSSProperties}
      >
        <div className="thk-row thk-head" role="row">
          <span role="columnheader">dispatched</span>
          {rig.stages.map((stage) => (
            <span key={stage} role="columnheader">
              {stage}
            </span>
          ))}
        </div>
        {rows.map((row) => (
          <div
            key={row.id}
            role="row"
            className={`thk-row${row.fn ? " is-fn" : ""}${row.depth > 0 ? " is-child" : ""}`}
            style={{ "--depth": row.depth } as CSSProperties}
          >
            <span role="cell" className="thk-label" {...hover(row.depth > 0 ? "top" : undefined)}>
              <code>{row.label}</code>
              {row.note && <span className="thk-note">{row.note}</span>}
            </span>
            {cells(row)}
          </div>
        ))}
        {Array.from({ length: blanks }, (_, index) => (
          <div key={`blank-${index}`} role="row" className="thk-row is-blank" aria-hidden="true">
            <span className="thk-label" />
            {cells(null)}
          </div>
        ))}
      </div>
    </figure>
  );
}
