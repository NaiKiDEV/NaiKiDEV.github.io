import { memo, useRef, type CSSProperties } from "react";
import { Fresh } from "./Fresh.tsx";
import { useHead, useTick, type Head } from "./head.ts";
import { LABEL_PAD } from "./labels.ts";
import { phaseOf, solidEnd, type RunShape } from "./runs.ts";
import { xAt, type Scale } from "./scale.ts";

export interface RunsProps {
  readonly shapes: readonly RunShape[];
  readonly scale: Scale;
  readonly head: Head;
  readonly focus?: string | null;
  readonly dimTags?: boolean;
}

const SLANT = -35;

export const RunPrints = memo(function RunPrints({ shapes, scale }: { shapes: readonly RunShape[]; scale: Scale }) {
  return (
    <g className="tape-print" aria-hidden="true">
      {shapes.map(({ span, y, height }) => {
        const stop = span.end ?? scale.duration;
        const solid = solidEnd(span, scale.duration);
        const middle = y + height / 2;
        const waitTo = span.start ?? span.cut ?? stop;
        return (
          <g key={span.id}>
            {waitTo > span.at && <line className="run-wait" x1={xAt(scale, span.at)} x2={xAt(scale, waitTo)} y1={middle} y2={middle} />}
            {span.start !== null && solid > span.start && (
              <rect x={xAt(scale, span.start)} y={y + 0.5} width={xAt(scale, solid) - xAt(scale, span.start)} height={height - 1} rx={1} />
            )}
            {span.start !== null && span.cut !== null && stop > solid && (
              <line x1={xAt(scale, solid)} x2={xAt(scale, stop)} y1={middle} y2={middle} />
            )}
          </g>
        );
      })}
    </g>
  );
});

export function Cross({ x, y, size = 3.5 }: { x: number; y: number; size?: number }) {
  return <path className="run-cross" d={`M${x - size} ${y - size}l${size * 2} ${size * 2}m0 ${-size * 2}l${-size * 2} ${size * 2}`} />;
}

interface RunProps {
  readonly shape: RunShape;
  readonly scale: Scale;
  readonly head: Head;
  readonly state: string;
}

const Run = memo(function Run({ shape, scale, head, state }: RunProps) {
  const { span, y, height, label, labelY, delay } = shape;
  const phase = useHead(head, (t) => phaseOf(span, t));
  const wait = useRef<SVGLineElement>(null);
  const base = useRef<SVGRectElement>(null);
  const bar = useRef<SVGRectElement>(null);
  const lead = useRef<SVGLineElement>(null);
  const strip = useRef<SVGLineElement>(null);

  const x = (t: number) => xAt(scale, t);
  const stop = span.end ?? scale.duration;
  const solid = solidEnd(span, scale.duration);
  const middle = y + height / 2;
  const from = span.start === null ? null : x(span.start);

  useTick(
    head,
    (t) => {
      const waited = Math.min(t, span.start ?? span.cut ?? stop);
      wait.current?.setAttribute("x2", String(x(waited)));
      if (from === null) return;
      const edge = x(Math.min(t, solid));
      const width = String(Math.max(0, edge - from));
      base.current?.setAttribute("width", width);
      bar.current?.setAttribute("width", width);
      lead.current?.setAttribute("transform", `translate(${edge.toFixed(2)} 0)`);
      strip.current?.setAttribute("x2", String(x(Math.max(solid, Math.min(t, stop)))));
    },
    phase !== "hidden" && phase !== "done",
  );

  if (phase === "hidden") return null;

  const cut = span.cut !== null && (phase === "carrying" || phase === "done");
  const outcome = phase === "done" ? span.outcome : null;
  const started = from !== null && phase !== "waiting";
  const shown =
    label !== null &&
    (label.place === "wait" || (label.place === "strip" ? cut : label.place === "beside" ? phase === "done" : started));
  const plated = label?.place === "strip" || label?.place === "wait";

  return (
    <g className={`run is-${phase}${outcome ? ` is-${outcome}` : ""}${cut ? " is-cut" : ""}${state}`} style={delay ? ({ "--delay": `${delay}ms` } as CSSProperties) : undefined} data-id={span.id}>
      <line className="run-wait" ref={wait} x1={x(span.at)} x2={x(span.at)} y1={middle} y2={middle} />
      {started && solid > (span.start ?? 0) && (
        <>
          <rect className="run-base" ref={base} x={from} y={y} width={0} height={height} rx={1} />
          <rect className="run-bar" ref={bar} x={from} y={y + 0.5} width={0} height={height - 1} rx={1} />
        </>
      )}
      {started && cut && <line className="run-strip" ref={strip} x1={x(solid)} x2={x(solid)} y1={0} y2={0} transform={`translate(0 ${middle}) skewX(${SLANT})`} />}
      {phase === "running" && <line className="run-lead" ref={lead} y1={y - 1} y2={y + height + 1} />}
      {cut && (
        <Fresh head={head} at={span.cut ?? 0}>
          <path className="run-slash" d={`M${x(Math.max(span.cut ?? 0, span.start ?? 0)) - 3} ${y + height + 1}l6 ${-height - 2}`} />
        </Fresh>
      )}
      {outcome !== null && outcome !== "aborted" && (
        <Fresh head={head} at={stop}>
          {outcome === "dropped" && span.start === null && <circle className="run-drop" cx={x(stop)} cy={middle} r={2.6} />}
          {(outcome === "ok" || outcome === "stale") && <line className="run-cap" x1={x(stop) - 1} x2={x(stop) - 1} y1={y} y2={y + height} />}
          {outcome === "failed" && <Cross x={x(stop)} y={middle} />}
        </Fresh>
      )}
      {label && shown && (
        <>
          {plated && <rect className="run-plate" x={label.x - LABEL_PAD} y={middle - 6} width={label.width + LABEL_PAD * 2} height={12} />}
          <text className="run-label" x={label.x} y={labelY}>
            {label.text}
          </text>
        </>
      )}
    </g>
  );
});

export function Runs({ shapes, scale, head, focus = null, dimTags = true }: RunsProps) {
  const tagged = dimTags && focus !== null && shapes.some(({ span }) => span.tags.includes(focus));
  return (
    <g className="tape-runs">
      {shapes.map((shape) => (
        <Run
          key={shape.span.id}
          shape={shape}
          scale={scale}
          head={head}
          state={!tagged ? "" : shape.span.tags.includes(focus as string) ? " is-focus" : " is-dim"}
        />
      ))}
    </g>
  );
}
