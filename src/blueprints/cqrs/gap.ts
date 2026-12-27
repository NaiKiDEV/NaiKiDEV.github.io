import type { DrawPart } from "../kit/types";
import type { Moment, Reading, World } from "./model";
import { INK, Pen } from "../kit/pen";

interface State {
  readonly now: number;
  readonly written: readonly Moment[];
  readonly applied: readonly Moment[];
  readonly readings: readonly Reading[];
  readonly replayed: readonly Moment[];
  readonly switched: number | null;
  readonly head: number;
  readonly seat: string;
}

const LEFT = 176;
const SPAN_MS = 7000;
const WRITE = 9;
const READ = 34;
const FLOOR = 60;

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

function draw(host: SVGGElement, w: number, s: State, before: State | undefined): void {
  const pen = Pen.on(host, !before);
  const x = (t: number): number => LEFT + (Math.min(t, SPAN_MS) / SPAN_MS) * (w - LEFT);
  const grow = (key: string, y: number, from: number, to: number, h: number, style: string): SVGRectElement => {
    const width = Math.max(0, x(to) - x(from));
    const el = pen.put(key, "rect", { x: x(from), y, height: h, width, style });
    const old = before ? Math.max(0, x(Math.max(from, Math.min(before.now, to))) - x(from)) : width;
    if (before && old < width) pen.move(el, [{ width: `${old}px` }, { width: `${width}px` }], { duration: 220, easing: "linear" });
    return el;
  };
  const last = (list: readonly Moment[]): number => list[list.length - 1]?.position ?? 0;
  const lane = (key: string, y: number, label: string, moments: readonly Moment[], tone: string): void => {
    pen.title(`${key}-name`, 0, y + 4, label);
    const changed = moments.length > 1;
    pen.text(`${key}-at`, LEFT - 14, y + 4, `position ${last(moments)}`, changed ? tone : "", true);
    pen.put(`${key}-rest`, "line", { x1: LEFT, x2: w, y1: y, y2: y, style: `stroke:${INK.faint}` });
    grow(`${key}-line`, y - 0.7, 0, s.now, 1.4, `fill:${INK.muted}`);
    moments.slice(1).forEach((m, i) => {
      const flash = pen.put(`${key}-wash${i}`, "circle", { cx: x(m.t), cy: y, r: 10, style: `fill:${INK[tone as "write"]};opacity:0` });
      pen.put(`${key}-dot${i}`, "circle", { cx: x(m.t), cy: y, r: 4, style: `fill:${INK[tone as "write"]}` });
      if (before && moments.length > (key === "write" ? before.written : before.applied).length && i === moments.length - 2) pen.wash(flash);
    });
  };

  s.written.slice(1).forEach((m, i) => {
    const caught = s.applied.find((a) => a.position >= m.position);
    const end = caught?.t ?? s.now;
    grow(`gap${i}`, WRITE, m.t, end, READ - WRITE, "fill:url(#bp-dots-event)");
    pen.put(`edge${i}`, "line", { x1: x(m.t), x2: x(m.t), y1: WRITE, y2: READ, style: `stroke:${INK.event};stroke-dasharray:2 2` });
    if (caught) pen.put(`close${i}`, "line", { x1: x(end), x2: x(end), y1: WRITE, y2: READ, style: `stroke:${INK.event}` });
    pen.text(`behind${i}`, x(end) + 9, (WRITE + READ) / 2 + 4, `behind for ${seconds(end - m.t)}`, "event");
  });
  lane("write", WRITE, "Write side", s.written, "write");
  lane("read", READ, "Read store", s.applied, "event");

  s.readings.forEach((r, i) => {
    const tone = r.stale ? "fail" : "ok";
    if (r.t - r.asked > 1) pen.put(`held${i}`, "path", { d: `M${x(r.asked)} ${READ + 6}v6H${x(r.t)}`, style: `fill:none;stroke:${INK.read};stroke-dasharray:2 3` });
    const drop = pen.put(`drop${i}`, "path", { d: `M${x(r.t)} ${READ + 5}V${READ + 14}`, style: `stroke:${INK[tone]}` });
    pen.put(`ring${i}`, "circle", { cx: x(r.t), cy: READ, r: 5, style: `fill:var(--bg);stroke:${INK[tone]};stroke-width:1.8` });
    const text = `map read, ${s.seat ? `${s.seat} ${r.stale ? "free" : "sold"}` : "current"}`;
    const end = x(r.t) + text.length * 3.4 > w;
    pen.put(`said${i}`, "text", { x: end ? w : x(r.t), y: FLOOR, "text-anchor": end ? "end" : "middle", "data-tone": tone }, text);
    if (before && before.readings.length <= i) pen.move(drop, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
  });

  const [first] = s.replayed;
  if (first) {
    const rise = (p: number): number => FLOOR - (p / s.head) * (FLOOR - READ - 5);
    const stop = s.switched ?? s.now;
    let d = `M${x(first.t)} ${rise(0)}`;
    for (const m of s.replayed.slice(1)) d += `H${x(m.t)}V${rise(m.position)}`;
    d += `H${x(stop)}${s.switched ? `V${READ}` : ""}`;
    pen.title("next-name", 0, FLOOR, "New table");
    pen.text("next-at", LEFT - 14, FLOOR, s.switched ? "live" : `position ${last(s.replayed)}`, "event", true);
    pen.put("next-line", "path", { d, style: `fill:none;stroke:${INK.event};stroke-width:1.6` });
    s.replayed.slice(1).forEach((m, i) => pen.put(`next-dot${i}`, "circle", { cx: x(m.t), cy: rise(m.position), r: 2.6, style: `fill:${INK.event}` }));
    if (s.switched) {
      pen.put("next-switch", "circle", { cx: x(s.switched), cy: READ, r: 4, style: `fill:${INK.event}` });
      pen.text("next-said", x(s.switched) + 10, FLOOR - 6, "queries read the new table", "event");
    }
  }
  pen.finish();
}

export function gap(w: World, h: number): DrawPart {
  const state: State = {
    now: w.now,
    written: [...w.written],
    applied: [...w.applied],
    readings: [...w.readings],
    replayed: [...w.replayed],
    switched: w.switched,
    head: w.head,
    seat: w.sale?.seat ?? "",
  };
  return { kind: "draw", id: "gap", h, state, draw: (host, width, _height, before) => draw(host, width, state, before as State | undefined) };
}
