import type { CSSProperties } from "react";
import { setFocus } from "../kit/flags";
import type { AppAction, State } from "./by-hand.ts";
import { DISPATCH_FIGURE, SLOTS, type CellKind, type Row, type Stage } from "./trace.ts";

interface Props {
  readonly rows: readonly Row[];
  readonly stages: readonly Stage[];
  readonly state: State;
}

const STEP = 110;
const NESTED = 260;

const PARTS: Partial<Record<CellKind, string>> = {
  called: "call",
  next: "pass",
  reduced: "reducer",
  same: "reducer",
};

const TARGETS: Readonly<Record<string, number>> = {
  "filter/set": 0,
  "products/loading": 1,
  "products/loaded": 2,
  "products/failed": 3,
} satisfies Record<AppAction["type"], number>;

const FIELDS: readonly { readonly name: string; readonly read: (state: State) => string }[] = [
  { name: "filter", read: (state) => state.filter.category },
  { name: "loading", read: (state) => String(state.products.loading) },
  { name: "items", read: ({ products }) => (products.items[0] ? `${products.items.length} ${products.items[0].category}` : "none") },
  { name: "error", read: ({ products }) => products.error?.split(":")[0] ?? "none" },
];

const vars = (values: Readonly<Record<string, string | number>>) => values as CSSProperties;

const hover = (part: string | undefined) =>
  part
    ? {
        onPointerEnter: () => setFocus(DISPATCH_FIGURE, part),
        onPointerLeave: () => setFocus(DISPATCH_FIGURE, null),
      }
    : {};

function Cells({ row, stages }: { row: Row | null; stages: readonly Stage[] }) {
  return stages.map((stage, i) => {
    const cell = row?.cells[stage];
    const through = stages.slice(i + 1).some((next) => row?.cells[next]);
    return (
      <span
        key={stage}
        role="cell"
        className={`thk-cell${cell ? ` is-${cell.kind}` : ""}${through ? " is-through" : ""}`}
        style={vars({ "--step": i + 1 })}
        {...hover(cell ? PARTS[cell.kind] : undefined)}
      >
        {cell && <span>{cell.text}</span>}
      </span>
    );
  });
}

function Entry({ row, index, rows, stages }: { row: Row; index: number; rows: readonly Row[]; stages: readonly Stage[] }) {
  const parent = rows.findIndex((other) => other.id === row.parent);
  const reached = stages.some((stage) => row.cells[stage]);
  return (
    <div
      role="row"
      className={`thk-row${row.fn ? " is-fn" : ""}${row.depth > 0 ? " is-child" : ""}${reached ? " is-sent" : ""}`}
      style={vars({ "--depth": row.depth, "--delay": `${row.nested ? NESTED : 0}ms`, "--up": index - parent })}
    >
      <span role="cell" className="thk-label" {...hover(row.depth > 0 ? "top" : undefined)}>
        <code>{row.label}</code>
        {row.note && <span className="thk-note">{row.note}</span>}
      </span>
      <Cells row={row} stages={stages} />
    </div>
  );
}

export function DispatchTable({ rows, stages, state }: Props) {
  const columns = ["minmax(0, 1fr)", ...stages.map((stage) => (stage === "reducer" ? "var(--thk-wide)" : "var(--thk-gate)"))].join(" ");
  const last = rows.findLastIndex((row) => row.change !== null);
  const latest = rows[last];
  const change = latest?.change ?? null;
  const landing = (latest?.nested ? NESTED : 0) + STEP * 6;

  return (
    <div className="thk-board" style={vars({ "--thk-columns": columns, "--thk-step": `${STEP}ms`, "--thk-slots": SLOTS })}>
      <div className="thk-gates" aria-hidden="true">
        <span />
        {stages.map((stage) => (
          <span key={stage} />
        ))}
      </div>
      <div className="thk-trace" role="table" aria-label="Dispatched values">
        <div className="thk-row thk-head" role="row">
          <span role="columnheader">dispatched</span>
          {stages.map((stage) => (
            <span key={stage} role="columnheader">
              {stage}
            </span>
          ))}
        </div>
        {rows.map((row, index) => (
          <Entry key={row.id} row={row} index={index} rows={rows} stages={stages} />
        ))}
        {Array.from({ length: Math.max(0, SLOTS - rows.length) }, (_, index) => (
          <div key={`blank-${index}`} role="row" className="thk-row is-blank" aria-hidden="true">
            <span className="thk-label" />
            <Cells row={null} stages={stages} />
          </div>
        ))}
      </div>
      {latest && change && change.before !== change.after && (
        <i key={latest.id} className={`thk-token is-to-${TARGETS[latest.label]}`} style={vars({ "--row": SLOTS - last, "--delay": `${landing - STEP * 3}ms` })} />
      )}
      <dl className="thk-state" aria-label="State">
        {FIELDS.map(({ name, read }) => {
          const before = change ? read(change.before) : null;
          const now = change ? read(change.after) : read(state);
          const changed = before !== null && before !== now;
          return (
            <div key={name}>
              <dt>{name}</dt>
              <dd key={changed ? latest.id : "same"} className={changed ? "is-changed" : undefined} style={vars({ "--delay": `${landing}ms` })}>
                {changed && <s aria-hidden="true">{before}</s>}
                <b>{now}</b>
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
