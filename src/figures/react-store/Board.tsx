import { Fragment, type ReactNode } from "react";
import { Compare, PatchLine } from "./Compare.tsx";
import { History, LABELS, WORDS } from "./History.tsx";
import { CELL_AFTER, HEADER, branchY, edgeToward, storeBox, type Layout, type Plan, type Pulse } from "./layout.ts";
import { STORES, verdictOf, type Column, type Held, type Row, type Snapshot, type StoreName } from "./log.ts";
import type { Mistake } from "./broken.ts";
import { LINES, readsOf } from "./Rows.tsx";

interface BoardProps {
  readonly snapshot: Snapshot;
  readonly layout: Layout;
  readonly plan: Plan;
  readonly mistake: Mistake | null;
  readonly onPart: (part: string | null) => void;
}

const wire = ({ y0, y1 }: Pick<Pulse, "y0" | "y1">, { busX, nameX }: Layout) => `M${busX} ${y0}V${y1}H${nameX - 5}`;

function HeldText({ held, x, y, field, ...timed }: { held: Held; x: number; y: number; field: string | null; "data-t"?: number; "data-until"?: number }) {
  return (
    <text className="rs-held" x={x} y={y} {...timed}>
      <tspan className="rs-ref">{`#${held.ref} `}</tspan>
      {held.fields.map(([key, value], k) => (
        <Fragment key={key}>
          {k === 0 ? "{" : ", "}
          <tspan className={key === field ? "is-changed" : undefined}>{`${key}: ${value}`}</tspan>
        </Fragment>
      ))}
      {"}"}
    </text>
  );
}

interface StoreProps {
  readonly name: StoreName;
  readonly column: Column;
  readonly old: Column | undefined;
  readonly layout: Layout;
  readonly commit: number;
}

function StoreLine({ name, column, old, layout, commit }: StoreProps) {
  const box = storeBox(layout, name);
  const top = layout.stores[name];
  const mine = column.patch?.store === name ? column.patch : null;
  const stacked = !layout.narrow && !layout.compact;
  const x = stacked ? 9 : 61;
  const y = top + (stacked ? layout.readsDy : layout.nameDy);
  const now = column.held?.[name];
  const before = mine && old?.held ? old.held[name] : null;
  return (
    <g className="rs-store">
      <rect className="rs-store-box" x="0.5" y={box.y + 0.5} width={layout.storeW - 1} height={box.height - 1} rx="2" />
      <text className="rs-name" x="9" y={top + layout.nameDy}>
        {name}
      </text>
      {before && <HeldText key={`${column.id}old`} held={before} x={x} y={y} field={null} data-until={commit} />}
      {now && <HeldText key={column.id} held={now} x={x} y={y} field={mine && !mine.same ? mine.field : null} data-t={mine ? commit : undefined} />}
      {mine && <PatchLine key={`${column.id}patch`} patch={mine} layout={layout} y={top + layout.compareDy} />}
    </g>
  );
}

function Tracks({ layout, shared }: { layout: Layout; shared: boolean }) {
  const joined = edgeToward(layout, "profile", 0);
  return (
    <g className="rs-tracks">
      {LINES.map(({ row }) => {
        const y1 = branchY(layout, row);
        return <path key={row} d={wire({ y0: edgeToward(layout, row === "name" ? "profile" : "counter", y1), y1 }, layout)} />;
      })}
      {shared && <path className="rs-join" d={`M${layout.busX} ${branchY(layout, "whole")}V${joined}`} />}
    </g>
  );
}

function Total({ row, snapshot, layout, plan }: { row: Row } & Pick<BoardProps, "snapshot" | "layout" | "plan">) {
  const column = snapshot.columns[snapshot.columns.length - 1];
  const total = snapshot.totals[row];
  const added = column?.patch ? column.cells[row].renders : 0;
  const y = layout.rows[row] + (layout.narrow ? layout.nameDy : layout.rowH / 2 + 4);
  const at = plan.at[row] + CELL_AFTER;
  const word = (n: number): ReactNode => (
    <>
      {n}
      {layout.narrow && <tspan className="rs-label">{n === 1 ? " render" : " renders"}</tspan>}
    </>
  );
  return (
    <>
      {added > 0 && (
        <text className="rs-total" x={layout.width} y={y} textAnchor="end" data-until={at}>
          {word(total - added)}
        </text>
      )}
      <text key={column?.id} className="rs-total" x={layout.width} y={y} textAnchor="end" data-t={added > 0 ? at : undefined}>
        {word(total)}
      </text>
    </>
  );
}

export const sentence = (column: Column): string =>
  `${LABELS[column.action]}. ${LINES.map(({ row, name }) => `${name}: ${WORDS[verdictOf(column, row)]}`).join(". ")}.`;

export function Board({ snapshot, layout, plan, mistake, onPart }: BoardProps) {
  const { columns, prior } = snapshot;
  const column = columns[columns.length - 1];
  const old = columns[columns.length - 2];
  const { width, height, rowH, compareDy, nameX, nameDy, readsX, readsDy } = layout;
  if (!column) return null;
  const wires = plan.pulses.map((pulse, k) => ({ pulse, k })).sort((a, b) => Number(b.pulse.foreign) - Number(a.pulse.foreign));

  return (
    <svg className="rs-board" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMinYMin meet" role="img" aria-label={sentence(column)}>
      <text className="rs-label" x={layout.beforeX + layout.boxW / 2} y={HEADER - 6} textAnchor="middle">
        before
      </text>
      <text className="rs-label" x={layout.nowX + layout.boxW / 2} y={HEADER - 6} textAnchor="middle">
        now
      </text>
      {!layout.narrow && (
        <text className="rs-label" x={width} y={HEADER - 6} textAnchor="end">
          renders
        </text>
      )}
      <Tracks layout={layout} shared={mistake === "shared-listeners"} />
      {wires.map(({ pulse, k }) => (
        <path key={`${column.id}${pulse.row}`} className={`rs-wire${pulse.foreign ? " is-foreign" : ""}`} data-wire={k} pathLength={1} d={wire(pulse, layout)} />
      ))}
      {STORES.map((name) => (
        <StoreLine key={name} name={name} column={column} old={old} layout={layout} commit={plan.commit} />
      ))}
      {LINES.map(({ row, name, part }) => {
        const top = layout.rows[row];
        const check = column.cells[row].check;
        const was = prior[row];
        const woken = column.patch !== null && check !== null;
        const y = top + compareDy;
        return (
          <g key={row} className="rs-line" data-row={row} onPointerEnter={() => onPart(part)} onPointerLeave={() => onPart(null)}>
            <rect className="rs-reach" x={nameX - 5} y={top} width={width - nameX + 5} height={rowH} />
            <circle className="rs-port" cx={nameX - 4} cy={branchY(layout, row)} r="2" />
            <text className="rs-name" x={nameX + 4} y={top + nameDy}>
              {name}
            </text>
            <text className="rs-reads" x={readsX + 4} y={top + readsDy}>
              {readsOf(row, mistake)}
            </text>
            {was && <Compare key={`${column.id}was`} check={was} verdict="old" layout={layout} y={y} until={woken ? plan.at[row] : undefined} />}
            {check && <Compare key={column.id} check={check} verdict={verdictOf(column, row)} layout={layout} y={y} from={column.patch ? plan.at[row] : undefined} />}
            <Total row={row} snapshot={snapshot} layout={layout} plan={plan} />
          </g>
        );
      })}
      <History columns={columns} layout={layout} plan={plan} />
      {plan.pulses.map((pulse, k) => (
        <circle key={`${column.id}${pulse.row}`} className="rs-pulse" data-pulse={k} r="3.5" />
      ))}
    </svg>
  );
}
