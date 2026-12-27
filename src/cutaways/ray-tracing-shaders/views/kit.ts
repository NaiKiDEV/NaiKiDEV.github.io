import type { Motion } from "../../shaders/motion.ts";
import { clamp01 } from "../../shaders/motion.ts";
import type { V3 } from "../../shaders/matrix.ts";
import type { Tone } from "../../shaders/palette.ts";
import type { Row } from "../../shaders/readout.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import type { SceneModel } from "../scene.ts";
import type { Survey } from "../survey.ts";
import { countsOf, toPlane, type Rig, type Role, type Step, type TraceLog, type TracedRay } from "../trace.ts";
import { ANY_HIT, CLOSEST_HIT, INTERSECTION, SHADOW_MISS } from "../walk.ts";
import type { Shot, View, World } from "./world.ts";

export const PHONE = 560;
export const HEAD = 22;
export const FOOT = 22;
export const PLANE = 1.5;

export interface Flat {
  readonly box: Box;
  readonly crop: Box;
  readonly sharp?: boolean;
}

export interface Places {
  readonly image?: Flat;
  readonly world?: { readonly view: View; readonly plane: number };
}

export interface Draw {
  readonly gpu: boolean;
  readonly area: Box;
  readonly aside: Box;
  readonly phone: boolean;
  readonly motion: Motion;
  readonly focus: ReadonlySet<string>;
  readonly model: SceneModel;
  readonly world: World;
  readonly shot: Shot;
  readonly rig: Rig;
  readonly launch: readonly [number, number];
  readonly size: readonly [number, number];
  readonly log: TraceLog | null;
  readonly ray: TracedRay | null;
  readonly clock: number;
  readonly step: number;
  readonly from: number;
  readonly to: number;
  readonly held: boolean;
  readonly survey: Survey | null;
  readonly color: readonly number[] | null;
  readonly ms: number | null;
  readonly problem: string;
}

export interface Scene {
  readonly detail: string;
  readonly scope: "all" | "ray";
  readonly surveys?: boolean;
  shot(d: Draw): Shot;
  main(d: Draw): Places;
  side(d: Draw): Places;
  paint(sheet: Sheet, d: Draw, at: Places): void;
  aside(sheet: Sheet, d: Draw, at: Places): void;
  step?(d: Draw, x: number, y: number, side: boolean): number | null;
  pick?(d: Draw, x: number, y: number): readonly [number, number] | null;
  rows(d: Draw): Row[];
  label(d: Draw): string;
}

export const ROLE_TONE: Readonly<Record<Role, Tone>> = { camera: "cyan", shadow: "accent", reflection: "violet", shading: "violet" };

export const shaderName = (id: number): string => (id === CLOSEST_HIT ? "closest-hit" : id === ANY_HIT ? "any-hit" : id === INTERSECTION ? "intersection" : id === SHADOW_MISS ? "shadow miss" : id ? "miss" : "none");

export const whole = (size: readonly [number, number]): Box => ({ x: 0, y: 0, w: size[0], h: size[1] });

export const instanceName = (d: Draw, i: number): string => (d.model.instances[i] ? `${i} ${d.model.instances[i].name}` : "");

export function shown(d: Draw, s: Step): boolean {
  return s.index < d.step || s.index < d.from || s.index >= d.to;
}

export function heat(d: Draw, s: Step, over = 12): number {
  if (!d.log || s.index < d.from || s.index >= d.to || s.index >= d.step) return 0;
  if (d.step >= d.to && !d.held && d.clock >= (d.log.starts[d.to] ?? d.log.total)) return 0;
  return clamp01(1 - (d.clock - d.log.starts[s.index]!) / over);
}

export function stepsOf(d: Draw, ray: TracedRay | null = d.ray): readonly Step[] {
  return d.log && ray ? d.log.steps.slice(ray.first, ray.last) : [];
}

export function limitOf(d: Draw, ray: TracedRay): number | null {
  if (!d.log) return null;
  let limit: number | null = null;
  for (let i = ray.first; i < ray.last; i++) {
    const s = d.log.steps[i]!;
    if (!shown(d, s)) break;
    limit = s.kind === "accept" ? s.t : s.limit;
  }
  return limit;
}

export function split(d: Draw, share = 0.51, gap = d.phone ? 12 : 20): readonly [Box, Box] {
  const { x, y, w, h } = d.area;
  const side = Math.min(h, w * share);
  return [
    { x, y, w: side, h: side },
    { x: x + side + gap, y, w: w - side - gap, h },
  ];
}

export function sideSplit(d: Draw, gap = d.phone ? 14 : 22): readonly [Box, Box] {
  const { x, y, w, h } = d.aside;
  const side = Math.min(h - HEAD, w * 0.46);
  return [
    { x, y: y + HEAD, w: side, h: side },
    { x: x + side + gap, y: y + HEAD, w: w - side - gap, h: h - HEAD },
  ];
}

export function toFlat(flat: Flat, size: readonly [number, number], u: number, v: number): readonly [number, number] {
  const { box, crop } = flat;
  return [box.x + ((u * size[0] - crop.x) / crop.w) * box.w, box.y + ((v * size[1] - crop.y) / crop.h) * box.h];
}

export function fromFlat(flat: Flat, size: readonly [number, number], x: number, y: number): readonly [number, number] | null {
  const { box, crop } = flat;
  if (x < box.x || y < box.y || x >= box.x + box.w || y >= box.y + box.h) return null;
  return [(crop.x + ((x - box.x) / box.w) * crop.w) / size[0], (crop.y + ((y - box.y) / box.h) * crop.h) / size[1]];
}

export function pointIn(d: Draw, flat: Flat, p: V3): readonly [number, number] | null {
  const at = toPlane(d.rig, p);
  return at && toFlat(flat, d.size, at[0], at[1]);
}

const FLAGS: readonly (readonly [number, string])[] = [
  [1, "force opaque"],
  [2, "force non-opaque"],
  [4, "accept first hit"],
  [8, "skip closest-hit"],
];

export function flagNames(flags: number): string[] {
  const names = FLAGS.filter(([bit]) => flags & bit).map(([, name]) => name);
  const rest = flags & ~15;
  return rest ? [...names, `0x${rest.toString(16)}`] : names;
}

export const fixed = (v: number, digits: number): string => (Math.abs(v) < 0.5 / 10 ** digits ? 0 : v).toFixed(digits);

const three = (v: readonly number[]): string => v.map((n) => fixed(n, 2).padStart(6)).join("");

export function rayRows(d: Draw): Row[] {
  const r = d.ray;
  if (!r) return [];
  return [
    { label: "origin", text: three(r.origin) },
    { label: "direction", text: three(r.direction) },
    { label: "interval", text: `${r.tMin.toFixed(3)} to ${r.tMax.toFixed(0)}` },
  ];
}

export function flagRows(d: Draw): Row[] {
  const r = d.ray;
  if (!r) return [];
  const names = flagNames(r.flags);
  return [
    { label: "flags", text: names[0] ?? "none" },
    ...(names.length > 1 ? [{ label: "", text: names.slice(1).join(", ") }] : []),
    { label: "mask", text: `0x${r.mask.toString(16)}` },
  ];
}

export function testRows(d: Draw): Row[] {
  if (!d.log || !d.ray) return [];
  const c = countsOf(d.log, d.ray);
  return [
    { label: "boxes", text: `${c.boxes} tested, ${c.entered} entered` },
    { label: "triangles", text: `${c.triangles} of ${d.model.triangles} tested` },
  ];
}

export function hitRows(d: Draw): Row[] {
  const e = d.ray?.end;
  if (!d.ray || !e) return [];
  if (!e.hit) return [{ label: "hit", text: "none" }, { label: "miss shader", text: `index ${d.ray.miss}` }];
  const inst = d.model.instances[e.instance];
  const blas = d.model.blases[inst?.blas ?? 0];
  return [
    { label: "hit", text: `${inst ? instanceName(d, e.instance) : ""}, ${blas?.kind === "boxes" ? "box" : "triangle"} ${e.primitive}` },
    { label: "distance", text: e.t.toFixed(3) },
  ];
}

export function launchRows(d: Draw): Row[] {
  return [
    { label: "launch index", text: `${d.launch[0]}, ${d.launch[1]}` },
    { label: "output", text: d.color ? three(d.color) : "", color: d.color },
  ];
}

export function groupRow(d: Draw): Row[] {
  const r = d.ray;
  if (!r?.end?.hit) return [];
  const offset = d.model.instances[r.end.instance]?.hitGroupOffset ?? 0;
  return [{ label: "hit group", text: `${r.end.group} = ${r.contribution} + ${r.multiplier} * 0 + ${offset}` }];
}

const nameOf = (d: Draw, s: Step): string => {
  if (s.instance < 0) {
    const n = d.model.nodes[s.node];
    return n?.count ? `Top-level box of ${instanceName(d, n.first)}` : "Top-level box";
  }
  return `Box in ${instanceName(d, s.instance)}`;
};

export function say(d: Draw, s: Step): string {
  const what = instanceName(d, s.instance);
  switch (s.kind) {
    case "start":
      return "Trace starts";
    case "box":
      return `${nameOf(d, s)}, ${s.hit ? "entered" : "missed, everything below it skipped"}`;
    case "triangle":
      return `Triangle ${s.primitive} of ${what}, ${s.hit ? `hit at ${s.t.toFixed(2)}` : "missed"}`;
    case "report":
      return `Hit reported at ${s.t.toFixed(2)}, ${s.hit ? "inside the interval" : "outside the interval"}`;
    case "accept":
      return `Hit accepted, the interval now ends at ${s.t.toFixed(2)}`;
    case "end":
      return s.hit ? "Trace returns with a hit" : "Trace returns without a hit";
    case "call": {
      const name = shaderName(s.shader);
      const lead = `${name[0]!.toUpperCase()}${name.slice(1)} shader runs`;
      return s.shader === ANY_HIT ? `${lead} and ${s.accepted ? "accepts" : "ignores"} the hit` : lead;
    }
  }
}
