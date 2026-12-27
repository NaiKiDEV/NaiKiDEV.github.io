import { svg } from "../kit/sheets";
import type { CellTone, DrawPart } from "../kit/types";
import type { Way } from "./desk";
import { LINE, changedKeys, flash, title, words, type Area } from "./pen";

export interface Wire {
  readonly key: string;
  readonly from: number;
  readonly to: readonly number[];
  readonly on: boolean;
  readonly tone?: CellTone;
  readonly resume?: number;
}

export interface Compared {
  readonly key: string;
  readonly y: number;
  readonly was: string;
  readonly now: string;
  readonly verb: string;
}

export interface Frame {
  readonly y: number;
  readonly h: number;
}

interface Head {
  readonly y: number;
  readonly texts: readonly { readonly x: number; readonly text: string }[];
}

interface State {
  readonly wires: readonly Wire[];
  readonly bend: number;
  readonly rows: readonly Compared[];
  readonly columns: readonly [number, number, number];
  readonly heads: readonly Head[];
  readonly frames: readonly Frame[];
  readonly passes: number;
  readonly way: Way;
}

const EASE = "cubic-bezier(0.65, 0, 0.35, 1)";

function curve(from: number, to: number, bend: number, w: number, resume: number | undefined): string {
  const mid = (bend - 3) / 2;
  const rest = resume === undefined ? `H${w + 3}` : resume < w ? `M${resume} ${to}H${w + 3}` : "";
  return `M-3 ${from}C${mid} ${from} ${mid} ${to} ${bend} ${to}${rest}`;
}

function wirePath(d: string, tone: CellTone | undefined): SVGPathElement {
  return svg("path", { d, fill: "none", stroke: tone === "write" ? "var(--bp-write)" : tone === "fail" ? "var(--bp-fail)" : LINE, pathLength: 1 });
}

function drawWires(host: SVGGElement, w: number, state: State, before: State | undefined): void {
  const old = new Map((before?.wires ?? []).map((x) => [x.key, x]));
  const passed = before !== undefined && before.passes !== state.passes;
  const back = state.way === "load";
  const parts: SVGElement[] = [];
  for (const wire of state.wires) {
    const was = old.get(wire.key);
    if (!wire.on && !was?.on) continue;
    for (const [i, to] of wire.to.entries()) {
      const d = curve(wire.from, to, state.bend, w, i === 0 ? wire.resume : undefined);
      const path = wirePath(d, wire.tone);
      parts.push(path);
      if (!before) continue;
      if (!wire.on) {
        path.style.opacity = "0";
        path.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: "ease-out" });
      } else if (!was?.on) {
        path.setAttribute("stroke-dasharray", "1");
        path.animate([{ strokeDashoffset: back ? -1 : 1 }, { strokeDashoffset: 0 }], { duration: 520, easing: EASE });
      } else if (passed) {
        const pulse = svg("path", { d, class: "bp-hop-line", fill: "none", stroke: back ? "var(--bp-read)" : "var(--bp-write)", "stroke-width": 2, pathLength: 1, "stroke-dasharray": "0.3 2" });
        const ends = back ? [{ strokeDashoffset: -1 }, { strokeDashoffset: 0.3 }] : [{ strokeDashoffset: 0.3 }, { strokeDashoffset: -1 }];
        pulse.animate(ends, { duration: 620, easing: EASE }).onfinish = () => pulse.remove();
        parts.push(pulse);
      }
    }
  }
  host.append(...parts);
}

function drawRows(host: SVGGElement, w: number, state: State, before: State | undefined): void {
  const [wasX, nowX, verbX] = state.columns;
  const changed = changedKeys(before?.rows, state.rows);
  const washed: Area[] = [];
  for (const row of state.rows) {
    const differs = row.now !== "" && row.now !== "same";
    host.append(
      ...words(wasX, row.y, row.was, { tone: differs || row.was === "none" ? "muted" : undefined, struck: differs && row.was !== "none" }),
      ...words(nowX, row.y, row.now, { tone: differs ? "write" : "muted" }),
      ...words(verbX, row.y, row.verb, { tone: "write" }),
    );
    if (changed.has(row.key)) washed.push({ x: wasX - 4, y: row.y - 7.5, w: w - wasX + 6, h: 15, tone: differs ? "write" : undefined });
  }
  flash(host, washed);
}

function draw(host: SVGGElement, w: number, state: State, before: State | undefined): void {
  host.replaceChildren(
    ...state.heads.flatMap((head) => head.texts.map((t) => title(t.x, head.y, t.text))),
    ...state.frames.map((f) => svg("rect", { x: -5, y: f.y, width: w + 10, height: f.h, fill: "none", stroke: "var(--line)" })),
  );
  drawWires(host, w, state, before);
  drawRows(host, w, state, before);
}

export function wiresPart(h: number, state: Partial<State>): DrawPart {
  const full: State = { wires: [], bend: 0, rows: [], columns: [0, 0, 0], heads: [], frames: [], passes: 0, way: "load", ...state };
  return { kind: "draw", id: "wires", h, state: full, draw: (host, w, _h, before) => draw(host, w, full, before as State | undefined) };
}
