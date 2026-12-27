import { useMemo, useRef, type CSSProperties, type KeyboardEvent } from "react";
import { Fresh, SERVER_WIDTH, longestFit, useFreshAt, useHead, useSize, useTick, type Head, type Recording } from "../kit/tape/index.ts";
import { HOP, layoutTree, treeHeight, type CardBox, type Size, type Wire } from "./layout.ts";
import { ROOT } from "./program.ts";
import { countdown, deadlineOwner, skewAt, viewAt, type NodeView, type Shape } from "./view.ts";

interface Props {
  readonly tree: Shape;
  readonly recording: Recording;
  readonly head: Head;
  readonly wide: Size;
  readonly narrow: Size;
  readonly label: string;
  readonly selected?: string | null;
  readonly focus?: string | null;
  readonly onSelect?: (id: string) => void;
}

const CAUSES = { done: "done", canceled: "canceled", deadline: "deadline", other: "aborted" } as const;

interface EdgeProps {
  readonly node: NodeView;
  readonly wire: Wire;
  readonly head: Head;
}

function Edge({ node, wire, head }: EdgeProps) {
  const fresh = useFreshAt(head, node.endedAt);
  const delay = { "--delay": `${Math.max(0, node.hop - 1) * HOP}ms` } as CSSProperties;
  const state = !node.born ? " is-ghost" : node.edge ? " is-on" : " is-off";
  const pulled = fresh && node.hop === 0;
  return (
    <g className={`ct-edge${state}${pulled ? " is-pulled" : ""}`} style={delay}>
      <path className="ct-wire" d={wire.path} />
      {(node.edge || fresh) && <path className="ct-listener" d={wire.path} pathLength={1} />}
      {node.hop > 0 && node.endedAt !== null && (
        <Fresh head={head} at={node.endedAt} className={`ct-pulse is-${node.cause}`}>
          <path d={wire.path} pathLength={1} />
        </Fresh>
      )}
      {node.born && <circle className="ct-plug" cx={wire.plug.x} cy={wire.plug.y} r={3} />}
    </g>
  );
}

function Remaining({ node, owner, head, recording, width }: { node: NodeView; owner: string | null; head: Head; recording: Recording; width: number }) {
  const text = useHead(head, (t) => {
    if (node.dropped) return longestFit(["never cancelled", "dropped"], width) ?? "";
    if (node.deadline === null) return longestFit(["no deadline", "no limit"], width) ?? "";
    const left = countdown(node.deadline - (t + skewAt(recording, t)));
    return longestFit(owner === null || owner === node.id ? [`${left} left`, left] : [`${left} from ${owner}`, `${left} left`, left], width) ?? "";
  });
  return <>{text}</>;
}

interface CardProps {
  readonly node: NodeView;
  readonly box: CardBox;
  readonly owner: string | null;
  readonly head: Head;
  readonly recording: Recording;
  readonly selected: boolean;
  readonly focused: boolean;
  readonly onSelect?: (id: string) => void;
}

function Card({ node, box, owner, head, recording, selected, focused, onSelect }: CardProps) {
  const timer = useRef<SVGRectElement>(null);
  const fresh = useFreshAt(head, node.endedAt);
  const isRoot = node.id === ROOT;
  const ticking = node.live && node.timer && node.deadline !== null;
  const inner = box.width - 2;

  useTick(
    head,
    (t) => {
      if (!ticking || node.deadline === null || node.bornAt === null) return;
      const total = Math.max(1, node.deadline - node.bornAt);
      const left = Math.max(0, Math.min(1, (node.deadline - (t + skewAt(recording, t))) / total));
      timer.current?.setAttribute("width", String(inner * left));
    },
    ticking,
  );

  const interactive = Boolean(onSelect) && !isRoot;
  const ended = node.cause ? CAUSES[node.cause] : "";
  const classes = [
    "ct-node",
    isRoot ? "is-root" : "",
    !node.born ? "is-ghost" : node.live ? "is-live" : `is-dead is-${node.cause}`,
    node.timer ? "has-timer" : "",
    node.dropped ? "is-dropped" : "",
    selected ? "is-selected" : "",
    focused ? "is-focus" : "",
    interactive ? "is-button" : "",
    ...node.tags.map((tag) => `tag-${tag}`),
  ];
  const style = { "--delay": fresh ? `${node.hop * HOP}ms` : "0ms" } as CSSProperties;

  const onKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelect?.(node.id);
  };

  return (
    <g
      className={classes.filter(Boolean).join(" ")}
      style={style}
      transform={`translate(${box.x - box.width / 2} ${box.y})`}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-pressed={interactive ? selected : undefined}
      aria-label={interactive ? `${node.id} ${node.born ? (node.live ? "running" : ended) : "not started"}` : undefined}
      onClick={interactive ? () => onSelect?.(node.id) : undefined}
      onKeyDown={interactive ? onKeyDown : undefined}
    >
      {selected && <rect className="ct-ring" x={-3.5} y={-3.5} width={box.width + 7} height={box.height + 7} rx={4} />}
      <rect className="ct-card" width={box.width} height={box.height} rx={2} />
      <text className="ct-name" x={7} y={14.5}>
        {node.id}
      </text>
      {isRoot && (
        <text className="ct-status" x={7} y={28}>
          {node.listeners === 1 ? "1 listener" : `${node.listeners} listeners`}
        </text>
      )}
      {!isRoot && node.live && (
        <text className="ct-status" x={7} y={28}>
          <Remaining node={node} owner={owner} head={head} recording={recording} width={box.width - 10} />
        </text>
      )}
      {ticking && <rect className="ct-timer" ref={timer} x={1} y={box.height - 3} width={inner} height={2} />}
      {!isRoot && node.endedAt !== null && (
        <Fresh head={head} at={node.endedAt} className="ct-ended">
          <text className="ct-status" x={7} y={28}>
            {ended}
          </text>
        </Fresh>
      )}
    </g>
  );
}

export function Tree({ tree, recording, head, wide, narrow, label, selected = null, focus = null, onSelect }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const measured = useSize(area);
  const changes = useHead(head, (t) => recording.changes.filter((change) => change.at <= t).length);

  const width = measured?.width ?? SERVER_WIDTH;
  const size = measured?.narrow ? narrow : wide;
  const layout = useMemo(() => layoutTree(tree, width, size), [tree, width, size]);
  const nodes = useMemo(() => viewAt(tree, recording, changes), [tree, recording, changes]);
  const heights = { "--wide-h": `${treeHeight(wide)}px`, "--narrow-h": `${treeHeight(narrow)}px` } as CSSProperties;

  return (
    <div className={`ct-tree tape-sized${nodes.some((node) => node.id === focus) ? " has-focus" : ""}`} ref={area} style={heights}>
      <svg
        className="tape-svg"
        width="100%"
        height="100%"
        viewBox={measured === null ? `0 0 ${SERVER_WIDTH} ${treeHeight(size)}` : undefined}
        role="group"
        aria-label={label}
      >
        {nodes.map((node) => {
          const wire = layout.wires.get(node.id);
          return wire && <Edge key={`edge-${node.id}`} node={node} wire={wire} head={head} />;
        })}
        {nodes.map((node) => {
          const box = layout.cards.get(node.id);
          return (
            box && (
              <Card
                key={node.id}
                node={node}
                box={box}
                owner={deadlineOwner(nodes, node)}
                head={head}
                recording={recording}
                selected={selected === node.id}
                focused={focus === node.id}
                onSelect={onSelect}
              />
            )
          );
        })}
      </svg>
    </div>
  );
}
