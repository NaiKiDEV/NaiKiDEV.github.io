import type { CustomBuild, FlowSpec, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, merge, rectXZ } from "../commiq/draw";
import type { HubDiagram, HubNode } from "./types";

const COL = 1.5;
const ROW = 1.25;
const PAD = 0.4;
const PLINTH_H = 0.08;
const LIFT = 0.22;
const LABEL_GAP = 0.45;

const SIZE: Readonly<Record<HubNode["shape"], { w: number; d: number; h: number }>> = {
  box: { w: 1.0, d: 0.7, h: 0.55 },
  core: { w: 1.16, d: 0.86, h: 1.0 },
  store: { w: 0.72, d: 0.72, h: 0.75 },
  external: { w: 0.96, d: 0.66, h: 0.45 },
};

export interface ModelLayout {
  width: number;
  depth: number;
  top: number;
  label: Vec3;
  at(node: HubNode): { x: number; z: number; top: number };
}

export function layoutModel(diagram: HubDiagram): ModelLayout {
  const cols = Math.max(...diagram.nodes.map((n) => n.col)) + 1;
  const rows = Math.max(...diagram.nodes.map((n) => n.row)) + 1;
  const width = (cols - 1) * COL + SIZE.core.w + PAD * 2;
  const depth = (rows - 1) * ROW + SIZE.core.d + PAD * 2;
  const top = PLINTH_H + Math.max(...diagram.nodes.map((n) => SIZE[n.shape].h));
  return {
    width,
    depth,
    top,
    label: [-width / 2 + 0.1, 0.02, depth / 2 + LABEL_GAP],
    at: (node) => ({
      x: (node.col - (cols - 1) / 2) * COL,
      z: (node.row - (rows - 1) / 2) * ROW,
      top: PLINTH_H + SIZE[node.shape].h,
    }),
  };
}

function externalOutline(x: number, z: number, w: number, d: number, h: number): number[] {
  const x0 = x - w / 2;
  const x1 = x + w / 2;
  const z0 = z - d / 2;
  const z1 = z + d / 2;
  const y0 = PLINTH_H;
  const y1 = PLINTH_H + h;
  const posts = [x0, z0, x1, z0, x1, z1, x0, z1].flatMap((v, i, all) => (i % 2 === 0 ? [v, y0, all[i + 1], v, y1, all[i + 1]] : []));
  return [...rectXZ(x0, z0, x1, z1, y0), ...rectXZ(x0, z0, x1, z1, y1), ...posts];
}

function buildModel(diagram: HubDiagram, layout: ModelLayout, kit: Kit): CustomBuild {
  kit.solid(boxAt(layout.width, PLINTH_H, layout.depth, 0, 0, 0), { tone: 0.2 });
  const placed = diagram.nodes.map((node) => ({ node, ...layout.at(node), size: SIZE[node.shape] }));
  const solids = placed.filter((p) => p.node.shape === "box");
  if (solids.length > 0) kit.solid(merge(solids.map((p) => boxAt(p.size.w, p.size.h, p.size.d, p.x, PLINTH_H, p.z))), { tone: 0.62 });
  const cores = placed.filter((p) => p.node.shape === "core");
  if (cores.length > 0) kit.solid(merge(cores.map((p) => boxAt(p.size.w, p.size.h, p.size.d, p.x, PLINTH_H, p.z))), { tone: 0.78 });
  const stores = placed.filter((p) => p.node.shape === "store");
  if (stores.length > 0) kit.solid(merge(stores.map((p) => cylinderAt(p.size.w / 2, p.size.h, p.x, PLINTH_H, p.z))), { tone: 0.55, edgeAngle: 40 });
  for (const p of placed.filter((q) => q.node.shape === "external")) {
    kit.lines(externalOutline(p.x, p.z, p.size.w, p.size.d, p.size.h), { opacity: 0.7, dash: 0.12 });
  }

  const lamps = new Map(placed.map((p) => [p.node.id, kit.indicator([p.x, p.top + 0.02, p.z], { size: 0.09 })]));
  const targets = new Map(diagram.edges.map((e, i) => [flowId(diagram.id, i), e.to]));
  kit.onArrive((id) => {
    const to = targets.get(id);
    if (to) lamps.get(to)?.pulse(1);
  });
  return { top: layout.top };
}

export function modelShape(diagram: HubDiagram): PieceShape {
  const layout = layoutModel(diagram);
  return { kind: "custom", build: (kit) => buildModel(diagram, layout, kit) };
}

function flowId(projectId: string, index: number): string {
  return `${projectId}:${index}`;
}

export function modelFlows(diagram: HubDiagram, origin: Vec3): FlowSpec[] {
  const layout = layoutModel(diagram);
  const nodes = new Map(diagram.nodes.map((n) => [n.id, layout.at(n)]));
  const [ox, oy, oz] = origin;
  return diagram.edges.flatMap((edge, i) => {
    const a = nodes.get(edge.from);
    const b = nodes.get(edge.to);
    if (!a || !b) return [];
    const reverse = diagram.edges.some((other) => other.from === edge.to && other.to === edge.from);
    const side = reverse ? 0.12 : 0;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz) || 1;
    const nx = (-dz / length) * side;
    const nz = (dx / length) * side;
    const peak = Math.max(a.top, b.top) + LIFT + length * 0.12;
    const path: Vec3[] = [
      [ox + a.x + nx, oy + a.top + 0.04, oz + a.z + nz],
      [ox + a.x + dx * 0.5 + nx, oy + peak, oz + a.z + dz * 0.5 + nz],
      [ox + b.x + nx, oy + b.top + 0.04, oz + b.z + nz],
    ];
    return [
      {
        id: flowId(diagram.id, i),
        from: diagram.id,
        to: diagram.id,
        kind: edge.kind,
        path,
        rate: 0.22 + (i % 3) * 0.06,
        speed: 1.3,
      },
    ];
  });
}
