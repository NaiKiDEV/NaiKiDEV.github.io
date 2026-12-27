import { useMemo } from "react";
import { setFocus } from "../kit/flags";
import {
  BandRow,
  Drops,
  RunPrints,
  Runs,
  rightOf,
  shapeBands,
  shapeRuns,
  useHead,
  xAt,
  type Head,
  type PlotView,
  type Recording,
  type Scale,
  type Tape,
} from "../kit/tape/index.ts";
import type { Bug } from "./broken.ts";
import { FIGURE } from "./scenario.ts";
import { dropsOf, keysOf, layoutFor, placeKeys, resultPieces, nameOf, type FigureLayout, type LaneLayout, type PlacedKey, type Size } from "./view.ts";

interface Props {
  readonly plot: PlotView;
  readonly recording: Recording;
  readonly tape: Tape<string>;
  readonly head: Head;
  readonly size: Size;
  readonly bug: Bug | null;
  readonly focus: string | null;
}

const GLYPHS = {
  space: "M-3 -3v2.5h6v-2.5",
  erase: "M4 -4h-6l-3 3.5l3 3.5h6zM-0.5 -2l2.6 3M2.1 -2l-2.6 3",
  clear: "M-4 -7.5h8v8h-8zM-1.7 -5.2l3.4 3.4M1.7 -5.2l-3.4 3.4",
  change: "M-3 -3h6",
} as const;

function Key({ mark, scale, layout, head }: { mark: PlacedKey; scale: Scale; layout: FigureLayout; head: Head }) {
  const typed = useHead(head, (t) => t >= mark.at);
  const x = xAt(scale, mark.at);
  return (
    <g className={`cm-key${typed ? " is-typed" : ""}`}>
      <path className="cm-tick" d={`M${mark.x} ${layout.keyY + 3}L${x} ${layout.tick[0]}V${layout.tick[1]}`} />
      {mark.kind === "char" ? (
        <text x={mark.x} y={layout.keyY} textAnchor="middle">
          {mark.text}
        </text>
      ) : (
        <path className="cm-glyph" transform={`translate(${mark.x} ${layout.keyY})`} d={GLYPHS[mark.kind]} />
      )}
    </g>
  );
}

function LaneFrame({ lane, scale, name, size }: { lane: LaneLayout; scale: Scale; name: string; size: Size }) {
  const right = rightOf(scale);
  return (
    <>
      <rect className="lane-hit" x={0} y={lane.nameY - 12} width={right} height={lane.bottom - lane.nameY + 14} />
      <text className="lane-name" x={0} y={lane.nameY}>
        {name}
      </text>
      {size === "wide" && (
        <text x={0} y={lane.band + lane.bandHeight / 2 + 4}>
          results
        </text>
      )}
      <line className="lane-gate" x1={scale.left} x2={right} y1={lane.gate} y2={lane.gate} />
      <line className="lane-rule" x1={scale.left} x2={right} y1={lane.bottom + 0.5} y2={lane.bottom + 0.5} />
    </>
  );
}

export function Chart({ plot, recording, tape, head, size, bug, focus }: Props) {
  const { scale } = plot;
  const { left, width, duration } = scale;
  const layout = useMemo(() => layoutFor(size, bug === "parallel-default"), [size, bug]);

  const drawn = useMemo(() => {
    const fixed: Scale = { left, width, duration };
    const shapes = shapeRuns(recording, layout.lanes, fixed, { texts: (span) => [nameOf(span.label)] });
    const drops = dropsOf(shapes, layout.lanes);
    return {
      scale: fixed,
      keys: placeKeys(keysOf(tape), fixed),
      lanes: layout.lanes.map((lane) => ({
        lane,
        shapes: shapes.filter(({ span }) => span.lane === lane.id),
        drops: drops.filter((drop) => shapes.some(({ span }) => `${span.id}` === drop.id && span.lane === lane.id)),
        bands: shapeBands(resultPieces(recording, tape, lane.id, duration), fixed, 11),
      })),
    };
  }, [recording, tape, layout, left, width, duration]);

  const focused = layout.lanes.some((lane) => lane.id === focus);

  return (
    <>
      <g>
        {size !== "narrow" && (
          <text className="lane-name" x={0} y={layout.keyY + 3}>
            input
          </text>
        )}
        {drawn.keys.map((mark) => (
          <Key key={`${mark.at}`} mark={mark} scale={drawn.scale} layout={layout} head={head} />
        ))}
      </g>
      {drawn.lanes.map(({ lane, shapes, drops, bands }) => (
        <g
          key={lane.id}
          className={`lane${focused ? (focus === lane.id ? " is-focus" : " is-dim") : ""}`}
          data-lane={lane.id}
          onPointerEnter={(event) => {
            if (event.pointerType !== "touch") setFocus(FIGURE, lane.id);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType !== "touch") setFocus(FIGURE, null);
          }}
        >
          <LaneFrame lane={lane} scale={drawn.scale} name={lane.id === "switch" && bug === "parallel-default" ? "default" : lane.id} size={size} />
          <RunPrints shapes={shapes} scale={drawn.scale} />
          <BandRow shapes={bands} scale={drawn.scale} head={head} y={lane.band} height={lane.bandHeight} />
          <Drops drops={drops} scale={drawn.scale} head={head} />
          <Runs shapes={shapes} scale={drawn.scale} head={head} dimTags={false} />
        </g>
      ))}
    </>
  );
}
