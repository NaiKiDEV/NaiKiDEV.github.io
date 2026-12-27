import { useMemo } from "react";
import { setFocus } from "../kit/flags";
import {
  BandRow,
  Drops,
  RunPrints,
  Runs,
  nudged,
  rightOf,
  shapeBands,
  shapeRuns,
  textWidth,
  useHead,
  xAt,
  type Head,
  type PlotView,
  type Recording,
  type Scale,
  type Tape,
} from "../kit/tape/index.ts";
import { FIGURE, INPUT_LANE } from "./scenario.ts";
import { dropsOf, layoutFor, piecesOf, type RequestsLayout, type Size } from "./requests-view.ts";

interface Props {
  readonly plot: PlotView;
  readonly recording: Recording;
  readonly tape: Tape<string>;
  readonly head: Head;
  readonly size: Size;
  readonly focus: string | null;
}

interface Note {
  readonly at: number;
  readonly text: string | null;
  readonly x: number;
}

const PARTS: Readonly<Record<string, string>> = { header: "condition", list: "list" };

const SKIP_SHIFT = 7;

function skipNotes(notes: readonly Note[], scale: Scale): Note[] {
  return notes.map((note, i) => {
    const next = notes[i + 1];
    const until = next ? xAt(scale, next.at) - 6 : rightOf(scale);
    return note.text !== null && note.x + textWidth(note.text) <= until ? note : { ...note, text: null };
  });
}

function notesOf(marks: readonly { readonly at: number; readonly label: string }[], scale: Scale, shift: number, limit: number): Note[] {
  const widths = marks.map((mark) => textWidth(mark.label));
  const anchors = marks.map((mark, i) => xAt(scale, mark.at) + (shift === 0 ? -widths[i] / 2 : shift));
  const placed = nudged(anchors, widths, 6, limit, [scale.left, rightOf(scale)]);
  return marks.map((mark, i) => {
    const spot = placed.find((each) => each.index === i);
    return { at: mark.at, text: spot ? mark.label : null, x: spot?.x ?? 0 };
  });
}

function Input({ note, layout, scale, head }: { note: Note; layout: RequestsLayout; scale: Scale; head: Head }) {
  const shown = useHead(head, (t) => t >= note.at);
  const x = xAt(scale, note.at);
  return (
    <g className={`thk-input${shown ? " is-on" : ""}`}>
      <line x1={x} x2={x} y1={layout.tick[0]} y2={layout.tick[1]} />
      {note.text && (
        <text x={note.x} y={layout.inputY}>
          {note.text}
        </text>
      )}
    </g>
  );
}

function Skip({ note, scale, head, y }: { note: Note; scale: Scale; head: Head; y: number }) {
  const shown = useHead(head, (t) => t >= note.at);
  return (
    <g className={`thk-skip${shown ? " is-on" : ""}`}>
      <circle cx={xAt(scale, note.at)} cy={y} r={3} />
      {note.text && shown && (
        <text x={note.x} y={y + 4}>
          {note.text}
        </text>
      )}
    </g>
  );
}

export function RequestsChart({ plot, recording, tape, head, size, focus }: Props) {
  const { left, width, duration } = plot.scale;
  const layout = useMemo(() => layoutFor(size), [size]);

  const drawn = useMemo(() => {
    const scale: Scale = { left, width, duration };
    const shapes = shapeRuns(recording, layout.lanes, scale);
    const marks = (lane: string) => recording.marks.filter((mark) => mark.lane === lane);
    return {
      scale,
      shapes,
      drops: dropsOf(shapes, layout, piecesOf("status", recording, tape, duration)),
      bands: layout.bands.map((line) => ({ line, shapes: shapeBands(piecesOf(line.field, recording, tape, duration), scale, 11) })),
      inputs: notesOf(marks(INPUT_LANE), scale, 0, 14),
      skips: skipNotes(notesOf(marks("header"), scale, SKIP_SHIFT, 2), scale),
    };
  }, [recording, tape, layout, left, width, duration]);

  const { scale } = drawn;
  const right = rightOf(scale);

  return (
    <>
      <text className="lane-name" x={0} y={layout.inputY}>
        category
      </text>
      {drawn.inputs.map((note) => (
        <Input key={note.at} note={note} layout={layout} scale={scale} head={head} />
      ))}
      <line className="lane-gate" x1={left} x2={right} y1={layout.gate} y2={layout.gate} />
      {layout.lanes.map((lane) => {
        const shapes = drawn.shapes.filter(({ span }) => span.lane === lane.id);
        const middle = lane.top + lane.height / lane.rows / 2;
        const faded = focus === "condition" && lane.id !== "header";
        return (
          <g
            key={lane.id}
            className={`lane${faded ? " is-dim" : focus === PARTS[lane.id] ? " is-focus" : ""}`}
            data-lane={lane.id}
            onPointerEnter={(event) => {
              if (event.pointerType !== "touch") setFocus(FIGURE, PARTS[lane.id]);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType !== "touch") setFocus(FIGURE, null);
            }}
          >
            <rect className="lane-hit" x={0} y={lane.top} width={right} height={lane.height} />
            <text className="lane-name" x={0} y={middle + 4}>
              {lane.id}
            </text>
            <RunPrints shapes={shapes} scale={scale} />
            <Runs shapes={shapes} scale={scale} head={head} focus={focus} />
            {lane.id === "header" && drawn.skips.map((note) => <Skip key={note.at} note={note} scale={scale} head={head} y={middle} />)}
          </g>
        );
      })}
      <Drops drops={drawn.drops} scale={scale} head={head} />
      {drawn.bands.map(({ line, shapes }) => (
        <g key={line.field} data-field={line.field}>
          <text x={0} y={line.y + layout.band / 2 + 4}>
            {line.name}
          </text>
          <line className="lane-rule" x1={left} x2={right} y1={line.y + layout.band + 0.5} y2={line.y + layout.band + 0.5} />
          <BandRow shapes={shapes} scale={scale} head={head} y={line.y} height={layout.band} />
        </g>
      ))}
    </>
  );
}
