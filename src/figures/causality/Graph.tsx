import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Fresh, rightOf, textWidth, type Head, type Scale } from "../kit/tape/index.ts";
import type { ChainView } from "./chain.ts";
import { LOOP_LABEL, type Drawing, type Link, type Mark } from "./layout.ts";
import { Print, Ring, Shape } from "./marks.tsx";

export interface GraphProps {
  readonly drawing: Drawing;
  readonly scale: Scale;
  readonly head: Head;
  readonly count: number;
  readonly kept: ReadonlySet<number>;
  readonly view: ChainView;
  readonly order: ReadonlyMap<number, number>;
  readonly active: number | null;
  readonly pinned: number | null;
  readonly onHover: (seq: number | null) => void;
  readonly onPin: (seq: number | null) => void;
  readonly onPart: (part: string | null) => void;
}

const STEP = 70;
const LONGEST = 560;

const misfiled = (mark: Mark) => mark.node.entry.causedBy !== mark.node.truth;

function linkClass(link: Link, view: ChainView, childKept: boolean, parentKept: boolean): string {
  const classes = ["cz-edge", `is-${link.kind}`];
  if (!childKept) classes.push("is-ghost");
  else if (!parentKept && link.kind !== "missed") classes.push("is-lost");
  if (link.kind !== "missed" && view.members.has(link.child) && view.members.has(link.parent))
    classes.push(view.stuck === null ? "is-chain" : "is-stuck");
  return classes.join(" ");
}

function markClass(mark: Mark, kept: boolean, view: ChainView, active: boolean, pinned: boolean): string {
  const { seq, node } = mark;
  const classes = ["cz-node", `is-${node.entry.kind}`];
  if (!kept) return [...classes, "is-ghost"].join(" ");
  if (view.members.has(seq)) classes.push(view.stuck === null ? "is-chain" : "is-stuck");
  if (view.missed.has(seq)) classes.push("is-missed");
  if (view.root === seq) classes.push("is-root");
  if (active) classes.push("is-active");
  if (pinned) classes.push("is-pinned");
  if (misfiled(mark)) classes.push("is-misfiled");
  if (node.entry.causedBy === null) classes.push("is-top");
  return classes.join(" ");
}

interface TagBox {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

function tagFor(mark: Mark, scale: Scale): TagBox {
  const { name, kind } = mark.node.entry;
  const width = textWidth(name, 11, "sans") + 8;
  const command = kind === "command";
  const after = mark.x + mark.half + 5;
  const before = command ? mark.end + 2 - width : mark.x - mark.half - 5 - width;
  return {
    name,
    width,
    x: command || after + width > rightOf(scale) ? Math.max(0, before) : after,
    y: command ? mark.y - mark.half - 6 : mark.y + 4,
  };
}

function covers(tag: TagBox | null, mark: Mark): boolean {
  if (!tag || !mark.label || Math.abs(mark.label.y - tag.y) > 12) return false;
  const width = textWidth(mark.node.entry.name, 11, "sans");
  return mark.label.x < tag.x + tag.width + 2 && tag.x - 2 < mark.label.x + width;
}

export function Graph(props: GraphProps) {
  const { drawing, scale, head, count, kept, view, order, active, pinned, onHover, onPin, onPart } = props;
  const refs = useRef(new Map<number, SVGGElement>());
  const [rover, setRover] = useState<number | null>(null);

  const visible = drawing.marks.slice(0, count);
  const reachable = visible.filter((mark) => kept.has(mark.seq)).map((mark) => mark.seq);
  const tabStop = reachable.includes(rover ?? -1) ? rover : reachable.includes(active ?? -1) ? active : (reachable[0] ?? null);
  const last = Math.max(1, ...order.values());
  const unit = Math.min(STEP, LONGEST / last);
  const delayed = (seq: number) => ({ "--delay": `${Math.round((order.get(seq) ?? 0) * unit)}ms` }) as CSSProperties;

  const move = (seq: number | undefined) => {
    if (seq === undefined) return;
    setRover(seq);
    refs.current.get(seq)?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<SVGGElement>, seq: number) => {
    const i = reachable.indexOf(seq);
    const usable = (link: Link) => link.kind !== "missed" && kept.has(link.child) && kept.has(link.parent) && link.child < count;
    const moves: Record<string, number | undefined> = {
      ArrowRight: reachable[i + 1],
      ArrowLeft: reachable[i - 1],
      ArrowUp: drawing.links.find((link) => link.child === seq && usable(link))?.parent,
      ArrowDown: drawing.links.find((link) => link.parent === seq && usable(link))?.child,
      Home: reachable[0],
      End: reachable.at(-1),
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

  const tagged = visible.find((mark) => mark.seq === active && mark.label === null);
  const tag = tagged ? tagFor(tagged, scale) : null;

  return (
    <g className={`cz-graph${view.members.size > 0 ? " has-chain" : ""}`}>
      {drawing.bands.map((y) => (
        <line key={y} className="cz-rule" x1={0} x2={rightOf(scale)} y1={y} y2={y} />
      ))}
      <Print drawing={drawing} />
      <g className="cz-edges">
        {drawing.links.map((link) => {
          if (link.child >= count) return null;
          const childKept = kept.has(link.child);
          const parentKept = kept.has(link.parent);
          const part = !childKept || link.kind === "missed" ? null : parentKept ? drawing.marks[link.child].node.via : "cut";
          return (
            <Fresh
              key={`${link.child}-${link.kind}`}
              head={head}
              at={drawing.marks[link.child].from}
              className={linkClass(link, view, childKept, parentKept)}
              style={delayed(link.child)}
            >
              <path className="cz-line" d={link.path} pathLength={link.kind === "explicit" || link.kind === "ambient" ? 1 : undefined} />
              {part && <path className="cz-hit" d={link.path} onPointerEnter={() => onPart(part)} onPointerLeave={() => onPart(null)} />}
            </Fresh>
          );
        })}
        {drawing.loops
          .filter((loop) => loop.to < count && kept.has(loop.from) && kept.has(loop.to))
          .map((loop) => (
            <Fresh key={loop.to} head={head} at={drawing.marks[loop.to].from} className="cz-loop">
              <path d={loop.path} />
              <text x={loop.x} y={loop.y}>
                {LOOP_LABEL}
              </text>
            </Fresh>
          ))}
      </g>
      <g className="cz-nodes">
        {visible.map((mark) => {
          const { seq } = mark;
          const { entry } = mark.node;
          if (!kept.has(seq)) {
            return (
              <g key={seq} className={markClass(mark, false, view, false, false)} aria-hidden="true">
                <Shape mark={mark} head={head} scale={scale} />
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
              className={markClass(mark, true, view, seq === active, seq === pinned)}
              style={delayed(seq)}
              role="button"
              tabIndex={seq === tabStop ? 0 : -1}
              aria-label={`${entry.name} ${entry.id}`}
              aria-pressed={seq === pinned}
              onPointerEnter={() => onHover(seq)}
              onPointerLeave={() => onHover(null)}
              onFocus={() => {
                setRover(seq);
                onHover(seq);
              }}
              onBlur={() => onHover(null)}
              onClick={() => onPin(pinned === seq ? null : seq)}
              onKeyDown={(event) => onKeyDown(event, seq)}
            >
              <rect
                className="cz-hit-node"
                x={mark.x - (entry.kind === "event" ? 9 : 2)}
                y={mark.y - 9}
                width={Math.max(entry.kind === "event" ? 18 : 11, mark.end - mark.x + 4)}
                height={18}
              />
              <Ring mark={mark} />
              <Shape mark={mark} head={head} scale={scale} />
              {mark.label && !covers(tag, mark) && (
                <text className={`cz-label${mark.label.inside ? " is-inside" : ""}`} x={mark.label.x} y={mark.label.y}>
                  {entry.name}
                </text>
              )}
            </g>
          );
        })}
      </g>
      {tag && (
        <g className="cz-tag" aria-hidden="true">
          <rect x={tag.x} y={tag.y - 11.5} width={tag.width} height={15} rx={1} />
          <text x={tag.x + 4} y={tag.y}>
            {tag.name}
          </text>
        </g>
      )}
    </g>
  );
}
