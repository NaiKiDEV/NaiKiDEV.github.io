import type { DropShape } from "../kit/tape/Drops.tsx";
import { longestFit, textWidth } from "../kit/tape/labels.ts";
import type { Recording, Span } from "../kit/tape/recorder.ts";
import { shapeRuns, type LaneBox, type RunShape } from "../kit/tape/runs.ts";
import { rightOf, xAt, type Scale } from "../kit/tape/scale.ts";
import { HOP, LANE, type Size } from "./layout.ts";
import type { Program } from "./program.ts";
import { viewAt, type NodeView, type Shape } from "./view.ts";

export interface Ending {
  readonly id: string;
  readonly at: number;
  readonly text: string;
  readonly cause: string;
  readonly x: number;
  readonly y: number;
  readonly anchor: "start" | "end";
  readonly width: number;
  readonly delay: number;
}

export interface Post {
  readonly id: string;
  readonly deadline: number;
  readonly bornAt: number;
  readonly endedAt: number | null;
  readonly own: boolean;
  readonly done: boolean;
  readonly y: number;
  readonly height: number;
}

export interface LaneName {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly top: number;
  readonly height: number;
}

export interface LanesDrawing {
  readonly names: readonly LaneName[];
  readonly shapes: readonly RunShape[];
  readonly endings: readonly Ending[];
  readonly posts: readonly Post[];
  readonly links: readonly DropShape[];
}

const DAY = 24 * 60 * 60 * 1000;
const ENDED = { done: "done", canceled: "canceled", deadline: "deadline", other: "aborted" } as const;

export function timeoutText(ms: number): string {
  return Math.abs(ms) >= DAY ? `${ms / DAY}d` : `${ms / 1000}s`;
}

const drawn = (span: Span): Span => {
  if (span.outcome === "aborted") return { ...span, cut: span.end };
  return span.outcome === "failed" ? { ...span, outcome: "stale" } : span;
};

export function drawLanes(program: Program, tree: Shape, recording: Recording, scale: Scale, size: Size): LanesDrawing {
  const m = LANE[size];
  const final = viewAt(tree, recording, recording.changes.length);
  const node = (id: string) => final.find((each) => each.id === id) as NodeView;
  const specs = new Map(program.nodes.map((spec) => [spec.id, spec]));
  const boxes: LaneBox[] = program.nodes.map((spec, index) => ({
    id: spec.id,
    top: m.start + index * m.pitch,
    height: m.pitch,
    rows: 1,
    bar: m.bar,
  }));

  const texts = (span: Span) => {
    const spec = specs.get(span.lane);
    if (!spec) return [];
    if (spec.timeout === undefined) return ["no timeout"];
    return [`${timeoutText(spec.timeout)} timeout`, timeoutText(spec.timeout)];
  };

  const shapes = shapeRuns({ ...recording, spans: recording.spans.map(drawn) }, boxes, scale, { texts });
  const placed = shapes.map((shape) => ({
    ...shape,
    label: shape.label?.place === "bar" ? shape.label : null,
    delay: node(shape.span.lane).hop * HOP,
  }));
  const middle = (id: string) => {
    const box = boxes.find((each) => each.id === id) as LaneBox;
    return box.top + box.height / 2;
  };

  const endings = final.flatMap((each): Ending[] => {
    if (each.endedAt === null || each.cause === null || each.parent === null) return [];
    const x = xAt(scale, each.endedAt);
    const label = placed.find(({ span }) => span.lane === each.id)?.label;
    const timeout = specs.get(each.id)?.timeout;
    const short = ENDED[each.cause];
    const full = label || timeout === undefined ? short : `${timeoutText(timeout)} timeout, ${short}`;
    const text = longestFit([full], rightOf(scale) - x - 7) ?? short;
    const width = textWidth(text);
    const outside = x + 7 + width <= rightOf(scale);
    if (!outside && label && label.x + label.width + 8 > x - 7 - width) return [];
    return [
      {
        id: each.id,
        at: each.endedAt,
        text,
        cause: each.cause,
        x: outside ? x + 7 : x - 7,
        y: middle(each.id) + 4,
        anchor: outside ? "start" : "end",
        width,
        delay: each.hop * HOP,
      },
    ];
  });

  const links = final.flatMap((each): DropShape[] => {
    if (each.hop === 0 || each.endedAt === null || each.parent === null) return [];
    return [
      {
        id: `link-${each.id}`,
        at: each.endedAt,
        from: middle(each.parent) + m.bar / 2,
        to: middle(each.id) - m.bar / 2,
        refused: false,
        bad: each.cause === "deadline",
        delay: (each.hop - 1) * HOP,
      },
    ];
  });

  const posts = final.flatMap((each): Post[] => {
    if (each.deadline === null || each.bornAt === null || each.parent === null) return [];
    const parent = final.find((other) => other.id === each.parent);
    return [
      {
        id: each.id,
        deadline: each.deadline,
        bornAt: recording.spans.find((span) => span.lane === each.id)?.at ?? 0,
        endedAt: each.endedAt,
        own: parent?.deadline !== each.deadline,
        done: each.cause === "done",
        y: middle(each.id),
        height: m.bar,
      },
    ];
  });

  return {
    names: program.nodes.map((spec) => ({
      id: spec.id,
      x: Math.max(0, node(spec.id).depth - 1) * m.indent,
      y: middle(spec.id) + 4,
      top: middle(spec.id) - m.pitch / 2,
      height: m.pitch,
    })),
    shapes: placed,
    endings,
    posts,
    links,
  };
}
