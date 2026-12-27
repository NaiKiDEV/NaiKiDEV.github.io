import { LABEL_GAP, textWidth, type Range } from "../kit/tape/labels.ts";
import type { Recording } from "../kit/tape/recorder.ts";
import { rightOf, xAt, type Scale } from "../kit/tape/scale.ts";
import type { Node } from "./scenario.ts";

export interface BandSize {
  readonly top: number;
  readonly height: number;
  readonly bands: number;
}

export interface Mark {
  readonly node: Node;
  readonly seq: number;
  readonly band: number;
  readonly x: number;
  readonly end: number;
  readonly y: number;
  readonly half: number;
  readonly from: number;
  readonly to: number;
  readonly label: { readonly x: number; readonly y: number; readonly inside: boolean } | null;
}

export interface Link {
  readonly child: number;
  readonly parent: number;
  readonly kind: "ambient" | "explicit" | "wrong" | "missed";
  readonly path: string;
}

export interface Loop {
  readonly from: number;
  readonly to: number;
  readonly band: number;
  readonly path: string;
  readonly x: number;
  readonly y: number;
}

export interface Drawing {
  readonly marks: readonly Mark[];
  readonly links: readonly Link[];
  readonly loops: readonly Loop[];
  readonly bands: readonly number[];
}

const MIN_BAR = 7;
const BAR_GAP = 4;
const EVENT_GAP = 10;
const CHAIN_GAP = 12;
const LABELLED = 36;
const RADIUS = 3.8;
export const LOOP_LABEL = "same id";
const LOOP_TEXT = textWidth(LOOP_LABEL, 11, "sans");

function chainsOf(history: readonly Node[]): Node[][] {
  const byId = new Map<string, number>();
  const chainAt: number[] = [];
  const chains: Node[][] = [];
  history.forEach((node, i) => {
    const parent = node.truth === null ? undefined : byId.get(node.truth);
    const chain = parent === undefined ? chains.push([]) - 1 : chainAt[parent];
    chainAt.push(chain);
    chains[chain].push(node);
    byId.set(node.entry.id, i);
  });
  return chains;
}

interface Slot {
  readonly node: Node;
  readonly x: number;
  readonly end: number;
}

function slotsOf(chain: readonly Node[], ends: ReadonlyMap<number, number>, scale: Scale): Slot[] {
  let bar = Number.NEGATIVE_INFINITY;
  let event = Number.NEGATIVE_INFINITY;
  let last: Slot | null = null;
  return chain.map((node) => {
    const at = xAt(scale, node.entry.at);
    if (node.entry.kind === "event") {
      const under = last !== null && last.x + MIN_BAR / 2 > at ? last.x + MIN_BAR / 2 : at;
      event = Math.max(under, event + EVENT_GAP);
      return { node, x: event, end: event };
    }
    const x = Math.max(at, bar + BAR_GAP);
    bar = Math.max(x + MIN_BAR, xAt(scale, ends.get(node.span) ?? node.entry.at));
    last = { node, x, end: bar };
    return last;
  });
}

function pack(chains: readonly (readonly Slot[])[], least: number): { bandOf: number[]; count: number } {
  const free: number[] = Array.from({ length: least }, () => Number.NEGATIVE_INFINITY);
  const bandOf = chains.map((chain) => {
    const from = Math.min(...chain.map((slot) => slot.x));
    const open = free.findIndex((edge) => edge + CHAIN_GAP <= from);
    const band = open === -1 ? free.length : open;
    free[band] = Math.max(...chain.map((slot) => slot.end));
    return band;
  });
  return { bandOf, count: free.length };
}

const round = (value: number) => Math.round(value * 10) / 10;

function elbow(from: Mark, to: Mark): string {
  const down = from.y < to.y;
  const x1 = from.node.entry.kind === "event" ? from.x + 2.7 : Math.max(from.x + 1, Math.min(to.x, from.end - 1));
  const x2 = to.node.entry.kind === "event" ? to.x : to.x + Math.min(3.5, (to.end - to.x) / 2);
  const y1 = down ? from.y + from.half : from.y - 2.7;
  const y2 = down ? to.y - to.half : to.y + to.half;
  if (Math.abs(x2 - x1) < 1) return `M${round(x1)} ${y1}V${y2}`;
  const channel = (y1 + y2) / 2;
  if (x2 - x1 < 14) return `M${round(x1)} ${y1}C${round(x1)} ${channel} ${round(x2)} ${channel} ${round(x2)} ${y2}`;
  return `M${round(x1)} ${y1}Q${round(x1 + 1)} ${channel} ${round(x1 + 6)} ${channel}H${round(x2 - 5)}Q${round(x2)} ${channel} ${round(x2)} ${y2}`;
}

function crossing(from: Mark, to: Mark): string {
  const down = from.y <= to.y;
  const x1 = Math.max(from.x, Math.min(to.x, from.end));
  const x2 = to.x + (to.node.entry.kind === "event" ? 0 : 3);
  const y1 = from.y + (down ? from.half : -from.half);
  const y2 = to.y + (down ? -to.half : to.half);
  const bend = Math.max(10, Math.abs(y2 - y1) * 0.5) * (down ? 1 : -1);
  return `M${round(x1)} ${y1}C${round(x1)} ${y1 + bend} ${round(x2)} ${y2 - bend} ${round(x2)} ${y2}`;
}

function pathOf(from: Mark, to: Mark): string {
  if (from.band !== to.band) return crossing(from, to);
  if (from.y !== to.y) return elbow(from, to);
  if (to.x >= from.end) return `M${round(from.end)} ${from.y}H${round(to.x)}`;
  return crossing(from, { ...to, y: to.y + 0.01 });
}

const overlaps = (a: Range, b: Range) => a[0] < b[1] && b[0] < a[1];

interface Row {
  readonly y: number;
  readonly taken: Range[];
}

function labelled(marks: readonly Mark[], loops: readonly Loop[], scale: Scale, size: BandSize, pitch: number): Mark[] {
  if (pitch < LABELLED) return [...marks];
  const right = rightOf(scale);
  const rows = new Map<string, Row>();
  const rowAt = (band: number, y: number): Row => {
    const key = `${band}:${y}`;
    const row = rows.get(key) ?? { y, taken: [] };
    rows.set(key, row);
    return row;
  };
  for (const mark of marks) rowAt(mark.band, mark.y).taken.push([mark.x - mark.half, mark.end + mark.half]);

  const lineOf = (band: number) => rowAt(band, size.top + band * pitch + 8.5);
  for (const loop of loops) lineOf(loop.band).taken.push([loop.x, loop.x + LOOP_TEXT]);

  const placed = new Map<number, Mark["label"]>();
  const rank = (mark: Mark) => (mark.node.truth === null ? 0 : mark.node.entry.kind === "command" ? 1 : 2);
  for (const mark of [...marks].sort((a, b) => rank(a) - rank(b) || a.seq - b.seq)) {
    const width = textWidth(mark.node.entry.name, 11, "sans");
    if (mark.node.entry.kind === "command" && mark.half >= 4.5 && mark.end - mark.x >= width + 3) {
      placed.set(mark.seq, { x: mark.x + 3, y: mark.y + 4, inside: true });
      continue;
    }
    const line = rowAt(mark.band, mark.y);
    const above = lineOf(mark.band);
    const spots: readonly (readonly [Row, number])[] =
      mark.node.entry.kind === "command"
        ? [
            [above, mark.x],
            [line, mark.end + LABEL_GAP],
            [above, mark.end - width],
          ]
        : [
            [line, mark.x + mark.half + LABEL_GAP],
            [line, mark.x - mark.half - LABEL_GAP - width],
          ];
    const spot = spots.find(
      ([row, x]) => x >= scale.left && x + width <= right && row.taken.every((range) => !overlaps(range, [x - 4, x + width + 4])),
    );
    if (!spot) continue;
    spot[0].taken.push([spot[1], spot[1] + width]);
    placed.set(mark.seq, { x: spot[1], y: spot[0].y + (spot[0] === above ? 0 : 4), inside: false });
  }
  return marks.map((mark) => ({ ...mark, label: placed.get(mark.seq) ?? null }));
}

export function draw(history: readonly Node[], recording: Recording, scale: Scale, size: BandSize): Drawing {
  const ends = new Map(recording.spans.map((span) => [span.id, span.end ?? recording.end]));
  const chains = chainsOf(history).map((chain) => slotsOf(chain, ends, scale));
  const { bandOf, count } = pack(chains, size.bands);
  const pitch = size.height / count;
  const roomy = pitch >= LABELLED;
  const half = Math.min(5.5, Math.max(2.5, pitch * 0.11));
  const radius = Math.min(RADIUS, pitch * 0.13);
  const bar = roomy ? 14.5 + half : pitch * 0.3;
  const event = roomy ? pitch - Math.max(7.6, pitch * 0.22) : pitch * 0.74;

  const bare = chains
    .flatMap((chain, i) =>
      chain.map(({ node, x, end }): Mark => {
        const command = node.entry.kind === "command";
        return {
          node,
          seq: node.entry.seq,
          band: bandOf[i],
          x,
          end,
          y: size.top + bandOf[i] * pitch + (command ? bar : event),
          half: command ? half : radius,
          from: node.entry.at,
          to: ends.get(node.span) ?? node.entry.at,
          label: null,
        };
      }),
    )
    .sort((a, b) => a.seq - b.seq);

  const links: Link[] = [];
  const loops: Loop[] = [];
  const latest = new Map<string, Mark>();
  for (const mark of bare) {
    const { entry, truth, via } = mark.node;
    const recorded = entry.causedBy === null ? undefined : latest.get(entry.causedBy);
    const real = truth === null ? undefined : latest.get(truth);
    const wrong = entry.causedBy !== truth;
    if (real && wrong) links.push({ child: mark.seq, parent: real.seq, kind: "missed", path: pathOf(real, mark) });
    if (recorded) {
      const kind = wrong ? "wrong" : via === "ambient" ? "ambient" : "explicit";
      links.push({ child: mark.seq, parent: recorded.seq, kind, path: wrong ? crossing(recorded, mark) : pathOf(recorded, mark) });
    }
    const twin = latest.get(entry.id);
    if (twin) {
      const y = mark.y - mark.half - 2;
      loops.push({
        from: twin.seq,
        to: mark.seq,
        band: mark.band,
        path: `M${round(twin.end - 4)} ${y}C${round(twin.end + 6)} ${y - 9} ${round(mark.x - 6)} ${y - 9} ${round(mark.x + 4)} ${y}`,
        x: round(twin.end + 5),
        y: y - 8,
      });
    }
    latest.set(entry.id, mark);
  }

  return {
    marks: labelled(bare, loops, scale, size, pitch),
    links,
    loops,
    bands: Array.from({ length: count + 1 }, (_, i) => size.top + i * pitch),
  };
}
