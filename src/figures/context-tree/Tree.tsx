import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ROOT } from "./program.ts";
import { countdown, type NodeView } from "./view.ts";

interface Props {
  readonly nodes: readonly NodeView[];
  readonly slots: number;
  readonly depth: number;
  readonly compact: boolean;
  readonly label: string;
  readonly selected?: string | null;
  readonly focus?: string | null;
  readonly onSelect?: (id: string) => void;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

const PAD_X = 8;
const TOP = 12;
const PILL_H = 20;
const STATUS_H = 22;
const STATUS_CHAR = 6;
const CAUSES = { done: "done", canceled: "canceled", deadline: "deadline", other: "aborted" } as const;

function status(node: NodeView): string {
  if (!node.born || node.id === ROOT) return "";
  if (!node.live) return node.cause ? CAUSES[node.cause] : "";
  if (node.dropped) return "dropped";
  return node.remaining === null ? "" : countdown(node.remaining);
}

function edgePath(from: Point, to: Point): string {
  const top = from.y + PILL_H / 2;
  const bottom = to.y - PILL_H / 2;
  const mid = (top + bottom) / 2;
  return `M${from.x} ${top}C${from.x} ${mid} ${to.x} ${mid} ${to.x} ${bottom}`;
}

function nodeClasses(node: NodeView, selected: boolean, focused: boolean): string {
  return [
    "ct-node",
    node.id === ROOT ? "is-root" : "",
    !node.born ? "is-ghost" : node.live ? "is-live" : `is-dead is-${node.cause}`,
    node.timer ? "has-timer" : "",
    node.live && node.remaining !== null && !node.timer ? "is-inherited" : "",
    node.dropped ? "is-dropped" : "",
    selected ? "is-selected" : "",
    focused ? "is-focus" : "",
    ...node.tags.map((tag) => `tag-${tag}`),
  ]
    .filter(Boolean)
    .join(" ");
}

export function Tree({ nodes, slots, depth, compact, label, selected = null, focus = null, onSelect }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const level = compact ? 44 : 52;
  const charW = compact ? 6 : 6.6;
  const height = TOP + depth * level + PILL_H / 2 + STATUS_H;
  const span = Math.max(1, width - 2 * PAD_X);
  const at = new Map<string, Point>(
    nodes.map((node) => [node.id, { x: PAD_X + (node.slot / slots) * span, y: TOP + PILL_H / 2 + node.depth * level }]),
  );

  const onKey = (id: string) => (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelect?.(id);
  };

  return (
    <div className={`ct-tree${nodes.some((node) => node.id === focus) ? " has-focus" : ""}`} ref={box}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={label}>
        {nodes.map((node) => {
          const from = node.parent === null ? undefined : at.get(node.parent);
          const to = at.get(node.id);
          if (!from || !to) return null;
          const style = { "--hop": node.hop } as CSSProperties;
          const classes = ["ct-edge", !node.born ? "is-ghost" : "", node.edge ? "is-on" : "", node.live ? "" : "is-dead"];
          return (
            <g key={`edge-${node.id}`} className={classes.filter(Boolean).join(" ")} style={style}>
              <path className="ct-wire" d={edgePath(from, to)} />
              <path className="ct-listener" d={edgePath(from, to)} />
            </g>
          );
        })}
        {nodes.map((node) => {
          const point = at.get(node.id);
          if (!point) return null;
          const w = Math.max(compact ? 32 : 38, node.id.length * charW + 14);
          const interactive = Boolean(onSelect) && node.id !== ROOT;
          const style = { "--hop": node.hop } as CSSProperties;
          const text = status(node);
          const plate = text.length * STATUS_CHAR + 6;
          return (
            <g
              key={node.id}
              className={nodeClasses(node, selected === node.id, focus === node.id)}
              style={style}
              transform={`translate(${point.x} ${point.y})`}
              role={interactive ? "button" : undefined}
              tabIndex={interactive ? 0 : undefined}
              aria-pressed={interactive ? selected === node.id : undefined}
              aria-label={interactive ? `${node.id} ${text}`.trim() : undefined}
              onClick={interactive ? () => onSelect?.(node.id) : undefined}
              onKeyDown={interactive ? onKey(node.id) : undefined}
            >
              <rect className="ct-hit" x={-w / 2 - 4} y={-PILL_H / 2 - 4} width={w + 8} height={PILL_H + STATUS_H + 4} />
              <rect className="ct-pill" x={-w / 2} y={-PILL_H / 2} width={w} height={PILL_H} rx={3} />
              {node.timer && node.live && (
                <rect className="ct-bar" x={-w / 2} y={PILL_H / 2 - 1} width={Math.max(0, w * node.fraction)} height={2} />
              )}
              <text className="ct-label" y={0.5} dominantBaseline="middle">
                {node.id}
              </text>
              {text !== "" && <rect className="ct-plate" x={-plate / 2} y={PILL_H / 2 + 2} width={plate} height={12} rx={2} />}
              <text className="ct-status" y={PILL_H / 2 + 11}>
                {text}
              </text>
              {node.listeners > 0 && (
                <g className="ct-count" transform={`translate(${w / 2} ${-PILL_H / 2})`}>
                  <circle r={6.5} />
                  <text dominantBaseline="central">{node.listeners}</text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
