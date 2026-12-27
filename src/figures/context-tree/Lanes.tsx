import { useMemo, type CSSProperties } from "react";
import { setFocus } from "../kit/flags";
import {
  Drops,
  Fresh,
  RunPrints,
  Runs,
  rightOf,
  textWidth,
  useHead,
  xAt,
  type Head,
  type Mark,
  type PlotView,
  type Recording,
  type Scale,
} from "../kit/tape/index.ts";
import { drawLanes, type Ending, type Post } from "./lanes.ts";
import { LANE, type Size } from "./layout.ts";
import { FIGURE, type Program } from "./program.ts";
import { skewAt, type Shape } from "./view.ts";

interface Props {
  readonly plot: PlotView;
  readonly program: Program;
  readonly tree: Shape;
  readonly recording: Recording;
  readonly head: Head;
  readonly size: Size;
  readonly focus: string | null;
}

function MarkNote({ mark, text, scale, head, y }: { mark: Mark; text: string; scale: Scale; head: Head; y: number }) {
  const shown = useHead(head, (t) => t >= mark.at);
  if (!shown) return null;
  const x = xAt(scale, mark.at);
  const width = textWidth(text);
  const before = x + 6 + width > rightOf(scale);
  return (
    <g className="ct-mark">
      <path d={`M${x} ${y - 11}v13`} />
      <text x={before ? x - 6 : x + 6} y={y} textAnchor={before ? "end" : "start"}>
        {text}
      </text>
    </g>
  );
}

interface PostProps {
  readonly post: Post;
  readonly ending: Ending | undefined;
  readonly scale: Scale;
  readonly head: Head;
  readonly recording: Recording;
}

function DeadlinePost({ post, ending, scale, head, recording }: PostProps) {
  const state = useHead(head, (t) => {
    if (t < post.bornAt) return "";
    return `${post.deadline - skewAt(recording, t)}|${post.endedAt !== null && t >= post.endedAt ? "over" : "ahead"}`;
  });
  if (state === "") return null;
  const [time, phase] = state.split("|");
  const due = Number(time);
  const from = xAt(scale, post.endedAt ?? post.bornAt);
  const to = xAt(scale, due);
  const text = ending?.anchor === "start" ? ending.x : (ending?.x ?? 0) - (ending?.width ?? 0);
  const covered = phase === "over" && ending !== undefined && to > text - 5 && to < text + ending.width + 5;
  const inside = due <= scale.duration && !covered;
  if (phase === "over" && (post.done || (post.endedAt !== null && due <= post.endedAt))) return null;
  return (
    <g className={`ct-post is-${phase}${post.own ? " is-own" : ""}`}>
      {to > from && <line className="ct-post-line" x1={from} x2={to} y1={post.y} y2={post.y} />}
      {inside && <line className="ct-post-flag" x1={to} x2={to} y1={post.y - post.height / 2 - 1} y2={post.y + post.height / 2 + 1} />}
    </g>
  );
}

function EndNote({ ending, head }: { ending: Ending; head: Head }) {
  const shown = useHead(head, (t) => t >= ending.at);
  if (!shown) return null;
  const style = { "--delay": `${ending.delay}ms` } as CSSProperties;
  return (
    <Fresh head={head} at={ending.at} className={`ct-ending is-${ending.cause}`} style={style}>
      {ending.anchor === "start" && (
        <rect className="run-plate" x={ending.x - 3} y={ending.y - 10} width={ending.width + 6} height={12} />
      )}
      <text x={ending.x} y={ending.y} textAnchor={ending.anchor}>
        {ending.text}
      </text>
    </Fresh>
  );
}

export function Lanes({ plot, program, tree, recording, head, size, focus }: Props) {
  const { left, width, duration } = plot.scale;
  const m = LANE[size];

  const { scale, drawing } = useMemo(() => {
    const fixed: Scale = { left, width, duration };
    return { scale: fixed, drawing: drawLanes(program, tree, recording, fixed, size) };
  }, [program, tree, recording, size, left, width, duration]);

  const focused = drawing.names.some((name) => name.id === focus);
  const right = rightOf(scale);
  const noteOf = (mark: Mark) => (mark.kind === "jump" && program.jump ? `clock ${program.jump.ms / 1000}s` : mark.label);

  return (
    <>
      {recording.marks.length > 0 && (
        <text className="lane-name" x={0} y={m.start - 7}>
          input
        </text>
      )}
      {recording.marks.map((mark) => (
        <MarkNote key={mark.id} mark={mark} text={noteOf(mark)} scale={scale} head={head} y={m.start - 7} />
      ))}
      {drawing.names.map((name) => (
        <g
          key={name.id}
          className={`lane${focused ? (focus === name.id ? " is-focus" : " is-dim") : ""}`}
          onPointerEnter={(event) => {
            if (event.pointerType !== "touch") setFocus(FIGURE, name.id);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType !== "touch") setFocus(FIGURE, null);
          }}
        >
          <rect className="lane-hit" x={0} y={name.top} width={right} height={name.height} />
          <text className="lane-name" x={name.x} y={name.y}>
            {name.id}
          </text>
          <line className="lane-rule" x1={left} x2={right} y1={name.y - 4} y2={name.y - 4} />
          {drawing.posts
            .filter((post) => post.id === name.id)
            .map((post) => (
              <DeadlinePost key={post.id} post={post} ending={drawing.endings.find((each) => each.id === post.id)} scale={scale} head={head} recording={recording} />
            ))}
          <RunPrints shapes={drawing.shapes.filter(({ span }) => span.lane === name.id)} scale={scale} />
          <Runs shapes={drawing.shapes.filter(({ span }) => span.lane === name.id)} scale={scale} head={head} focus={focus} />
        </g>
      ))}
      <Drops drops={drawing.links} scale={scale} head={head} />
      {drawing.endings.map((ending) => (
        <EndNote key={ending.id} ending={ending} head={head} />
      ))}
    </>
  );
}
