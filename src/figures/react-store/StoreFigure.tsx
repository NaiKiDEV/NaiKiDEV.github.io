import { useEffect, useMemo, useState, useSyncExternalStore, type ComponentType } from "react";
import { setFocus, useFigureState } from "../kit/flags";
import { useReducedMotion } from "../kit/tape/useTape.ts";
import { MISTAKES } from "./broken.ts";
import { EMPTY_SNAPSHOT, type Action, type Cell, type Log, type Row, type Snapshot } from "./log.ts";
import { FIGURE, SCRIPT, createRig, perform, type Rig } from "./rig.ts";
import { CountRow, NameRow, PairRow, WholeRow } from "./Rows.tsx";
import "../figures.css";
import "./react-store.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

interface Control {
  readonly action: Action;
  readonly label: string;
  readonly part: string | null;
}

interface Line {
  readonly row: Row;
  readonly part: string | null;
  readonly View: ComponentType<{ rig: Rig }>;
}

const CONTROLS: readonly Control[] = [
  { action: "+1", label: "count + 1", part: "increment" },
  { action: "step", label: "step", part: null },
  { action: "same", label: "same count", part: "skip" },
  { action: "name", label: "rename", part: null },
];

const LINES: readonly Line[] = [
  { row: "count", part: "count", View: CountRow },
  { row: "pair", part: "shallow", View: PairRow },
  { row: "whole", part: "copy", View: WholeRow },
  { row: "name", part: null, View: NameRow },
];

const START = 500;
const GAP = 520;
const REDUCED_GAP = 30;

function useLog(log: Log): Snapshot {
  return useSyncExternalStore(log.subscribe, log.read, () => EMPTY_SNAPSHOT);
}

function cellText({ renders, capped }: Cell): string {
  if (renders === 0) return "";
  if (capped) return `${renders}+`;
  return renders > 1 ? String(renders) : "";
}

function cellLabel(action: Action, { renders, wakes, capped }: Cell): string {
  const what = renders > 0 ? `${renders}${capped ? "+" : ""} rendered` : wakes > 0 ? "woken" : "idle";
  return `${action}: ${what}`;
}

function Cells({ log, row }: { log: Log; row: Row }) {
  const { columns, totals } = useLog(log);
  return (
    <span className="rs-cells">
      {columns.map((column) => {
        const cell = column.cells[row];
        const state = cell.renders > 0 ? "is-render" : cell.wakes > 0 ? "is-wake" : "is-idle";
        return (
          <span
            key={column.id}
            className={`rs-cell ${state}${cell.wakes > 0 ? " has-wake" : ""}`}
            data-action={column.action}
            title={cellLabel(column.action, cell)}
          >
            {cellText(cell)}
          </span>
        );
      })}
      <span className="rs-total">{totals[row]}</span>
    </span>
  );
}

function Header({ log }: { log: Log }) {
  const { columns, stores } = useLog(log);
  return (
    <>
      <div className="rs-stores">
        {stores.map((line) => (
          <code key={line.split(" ")[0]}>{line}</code>
        ))}
      </div>
      <div className="rs-line rs-axis" aria-hidden="true">
        <span className="rs-head" />
        <span className="rs-cells">
          {columns.map((column) => (
            <span key={column.id} className="rs-cell" data-action={column.action}>
              {column.action}
            </span>
          ))}
          <span className="rs-total">renders</span>
        </span>
      </div>
    </>
  );
}

function Replay({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="rs-replay" onClick={onClick} aria-label="Replay" title="Replay">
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

export default function StoreFigure({ compact = false, flags = false }: Props) {
  const figure = useFigureState(FIGURE);
  const mistake = flags ? (MISTAKES.find((name) => figure.flags[name]) ?? null) : null;
  const reduced = useReducedMotion();
  const [run, setRun] = useState(0);
  const rig = useMemo(() => createRig(mistake), [mistake, run]);

  useEffect(() => {
    const gap = reduced ? REDUCED_GAP : GAP;
    const timers = SCRIPT.map((action, k) => window.setTimeout(() => perform(rig, action), START + k * gap));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [rig, reduced]);

  const hover = (part: string | null) => ({
    onPointerEnter: () => setFocus(FIGURE, part),
    onPointerLeave: () => setFocus(FIGURE, null),
  });

  return (
    <figure className={`fig rs${compact ? " is-compact" : ""}`} data-focus={figure.focus ?? undefined}>
      <div className="rs-bar">
        <div className="rs-actions">
          {CONTROLS.map((control) => (
            <button
              key={control.action}
              type="button"
              className="fig-button"
              data-action={control.action}
              onClick={() => perform(rig, control.action)}
              {...(control.part ? hover(control.part) : {})}
            >
              {control.label}
            </button>
          ))}
        </div>
        <Replay onClick={() => setRun((n) => n + 1)} />
      </div>
      <div className="rs-board" key={`${mistake ?? ""}|${run}`}>
        <Header log={rig.log} />
        {LINES.map(({ row, part, View }) => (
          <div key={row} className="rs-line" data-row={row} {...hover(part)}>
            <View rig={rig} />
            <Cells log={rig.log} row={row} />
          </div>
        ))}
      </div>
    </figure>
  );
}
