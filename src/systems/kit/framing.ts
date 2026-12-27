import { Vector3 } from "three";
import { fitPose, projector, type Bulk, type Lens, type Pose } from "./camera";
import { phoneTops } from "./crowds";
import { onGround, viewDirection, type Format } from "./ground";
import { wireKey } from "./keys";
import { convex, placeLabels, type LabelPlace, type Point } from "./labels";
import { corners, roundCorners, type Part } from "./parts";
import { bendOf, wirePath, type Spot2 } from "./path";
import type { Arrangement, Drawing, Side } from "./types";
import type { Scenery } from "./view";

const LABEL_GAP = 7;
const LINE_ROOM = 0.6;
const LINE_GAP = 12;
const FIT_ROOM = 0.45;
const EDGE = 4;
const BENDS = 25;
const ORIGIN: Spot2 = { x: 0, z: 0 };
const FORMATS = ["wide", "tall"] as const;

export type Places = ReadonlyMap<string, Spot2>;

export interface Framed {
  format: Format;
  plan: Arrangement;
  places: Places;
  pose: Pose;
  distance: number;
}

export interface Stroke {
  id: string;
  points: Vector3[];
  when: number;
}

const everyPart = (now: Scenery): string[] => [...new Set(now.variants.flatMap((v) => v.pieces))].sort();

const presentIn = (now: Scenery, id: string): number => whenOf(now, (v) => v.pieces.includes(id));

const whenOf = (now: Scenery, has: (variant: Scenery["variants"][number]) => boolean): number => now.variants.reduce((bits, v, i) => (has(v) ? bits | (1 << i) : bits), 0);

export interface Framing {
  arrangement(format: Format, step: number): Pick<Framed, "plan" | "places">;
  choose(now: Scenery, lens: Lens): Framed;
  labels(now: Scenery, framed: Framed, lens: Lens): Map<string, LabelPlace>;
  shapes(now: Scenery, framed: Framed, lens: Lens): { id: string; shape: Point[] }[];
  lines(now: Scenery, framed: Framed): Stroke[];
}

export function createFraming(drawing: Drawing, partOf: (id: string) => Part, sizeOf: (id: string) => { width: number; height: number } | null): Framing {
  const lined = new Set(drawing.lines.filter((l) => l.where === "around").map((l) => l.piece));
  const lifts = new Map(drawing.wires.map((w) => [wireKey(w.from, w.to), w.lift]));
  const crowds = new Map(drawing.crowds.map((c) => [c.piece, c]));

  const planFor = (format: Format, step: number): Arrangement => drawing.plans[format][Math.min(step, drawing.plans[format].length - 1)];

  const placesOf = (plan: Arrangement): Places => new Map(Object.entries(plan.at).map(([id, spot]) => [id, onGround(spot)]));

  function solid(id: string, at: Spot2, now: Scenery, margin = 0): Vector3[] {
    const part = partOf(id);
    if (!part.spec.round) return corners(part, at.x, at.z, margin);
    const shape = roundCorners(part, at.x, at.z, margin);
    const crowd = crowds.get(id);
    return crowd ? [...shape, ...phoneTops(crowd, now.counts[crowd.count] ?? 0).map((p) => p.add(new Vector3(at.x, 0, at.z)))] : shape;
  }

  function strokes({ plan, places }: Pick<Framed, "plan" | "places">, now: Scenery): Stroke[] {
    const out: Stroke[] = [];
    const pairs = new Map(now.variants.flatMap((v) => v.wires).map((pair) => [wireKey(...pair), pair]));
    for (const [id, [a, b]] of pairs) {
      const [p, q] = [places.get(a), places.get(b)];
      if (!p || !q) continue;
      const spot = plan.via?.[id];
      const points: Vector3[] = [];
      wirePath({ ...p, spec: partOf(a).spec }, { ...q, spec: partOf(b).spec }, bendOf(p, q, spot ? onGround(spot) : null), lifts.get(id), BENDS, (_, x, y, z) => points.push(new Vector3(x, y, z)));
      out.push({ id, points, when: whenOf(now, (v) => v.wires.some((w) => wireKey(...w) === id)) });
    }
    return out;
  }

  function bulks(plan: Arrangement, places: Places, now: Scenery): Bulk[] {
    const out: Bulk[] = [];
    const none = { left: 0, right: 0, top: 0, bottom: 0 };
    for (const id of everyPart(now)) {
      const at = places.get(id);
      if (!at) continue;
      const shape = solid(id, at, now, lined.has(id) ? FIT_ROOM : 0);
      out.push({ points: shape, pad: none });
      const size = sizeOf(id);
      if (!size) continue;
      const side: Side = plan.sides?.[id]?.[0] ?? "above";
      const half = size.width / 2;
      const beyond = LABEL_GAP + (lined.has(id) ? LINE_GAP / 2 : 0);
      if (side === "above" || side === "below") {
        const tall = size.height + beyond;
        out.push({ points: shape, pad: { ...none, top: side === "above" ? tall : 0, bottom: side === "below" ? tall : 0 } });
        out.push({ points: [new Vector3(at.x, 0, at.z)], pad: { ...none, left: half, right: half } });
      } else out.push({ points: shape, pad: { ...none, [side]: size.width + beyond } });
    }
    const pad = { left: EDGE, right: EDGE, top: EDGE, bottom: EDGE };
    for (const { points } of strokes({ plan, places }, now)) out.push({ points, pad });
    return out;
  }

  function flatten(pose: Pose, lens: Lens): (points: readonly Vector3[]) => Point[] {
    const project = projector(pose, lens);
    return (points) =>
      points.map((p) => {
        const out = { x: 0, y: 0 };
        project(p, out);
        return out;
      });
  }

  function shapes(now: Scenery, { places, pose }: Framed, lens: Lens): { id: string; shape: Point[] }[] {
    const flat = flatten(pose, lens);
    return everyPart(now).flatMap((id) => {
      const at = places.get(id);
      return at ? [{ id, shape: convex(flat(solid(id, at, now))) }] : [];
    });
  }

  return {
    shapes,
    lines: (now, framed) => strokes(framed, now),
    arrangement(format, step) {
      const plan = planFor(format, step);
      return { plan, places: placesOf(plan) };
    },
    choose(now, lens) {
      const [wide, tall] = FORMATS.map((format): Framed => {
        const plan = planFor(format, now.step);
        const places = placesOf(plan);
        return { format, plan, places, ...fitPose(bulks(plan, places, now), viewDirection(format), lens) };
      });
      return wide.distance <= tall.distance ? wide : tall;
    },
    labels(now, framed, lens) {
      const { plan, places, pose } = framed;
      const flat = flatten(pose, lens);
      const seen = shapes(now, framed, lens);
      return placeLabels({
        requests: seen.flatMap(({ id, shape }) => {
          const size = sizeOf(id);
          return size ? [{ id, shape, width: size.width, height: size.height, sides: plan.sides?.[id] ?? ["above", "below"], gap: LABEL_GAP + (lined.has(id) ? LINE_GAP : 0), when: presentIn(now, id) }] : [];
        }),
        obstacles: seen.map(({ id, shape }) => ({ id, shape: lined.has(id) ? convex(flat(solid(id, places.get(id) ?? ORIGIN, now, LINE_ROOM))) : shape, when: presentIn(now, id) })),
        strokes: strokes(framed, now).map(({ points, when }) => ({ points: flat(points), when })),
        frame: { x0: lens.centreX - lens.freeW / 2 - EDGE, y0: lens.centreY - lens.freeH / 2 - EDGE, x1: lens.centreX + lens.freeW / 2 + EDGE, y1: lens.centreY + lens.freeH / 2 + EDGE },
      });
    },
  };
}
