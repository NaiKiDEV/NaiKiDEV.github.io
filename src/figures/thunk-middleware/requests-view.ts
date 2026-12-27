import type { DropShape } from "../kit/tape/Drops.tsx";
import type { Piece, Tone as BandTone } from "../kit/tape/bands.ts";
import type { Recording } from "../kit/tape/recorder.ts";
import type { LaneBox, RunShape } from "../kit/tape/runs.ts";
import { inputAt, type Tape } from "../kit/tape/simulate.ts";
import { STATE_KEY, seenKey, type Readout, type Seen } from "./scenario.ts";

export type Size = "wide" | "narrow" | "docked";
export type Field = "status" | "waiting" | "items" | "error" | "caller";

export interface BandLine {
  readonly field: Field;
  readonly name: string;
  readonly y: number;
}

export interface RequestsLayout {
  readonly left: number;
  readonly inputY: number;
  readonly tick: readonly [number, number];
  readonly lanes: readonly LaneBox[];
  readonly gate: number;
  readonly bands: readonly BandLine[];
  readonly band: number;
  readonly height: number;
}

interface Measures {
  readonly left: number;
  readonly start: number;
  readonly pitch: number;
  readonly bar: number;
  readonly list: number;
  readonly header: number;
  readonly gate: number;
  readonly band: number;
  readonly gap: number;
  readonly fields: readonly (readonly [Field, string])[];
}

const FULL: Measures["fields"] = [
  ["status", "status"],
  ["waiting", "waiting for"],
  ["items", "items"],
  ["error", "error"],
  ["caller", "caller"],
];

const SHORT = FULL.map(([field, name]) => [field, field === "waiting" ? "waiting" : name] as const);

const MEASURES: Readonly<Record<Size, Measures>> = {
  wide: { left: 82, start: 27, pitch: 18, bar: 14, list: 2, header: 1, gate: 7, band: 16, gap: 6, fields: FULL },
  narrow: { left: 62, start: 27, pitch: 18, bar: 14, list: 2, header: 1, gate: 7, band: 16, gap: 6, fields: SHORT },
  docked: { left: 66, start: 21, pitch: 12.5, bar: 11, list: 2, header: 2, gate: 4, band: 13, gap: 2.5, fields: FULL.filter(([field]) => field !== "waiting" && field !== "error") },
};

const RULER = 22;

export function layoutFor(size: Size): RequestsLayout {
  const m = MEASURES[size];
  const list = m.start + m.list * m.pitch;
  const header = list + 2 + m.header * m.pitch;
  const gate = header + 2;
  const first = gate + m.gate;
  return {
    left: m.left,
    inputY: 11,
    tick: size === "docked" ? [14, 20] : [15, 24],
    lanes: [
      { id: "list", top: m.start, height: m.list * m.pitch, rows: m.list, bar: m.bar },
      { id: "header", top: list + 2, height: m.header * m.pitch, rows: m.header, bar: m.bar },
    ],
    gate,
    band: m.band,
    bands: m.fields.map(([field, name], i) => ({ field, name, y: first + i * (m.band + m.gap) })),
    height: Math.ceil(first + m.fields.length * (m.band + m.gap) + 6 + RULER),
  };
}

interface Value {
  readonly tone: BandTone;
  readonly texts: readonly string[];
}

const STATUS_TONES: Readonly<Record<Readout["status"], BandTone>> = { idle: "quiet", loading: "live", succeeded: "plain", failed: "bad" };
const NONE = "none";

function readField(field: Exclude<Field, "caller">, state: Readout, category: string | null): Value | null {
  if (field === "status") return state.status === "idle" ? null : { tone: STATUS_TONES[state.status], texts: [state.status] };
  const text = state[field];
  if (text === NONE) return null;
  const [head, ...rest] = text.split(" ");
  const tail = rest.join(" ");
  if (field === "waiting") return { tone: "live", texts: [text, tail || head] };
  if (field === "error") return { tone: "bad", texts: [text, head, tail || "timeout"] };
  if (state.itemsTone === "error") return { tone: "bad", texts: [`${text}, stale`, text] };
  return { tone: state.itemsTone === "muted" ? "quiet" : tail === category ? "good" : "plain", texts: [text] };
}

function readCaller(seen: Seen): Value {
  const tone = seen.tone === "error" ? "bad" : seen.short === "waiting" ? "live" : "plain";
  return { tone, texts: seen.long === seen.short ? [seen.long] : [seen.long, seen.short] };
}

export function piecesOf(field: Field, recording: Recording, tape: Tape<string>, until: number): Piece[] {
  const key = field === "caller" ? seenKey("list") : STATE_KEY;
  const landings = new Set(recording.spans.flatMap((span) => [span.end, span.cut]));
  const changes = recording.changes.filter((change) => change.key === key);
  const pieces: Piece[] = [];
  let before = "";
  changes.forEach((change, i) => {
    const to = changes[i + 1]?.at ?? until;
    if (to <= change.at) return;
    const value =
      field === "caller"
        ? readCaller(change.value as Seen)
        : readField(field, change.value as Readout, inputAt(tape, change.at)?.value ?? null);
    const text = value?.texts[0] ?? "";
    const last = pieces.at(-1);
    if (value && last && last.to === change.at && last.tone === value.tone && last.texts[0] === text) {
      pieces[pieces.length - 1] = { ...last, to };
    } else if (value) {
      pieces.push({ from: change.at, to, ...value, landed: landings.has(change.at) && text !== before });
    }
    before = text;
  });
  return pieces;
}

const SHIFT = -4;

export function dropsOf(shapes: readonly RunShape[], layout: RequestsLayout, status: readonly Piece[]): DropShape[] {
  const yOf = (fields: readonly Field[]) => layout.bands.filter((line) => fields.includes(line.field)).map((line) => line.y);
  return shapes.flatMap(({ span, y, height }): DropShape[] => {
    if (span.end === null || span.outcome === null) return [];
    const from = y + height;
    const refuse = (at: number): DropShape => ({ id: `${span.id}`, at, from, to: layout.gate, refused: true, bad: false, shift: paired(at) ? SHIFT : 0 });
    const land = (at: number, fields: readonly Field[], bad: boolean): DropShape => {
      const stops = yOf(fields);
      return { id: `${span.id}:${fields[1]}`, at, from, to: Math.max(...stops), stops, refused: false, bad };
    };
    const paired = (at: number) => shapes.some((other) => other.span.id !== span.id && other.span.end === at && other.span.outcome !== "dropped");
    const reject = (at: number): DropShape => {
      const applied = status.some((piece) => piece.from === at && piece.tone === "bad");
      const last = shapes.every((other) => other.span.id <= span.id || other.span.end !== at || other.span.outcome !== span.outcome);
      return applied && last ? land(at, ["status", "error"], true) : { ...refuse(at), id: `${span.id}:reject` };
    };
    if (span.outcome === "dropped") return [refuse(span.end)];
    if (span.outcome === "failed") return [reject(span.end)];
    if (span.outcome !== "aborted") return [land(span.end, ["status", "items"], span.outcome === "stale")];
    return [reject(span.cut ?? span.end), ...(span.cut !== null && span.cut < span.end ? [refuse(span.end)] : [])];
  });
}
