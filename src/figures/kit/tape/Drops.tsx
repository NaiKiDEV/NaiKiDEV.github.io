import { memo, type CSSProperties } from "react";
import { Fresh } from "./Fresh.tsx";
import { useHead, type Head } from "./head.ts";
import { Cross } from "./Runs.tsx";
import { xAt, type Scale } from "./scale.ts";

export interface DropShape {
  readonly id: string;
  readonly at: number;
  readonly from: number;
  readonly to: number;
  readonly refused: boolean;
  readonly bad: boolean;
  readonly stops?: readonly number[];
  readonly delay?: number;
  readonly shift?: number;
}

export interface DropsProps {
  readonly drops: readonly DropShape[];
  readonly scale: Scale;
  readonly head: Head;
}

const Drop = memo(function Drop({ drop, scale, head }: { drop: DropShape; scale: Scale; head: Head }) {
  const shown = useHead(head, (t) => t >= drop.at);
  if (!shown) return null;
  const x = xAt(scale, drop.at) + (drop.shift ?? 0);
  const style = { "--fall": `${drop.from - drop.to}px`, "--delay": `${drop.delay ?? 0}ms` } as CSSProperties;
  return (
    <Fresh head={head} at={drop.at} className={`drop${drop.refused ? " is-refused" : ""}${drop.bad ? " is-bad" : ""}`} style={style}>
      <line className="drop-line" x1={x} x2={x} y1={drop.from} y2={drop.to} pathLength={1} />
      {drop.refused ? (
        <g className="drop-end">
          <Cross x={x} y={drop.to} size={3} />
        </g>
      ) : (
        (drop.stops ?? [drop.to]).map((y) => <circle key={y} className="drop-end" cx={x} cy={y} r={2.4} />)
      )}
      <circle className="drop-token" cx={x} cy={drop.to} r={3.4} />
    </Fresh>
  );
});

export function Drops({ drops, scale, head }: DropsProps) {
  return (
    <g className="tape-drops" aria-hidden="true">
      {drops.map((drop) => (
        <Drop key={drop.id} drop={drop} scale={scale} head={head} />
      ))}
    </g>
  );
}
