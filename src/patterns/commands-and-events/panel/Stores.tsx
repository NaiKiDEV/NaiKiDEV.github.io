import type { CSSProperties } from "react";
import type { Bench, Slip, StateRow } from "./benches";
import { bandTop, CHAR, eventAt, fit, linkPath, placeSlips, slotAt, type Frame, type Placed } from "./layout";

const DOTS = 12;

interface StoresProps {
  readonly frame: Frame;
  readonly benches: readonly Bench[];
  readonly peaks: ReadonlyMap<string, number>;
  readonly chain: ReadonlySet<number> | null;
  readonly picked: number | null;
  readonly onPick: (id: number) => void;
}

export function phaseText(slip: Slip): string {
  if (slip.phase === "handled" && slip.took !== null) return `handled in ${Math.round(slip.took)} ms`;
  return slip.phase;
}

function shortPhase(slip: Slip): string {
  return slip.phase === "handled" && slip.took !== null ? `${Math.round(slip.took)} ms` : slip.phase;
}

function describe({ store, handling, waiting, state }: Bench): string {
  const now = handling ? `${handling.name} ${handling.text} ${phaseText(handling)}` : "idle";
  const values = state.map((row) => `${row.name || row.field} ${row.count ?? row.text}`).join(", ");
  const queue = waiting.length === 0 ? "nothing waiting" : `waiting: ${waiting.map((slip) => `${slip.name} ${slip.text}`.trim()).join(", ")}`;
  return `${store}: ${now}; ${queue}; state: ${values}`;
}

function Dots({ x, y, count, top, held, pitch }: { readonly x: number; readonly y: number; readonly count: number; readonly top: number; readonly held: boolean; readonly pitch: number }) {
  const shown = Math.min(Math.max(count, top), DOTS);
  return (
    <>
      {Array.from({ length: shown }, (_, i) => (
        <circle key={i} className={i >= count ? "tl-dot is-out" : held && i === count - 1 ? "tl-dot is-held" : "tl-dot"} cx={x + i * pitch} cy={y - 4} r={1.9} />
      ))}
    </>
  );
}

interface StateProps {
  readonly frame: Frame;
  readonly bench: Bench;
  readonly lane: number;
  readonly peaks: ReadonlyMap<string, number>;
}

function stateClass(row: StateRow): string {
  return row.changed ? "tl-field is-changed" : "tl-field";
}

function WideState({ frame, bench, lane, peaks }: StateProps) {
  const y0 = bandTop(frame, lane) + frame.stateY;
  const right = frame.width - frame.pad;
  const seen = new Set<string>();
  return (
    <>
      {bench.state.map((row) => {
        const y = y0 + row.slot * frame.stateStep;
        const first = !seen.has(row.field);
        seen.add(row.field);
        const valueX = frame.stateX + 54;
        return (
          <g key={row.key} className={stateClass(row)}>
            {first && (
              <text className="tl-key" x={frame.stateX} y={y}>
                {row.field}
              </text>
            )}
            <text className="tl-value" x={valueX} y={y}>
              {row.count === null ? fit(row.text, right - valueX) : row.name}
            </text>
            {row.count !== null && (
              <>
                <Dots x={valueX + 8 * CHAR + 7} y={y} count={row.count} top={peaks.get(`${bench.store}.${row.key}`) ?? 0} held={row.held} pitch={5} />
                <text className="tl-value is-count" x={right} y={y}>
                  {row.count}
                </text>
              </>
            )}
          </g>
        );
      })}
    </>
  );
}

const NARROW_COLUMNS = [0, 58, 158] as const;

function NarrowState({ frame, bench, lane, peaks }: StateProps) {
  const y = bandTop(frame, lane) + frame.stateY;
  const right = frame.width - frame.pad;
  const main = bench.state[0]?.field;
  const last = bench.state.filter((row) => row.count === null && row.field === main).at(-1);
  const extra = bench.state.find((row) => row.field !== main);
  const below = extra !== undefined && extra.slot >= NARROW_COLUMNS.length;
  const extraWidth = extra ? (extra.field.length + extra.text.length + 1) * CHAR : 0;
  return (
    <>
      {bench.state.map((row) =>
        row.count === null ? null : (
          <g key={row.key} className={stateClass(row)}>
            <text className="tl-value" x={frame.stateX + (NARROW_COLUMNS[row.slot] ?? 0)} y={y}>
              {row.name}
            </text>
            <Dots x={frame.stateX + (NARROW_COLUMNS[row.slot] ?? 0) + row.name.length * CHAR + 6} y={y} count={row.count} top={peaks.get(`${bench.store}.${row.key}`) ?? 0} held={row.held} pitch={5} />
          </g>
        ),
      )}
      {last && (
        <text className={`tl-value ${stateClass(last)}`} x={frame.stateX} y={y}>
          {fit(last.text, right - frame.stateX - (below ? 0 : extraWidth + 10))}
        </text>
      )}
      {extra && (
        <text className={`tl-value ${stateClass(extra)}`} x={below ? frame.pad : right} y={below ? y + frame.slipH + 23 : y} textAnchor={below ? "start" : "end"}>
          <tspan className="tl-key">{extra.field}</tspan> {extra.text}
        </text>
      )}
    </>
  );
}

function SlipMark({ placed, frame, benches, chain, picked, onPick }: { readonly placed: Placed } & Omit<StoresProps, "peaks">) {
  const { slip, at, gone } = placed;
  const from = slip.origin ? eventAt(frame, benches.findIndex((bench) => bench.store === slip.origin?.store)) : { x: -frame.slipW * 0.4, y: at.y };
  const style = {
    transform: `translate(${at.x}px, ${at.y}px)`,
    "--from": `translate(${from.x}px, ${from.y}px) scale(${slip.origin ? 0.3 : 1})`,
  } as CSSProperties;
  const classes = ["tl-slip", `s-${slip.store}`, `p-${slip.phase}`, gone ? "is-gone" : "", picked === slip.id ? "is-picked" : "", chain && !chain.has(slip.id) ? "is-off" : ""];
  const room = frame.slipW - 7;
  const middle = frame.slipH / 2;
  return (
    <g className={classes.filter(Boolean).join(" ")} style={style} onClick={gone ? undefined : () => onPick(slip.id)}>
      <rect width={frame.slipW} height={frame.slipH} />
      <text x={5} y={slip.text ? middle - 2.5 : middle + 4}>
        {fit(slip.name, room)}
      </text>
      {slip.text && (
        <text className="tl-payload" x={5} y={middle + 10}>
          {fit(slip.text, room)}
        </text>
      )}
    </g>
  );
}

export function Stores({ frame, benches, peaks, chain, picked, onPick }: StoresProps) {
  const right = frame.width - frame.pad;
  const brief = frame.narrow || frame.tight;
  const slips = placeSlips(frame, benches);
  return (
    <g className="tl-stores">
      {!frame.narrow && (
        <g className="tl-captions">
          <text x={frame.slotX - 14} y={frame.caption - 5} textAnchor="end">
            queue
          </text>
          <text x={frame.slotX} y={frame.caption - 5}>
            handler
          </text>
          <text x={frame.stateX} y={frame.caption - 5}>
            state
          </text>
        </g>
      )}
      {benches.map((bench, lane) => {
        const top = bandTop(frame, lane);
        const slot = slotAt(frame, lane);
        const State = frame.narrow ? NarrowState : WideState;
        return (
          <g key={bench.store} className={`tl-bench s-${bench.store}`} role="img" aria-label={describe(bench)}>
            {(lane > 0 || !frame.narrow) && <line className="tl-rule" x1={0} x2={frame.width} y1={top - 0.5} y2={top - 0.5} />}
            <text className="tl-name" x={frame.pad} y={frame.narrow ? top + frame.stateY : slot.y + frame.slipH / 2 + 4}>
              {bench.store}
            </text>
            <rect className="tl-track" x={frame.queueX} y={slot.y} width={slot.x - 11 - frame.queueX} height={frame.slipH} />
            <rect className={bench.handling ? "tl-slot" : "tl-slot is-empty"} x={slot.x - 3.5} y={slot.y - 3.5} width={frame.slipW + 7} height={frame.slipH + 7} />
            {bench.handling && (
              <text className={`tl-phase p-${bench.handling.phase}`} x={frame.narrow ? right : brief ? frame.stateX - 8 : slot.x} y={slot.y + frame.slipH + (frame.tall ? 18 : brief && !frame.narrow ? 14 : 15)} textAnchor={brief ? "end" : "start"}>
                {brief ? shortPhase(bench.handling) : phaseText(bench.handling)}
              </text>
            )}
            <State frame={frame} bench={bench} lane={lane} peaks={peaks} />
          </g>
        );
      })}
      <g className="tl-links" aria-hidden="true">
        {slips.map(({ slip, lane, at, gone }) => {
          const from = slip.origin ? benches.findIndex((bench) => bench.event?.id === slip.origin?.id) : -1;
          if (gone || from < 0) return null;
          return <path key={slip.id} className={chain && !chain.has(slip.id) ? "is-off" : undefined} pathLength={1} d={linkPath(eventAt(frame, from), at, frame, from === lane)} />;
        })}
      </g>
      <g aria-hidden="true">
        {benches.map((bench, lane) => {
          if (!bench.event) return null;
          const at = eventAt(frame, lane);
          return (
            <g key={bench.event.id} className={chain && !chain.has(bench.event.id) ? "tl-event is-off" : "tl-event"}>
              <path d={`M ${at.x} ${at.y - 4} l 4 4 l -4 4 l -4 -4 Z`} />
              <text x={at.x + 8} y={at.y + 4}>
                {bench.event.name}
              </text>
            </g>
          );
        })}
        {slips.map((placed) => (
          <SlipMark key={placed.slip.id} placed={placed} frame={frame} benches={benches} chain={chain} picked={picked} onPick={onPick} />
        ))}
      </g>
    </g>
  );
}
