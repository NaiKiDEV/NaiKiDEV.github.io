import { useLayoutEffect, useRef } from "react";
import { LAYERS, useLesson, type Layer, type Trace } from "./bus";
import "./call-log.css";

const KEEP = 60;
const LANE = 14;
const ROW = 28;
const MID = ROW / 2;
const RAIL = LANE * LAYERS.length;
const CURVE = 4;

const HEADINGS: readonly [string, string, string, string] = ["Presentation", "Business logic", "Services", "Server"];

function laneX(layer: Layer): number {
  return (LAYERS.indexOf(layer) + 0.5) * LANE;
}

function hop(from: Layer | undefined, to: Layer): string {
  const b = laneX(to);
  if (from === undefined) return "";
  const a = laneX(from);
  if (a === b) return `M ${a} 0 V ${MID}`;
  const dir = b > a ? 1 : -1;
  return `M ${a} 0 V ${MID - CURVE} Q ${a} ${MID} ${a + dir * CURVE} ${MID} H ${b}`;
}

interface RowProps {
  readonly trace: Trace;
  readonly prev: Trace | undefined;
  readonly latest: boolean;
  readonly heading: string;
}

function Rail({ trace, prev }: { readonly trace: Trace; readonly prev: Trace | undefined }) {
  const x = laneX(trace.layer);
  return (
    <svg className="cl-rail" viewBox={`0 0 ${RAIL} ${ROW}`} width={RAIL} height={ROW} aria-hidden="true">
      {LAYERS.map((layer) => (
        <line key={layer} className="cl-lane" x1={laneX(layer)} x2={laneX(layer)} y1={0} y2={ROW} />
      ))}
      <path className="cl-hop" d={hop(prev?.layer, trace.layer)} />
      <circle className="cl-dot" cx={x} cy={MID} r={3} />
    </svg>
  );
}

function Row({ trace, prev, latest, heading }: RowProps) {
  const title = trace.detail ? `${trace.label}\n${trace.detail}` : trace.label;
  return (
    <li className={`cl-row tone-${trace.tone}${latest ? " is-latest" : ""}`} title={title}>
      <Rail trace={trace} prev={prev} />
      <span className="cl-layer">{heading}</span>
      <span className="cl-label">{trace.label}</span>
    </li>
  );
}

export default function CallLog({ columns = HEADINGS }: { readonly columns?: readonly [string, string, string, string] }) {
  const { traces } = useLesson();
  const body = useRef<HTMLDivElement>(null);
  const start = Math.max(traces.length - KEEP, 0);
  const visible = traces.slice(start);
  const latest = traces.at(-1);

  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
  }, [latest?.id]);

  if (traces.length === 0) {
    return (
      <div className="cl is-empty">
        <ol className="cl-legend" aria-label="Layers">
          {LAYERS.map((layer, i) => (
            <li key={layer}>{columns[i]}</li>
          ))}
        </ol>
      </div>
    );
  }

  return (
    <div className="cl">
      <div className="cl-body" ref={body}>
        <ol className="cl-list" aria-label="Calls">
          {visible.map((trace, i) => (
            <Row key={trace.id} trace={trace} prev={i === 0 ? traces[start - 1] : visible[i - 1]} latest={trace === latest} heading={columns[LAYERS.indexOf(trace.layer)] ?? trace.layer} />
          ))}
        </ol>
      </div>
    </div>
  );
}
