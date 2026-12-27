import { memo, useRef } from "react";
import type { BandShape } from "./bands.ts";
import { Fresh } from "./Fresh.tsx";
import { useHead, useTick, type Head } from "./head.ts";
import { xAt, type Scale } from "./scale.ts";

export interface BandRowProps {
  readonly shapes: readonly BandShape[];
  readonly scale: Scale;
  readonly head: Head;
  readonly y: number;
  readonly height: number;
}

const Band = memo(function Band({ shape, scale, head, y, height }: Omit<BandRowProps, "shapes"> & { shape: BandShape }) {
  const { from, to, tone, landed } = shape;
  const phase = useHead(head, (t) => (t < from ? 0 : t < to || to >= scale.duration ? 1 : 2));
  const fill = useRef<SVGRectElement>(null);
  const x = xAt(scale, from);

  useTick(
    head,
    (t) => fill.current?.setAttribute("width", String(Math.max(0, xAt(scale, Math.min(t, to)) - x))),
    phase === 1,
  );

  if (phase === 0) return null;
  const label = phase === 1 ? shape.now : shape.past;

  return (
    <Fresh head={head} at={from} className={`band is-${tone}${landed ? " has-landed" : ""}${phase === 1 ? " is-now" : ""}`}>
      {phase === 1 && label && <rect className="run-plate" x={label.x - 4} y={y} width={label.width + 6} height={height} />}
      <rect className="band-fill" ref={fill} x={x} y={y + 0.5} width={0} height={height - 1} />
      {!(phase === 1 && label && label.x < x + 2) && <line className="band-start" x1={x} x2={x} y1={y} y2={y + height} />}
      {label && (
        <text className="band-label" x={label.x} y={y + height / 2 + 4}>
          {label.text}
        </text>
      )}
    </Fresh>
  );
});

export function BandRow({ shapes, scale, head, y, height }: BandRowProps) {
  return (
    <g>
      <g className="tape-print" aria-hidden="true">
        {shapes.map((shape) => (
          <rect
            key={shape.key}
            x={xAt(scale, shape.from)}
            y={y + 0.5}
            width={Math.max(0, xAt(scale, shape.to) - xAt(scale, shape.from))}
            height={height - 1}
          />
        ))}
      </g>
      {shapes.map((shape) => (
        <Band key={shape.key} shape={shape} scale={scale} head={head} y={y} height={height} />
      ))}
    </g>
  );
}
