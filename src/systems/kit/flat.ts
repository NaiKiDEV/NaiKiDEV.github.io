import type { ScreenInsets } from "../../scene/types";
import type { Format } from "./ground";
import { wireKey } from "./keys";
import { boundsOf, placeLabels, type Point } from "./labels";
import { bendOf, wirePath, type Standing } from "./path";
import { createTags } from "./tags";
import type { Arrangement, Drawing, SystemPiece } from "./types";
import type { Scenery, View } from "./view";

const ROOM = { x: 14, y: 54 };
const LABEL_GAP = 6;
const EDGE = 4;
const RIM = 24;
const BENDS = 17;
const FORMATS: readonly Format[] = ["wide", "tall"];

export interface FlatOptions {
  svg: SVGSVGElement;
  drawing: Drawing;
  tags: ReadonlyMap<string, HTMLElement>;
  insets: () => ScreenInsets;
}

interface Fitted {
  plan: Arrangement;
  scale: number;
  x: number;
  y: number;
}

function outline({ footprint: [w, d], round }: SystemPiece, x: number, y: number): Point[] {
  if (round) return Array.from({ length: RIM }, (_, i) => ({ x: x + (Math.cos((i / RIM) * Math.PI * 2) * w) / 2, y: y + (Math.sin((i / RIM) * Math.PI * 2) * w) / 2 }));
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({ x: x + (sx * w) / 2, y: y + (sy * d) / 2 }));
}

function setAll(el: Element | null, values: Readonly<Record<string, number>>): void {
  for (const [name, value] of Object.entries(values)) el?.setAttribute(name, value.toFixed(1));
}

export function createFlatView({ svg, drawing, tags, insets }: FlatOptions): View {
  const labels = createTags(tags);
  const specs = new Map(drawing.pieces.map((p) => [p.id, p]));
  const pieces = new Map([...svg.querySelectorAll<SVGGElement>("[data-piece]")].map((g) => [g.dataset.piece ?? "", g]));
  const wires = new Map([...svg.querySelectorAll<SVGPathElement>("[data-wire]")].map((w) => [w.dataset.wire ?? "", w]));
  let scenery: Scenery | null = null;
  svg.classList.add("is-placed");

  const everyPart = (now: Scenery): string[] => [...new Set(now.variants.flatMap((v) => v.pieces))].sort();

  const whenOf = (now: Scenery, has: (variant: Scenery["variants"][number]) => boolean): number => now.variants.reduce((bits, v, i) => (has(v) ? bits | (1 << i) : bits), 0);

  function standing(plan: Arrangement, id: string): Standing | null {
    const [at, spec] = [plan.at[id], specs.get(id)];
    return at && spec ? { x: at[0], z: at[1], spec } : null;
  }

  function strokes(plan: Arrangement, now: Scenery): { key: string; points: Point[]; when: number }[] {
    return drawing.wires.flatMap(({ from, to }) => {
      const key = wireKey(from, to);
      const when = whenOf(now, (v) => v.wires.some(([a, b]) => wireKey(a, b) === key));
      const [a, b] = [standing(plan, from), standing(plan, to)];
      if (when === 0 || !a || !b) return [];
      const via = plan.via?.[key];
      const points: Point[] = [];
      wirePath(a, b, bendOf(a, b, via ? { x: via[0], z: via[1] } : null), 0, BENDS, (_, x, __, z) => points.push({ x, y: z }));
      return [{ key, points, when }];
    });
  }

  function fit(plan: Arrangement, now: Scenery, free: { x: number; y: number; w: number; h: number }): Fitted {
    const outlines = everyPart(now).flatMap((id) => {
      const [at, spec] = [plan.at[id], specs.get(id)];
      return at && spec ? outline(spec, at[0], at[1]) : [];
    });
    const { x0, y0, x1, y1 } = boundsOf([...outlines, ...strokes(plan, now).flatMap((s) => s.points)]);
    const scale = Math.max(Math.min((free.w - ROOM.x * 2) / (x1 - x0), (free.h - ROOM.y * 2) / (y1 - y0)), 1);
    return { plan, scale, x: free.x + free.w / 2 - ((x0 + x1) / 2) * scale, y: free.y + free.h / 2 - ((y0 + y1) / 2) * scale };
  }

  function place(): void {
    const { clientWidth: width, clientHeight: height } = svg.parentElement ?? svg;
    if (!scenery || width < 2 || height < 2) return;
    const now = scenery;
    const box = insets();
    const free = { x: box.left, y: box.top, w: width - box.left - box.right, h: height - box.top - box.bottom };
    const [wide, tall] = FORMATS.map((format) => fit(drawing.plans[format][Math.min(now.step, drawing.plans[format].length - 1)], now, free));
    const { plan, scale, x, y } = wide.scale >= tall.scale ? wide : tall;
    const flat = (p: Point): Point => ({ x: x + p.x * scale, y: y + p.y * scale });
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    labels.measure();

    const shapes = everyPart(now).flatMap((id) => {
      const [at, spec, body] = [plan.at[id], specs.get(id), pieces.get(id)?.firstElementChild ?? null];
      if (!at || !spec) return [];
      const centre = flat({ x: at[0], y: at[1] });
      const [w, d] = [spec.footprint[0] * scale, spec.footprint[1] * scale];
      setAll(body, spec.round ? { cx: centre.x, cy: centre.y, r: w / 2 } : { x: centre.x - w / 2, y: centre.y - d / 2, width: w, height: d });
      return [{ id, shape: outline(spec, at[0], at[1]).map(flat), when: whenOf(now, (v) => v.pieces.includes(id)) }];
    });
    const lines = strokes(plan, now).map((s) => ({ ...s, points: s.points.map(flat) }));
    for (const { key, points } of lines) wires.get(key)?.setAttribute("d", `M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}`);
    labels.aim(
      placeLabels({
        requests: shapes.flatMap(({ id, shape, when }) => {
          const size = labels.size(id);
          return size ? [{ id, shape, when, width: size.width, height: size.height, sides: plan.sides?.[id] ?? ["above", "below"], gap: LABEL_GAP }] : [];
        }),
        obstacles: shapes,
        strokes: lines,
        frame: { x0: free.x - EDGE, y0: free.y - EDGE, x1: free.x + free.w + EDGE, y1: free.y + free.h + EDGE },
      }),
      true,
    );
  }

  return {
    ready: () => true,
    show(next) {
      scenery = next;
      const present = new Set(next.layout.pieces);
      const joined = new Set(next.layout.wires.map(([a, b]) => wireKey(a, b)));
      for (const [id, g] of pieces) g.classList.toggle("is-on", present.has(id));
      for (const [key, w] of wires) w.classList.toggle("is-on", joined.has(key));
      labels.show(present);
      place();
    },
    setHot(ids) {
      for (const [id, g] of pieces) g.classList.toggle("is-hot", ids.has(id));
    },
    attach() {},
    detach() {},
    frame() {},
    resize: place,
    refit: place,
    dispose() {},
  };
}
