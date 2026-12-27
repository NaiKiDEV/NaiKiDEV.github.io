import type { DrawPart } from "../kit/types";
import { EASE_OUT, INK, Pen } from "../kit/pen";
import { NIGHTS } from "./model";

interface Look {
  readonly fill: string;
  readonly stroke: string;
  readonly dash?: string;
}

const NIGHT_LOOKS: Readonly<Record<string, Look>> = {
  ".": { fill: "none", stroke: INK.faint, dash: "1.5 2.5" },
  f: { fill: "none", stroke: INK.line },
  h: { fill: "url(#bp-dots-strong)", stroke: INK.line },
  s: { fill: "rgb(236 232 223 / 0.42)", stroke: "none" },
  N: { fill: INK.write, stroke: "none" },
  F: { fill: "none", stroke: INK.write },
};

const MONTHS = ["Sep", "Oct", "Nov", "Dec"] as const;
const PLACES = NIGHTS.map((date) => ({ day: Number(date.split(" ")[0]) - 1, month: MONTHS.indexOf(date.split(" ")[1] as "Sep") }));

interface State {
  readonly nights: string;
  readonly asked: number;
}

function draw(host: SVGGElement, w: number, h: number, s: State, days: boolean, title: string, before: State | undefined): void {
  const pen = Pen.on(host, !before);
  const top = title ? 16 : 0;
  const left = 27;
  const dx = (w - left) / 31;
  const dy = (h - top - (days ? 12 : 0)) / MONTHS.length;
  const gap = dx > 8 ? 2 : 1;
  if (title) pen.title("title", 0, 10, title);
  MONTHS.forEach((month, i) => pen.text(month, 0, top + dy * i + dy / 2 + 3.5, month, "muted"));
  if (days) for (const day of [1, 5, 10, 15, 20, 25, 30]) pen.put(`day${day}`, "text", { x: left + (day - 0.5) * dx - gap / 2, y: h, "text-anchor": "middle", "data-tone": "muted" }, String(day));
  NIGHTS.forEach((_, i) => {
    const look = NIGHT_LOOKS[s.nights[i]!]!;
    const place = PLACES[i]!;
    const key = `n${i}`;
    if (before && before.nights[i] === s.nights[i] && pen.keep(key)) return;
    const el = pen.put(key, "rect", {
      x: left + place.day * dx + 0.5,
      y: top + place.month * dy + 0.5,
      width: dx - gap - 1,
      height: dy - gap - 1,
      style: `fill:${look.fill};stroke:${look.stroke};stroke-dasharray:${look.dash ?? "none"};transform-box:fill-box;transform-origin:center`,
    });
    if (before) pen.move(el, [{ transform: "scale(1.6)", opacity: 0.5 }, { transform: "none", opacity: 1 }], { duration: 320, easing: EASE_OUT });
  });
  if (s.asked >= 0) {
    const place = PLACES[s.asked]!;
    pen.put("asked", "rect", { x: left + place.day * dx - 1.5, y: top + place.month * dy - 1.5, width: dx - gap + 3, height: dy - gap + 3, style: `fill:none;stroke:${INK.write};stroke-width:1.2` });
  }
  pen.finish();
}

export function calendar(nights: string, asked: string | null, h: number, options: { readonly days?: boolean; readonly title?: string } = {}): DrawPart {
  const state: State = { nights, asked: asked === null ? -1 : NIGHTS.indexOf(asked) };
  return { kind: "draw", id: "nights", h, state, draw: (host, width, height, before) => draw(host, width, height, state, options.days ?? false, options.title ?? "", before as State | undefined) };
}
