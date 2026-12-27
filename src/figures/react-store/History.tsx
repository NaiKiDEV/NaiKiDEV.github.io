import { useId } from "react";
import { CELL_AFTER, HEADER, type Layout, type Plan } from "./layout.ts";
import { ROWS, STORES, verdictOf, type Action, type Column, type Row, type StoreName, type Verdict } from "./log.ts";

interface HistoryProps {
  readonly columns: readonly Column[];
  readonly layout: Layout;
  readonly plan: Plan;
}

interface MarkProps {
  readonly column: Column;
  readonly row: Row;
  readonly x: number;
  readonly y: number;
  readonly layout: Layout;
  readonly at: number | undefined;
  readonly hatch: string;
}

export const LABELS: Readonly<Record<Action, string>> = { init: "init", "+1": "+1", step: "step", same: "+0", name: "name" };

export const WORDS: Readonly<Record<Verdict, string>> = {
  idle: "not called",
  read: "read, no render",
  render: "rendered",
  wasted: "rendered with nothing changed",
  foreign: "called by the other store",
  stale: "changed, not rendered",
};

function Mark({ column, row, x, y, layout, at, hatch }: MarkProps) {
  const cell = column.cells[row];
  const verdict = verdictOf(column, row);
  const w = Math.min(layout.pitch - 5, 28);
  const h = layout.compact ? 13 : 15;
  if (verdict === "idle") return <circle className="rs-dot" cx={x} cy={y} r="1.5" data-t={at} />;
  const count = cell.renders > 1 ? `${cell.renders}${cell.capped ? "+" : ""}` : "";
  const box = { x: x - w / 2 + 0.5, y: y - h / 2 + 0.5, width: w - 1, height: h - 1, rx: 1.5 };
  return (
    <g className={`rs-mark is-${verdict}`} data-t={at}>
      <title>{`${LABELS[column.action]}: ${WORDS[verdict]}`}</title>
      <rect {...box} />
      {verdict === "wasted" && !count && <rect {...box} className="rs-over" fill={`url(#${hatch})`} />}
      {count && (
        <text x={x} y={y + 4} textAnchor="middle">
          {count}
        </text>
      )}
    </g>
  );
}

function Ref({ column, name, x, y, at }: { column: Column; name: StoreName; x: number; y: number; at: number | undefined }) {
  const { patch, held } = column;
  if (!held || (patch && patch.store !== name)) return <circle className="rs-dot" cx={x} cy={y} r="1.5" />;
  return (
    <text className={`rs-number${patch?.same ? " is-same" : ""}`} x={x} y={y + 4} textAnchor="middle" data-t={at}>
      {`#${held[name].ref}`}
    </text>
  );
}

export function History({ columns, layout, plan }: HistoryProps) {
  const id = useId();
  const { historyX, pitch, slots, compareDy, height } = layout;
  const last = columns[columns.length - 1];
  const first = Math.max((last?.id ?? 0) - slots + 1, 0);
  return (
    <>
      <defs>
        <clipPath id={`${id}clip`}>
          <rect x={historyX} y="0" width={pitch * slots} height={height} />
        </clipPath>
        <pattern id={`${id}hatch`} width="5" height="5" patternUnits="userSpaceOnUse">
          <path className="rs-hatch-line" d="M-1 6L6 -1" />
        </pattern>
      </defs>
      <g clipPath={`url(#${id}clip)`}>
        <g className="rs-history" style={{ transform: `translateX(${-first * pitch}px)` }}>
          {columns
            .filter((column) => column.id >= first - 1)
            .map((column) => {
              const x = historyX + (column.id + 0.5) * pitch;
              const live = column === last && column.patch !== null;
              return (
                <g key={column.id}>
                  <text className="rs-label" x={x} y={HEADER - 6} textAnchor="middle">
                    {LABELS[column.action]}
                  </text>
                  {STORES.map((name) => (
                    <Ref key={name} column={column} name={name} x={x} y={layout.stores[name] + compareDy} at={live ? plan.commit : undefined} />
                  ))}
                  {ROWS.map((row) => (
                    <Mark
                      key={row}
                      column={column}
                      row={row}
                      x={x}
                      y={layout.rows[row] + compareDy}
                      layout={layout}
                      at={live && column.cells[row].wakes > 0 ? plan.at[row] + CELL_AFTER : undefined}
                      hatch={`${id}hatch`}
                    />
                  ))}
                </g>
              );
            })}
        </g>
      </g>
    </>
  );
}
