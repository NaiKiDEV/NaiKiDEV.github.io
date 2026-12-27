import { svg } from "../kit/sheets";
import type { CellTone, DrawPart } from "../kit/types";

const LEFT = 78;
const HEAD = 34;
const ROW = 17;

interface Stop {
  readonly version: string;
  readonly by?: string;
  readonly picked: boolean;
}

interface Span {
  readonly name: string;
  readonly range: string;
  readonly from: string;
  readonly below: string;
  readonly asked: boolean;
  readonly got?: string;
  readonly tone?: CellTone;
}

export interface Axis {
  readonly stops: readonly Stop[];
  readonly spans: readonly Span[];
}

export function axisPart(axis: Axis): DrawPart {
  return { kind: "draw", id: "axis", h: HEAD + axis.spans.length * ROW, state: axis, draw: (host, w, h, before) => draw(host, axis, w, h, before as Axis | undefined) };
}

function text(x: number, y: number, value: string, tone: CellTone | undefined, anchor = "middle"): SVGTextElement {
  const el = svg("text", { x, y, "text-anchor": anchor }, value);
  if (tone) el.dataset.tone = tone;
  return el;
}

function draw(host: SVGGElement, axis: Axis, w: number, h: number, before: Axis | undefined): void {
  const gap = (w - LEFT - 34) / (axis.stops.length - 1);
  const at = (version: string): number => LEFT + 14 + gap * axis.stops.findIndex((s) => s.version === version);
  const line = HEAD - 6;
  host.replaceChildren();
  const base = svg("path", { d: `M${LEFT} ${line}H${w}` });
  base.style.stroke = "rgb(236 232 223 / 0.4)";
  host.append(base);

  for (const stop of axis.stops) {
    const x = at(stop.version);
    const here = Boolean(stop.by);
    const drop = svg("path", { d: `M${x} ${line}V${h - 2}` });
    drop.style.stroke = stop.picked ? "var(--tone)" : "rgb(236 232 223 / 0.14)";
    if (stop.picked) drop.dataset.tone = "ok";
    else drop.setAttribute("stroke-dasharray", "2 4");
    host.append(drop, text(x, 9, stop.version, here ? (stop.picked ? "ok" : "strong") : "muted"));
    if (stop.by) host.append(text(x, 21, stop.by, "muted"));
    const dot = here ? svg("circle", { cx: x, cy: line, r: 4 }) : svg("path", { d: `M${x} ${line - 3}v6` });
    dot.style.fill = here ? (stop.picked ? "var(--tone)" : "#15181a") : "none";
    dot.style.stroke = stop.picked ? "var(--tone)" : `rgb(236 232 223 / ${here ? 0.85 : 0.4})`;
    if (stop.picked) dot.dataset.tone = "ok";
    host.append(dot);
    if (before && here && !before.stops.find((s) => s.version === stop.version)?.by) dot.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  }

  axis.spans.forEach((span, i) => {
    const y = HEAD + i * ROW + ROW / 2;
    const x0 = at(span.from);
    const x1 = at(span.below);
    const row = svg("g");
    const name = text(x0 - 8, y + 4, `${span.name} ${span.range}`, span.asked ? "strong" : "muted", "end");
    name.style.stroke = "#15181a";
    name.style.strokeWidth = "5";
    name.style.paintOrder = "stroke";
    row.append(name);
    const bar = svg("path", { d: `M${x1 - 7} ${y - 4.5}H${x0}V${y + 4.5}H${x1 - 7}`, fill: "url(#bp-dots-muted)" });
    bar.style.stroke = `rgb(236 232 223 / ${span.asked ? 0.7 : 0.35})`;
    bar.style.fillOpacity = span.asked ? "0.8" : "0.35";
    const open = svg("path", { d: `M${x1 - 7} ${y - 4.5}L${x1 - 3} ${y}L${x1 - 7} ${y + 4.5}` });
    open.style.fill = "none";
    open.style.stroke = `rgb(236 232 223 / ${span.asked ? 0.7 : 0.35})`;
    row.append(bar, open);
    if (span.got) {
      const x = at(span.got);
      const g = svg("g");
      g.dataset.tone = span.tone ?? "ok";
      if (span.tone === "ok" || !span.tone) {
        const mark = svg("circle", { cx: x, cy: y, r: 5 });
        mark.style.fill = "var(--tone)";
        mark.style.stroke = "#15181a";
        mark.style.strokeWidth = "1.5";
        g.append(mark);
      } else {
        const reach = svg("path", { d: x < x0 ? `M${x0} ${y}H${x + 8}` : `M${x1 - 3} ${y}H${x - 8}`, "stroke-dasharray": "3 3" });
        reach.style.stroke = "var(--tone)";
        const cross = svg("path", { d: `M${x - 5} ${y - 5}l10 10m0 -10l-10 10` });
        cross.style.stroke = "var(--tone)";
        cross.style.strokeWidth = "2";
        g.append(reach, cross);
      }
      row.append(g);
      if (before && !before.spans[i]?.got) g.animate([{ opacity: 0, transform: `translateY(${HEAD - 6 - y}px)` }, { opacity: 1, transform: "none" }], { duration: 480, easing: "cubic-bezier(0.65, 0, 0.35, 1)" });
    }
    host.append(row);
  });
}
