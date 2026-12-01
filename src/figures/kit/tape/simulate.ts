import { createClock, type VirtualClock } from "./clock.ts";
import { createRecorder, type Mark, type Recorder, type Recording, type Span } from "./recorder.ts";
import { unit } from "./random.ts";

export interface Stamped<I> {
  readonly at: number;
  readonly value: I;
}

export interface Tape<I> {
  readonly seed: number;
  readonly inputs: readonly Stamped<I>[];
}

export interface Env {
  readonly clock: VirtualClock;
  readonly rec: Recorder;
  readonly seed: number;
  random(key: string): number;
}

export interface Driver<I> {
  input(value: I): void;
  finish?(): void;
}

export type Scenario<I> = (env: Env) => Driver<I>;

export type Phase = "waiting" | "running" | "done";

export interface SpanView extends Span {
  readonly phase: Phase;
}

export interface Frame {
  readonly t: number;
  readonly spans: readonly SpanView[];
  readonly marks: readonly Mark[];
  readonly values: ReadonlyMap<string, unknown>;
}

export const EMPTY_RECORDING: Recording = { spans: [], marks: [], changes: [], end: 0 };

const LIMIT = 120_000;

export async function simulate<I>(scenario: Scenario<I>, tape: Tape<I>, limit = LIMIT): Promise<Recording> {
  const clock = createClock();
  const rec = createRecorder(clock.now);
  const driver = scenario({ clock, rec, seed: tape.seed, random: (key) => unit(tape.seed, key) });
  const inputs = [...tape.inputs].sort((a, b) => a.at - b.at);
  for (const input of inputs) clock.setTimeout(() => driver.input(input.value), input.at);
  await clock.run(limit);
  driver.finish?.();
  return rec.finish();
}

const upTo = (value: number | null, t: number) => (value !== null && value <= t ? value : null);

function viewSpan(span: Span, t: number): SpanView {
  const start = upTo(span.start, t);
  const end = upTo(span.end, t);
  return {
    ...span,
    start,
    cut: upTo(span.cut, t),
    end,
    outcome: end === null ? null : span.outcome,
    phase: end !== null ? "done" : start !== null ? "running" : "waiting",
  };
}

export function frameAt(recording: Recording, t: number): Frame {
  const values = new Map<string, unknown>();
  for (const change of recording.changes) if (change.at <= t) values.set(change.key, change.value);
  return {
    t,
    spans: recording.spans.filter((span) => span.at <= t).map((span) => viewSpan(span, t)),
    marks: recording.marks.filter((mark) => mark.at <= t),
    values,
  };
}

export function valueAt<T>(frame: Frame, key: string): T | undefined {
  return frame.values.get(key) as T | undefined;
}

export function inputAt<I>(tape: Tape<I>, t: number): Stamped<I> | undefined {
  let found: Stamped<I> | undefined;
  for (const input of tape.inputs) if (input.at <= t && (!found || input.at >= found.at)) found = input;
  return found;
}

export function branch<I>(tape: Tape<I>, t: number, value: I): Tape<I> {
  return { ...tape, inputs: [...tape.inputs.filter((input) => input.at <= t), { at: t, value }] };
}

export interface Layout {
  readonly rows: ReadonlyMap<number, number>;
  readonly counts: ReadonlyMap<string, number>;
}

export function stack(recording: Recording): Layout {
  const rows = new Map<number, number>();
  const counts = new Map<string, number>();
  const lanes = new Map<string, Span[]>();
  for (const span of recording.spans) lanes.set(span.lane, [...(lanes.get(span.lane) ?? []), span]);
  for (const [lane, spans] of lanes) {
    const ends: number[] = [];
    for (const span of [...spans].sort((a, b) => a.at - b.at || a.id - b.id)) {
      const stop = span.cut ?? span.end ?? Number.POSITIVE_INFINITY;
      const free = ends.findIndex((end) => end <= span.at);
      const row = free === -1 ? ends.length : free;
      ends[row] = stop;
      rows.set(span.id, row);
    }
    counts.set(lane, Math.max(1, ends.length));
  }
  return { rows, counts };
}
