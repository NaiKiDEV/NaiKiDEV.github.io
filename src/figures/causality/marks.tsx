import { memo, useRef } from "react";
import { Fresh, useHead, useTick, xAt, type Head, type Scale } from "../kit/tape/index.ts";
import type { Drawing, Mark } from "./layout.ts";

export function Print({ drawing }: { drawing: Drawing }) {
  return (
    <g className="cz-print" aria-hidden="true">
      {drawing.marks.map((mark) =>
        mark.node.entry.kind === "command" ? (
          <rect key={mark.seq} x={mark.x} y={mark.y - mark.half} width={mark.end - mark.x} height={mark.half * 2} rx={1} />
        ) : (
          <circle key={mark.seq} cx={mark.x} cy={mark.y} r={mark.half} />
        ),
      )}
    </g>
  );
}

function Bar({ mark, head, scale }: { mark: Mark; head: Head; scale: Scale }) {
  const rect = useRef<SVGRectElement>(null);
  const lead = useRef<SVGLineElement>(null);
  const running = useHead(head, (t) => t < mark.to);
  useTick(
    head,
    (t) => {
      const edge = t >= mark.to ? mark.end : Math.max(mark.x, Math.min(mark.end, xAt(scale, t)));
      rect.current?.setAttribute("width", (edge - mark.x).toFixed(1));
      lead.current?.setAttribute("transform", `translate(${edge.toFixed(1)} 0)`);
    },
    running,
  );
  const top = mark.y - mark.half;
  return (
    <>
      <rect ref={rect} className="cz-shape" x={mark.x} y={top} width={0} height={mark.half * 2} rx={1} />
      {running && <line ref={lead} className="cz-lead" y1={top - 1} y2={top + mark.half * 2 + 1} />}
    </>
  );
}

export const Shape = memo(function Shape({ mark, head, scale }: { mark: Mark; head: Head; scale: Scale }) {
  const { entry } = mark.node;
  if (entry.kind === "command") return <Bar mark={mark} head={head} scale={scale} />;
  return (
    <Fresh head={head} at={entry.at} className="cz-event">
      <circle className="cz-shape" cx={mark.x} cy={mark.y} r={mark.half} />
    </Fresh>
  );
});

export function Ring({ mark }: { mark: Mark }) {
  if (mark.node.entry.kind === "event") return <circle className="cz-ring" cx={mark.x} cy={mark.y} r={mark.half + 3} />;
  const gap = mark.half * 0.4;
  return (
    <rect
      className="cz-ring"
      x={mark.x - gap}
      y={mark.y - mark.half - gap}
      width={mark.end - mark.x + gap * 2}
      height={(mark.half + gap) * 2}
      rx={2}
    />
  );
}
