export type Face = "mono" | "sans";

export const TEXT = 11;
export const LABEL_PAD = 4;
export const LABEL_GAP = 5;

const FAR = 26;
const BAR_TAIL = 3.5;

const MONO = 0.6;
const NARROW = 0.31;
const WIDE = 0.9;
const CAPITAL = 0.69;
const PLAIN = 0.57;
const SLIM = 0.51;

function sansWidth(char: string): number {
  if ("iljtfrI.,:;'|! ()".includes(char)) return char === "r" || char === "t" || char === "f" ? 0.37 : NARROW;
  if ("mwMW@".includes(char)) return WIDE;
  if (char >= "A" && char <= "Z") return CAPITAL;
  if ("cksvxyz".includes(char)) return SLIM;
  return char >= "0" && char <= "9" ? 0.6 : PLAIN;
}

export function textWidth(text: string, size = TEXT, face: Face = "mono"): number {
  if (face === "mono") return text.length * size * MONO;
  let width = 0;
  for (const char of text) width += sansWidth(char);
  return width * size;
}

export function longestFit(texts: readonly string[], room: number, size = TEXT, face: Face = "mono"): string | null {
  for (const text of texts) if (text !== "" && textWidth(text, size, face) <= room) return text;
  return null;
}

export type Range = readonly [number, number];

export interface RowItem {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  readonly bar: Range | null;
  readonly strip: Range | null;
  readonly wait: Range | null;
  readonly texts: readonly string[];
}

export type Place = "bar" | "strip" | "wait" | "beside" | "above";

export interface PlacedLabel {
  readonly id: number;
  readonly text: string;
  readonly x: number;
  readonly width: number;
  readonly place: Place;
}

export interface RowOptions {
  readonly right: number;
  readonly size?: number;
  readonly face?: Face;
  readonly headroom?: boolean;
  readonly left?: number;
  readonly nudge?: number;
}

const overlaps = (a: Range, b: Range) => a[0] < b[1] && b[0] < a[1];

export function spread(anchors: readonly number[], widths: readonly number[], gap: number): number[] {
  const offsets: number[] = [];
  let sum = 0;
  for (const width of widths) {
    offsets.push(sum);
    sum += width + gap;
  }
  const pools: { total: number; count: number }[] = [];
  anchors.forEach((anchor, i) => {
    pools.push({ total: anchor - offsets[i], count: 1 });
    while (pools.length > 1) {
      const last = pools[pools.length - 1];
      const before = pools[pools.length - 2];
      if (before.total / before.count <= last.total / last.count) break;
      pools.splice(-2, 2, { total: before.total + last.total, count: before.count + last.count });
    }
  });
  return pools.flatMap((pool) => Array.from({ length: pool.count }, () => pool.total / pool.count)).map((base, i) => base + offsets[i]);
}

export interface Nudged {
  readonly index: number;
  readonly x: number;
}

export function nudged(anchors: readonly number[], widths: readonly number[], gap: number, limit: number, range: Range): Nudged[] {
  let kept = anchors.map((_, index) => index);
  while (kept.length > 0) {
    const raw = spread(kept.map((i) => anchors[i]), kept.map((i) => widths[i]), gap);
    const xs = raw.map((x, i) => Math.max(range[0], Math.min(x, range[1] - widths[kept[i]])));
    let worst = -1;
    let most = limit;
    xs.forEach((x, i) => {
      const crowded = i > 0 && x < xs[i - 1] + widths[kept[i - 1]] + gap - 0.01;
      const moved = crowded ? Number.POSITIVE_INFINITY : Math.abs(x - anchors[kept[i]]);
      if (moved > most) {
        most = moved;
        worst = i;
      }
    });
    if (worst === -1) return kept.map((index, i) => ({ index, x: xs[i] }));
    kept = kept.filter((_, i) => i !== worst);
  }
  return [];
}

export function placeRow(items: readonly RowItem[], options: RowOptions): PlacedLabel[] {
  const { right, size = TEXT, face = "mono", headroom = false, left = 0, nudge = 9 } = options;
  const placed: PlacedLabel[] = [];
  const open: RowItem[] = [];

  const free = (range: Range, self: RowItem) =>
    range[1] <= right &&
    items.every((other) => other === self || !overlaps(range, [other.from, other.to])) &&
    placed.every((label) => !overlaps(range, [label.x - 2, label.x + label.width + 2]));

  const put = (item: RowItem, text: string | null, x: number, place: Place, shared: boolean): boolean => {
    if (text === null) return false;
    const width = textWidth(text, size, face);
    if (shared && !free([x, x + width], item)) return false;
    placed.push({ id: item.id, text, x, width, place });
    return true;
  };

  const within = (item: RowItem, range: Range, lead: number, tail: number) =>
    longestFit(item.texts, range[1] - range[0] - lead - tail, size, face);

  for (const item of items) {
    if (item.texts.length === 0) continue;
    const { bar, strip, wait } = item;
    if (bar && put(item, within(item, bar, LABEL_PAD, BAR_TAIL), bar[0] + LABEL_PAD, "bar", false)) continue;
    if (strip && put(item, within(item, strip, 7, 5), strip[0] + 7, "strip", true)) continue;
    if (!bar && wait && put(item, within(item, wait, 6, 4), wait[0] + 6, "wait", true)) continue;
    const near = bar !== null && item.to - bar[1] <= FAR;
    if (near && item.texts.some((text) => put(item, text, item.to + LABEL_GAP, "beside", true))) continue;
    if (bar) open.push(item);
  }

  if (!headroom || open.length === 0) return placed;
  const texts = open.map((item) => item.texts[item.texts.length - 1]);
  const widths = texts.map((text) => textWidth(text, size, face));
  const anchors = open.map((item) => (item.bar ? item.bar[0] : item.from));
  for (const { index, x } of nudged(anchors, widths, LABEL_GAP, nudge, [left, right])) {
    placed.push({ id: open[index].id, text: texts[index], x, width: widths[index], place: "above" });
  }
  return placed;
}
