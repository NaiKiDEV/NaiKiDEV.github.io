import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLesson, type Trace } from "../bus.ts";
import { useSize } from "../use-size.ts";
import { clip, frameOf, headAt, type Frame } from "./frame.ts";
import { buildCalls, chainOf, SERVER, type Band, type CallModel, type CallRow, type Flight } from "./model.ts";
import "./calls.css";

const HEADINGS: readonly [string, string, string, string] = ["Presentation", "Business logic", "Services", "Server"];
const BAND = { w: 4, step: 6 } as const;
const FLIGHT = { w: 9, step: 12 } as const;
const PAD = 18;
const TAIL_ROOM_MS = 260;
const LABEL_GAP = 14;
const LOOP = 14;
const HELD_PX = 30;

type Style = CSSProperties & Record<`--${string}`, string | number>;

function timing(delay: number, wait: number): Style {
  return { "--d": `${Math.round(delay)}ms`, "--w": `${Math.round(wait)}ms` };
}

function arrowHead(x: number, y: number, dir: number): string {
  return `M ${x - dir * 5} ${y - 3} L ${x} ${y} L ${x - dir * 5} ${y + 3}`;
}

interface SpanProps {
  readonly top: number;
  readonly bottom: number;
  readonly bands: readonly Band[];
  readonly flights: readonly Flight[];
  readonly frame: Frame;
}

function Spans({ top, bottom, bands, flights, frame }: SpanProps) {
  return (
    <>
      {bands.map((b) => (
        <rect key={b.id} className="cl-band" x={(frame.lanes[b.lane] ?? 0) - BAND.w / 2 + b.slot * BAND.step} y={top} width={BAND.w} height={bottom - top} />
      ))}
      {flights.map((f) => (
        <rect key={f.id} className="cl-flight" x={(frame.lanes[SERVER] ?? 0) - FLIGHT.w / 2 - f.slot * FLIGHT.step} y={top} width={FLIGHT.w} height={bottom - top} />
      ))}
    </>
  );
}

function Arrow({ row, frame }: { readonly row: CallRow; readonly frame: Frame }) {
  const a = frame.lanes[row.source] ?? 0;
  const b = frame.lanes[row.target] ?? 0;
  if (row.kind === "start") return <circle className="cl-start" cx={b} cy={row.at} r={4} />;
  if (row.kind === "self") {
    const y = row.at - frame.landing + 2;
    return (
      <>
        <path className="cl-line" style={{ "--len": LOOP * 2 + frame.landing } as Style} d={`M ${a} ${y} h ${LOOP} V ${row.at} H ${a + 3}`} />
        <path className="cl-tip" d={arrowHead(a + 3, row.at, -1)} />
      </>
    );
  }
  const dir = Math.sign(b - a);
  const back = row.kind === "back";
  const y = back && row.source !== row.label ? row.at - frame.landing : row.at;
  const count = Math.ceil(Math.abs(b - a) / 7);
  const len = back ? count * 7 : Math.abs(b - a);
  const line: Style = back ? { "--len": len, strokeDasharray: `${"4 3 ".repeat(count)}0 ${len}` } : { "--len": len };
  return (
    <>
      <path className={`cl-line is-${row.kind}`} style={line} d={`M ${a} ${y} H ${b - dir * 3}`} />
      <path className="cl-tip" d={arrowHead(b - dir * 3, y, dir)} />
      {row.via !== null && <circle className="cl-via" cx={frame.lanes[row.via]} cy={y} r={2.5} />}
    </>
  );
}

interface StretchProps extends SpanProps {
  readonly shown: number;
  readonly wait: number;
}

function ids(list: readonly { readonly id: string | number; readonly slot: number }[]): string {
  return list.map((v) => `${v.id}/${v.slot}`).join(" ");
}

const Stretch = memo(
  function Stretch({ shown, wait, ...span }: StretchProps) {
    const [delay] = useState(() => Math.max(shown - performance.now(), 0));
    return (
      <g className="cl-grow" style={timing(delay, Math.max(wait, 80))}>
        <Spans {...span} />
      </g>
    );
  },
  (a, b) => a.shown === b.shown && a.bottom === b.bottom && a.frame === b.frame && ids(a.bands) === ids(b.bands) && ids(a.flights) === ids(b.flights),
);

interface RowProps {
  readonly row: CallRow;
  readonly start: number;
  readonly ms: number | null;
  readonly frame: Frame;
  readonly heading: string;
  readonly off: boolean;
  readonly onPoint: (id: number | null) => void;
}

const Row = memo(
  function Row({ row, start, ms, frame, heading, off, onPoint }: RowProps) {
    const { trace } = row;
    const [delay] = useState(() => Math.max(trace.shown - performance.now(), 0));
    const lane = frame.lanes[row.label] ?? 0;
    const x = lane + LABEL_GAP + (row.kind === "self" ? LOOP - 4 : 0);
    return (
      <g
        role="listitem"
        aria-label={`${heading}: ${trace.label}`}
        className={`cl-row tone-${trace.tone}${off ? " is-off" : ""}`}
        style={timing(delay, 0)}
        onPointerEnter={() => onPoint(trace.id)}
        onPointerLeave={() => onPoint(null)}
      >
        <title>{trace.detail ? `${trace.label}\n${trace.detail}` : trace.label}</title>
        <rect className="cl-hit" x={0} y={row.at - frame.spacing.step / 2} width={frame.width} height={frame.spacing.step} />
        {ms !== null && (
          <text className="cl-ms" x={(frame.lanes[SERVER] ?? 0) + LABEL_GAP} y={row.at - (frame.spacing.step + row.gap) / 2 + 4}>
            {Math.round(ms)} ms
          </text>
        )}
        {row.cut && <path className="cl-cut" d={`M 14 ${row.at - row.gap / 2 - 8} l 12 -4 m -12 9 l 12 -4`} />}
        <Arrow row={row} frame={frame} />
        {trace.tone === "error" ? (
          <path className="cl-cross" d={`M ${lane - 4} ${row.at - 4} l 8 8 m 0 -8 l -8 8`} />
        ) : (
          row.kind !== "start" && row.kind !== "self" && <circle className="cl-node" cx={lane} cy={row.at} r={2.5} />
        )}
        {(start === 0 || row.gap > 0) && (
          <text className="cl-time" x={frame.narrow ? 32 : 40} y={row.at + 4}>
            {Math.round(start)}
          </text>
        )}
        <text className="cl-label" x={x} y={row.at + 4} style={{ fontSize: frame.font }}>
          {clip(trace.label, frame.width - x - 8, frame.font)}
        </text>
      </g>
    );
  },
  (a, b) => a.row.trace === b.row.trace && a.row.at === b.row.at && a.ms === b.ms && a.off === b.off && a.frame === b.frame && a.start === b.start,
);

function Tail({ last, model, frame }: { readonly last: CallRow; readonly model: CallModel; readonly frame: Frame }) {
  const [delay] = useState(() => last.trace.shown - performance.now());
  const { cap, perMs } = frame.spacing;
  return (
    <g className="cl-grow" style={timing(delay + cap / perMs, cap / perMs)}>
      <Spans top={last.at} bottom={last.at + cap} bands={model.bands.filter((b) => b.open)} flights={model.flights.filter((f) => f.to === null)} frame={frame} />
    </g>
  );
}

function useFollow(traces: readonly Trace[], needed: number) {
  const scroller = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const tallest = useRef(0);
  const first = traces[0]?.id ?? null;
  const last = traces.at(-1);

  const run = useRef(first);
  if (run.current !== first) {
    run.current = first;
    tallest.current = 0;
    held.current = false;
  }
  tallest.current = Math.max(tallest.current, needed);

  useLayoutEffect(() => {
    if (first === null) scroller.current?.scrollTo({ top: 0, behavior: "auto" });
  }, [first]);

  useEffect(() => {
    const el = scroller.current;
    if (!el || !last || held.current) return;
    const timer = window.setTimeout(
      () => {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
      },
      Math.max(last.shown - performance.now(), 0),
    );
    return () => window.clearTimeout(timer);
  }, [last?.id, needed]);

  function onWheel(): void {
    const el = scroller.current;
    if (!el) return;
    requestAnimationFrame(() => {
      held.current = el.scrollHeight - el.clientHeight - el.scrollTop > HELD_PX;
    });
  }

  return { scroller, height: tallest.current, onWheel };
}

export default function CallLanes({ columns = HEADINGS }: { readonly columns?: readonly [string, string, string, string] }) {
  const { traces } = useLesson();
  const root = useRef<HTMLDivElement>(null);
  const size = useSize(root);
  const frame = useMemo(() => (size ? frameOf(size) : null), [size]);
  const model = useMemo(() => (frame ? buildCalls(traces, frame.spacing) : null), [traces, frame]);
  const [pointed, setPointed] = useState<number | null>(null);
  const chain = useMemo(() => (pointed === null ? null : chainOf(traces, pointed)), [traces, pointed]);
  const waiting = model?.flights.some((f) => f.to === null) ?? false;
  const needed = (model?.bottom ?? 0) + PAD + (waiting && frame ? TAIL_ROOM_MS * frame.spacing.perMs : 0);
  const { scroller, height, onWheel } = useFollow(traces, needed);
  const started = traces[0]?.at ?? 0;
  const last = model?.rows.at(-1);

  return (
    <div className="cl" ref={root}>
      {frame && model && (
        <>
          <svg className="cl-head" width={frame.width} height={frame.head} aria-hidden="true">
            {frame.lanes.map((x, lane) => (
              <g key={x}>
                <line className="cl-life" x1={x} x2={x} y1={frame.narrow ? headAt(frame, lane) - 4 : frame.head - 7} y2={frame.head} />
                {frame.narrow && <circle className="cl-pin" cx={x} cy={headAt(frame, lane) - 4} r={2.5} />}
                <text x={frame.narrow ? x + 9 : x} y={headAt(frame, lane)} textAnchor={frame.narrow ? "start" : "middle"}>
                  {columns[lane]}
                </text>
              </g>
            ))}
            <text className="cl-unit" x={frame.narrow ? 32 : 40} y={headAt(frame, frame.narrow ? 3 : 0)}>
              ms
            </text>
          </svg>
          <div className="cl-body" ref={scroller} onWheel={onWheel} onTouchMove={onWheel}>
            <svg className="cl-draw" width={frame.width} height={Math.max(height, frame.height - frame.head)}>
              <defs>
                <pattern id="cl-dots" width="3" height="3" patternUnits="userSpaceOnUse">
                  <circle cx="1.5" cy="1.5" r="0.85" />
                </pattern>
              </defs>
              {frame.lanes.map((x) => (
                <line key={x} className="cl-life" x1={x} x2={x} y1={0} y2="100%" />
              ))}
              {model.rows.map((row, i) => (
                <Stretch
                  key={row.trace.id}
                  shown={row.trace.shown}
                  wait={row.wait}
                  top={model.rows[i - 1]?.at ?? 0}
                  bottom={row.at}
                  bands={model.bands.filter((b) => b.from < i && (i <= b.to || b.open))}
                  flights={model.flights.filter((f) => f.from < i && (f.to === null || i <= f.to))}
                  frame={frame}
                />
              ))}
              {last && waiting && <Tail key={last.trace.id} last={last} model={model} frame={frame} />}
              <g role="list" aria-label="Calls">
                {model.rows.map((row, i) => (
                  <Row
                    key={row.trace.id}
                    row={row}
                    start={row.trace.at - started}
                    ms={model.flights.find((f) => f.to !== null && f.labelAt === i)?.ms ?? null}
                    frame={frame}
                    heading={columns[row.label] ?? row.trace.layer}
                    off={chain !== null && !chain.has(row.trace.id)}
                    onPoint={setPointed}
                  />
                ))}
              </g>
            </svg>
          </div>
        </>
      )}
    </div>
  );
}
