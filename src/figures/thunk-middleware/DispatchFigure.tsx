import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useFigureState } from "../kit/flags";
import { fakeApi } from "./api.ts";
import { DISPATCH_FIGURE, ORDERS, createRig, type Order, type Rig, type Row } from "./trace.ts";
import { DispatchTable } from "./DispatchTable.tsx";
import "../figures.css";
import "./thunk-middleware.css";

const CYCLE = ["shoes", "bags", "hats", "belts"];

const ORDER_LABELS: Record<Order, string> = {
  "thunk-first": "thunk first",
  "logger-first": "logger first",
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
      <DispatchTable rows={rows} stages={rig.stages} state={rig.getState()} />
    </figure>
  );
}
