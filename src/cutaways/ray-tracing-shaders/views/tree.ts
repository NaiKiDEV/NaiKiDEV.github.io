import type { Box, Sheet } from "../../shaders/sheet.ts";
import { treeOf, type Tree } from "../layout.ts";
import type { Step } from "../trace.ts";
import { heat, instanceName, shown, stepsOf, type Draw } from "./kit.ts";

const trees = new Map<number, Tree>();

function tree(d: Draw, root: number): Tree {
  let t = trees.get(root);
  if (!t) trees.set(root, (t = treeOf(d.model, root)));
  return t;
}

type Point = readonly [number, number];

function nodeMark(sheet: Sheet, [x, y]: Point, r: number, s: Step | undefined, top: boolean, h: number): void {
  if (!s) {
    sheet.dot(x, y, Math.max(0.9, r * 0.45), "line-strong");
    return;
  }
  if (s.hit) {
    const b = { x: x - r, y: y - r, w: r * 2, h: r * 2 };
    sheet.block(b, top ? "blue" : "teal", 0.95);
  } else {
    sheet.block({ x: x - r, y: y - r, w: r * 2, h: r * 2 }, "bg");
    sheet.cross(x, y, r * 0.8, { tone: "muted", width: 1.1 });
  }
  if (h > 0) sheet.ring(x, y, r + 3 + 2 * h, { tone: "cyan", width: 1.5, alpha: h });
}

export function instanceOf(d: Draw): number {
  const steps = stepsOf(d);
  const at = d.held || d.step < d.to ? d.log?.steps[d.step - 1] : null;
  if (at && at.ray === d.ray?.index && at.instance >= 0) return at.instance;
  if (d.ray?.end?.hit) return d.ray.end.instance;
  return steps.filter((s) => s.kind === "box" && s.instance >= 0 && s.hit).at(-1)?.instance ?? -1;
}

interface Placed {
  readonly points: readonly Point[];
  readonly leaves: readonly Point[];
}

function layout(t: Tree, b: Box, primitives: boolean): Placed {
  const rows = t.depth + (primitives ? 1 : 0);
  const y = (depth: number): number => b.y + (rows ? (depth / rows) * b.h : 0);
  return { points: t.nodes.map((n) => [b.x + n.x * b.w, y(n.depth)] as const), leaves: t.primitives.map((p) => [b.x + p.x * b.w, y(rows)] as const) };
}

interface Halves {
  readonly top: Box;
  readonly bottom: Box;
}

function halves(d: Draw, b: Box): Halves {
  const label = d.phone ? 14 : 16;
  const top = (b.h - label) * (d.phone ? 0.36 : 0.34);
  return { top: { x: b.x + 8, y: b.y + 5, w: b.w - 16, h: top - 8 }, bottom: { x: b.x + 4, y: b.y + top + label + 14, w: b.w - 8, h: b.h - top - label - 20 } };
}

function links(sheet: Sheet, t: Tree, at: Placed, lit: (node: number) => Step | undefined, top: boolean): void {
  t.nodes.forEach((n, i) => {
    if (n.parent < 0) return;
    const s = lit(n.node);
    sheet.line([at.points[n.parent]!, at.points[i]!], s?.hit ? { tone: top ? "blue" : "teal", width: 1.4 } : { tone: s ? "muted" : "line-strong", width: 1, alpha: s ? 0.6 : 0.5 });
  });
}

export function twoLevels(sheet: Sheet, d: Draw, b: Box): void {
  const { top, bottom } = halves(d, b);
  const steps = stepsOf(d);
  const seen = steps.filter((s) => shown(d, s));
  const boxes = (instance: number): Map<number, Step> => new Map(seen.filter((s) => s.kind === "box" && s.instance === instance).map((s) => [s.node, s]));
  const upper = tree(d, 0);
  const at = layout(upper, top, false);
  const topBoxes = boxes(-1);
  links(sheet, upper, at, (n) => topBoxes.get(n), true);
  const current = instanceOf(d);
  const names = d.model.instances;
  let from: Point | null = null;
  upper.nodes.forEach((n, i) => {
    const s = topBoxes.get(n.node);
    nodeMark(sheet, at.points[i]!, 4, s, true, s ? heat(d, s) : 0);
    if (!n.leaf) return;
    const instance = d.model.nodes[n.node]!.first;
    const [x, y] = at.points[i]!;
    if (instance === current) from = [x, y];
    sheet.text(b.w < 300 ? (names[instance]?.name ?? "") : instanceName(d, instance), x, y + 17, { align: "center", tone: instance === current ? "text" : "muted", back: true });
  });
  if (current < 0 || !from) return;
  const blas = d.model.blases[names[current]!.blas]!;
  const lower = tree(d, blas.root);
  const custom = blas.kind === "boxes";
  const place = layout(lower, bottom, true);
  const own = boxes(current);
  const start = from as Point;
  if (own.size) sheet.line([[start[0], start[1] + 21], place.points[0]!], { tone: "teal", width: 1.2, dash: [3, 3] });
  links(sheet, lower, place, (n) => own.get(n), false);
  const size = custom || lower.nodes.length < 8 ? 4 : d.phone ? 2 : 2.6;
  lower.nodes.forEach((n, i) => {
    const s = own.get(n.node);
    nodeMark(sheet, place.points[i]!, s ? Math.max(size, 2.6) : size, s, false, s ? heat(d, s) : 0);
  });
  const tests = new Map<number, Step>();
  for (const s of seen) if (s.instance === current && (s.kind === "triangle" || s.kind === "report")) if (!tests.get(s.primitive)?.hit) tests.set(s.primitive, s);
  const called = new Set(seen.filter((s) => s.kind === "call" && s.instance === current).map((s) => s.primitive));
  const end = d.ray?.end;
  const done = d.ray !== null && shown(d, d.log!.steps[d.ray.last - 1]!);
  lower.primitives.forEach((p, i) => {
    const [x, y] = place.leaves[i]!;
    const s = tests.get(p.primitive);
    const final = done && end?.hit && end.instance === current && end.primitive === p.primitive;
    if (s || called.has(p.primitive)) sheet.line([place.points[p.parent]!, [x, y]], { tone: s?.hit ? "sand" : "muted", width: s?.hit ? 1.4 : 1, alpha: s?.hit ? 1 : 0.6 });
    if (final || s?.hit) {
      const r = final ? 4.2 : 3;
      sheet.fill([[x, y - r], [x + r, y + r * 0.8], [x - r, y + r * 0.8]], "sand");
      if (final) sheet.ring(x, y, r + 3.5, { tone: "text", width: 1.2 });
    } else if (s) sheet.cross(x, y, 2.2, { tone: "muted", width: 1.1 });
    else sheet.dot(x, y, lower.primitives.length > 32 ? 0.8 : 1.6, "line-strong");
  });
}

export function treeStep(d: Draw, b: Box, x: number, y: number): number | null {
  const { top, bottom } = halves(d, b);
  let best: { step: number; far: number } | null = null;
  const consider = (p: Point, s: Step | undefined): void => {
    if (!s) return;
    const far = Math.hypot(p[0] - x, p[1] - y);
    if (far < 14 && (!best || far < best.far)) best = { step: s.index, far };
  };
  const steps = stepsOf(d);
  const upper = tree(d, 0);
  layout(upper, top, false).points.forEach((p, i) => consider(p, steps.find((s) => s.kind === "box" && s.instance < 0 && s.node === upper.nodes[i]!.node)));
  const current = instanceOf(d);
  if (current >= 0) {
    const lower = tree(d, d.model.blases[d.model.instances[current]!.blas]!.root);
    const at = layout(lower, bottom, true);
    at.points.forEach((p, i) => consider(p, steps.find((s) => s.kind === "box" && s.instance === current && s.node === lower.nodes[i]!.node)));
    at.leaves.forEach((p, i) => consider(p, steps.find((s) => (s.kind === "triangle" || s.kind === "report") && s.instance === current && s.primitive === lower.primitives[i]!.primitive)));
  }
  return (best as { step: number } | null)?.step ?? null;
}
