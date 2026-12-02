import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { LAYERS, useLesson, type Layer, type Trace } from "./bus";
import "./call-log.css";

const VISIBLE = 14;
const ROW_H = 24;
const MID = ROW_H / 2;
const BEND_Y = 4;
const BEND_X = 1.6;

const HEADINGS: readonly [string, string, string, string] = ["Presentation", "Business logic", "Services", "Server"];

function laneX(layer: Layer): number {
  return (LAYERS.indexOf(layer) + 0.5) * (100 / LAYERS.length);
}

function connector(from: Layer, to: Layer): string {
  const a = laneX(from);
  const b = laneX(to);
  if (a === b) return `M ${a} 0 V ${ROW_H}`;
  const dir = b > a ? 1 : -1;
  return [
    `M ${a} 0`,
    `V ${MID - BEND_Y}`,
    `Q ${a} ${MID} ${a + dir * BEND_X} ${MID}`,
    `H ${b - dir * BEND_X}`,
    `Q ${b} ${MID} ${b} ${MID + BEND_Y}`,
    `V ${ROW_H}`,
  ].join(" ");
}

interface RowProps {
  readonly trace: Trace;
  readonly prev: Trace | undefined;
  readonly latest: boolean;
  readonly heading: string;
}

function Row({ trace, prev, latest, heading }: RowProps) {
  const lane = LAYERS.indexOf(trace.layer);
  const style = { "--x": `${laneX(trace.layer)}%` } as CSSProperties;
  const side = lane < LAYERS.length / 2 ? "is-right" : "is-left";
  const title = trace.detail ? `${trace.label}\n${trace.detail}` : trace.label;
  return (
    <li className={`cl-row tone-${trace.tone} ${side}${latest ? " is-latest" : ""}`} style={style} title={title}>
      {prev && (
        <svg className="cl-link" viewBox={`0 0 100 ${ROW_H}`} preserveAspectRatio="none" aria-hidden="true">
          <path d={connector(prev.layer, trace.layer)} />
        </svg>
      )}
      <span className="cl-dot" aria-hidden="true" />
      <span className="cl-label">
        <span className="visually-hidden">{heading}: </span>
        {trace.label}
      </span>
    </li>
  );
}

export default function CallLog({ columns = HEADINGS }: { readonly columns?: readonly [string, string, string, string] }) {
  const { traces } = useLesson();
  const body = useRef<HTMLDivElement>(null);
  const start = Math.max(traces.length - VISIBLE, 0);
  const visible = traces.slice(start);
  const latest = traces.at(-1);

  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
  }, [latest?.id]);

  return (
    <div className={traces.length === 0 ? "cl is-empty" : "cl"}>
      <div className="cl-head" aria-hidden="true">
        {LAYERS.map((layer, i) => (
          <span key={layer} className={latest?.layer === layer ? "cl-col is-active" : "cl-col"}>
            {columns[i]}
          </span>
        ))}
      </div>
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
