import { BoxGeometry, Mesh } from "three";
import { surfaceMaterial } from "../../scene/materials";
import type { Beat, BeatContext } from "../../scene/types";
import { merge, rectXZ } from "./draw";
import { AT, TIER, UNIT, type PieceId } from "./layout";
import { strokes } from "./props";
import { ROOT_FOOTPRINT } from "./root";
import { VALUE_FOOTPRINT } from "./value";

const MARGIN = 0.35;
const TONE = 0.1;

const UNIT_FOOTPRINT = { w: UNIT.w + 0.2, d: UNIT.d + 0.2 };

const FOOTPRINTS: Partial<Record<PieceId, { w: number; d: number }>> = {
  bg: ROOT_FOOTPRINT,
  value: VALUE_FOOTPRINT,
  timeout: UNIT_FOOTPRINT,
  cancel: UNIT_FOOTPRINT,
  step: UNIT_FOOTPRINT,
};

function edges(w: number, d: number, height: number): { top: number[]; sides: number[] } {
  const [x0, x1, z0, z1] = [-w / 2, w / 2, -d / 2, d / 2];
  const corners = [x0, z0, x1, z0, x1, z1, x0, z1];
  const sides = corners.flatMap((v, i) => (i % 2 === 0 ? [v, 0, corners[i + 1], v, -height, corners[i + 1]] : []));
  for (let y = -TIER; y > -height - 0.01; y -= TIER) sides.push(...rectXZ(x0, z0, x1, z1, y));
  return { top: rectXZ(x0, z0, x1, z1, 0.003), sides };
}

interface Placed {
  geometry: BoxGeometry;
  top: number[];
  sides: number[];
}

function block(id: PieceId, footprint: { w: number; d: number }): Placed {
  const [x, height, z] = AT[id];
  const w = footprint.w + MARGIN * 2;
  const d = footprint.d + MARGIN * 2;
  const lines = edges(w, d, height);
  const shift = (points: number[]) => points.map((v, i) => v + (i % 3 === 0 ? x : i % 3 === 1 ? height : z));
  return { geometry: new BoxGeometry(w, height, d).translate(x, height / 2, z), top: shift(lines.top), sides: shift(lines.sides) };
}

export function terraces(ctx: BeatContext): Beat {
  const placed = Object.entries(FOOTPRINTS).map(([id, footprint]) => block(id as PieceId, footprint));
  const mesh = new Mesh(merge(placed.map((p) => p.geometry)), surfaceMaterial(TONE));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.add(strokes(placed.flatMap((p) => p.top), { opacity: 0.45 }).lines, strokes(placed.flatMap((p) => p.sides), { opacity: 0.2 }).lines);
  ctx.add(mesh);
  return { update() {}, dispose() {} };
}
