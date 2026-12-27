import type { Size } from "../../../pattern-kit/use-size.ts";
import type { Bench, Slip } from "./benches.ts";

export const CHAR = 6.6;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Frame {
  readonly narrow: boolean;
  readonly tall: boolean;
  readonly tight: boolean;
  readonly width: number;
  readonly caption: number;
  readonly band: number;
  readonly pad: number;
  readonly queueX: number;
  readonly slotX: number;
  readonly slipY: number;
  readonly slipW: number;
  readonly slipH: number;
  readonly stateX: number;
  readonly stateY: number;
  readonly stateStep: number;
  readonly lane: number;
  readonly laneX: number;
  readonly stripTop: number;
  readonly height: number;
}

const QUEUE_GAP = 6;
const SLOT_GAP = 14;
const END_ROOM = 34;
const NARROW_TRUNK = 217;

export function frameOf({ width, height: room }: Size, stores: number): Frame {
  const narrow = width < 480;
  const height = Math.max(room, narrow ? 6 + stores * (18 + 64) : 22 + stores * (16 + 56));
  const tall = !narrow && height >= 340;
  const pad = narrow ? 10 : 14;
  const caption = narrow ? 0 : tall ? 26 : 16;
  const lane = tall ? 35 : narrow ? 18 : 16;
  const strip = lane * stores + (tall ? 12 : 6);
  const band = Math.floor((height - caption - strip) / stores);
  const tight = !narrow && band < 54;
  const slipH = tall ? 34 : tight ? 26 : 27;
  const stateX = narrow ? 68 : width - 204;
  const slipW = narrow ? 74 : 84;
  const slotX = narrow ? width - pad - slipW - 3 : stateX - 128;
  const block = narrow ? 19 + slipH + 16 : tall ? slipH + 32 : slipH + (tight ? 14 : 28);
  const top = Math.max(Math.round((band - block) / 2), narrow ? 2 : 1);
  const stateStep = tall ? 17 : tight ? 11 : 13;
  return {
    narrow,
    tall,
    tight,
    width,
    caption,
    band,
    pad,
    queueX: narrow ? pad : 76,
    slotX,
    slipY: narrow ? top + 19 : top,
    slipW,
    slipH,
    stateX,
    stateY: narrow ? top + 10 : top + (tall ? 11 : 9),
    stateStep,
    lane,
    laneX: narrow ? 66 : 76,
    stripTop: band * stores + caption,
    height,
  };
}

export function bandTop(frame: Frame, lane: number): number {
  return frame.caption + lane * frame.band;
}

export function slotAt(frame: Frame, lane: number): Point {
  return { x: frame.slotX, y: bandTop(frame, lane) + frame.slipY };
}

export function queueAt(frame: Frame, lane: number, place: number, count: number): Point {
  const last = frame.slotX - SLOT_GAP - frame.slipW;
  const room = last - frame.queueX;
  const step = count > 1 ? Math.min(frame.slipW + QUEUE_GAP, room / (count - 1)) : 0;
  return { x: last - place * step, y: bandTop(frame, lane) + frame.slipY };
}

export function eventAt(frame: Frame, lane: number): Point {
  const y = bandTop(frame, lane) + frame.slipY + frame.slipH;
  return frame.narrow ? { x: NARROW_TRUNK + 9, y: y + 11 } : { x: frame.slotX + 4, y: y + (frame.tall ? 28 : frame.tight ? 10 : 24) };
}

export function linkPath(from: Point, to: Point, frame: Frame, sameLane: boolean): string {
  const down = to.y > from.y;
  const inSlot = to.x === frame.slotX;
  const middle = to.x + frame.slipW / 2;
  if (frame.narrow && inSlot) {
    const y = to.y + frame.slipH / 2;
    const turn = to.y > from.y ? 6 : -6;
    return `M ${from.x - 6} ${from.y} Q ${NARROW_TRUNK} ${from.y} ${NARROW_TRUNK} ${from.y + turn} V ${y - turn} Q ${NARROW_TRUNK} ${y} ${NARROW_TRUNK + 6} ${y} H ${to.x - 5}`;
  }
  if (!sameLane && down) {
    const y0 = from.y + 5;
    const reach = Math.max((to.y - y0) * 0.6, 8);
    return `M ${from.x} ${y0} C ${from.x} ${y0 + reach} ${middle} ${to.y - reach} ${middle} ${to.y - 3}`;
  }
  if (inSlot) {
    const y = to.y + frame.slipH / 2;
    const out = Math.min(16 + (from.y - y) * 0.18, 40);
    return `M ${from.x - 6} ${from.y} C ${from.x - 6 - out} ${from.y} ${to.x - 5 - out} ${y} ${to.x - 5} ${y}`;
  }
  const y1 = to.y + frame.slipH + 3;
  const reach = Math.max((from.y - y1) * 0.5, 10);
  return `M ${from.x - 6} ${from.y} C ${from.x - 6 - reach * 1.6} ${from.y} ${middle} ${y1 + reach} ${middle} ${y1}`;
}

export interface Placed {
  readonly slip: Slip;
  readonly lane: number;
  readonly at: Point;
  readonly gone: boolean;
}

export function placeSlips(frame: Frame, benches: readonly Bench[]): Placed[] {
  const placed: Placed[] = [];
  benches.forEach((bench, lane) => {
    for (const slip of bench.waiting) {
      placed.push({ slip, lane, at: queueAt(frame, lane, slip.place, bench.waiting.length), gone: false });
    }
    if (bench.handling) placed.push({ slip: bench.handling, lane, at: slotAt(frame, lane), gone: false });
    if (bench.previous) placed.push({ slip: bench.previous, lane, at: slotAt(frame, lane), gone: true });
  });
  return placed.sort((a, b) => b.slip.id - a.slip.id);
}

export function fit(text: string, width: number): string {
  const room = Math.floor(width / CHAR);
  return text.length > room ? `${text.slice(0, Math.max(room - 1, 1)).trimEnd()}…` : text;
}

export function nextPan(pan: number, x: number, room: number): number {
  if (x - pan < 10) return Math.max(x - room * 0.4, 0);
  if (x - pan > room - END_ROOM) return x - room + END_ROOM;
  return pan;
}
