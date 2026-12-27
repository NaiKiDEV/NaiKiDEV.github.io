import type { Change, Recording } from "../kit/tape/recorder.ts";
import { nudged, textWidth } from "../kit/tape/labels.ts";
import type { Piece, Tone } from "../kit/tape/bands.ts";
import type { LaneBox, RunShape } from "../kit/tape/runs.ts";
import { rightOf, xAt, type Scale } from "../kit/tape/scale.ts";
import type { Stamped, Tape } from "../kit/tape/simulate.ts";
import type { DropShape } from "../kit/tape/Drops.tsx";
import { LANES, shownKey, type Lane, type Shown } from "./scenario.ts";

export type Size = "wide" | "narrow" | "docked";

export interface LaneLayout extends LaneBox {
  readonly id: Lane;
  readonly nameY: number;
  readonly gate: number;
  readonly band: number;
  readonly bandHeight: number;
  readonly bottom: number;
}

export interface FigureLayout {
  readonly lanes: readonly LaneLayout[];
  readonly left: number;
  readonly keyY: number;
  readonly tick: readonly [number, number];
  readonly height: number;
}

interface Measures {
  readonly left: number;
  readonly start: number;
  readonly rows: Readonly<Record<Lane, number>>;
  readonly bar: number;
  readonly head: number;
  readonly headroom: number;
  readonly band: number;
  readonly gap: number;
}

const ROWS: Readonly<Record<Lane, number>> = { switch: 1, drop: 2, queue: 3, parallel: 3 };

const MEASURES: Readonly<Record<Size, Measures>> = {
  wide: { left: 70, start: 32, rows: { switch: 31, drop: 36, queue: 54, parallel: 54 }, bar: 14, head: 0, headroom: 13, band: 15, gap: 12 },
  narrow: { left: 1, start: 32, rows: { switch: 16, drop: 32, queue: 48, parallel: 48 }, bar: 13, head: 14, headroom: 0, band: 15, gap: 9 },
  docked: { left: 66, start: 19, rows: { switch: 35, drop: 25, queue: 36, parallel: 36 }, bar: 12, head: 0, headroom: 19, band: 12.5, gap: 3 },
};

const RULER = 22;

export function layoutFor(size: Size, crowded = false): FigureLayout {
  const m = MEASURES[size];
  const lanes: LaneLayout[] = [];
  let y = m.start;
  for (const id of LANES) {
    const headroom = id === "switch" && !crowded ? m.headroom : 0;
    const top = y + m.head;
    const height = m.rows[id];
    const gate = top + height + 2.5;
    const band = gate + 2.5;
    lanes.push({
      id,
      top,
      height,
      rows: ROWS[id],
      bar: m.bar,
      headroom,
      nameY: m.head > 0 ? y + 10 : top + headroom + (height - headroom) / ROWS[id] / 2 + 4,
      gate,
      band,
      bandHeight: m.band,
      bottom: band + m.band,
    });
    y = band + m.band + m.gap;
  }
  return { lanes, left: m.left, keyY: 11, tick: size === "docked" ? [14, 19] : [15, 23], height: Math.ceil(y - m.gap + 8 + RULER) };
}

export type KeyKind = "char" | "space" | "erase" | "clear" | "change";

export interface KeyMark {
  readonly at: number;
  readonly kind: KeyKind;
  readonly text: string;
}

export function keysOf(tape: Tape<string>): KeyMark[] {
  let before = "";
  return [...tape.inputs]
    .sort((a, b) => a.at - b.at)
    .map(({ at, value }) => {
      const typed = value.startsWith(before) && value.length === before.length + 1 ? value.slice(-1) : "";
      const erased = value !== "" && before.startsWith(value) && value.length < before.length;
      before = value;
      if (value === "") return { at, kind: "clear", text: "" };
      if (typed === " ") return { at, kind: "space", text: "" };
      if (typed !== "") return { at, kind: "char", text: typed };
      return { at, kind: erased ? "erase" : "change", text: "" };
    });
}

export interface PlacedKey extends KeyMark {
  readonly x: number;
}

export function placeKeys(keys: readonly KeyMark[], scale: Scale): PlacedKey[] {
  const width = textWidth("m");
  const anchors = keys.map((key) => xAt(scale, key.at) - width / 2);
  const widths = keys.map(() => width);
  return nudged(anchors, widths, 1, 9, [scale.left - 2, rightOf(scale)]).map(({ index, x }) => ({ ...keys[index], x: x + width / 2 }));
}

const LONGEST = 24;

export function nameOf(query: string): string {
  const short = query.length <= LONGEST ? query : `${query.slice(0, query.lastIndexOf(" ", LONGEST - 3) > 0 ? query.lastIndexOf(" ", LONGEST - 3) : LONGEST - 3)}...`;
  return short === short.trim() ? short : `"${short}"`;
}

export function toneOf(shown: Shown, query: string): Tone {
  if (shown.stale) return "bad";
  return shown.query === query ? "good" : "plain";
}

export function textsOf(shown: Shown): string[] {
  const name = nameOf(shown.query);
  const count = `${shown.count} ${shown.count === 1 ? "result" : "results"}`;
  return shown.stale ? [`${name}, ${count}, stale`, `${name}, stale`, name] : [`${name}, ${count}`, `${name}, ${shown.count}`, name];
}

function queryAt(inputs: readonly Stamped<string>[], t: number): string {
  let query = "";
  for (const input of inputs) if (input.at <= t) query = input.value;
  return query;
}

export function resultPieces(recording: Recording, tape: Tape<string>, lane: Lane, until: number): Piece[] {
  const inputs = [...tape.inputs].sort((a, b) => a.at - b.at);
  const changes = recording.changes.filter((change) => change.key === shownKey(lane));
  return changes.flatMap((change: Change, index) => {
    const shown = change.value as Shown | null;
    const to = changes[index + 1]?.at ?? until;
    if (!shown || to <= change.at) return [];
    const pieces: Piece[] = [];
    for (const at of [change.at, ...inputs.map((input) => input.at).filter((each) => each > change.at && each < to)]) {
      const tone = toneOf(shown, queryAt(inputs, at));
      const last = pieces[pieces.length - 1];
      if (last?.tone === tone) continue;
      if (last) pieces[pieces.length - 1] = { ...last, to: at };
      pieces.push({ from: at, to, tone, texts: textsOf(shown), landed: at === change.at });
    }
    return pieces;
  });
}

export function dropsOf(shapes: readonly RunShape[], lanes: readonly LaneLayout[]): DropShape[] {
  return shapes.flatMap(({ span, y, height }): DropShape[] => {
    const lane = lanes.find((each) => each.id === span.lane);
    if (!lane || span.end === null || span.start === null || span.outcome === null) return [];
    const { outcome } = span;
    if (outcome === "failed" || outcome === "dropped" || (outcome === "aborted" && span.cut === span.end)) return [];
    const refused = outcome === "aborted";
    return [
      {
        id: `${span.id}`,
        at: span.end,
        from: y + height,
        to: refused ? lane.gate : lane.band,
        refused,
        bad: outcome === "stale",
      },
    ];
  });
}

export function shownAt(recording: Recording, lane: Lane, t: number): Shown | null {
  let shown: Shown | null = null;
  for (const change of recording.changes) if (change.key === shownKey(lane) && change.at <= t) shown = change.value as Shown | null;
  return shown;
}
