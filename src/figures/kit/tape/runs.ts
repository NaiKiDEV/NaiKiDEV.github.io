import type { Recording, Span } from "./recorder.ts";
import { placeRow, type PlacedLabel, type RowItem } from "./labels.ts";
import { rightOf, xAt, type Scale } from "./scale.ts";
import { stack } from "./simulate.ts";

export type RunPhase = "hidden" | "waiting" | "running" | "carrying" | "done";

export interface LaneBox {
  readonly id: string;
  readonly top: number;
  readonly height: number;
  readonly rows: number;
  readonly bar: number;
  readonly headroom?: number;
}

export interface RunShape {
  readonly span: Span;
  readonly y: number;
  readonly height: number;
  readonly label: PlacedLabel | null;
  readonly labelY: number;
  readonly delay?: number;
}

const CROSS = 4;

const stopOf = (span: Span, end: number) => span.cut ?? span.end ?? end;

export function solidEnd(span: Span, end: number): number {
  return span.start === null ? span.at : Math.max(span.start, Math.min(stopOf(span, end), span.end ?? end));
}

export function phaseOf(span: Span, t: number): RunPhase {
  if (t < span.at) return "hidden";
  if (span.end !== null && t >= span.end) return "done";
  if (span.start === null || t < span.start) return "waiting";
  return span.cut !== null && t >= span.cut ? "carrying" : "running";
}

function itemOf(span: Span, scale: Scale, end: number, texts: readonly string[]): RowItem {
  const x = (t: number) => xAt(scale, t);
  const stop = span.end ?? end;
  const solid = solidEnd(span, end);
  const inner = x(solid) - (span.outcome === "failed" ? CROSS : 0);
  const waitTo = span.start ?? Math.min(stop, span.cut ?? stop);
  return {
    id: span.id,
    from: x(span.at),
    to: x(Math.max(stop, waitTo)),
    bar: span.start !== null && solid > span.start ? [x(span.start), Math.max(x(span.start), inner)] : null,
    strip: span.start !== null && span.cut !== null && stop > solid ? [x(solid), x(stop)] : null,
    wait: waitTo > span.at ? [x(span.at), x(waitTo)] : null,
    texts,
  };
}

export interface ShapeOptions {
  readonly size?: number;
  readonly texts?: (span: Span) => readonly string[];
}

export function shapeRuns(recording: Recording, lanes: readonly LaneBox[], scale: Scale, options: ShapeOptions = {}): RunShape[] {
  const { rows, counts } = stack(recording);
  const texts = options.texts ?? ((span: Span) => [span.label]);
  const out: RunShape[] = [];

  for (const lane of lanes) {
    const spans = recording.spans.filter((span) => span.lane === lane.id);
    if (spans.length === 0) continue;
    const used = Math.max(lane.rows, counts.get(lane.id) ?? 1);
    const room = lane.height - (lane.headroom ?? 0);
    const pitch = room / used;
    const height = Math.min(lane.bar, pitch - 1.5);
    const labelled = (span: Span) => height >= 9.5 || (span.start === null && pitch >= 8.5);

    for (let row = 0; row < used; row += 1) {
      const inRow = spans.filter((span) => (rows.get(span.id) ?? 0) === row).sort((a, b) => a.at - b.at || a.id - b.id);
      const y = lane.top + (lane.headroom ?? 0) + row * pitch + (pitch - height) / 2;
      const labels = placeRow(
        inRow.map((span) => itemOf(span, scale, scale.duration, labelled(span) ? texts(span) : [])),
        { right: rightOf(scale), left: scale.left, size: options.size, headroom: row === 0 && Boolean(lane.headroom) },
      );
      for (const span of inRow) {
        const label = labels.find((each) => each.id === span.id) ?? null;
        out.push({ span, y, height, label, labelY: label?.place === "above" ? y - 4 : y + height / 2 + 4 });
      }
    }
  }
  return out;
}
