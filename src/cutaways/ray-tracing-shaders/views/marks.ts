import { legend, title, type Mark } from "../../shaders/draft.ts";
import type { V3 } from "../../shaders/matrix.ts";
import type { Box, LineStyle, Sheet } from "../../shaders/sheet.ts";
import { inFront, onPlane, type Step, type TracedRay } from "../trace.ts";
import { along } from "../walk.ts";
import { ROLE_TONE, heat, limitOf, pointIn, say, shown, stepsOf, toFlat, type Draw, type Flat, type Places } from "./kit.ts";
import { EDGES, corners, eyeMark, openPlane, stretch, wire, type View } from "./world.ts";

export function notes(sheet: Sheet, d: Draw, marks: readonly Mark[]): void {
  const s = d.held ? d.log?.steps[d.step - 1] : null;
  const y = d.area.y + d.area.h + 17;
  if (d.problem) sheet.text(d.problem, d.area.x, y, { tone: "coral" });
  else if (s) sheet.text(say(d, s), d.area.x, y);
  else legend(sheet, d.area, marks);
}

export function imageFrame(sheet: Sheet, flat: Flat, name: string, note = ""): void {
  const { box } = flat;
  title(sheet, box.x, box.y - 22, name, note, box.w);
  sheet.frame(box, { tone: "line-strong" });
}

export function pixelMark(sheet: Sheet, d: Draw, flat: Flat): void {
  const [x, y] = toFlat(flat, d.size, (d.launch[0] + 0.5) / d.size[0], (d.launch[1] + 0.5) / d.size[1]);
  sheet.clip(flat.box, () => {
    for (const [tone, width] of [["bg", 4], ["cyan", 1.75]] as const) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) sheet.line([[x + dx * 4, y + dy * 4], [x + dx * 11, y + dy * 11]], { tone, width, alpha: tone === "bg" ? 0.75 : 1 });
      sheet.ring(x, y, 4, { tone, width, alpha: tone === "bg" ? 0.75 : 1 });
    }
  });
}

export function boxCorners(d: Draw, node: number, instance: number): V3[] {
  const n = d.model.nodes[node]!;
  return corners(n.lo, n.hi, instance < 0 ? null : d.model.instances[instance]!.objectToWorld);
}

export function outline(sheet: Sheet, d: Draw, flat: Flat, points: readonly V3[], style: LineStyle): void {
  for (const [i, j] of EDGES) {
    const cut = inFront(d.rig, points[i]!, points[j]!);
    const ends = cut?.map((p) => pointIn(d, flat, p));
    if (ends?.[0] && ends[1]) sheet.line([ends[0], ends[1]], style);
  }
}

export function boxStyle(d: Draw, s: Step): LineStyle {
  const top = s.instance < 0;
  const h = heat(d, s);
  if (d.focus.has(top ? "as:bottom" : "as:top")) return { tone: "muted", width: 1, alpha: 0.2 };
  if (!s.hit) return { tone: "muted", dash: [3, 3], width: 1, alpha: 0.3 + 0.7 * h };
  return { tone: top ? "blue" : "teal", width: (top ? 1.5 : 1) + h * 1.2, alpha: 0.75 + 0.25 * h };
}

export function worldBoxes(sheet: Sheet, d: Draw, view: View, want: (s: Step) => boolean): void {
  for (const s of stepsOf(d)) if (s.kind === "box" && shown(d, s) && want(s)) wire(sheet, view, boxCorners(d, s.node, s.instance), boxStyle(d, s));
}

const DASH: Partial<Record<TracedRay["role"], readonly number[]>> = { shadow: [6, 4], reflection: [10, 3, 2, 3] };

export function rayStyle(d: Draw, r: TracedRay): LineStyle {
  const lit = d.focus.has(`ray:${r.role}`);
  const own = lit || (r === d.ray && !d.focus.has("ray:shadow"));
  const dash = DASH[r.role];
  return { tone: ROLE_TONE[r.role], width: own ? 2.1 : 1.3, alpha: own ? 1 : 0.7, ...(dash ? { dash } : {}) };
}

export function worldRay(sheet: Sheet, d: Draw, view: View, r: TracedRay, reach = 7): void {
  const limit = limitOf(d, r);
  if (limit === null) return;
  const ended = limit < r.tMax;
  const end = along(r, ended ? limit : reach);
  const style = rayStyle(d, r);
  stretch(sheet, view, r.origin, end, { tone: "bg", width: (style.width ?? 1) + 2.4, alpha: 0.6 });
  stretch(sheet, view, r.origin, end, style);
  const [x, y] = view.point(end);
  if (ended) {
    sheet.dot(x, y, 4.4, "bg");
    sheet.dot(x, y, 3, style.tone ?? "text");
  } else {
    const [px, py] = view.point(along(r, reach * 0.96));
    sheet.head(x, y, Math.atan2(y - py, x - px), 8, style.tone ?? "text", style.alpha ?? 1);
  }
}

export function worldRays(sheet: Sheet, d: Draw, view: View, want: (r: TracedRay) => boolean = () => true, reach?: number): void {
  const rays = (d.log?.rays ?? []).filter(want);
  for (const r of rays) if (r !== d.ray) worldRay(sheet, d, view, r, reach);
  if (d.ray && rays.includes(d.ray)) worldRay(sheet, d, view, d.ray, reach);
}

export function worldBase(sheet: Sheet, d: Draw, places: Places, slot: string, cast?: readonly number[]): void {
  if (!places.world) return;
  const { view, plane } = places.world;
  sheet.clip(view.box, () => {
    d.world.draw(sheet, view, slot, cast);
    if (!plane) return;
    openPlane(sheet, view, d.rig, plane, d.gpu);
    const [x, y] = view.point(onPlane(d.rig, (d.launch[0] + 0.5) / d.size[0], (d.launch[1] + 0.5) / d.size[1], plane));
    sheet.ring(x, y, 3.5, { tone: "cyan", width: 1.5 });
    eyeMark(sheet, view, d.rig);
  });
}

export function tag(sheet: Sheet, x: number, y: number, text: string, box: Box, tone: "text" | "muted" = "text"): void {
  const w = sheet.measure(text);
  sheet.text(text, Math.min(box.x + box.w - w - 2, Math.max(box.x + 2, x)), Math.min(box.y + box.h - 4, Math.max(box.y + 11, y)), { tone, back: true });
}
