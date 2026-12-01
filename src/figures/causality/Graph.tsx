import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { ChainView, GraphLayout, Placed } from "./layout.ts";
import type { Node } from "./scenario.ts";

export interface GraphProps {
  readonly layout: GraphLayout;
  readonly kept: readonly Node[];
  readonly t: number;
  readonly offset: number;
  readonly span: number;
  readonly width: number;
  readonly height: number;
  readonly rowH: number;
  readonly duration: number;
  readonly view: ChainView;
  readonly active: number | null;
  readonly pinned: number | null;
  readonly focus: string | null;
  readonly onHover: (seq: number | null) => void;
  readonly onPin: (seq: number | null) => void;
  readonly onPart: (part: string | null) => void;
}

export const PAD = 9;
const LABEL_ROW = 14;
const CHAR = 6.1;
const SIZE = 7;
const RADIUS = 3.8;

interface Point {
  readonly x: number;
  readonly y: number;
}

function curve(from: Point, to: Point): string {
  const mid = (from.y + to.y) / 2;
  return `M${from.x} ${from.y}C${from.x} ${mid} ${to.x} ${mid} ${to.x} ${to.y}`;
}

function isWrong(node: Node): boolean {
  return node.entry.causedBy !== node.truth;
}

function edgeClass(child: Node, parentKept: boolean, childKept: boolean, view: ChainView, parentSeq: number): string {
  const classes = ["cz-edge", `is-${child.via}`];
  if (!childKept) classes.push("is-ghost");
  else if (!parentKept) classes.push("is-lost");
  if (childKept && isWrong(child)) classes.push("is-wrong");
  if (view.members.has(child.entry.seq) && view.members.has(parentSeq)) classes.push("is-chain");
  return classes.join(" ");
}

function nodeClass(node: Node, kept: boolean, view: ChainView, active: number | null, pinned: number | null): string {
  const seq = node.entry.seq;
  const classes = ["cz-node", `is-${node.entry.kind}`];
  if (!kept) classes.push("is-ghost");
  if (view.members.has(seq)) classes.push(view.stuck === null ? "is-chain" : "is-stuck");
  if (view.missed.has(seq)) classes.push("is-missed");
  if (view.root === seq) classes.push("is-root");
  if (seq === active) classes.push("is-active");
  if (seq === pinned) classes.push("is-pinned");
  if (kept && isWrong(node)) classes.push("is-misfiled");
  if (node.entry.causedBy === null) classes.push("is-top");
  return classes.join(" ");
}

function Shape({ node, x, y }: { node: Node; x: number; y: number }) {
  if (node.entry.kind === "command") {
    return <rect className="cz-shape" x={x - SIZE / 2} y={y - SIZE / 2} width={SIZE} height={SIZE} rx={1} />;
  }
  return <circle className="cz-shape" cx={x} cy={y} r={RADIUS} />;
}

export function Graph(props: GraphProps) {
  const { layout, kept, t, offset, span, width, height, rowH, duration, view, active, pinned, focus, onHover, onPin, onPart } = props;
  const refs = useRef(new Map<number, SVGGElement>());
  const [rover, setRover] = useState<number | null>(null);

  const keptSet = new Set(kept.map((node) => node.entry.seq));
  const visible = [...layout.placed.values()].filter((item) => item.node.entry.at <= t).sort((a, b) => a.node.entry.seq - b.node.entry.seq);
  const at = (item: Placed): Point => ({ x: offset + item.x, y: PAD + item.row * rowH + rowH / 2 });
  const order = visible.filter((item) => keptSet.has(item.node.entry.seq)).map((item) => item.node.entry.seq);
  const tabStop = order.includes(rover ?? -1) ? rover : order.includes(active ?? -1) ? active : (order[0] ?? null);

  const move = (seq: number | undefined) => {
    if (seq === undefined) return;
    setRover(seq);
    refs.current.get(seq)?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<SVGGElement>, item: Placed) => {
    const seq = item.node.entry.seq;
    const i = order.indexOf(seq);
    const child = visible.find((other) => other.parent === seq && keptSet.has(other.node.entry.seq));
    const moves: Record<string, number | undefined> = {
      ArrowRight: order[i + 1],
      ArrowLeft: order[i - 1],
      ArrowUp: item.parent !== null && keptSet.has(item.parent) ? item.parent : undefined,
      ArrowDown: child?.node.entry.seq,
      Home: order[0],
      End: order.at(-1),
    };
    if (event.key in moves) {
      event.preventDefault();
      move(moves[event.key]);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onPin(pinned === seq ? null : seq);
    } else if (event.key === "Escape") {
      onPin(null);
    }
  };

  const onBackground = (event: MouseEvent<SVGSVGElement>) => {
    if (!(event.target instanceof Element) || !event.target.closest(".cz-node")) onPin(null);
  };

  const cursor = offset + (Math.min(t, duration) / duration) * span;
  const activeItem = visible.find((item) => item.node.entry.seq === active && keptSet.has(active));

  return (
    <svg
      className={`cz-graph${view.members.size > 0 ? " has-chain" : ""}`}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-label="Messages"
      data-focus={focus ?? undefined}
      onClick={onBackground}
    >
      <line className="cz-cursor" x1={cursor} x2={cursor} y1={0} y2={height} />
      <g className="cz-edges">
        {visible.map((item) => {
          if (item.parent === null) return null;
          const parent = layout.placed.get(item.parent);
          if (!parent || parent.node.entry.at > t) return null;
          const childKept = keptSet.has(item.node.entry.seq);
          const parentKept = keptSet.has(item.parent);
          const d = curve(at(parent), at(item));
          const part = !childKept ? null : !parentKept ? "cut" : item.node.via;
          return (
            <g key={item.node.entry.seq} className={edgeClass(item.node, parentKept, childKept, view, item.parent)}>
              <path className="cz-line" d={d} />
              {part && (
                <path
                  className="cz-hit"
                  d={d}
                  onPointerEnter={() => onPart(part)}
                  onPointerLeave={() => onPart(null)}
                />
              )}
            </g>
          );
        })}
      </g>
      <g className="cz-nodes">
        {visible.map((item) => {
          const { node } = item;
          const seq = node.entry.seq;
          const kept = keptSet.has(seq);
          const point = at(item);
          const label = node.entry.name;
          const fits = kept && rowH >= LABEL_ROW && item.room - 12 >= label.length * CHAR && seq !== active;
          if (!kept) {
            return (
              <g key={seq} className={nodeClass(node, false, view, active, pinned)} aria-hidden="true">
                <Shape node={node} x={point.x} y={point.y} />
              </g>
            );
          }
          return (
            <g
              key={seq}
              ref={(element) => {
                if (element) refs.current.set(seq, element);
                else refs.current.delete(seq);
              }}
              className={nodeClass(node, true, view, active, pinned)}
              role="button"
              tabIndex={seq === tabStop ? 0 : -1}
              aria-label={`${label} ${node.entry.id}`}
              aria-pressed={seq === pinned}
              onPointerEnter={() => onHover(seq)}
              onPointerLeave={() => onHover(null)}
              onFocus={() => {
                setRover(seq);
                onHover(seq);
              }}
              onBlur={() => onHover(null)}
              onClick={() => onPin(pinned === seq ? null : seq)}
              onKeyDown={(event) => onKeyDown(event, item)}
            >
              <circle className="cz-hit-node" cx={point.x} cy={point.y} r={10} />
              <circle className="cz-ring" cx={point.x} cy={point.y} r={7.5} />
              <Shape node={node} x={point.x} y={point.y} />
              {fits && (
                <text className="cz-label" x={point.x + 7} y={point.y + 3.2}>
                  {label}
                </text>
              )}
            </g>
          );
        })}
      </g>
      {activeItem && <Tag item={activeItem} point={at(activeItem)} width={width} />}
    </svg>
  );
}

function Tag({ item, point, width }: { item: Placed; point: Point; width: number }) {
  const label = item.node.entry.name;
  const w = label.length * CHAR + 8;
  const right = point.x + 9 + w <= width;
  const x = right ? point.x + 9 : point.x - 9 - w;
  return (
    <g className="cz-tag" aria-hidden="true">
      <rect x={x} y={point.y - 7.5} width={w} height={15} rx={2} />
      <text x={x + 4} y={point.y + 3.2}>
        {label}
      </text>
    </g>
  );
}
