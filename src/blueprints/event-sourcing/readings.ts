import type { DrawPart } from "../kit/types";
import { EASE_OUT, INK, Pen } from "../kit/pen";
import { NIGHTS, SEAT, SEATS } from "./model";
import type { Refund } from "./store";
import type { World } from "./world";

interface State {
  readonly hall: string;
  readonly date: string;
  readonly mine: "sold" | "freed" | "wrong" | "";
  readonly sold: readonly number[];
  readonly next: readonly number[] | null;
  readonly refunds: number;
  readonly last: Refund | null;
  readonly fresh: boolean;
}

const LOOKS: Readonly<Record<string, string>> = {
  "0": `fill:none;stroke:${INK.line}`,
  "1": `fill:${INK.fill};stroke:none`,
  sold: `fill:${INK.write};stroke:none`,
  freed: `fill:none;stroke:${INK.write}`,
  wrong: `fill:${INK.fill};stroke:${INK.fail};stroke-width:1.6`,
};
const GRID = 96;
const LEFT = 116;
const FLOOR = 33;
const RISE = 18;

function bars(counts: readonly number[], pitch: number): string {
  return counts.map((n, i) => (n === 0 ? "" : `M${(LEFT + i * pitch).toFixed(2)} ${FLOOR}v${(-(n / SEATS.length) * RISE).toFixed(1)}h${(pitch - 0.4).toFixed(2)}V${FLOOR}z`)).join("");
}

function draw(host: SVGGElement, w: number, h: number, s: State, before: State | undefined): void {
  const pen = Pen.on(host, !before);
  const dx = GRID / 8;
  const dy = h / 5;
  SEATS.forEach((seat, i) => {
    const kind = seat === SEAT && s.mine ? s.mine : s.hall[i]!;
    const old = before ? (seat === SEAT && before.mine ? before.mine : before.hall[i]!) : kind;
    const el = pen.put(`s${i}`, "rect", { x: (i % 8) * dx + 0.5, y: Math.floor(i / 8) * dy + 0.5, width: dx - 3, height: dy - 3, rx: 1, style: `${LOOKS[kind]};transform-box:fill-box;transform-origin:center` });
    if (old !== kind) pen.move(el, [{ transform: "scale(1.8)", opacity: 0.5 }, { transform: "none", opacity: 1 }], { duration: 460, easing: EASE_OUT });
  });
  const pitch = (w - LEFT) / NIGHTS.length;
  pen.title("map-name", LEFT, 10, `Seat map, ${s.date}`);
  pen.text("map-every", w, 10, "sold each night", "muted", true);
  pen.put("floor", "line", { x1: LEFT, x2: w, y1: FLOOR + 0.5, y2: FLOOR + 0.5, style: `stroke:${INK.line}` });
  pen.put("sold", "path", { d: bars(s.sold, pitch), style: `fill:${INK.fill};opacity:${s.next ? 0.45 : 1}` });
  if (s.next) pen.put("next", "path", { d: bars(s.next, pitch), style: `fill:${INK.event}` });
  const night = NIGHTS.indexOf(s.date);
  pen.put("night", "path", { d: `M${LEFT + (night + 0.5) * pitch} ${FLOOR + 1}v3`, style: `stroke:${s.mine === "wrong" ? INK.fail : INK.write};stroke-width:1.6` });
  pen.title("refunds-name", LEFT, h, "Refunds");
  const text = pen.text("refunds-last", w, h, s.last ? `${s.refunds}, last ${s.last.seat} ${s.last.date}` : String(s.refunds), s.fresh ? "write" : "", true);
  if (before && before.refunds !== s.refunds) pen.move(text, [{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 360, easing: EASE_OUT });
  pen.finish();
}

export function readings(w: World, h: number): DrawPart {
  const sold = w.map.isSold(SEAT, w.date);
  const state: State = {
    hall: w.hall(),
    date: w.date,
    mine: w.drifted() ? "wrong" : w.changed !== w.date ? "" : sold ? "sold" : "freed",
    sold: w.soldPerNight(w.map),
    next: w.next ? w.soldPerNight(w.next.map) : null,
    refunds: w.refunds.count,
    last: w.refunds.last,
    fresh: w.refunds.last?.date === w.changed && w.refunds.last?.by === "support",
  };
  return { kind: "draw", id: "readings", h, state, draw: (host, width, height, before) => draw(host, width, height, state, before as State | undefined) };
}
