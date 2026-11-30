
import { ExtrudeGeometry, Path, Shape, type BufferGeometry } from "three";
import type { CustomBuild, Kit, PieceShape } from "../../scene/types";
import { boxAt, merge } from "./draw";
import { PORTS, WALL } from "./layout";

const HOLE = { w: 0.62, h: 0.36 };
const RIM = { w: 0.9, h: 0.64, reach: 0.11 };
const NAMESPACES = 25;
const PLATE = { y: 2.35, z: 2.3, cell: 0.16, pitch: 0.24, border: 0.1, t: 0.04, socket: 0.025 };
const PLATE_SPAN = PLATE.pitch * 5 + PLATE.border * 2;

function rect(path: Path | Shape, cz: number, cy: number, w: number, h: number, clockwise: boolean): void {
  const [z0, z1, y0, y1] = [cz - w / 2, cz + w / 2, cy - h / 2, cy + h / 2];
  path.moveTo(z0, y0);
  if (clockwise) {
    path.lineTo(z0, y1);
    path.lineTo(z1, y1);
    path.lineTo(z1, y0);
  } else {
    path.lineTo(z1, y0);
    path.lineTo(z1, y1);
    path.lineTo(z0, y1);
  }
  path.lineTo(z0, y0);
}

function throughWall(shape: Shape, thickness: number): BufferGeometry {
  const g = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  g.rotateY(Math.PI / 2);
  g.translate(-thickness / 2, 0, 0);
  g.scale(1, 1, -1);
  return g;
}

function wallGeometry(): BufferGeometry {
  const [t, h, d] = WALL;
  const wall = new Shape();
  rect(wall, 0, h / 2, d, h, false);
  for (const [py, pz] of Object.values(PORTS)) {
    const hole = new Path();
    rect(hole, pz, py, HOLE.w, HOLE.h, true);
    wall.holes.push(hole);
  }
  return merge([
    throughWall(wall, t),
    boxAt(t + 0.2, 0.12, d + 0.06, 0, 0, 0),
    boxAt(t + 0.12, 0.08, d + 0.04, 0, h - 0.08, 0),
  ]);
}

function rimGeometry(): BufferGeometry {
  return merge(
    Object.values(PORTS).map(([py, pz]) => {
      const frame = new Shape();
      rect(frame, pz, py, RIM.w, RIM.h, false);
      const hole = new Path();
      rect(hole, pz, py, HOLE.w, HOLE.h, true);
      frame.holes.push(hole);
      return throughWall(frame, WALL[0] + RIM.reach * 2);
    }),
  );
}

function sockets(): [number, number][] {
  const z0 = PLATE.z - (PLATE.pitch * 5) / 2;
  const y1 = PLATE.y + (PLATE.pitch * 5) / 2;
  return Array.from({ length: NAMESPACES }, (_, i) => [z0 + PLATE.pitch * ((i % 5) + 0.5), y1 - PLATE.pitch * (Math.floor(i / 5) + 0.5)]);
}

function plateGeometry(): BufferGeometry {
  const x = WALL[0] / 2 + PLATE.t / 2;
  return merge([-1, 1].map((side) => boxAt(PLATE.t, PLATE_SPAN, PLATE_SPAN, side * x, PLATE.y - PLATE_SPAN / 2, PLATE.z)));
}

function socketGeometry(): BufferGeometry {
  const x = WALL[0] / 2 + PLATE.t + PLATE.socket / 2;
  const parts: BufferGeometry[] = [];
  for (const side of [-1, 1]) for (const [z, y] of sockets()) parts.push(boxAt(PLATE.socket, PLATE.cell, PLATE.cell, side * x, y - PLATE.cell / 2, z));
  return merge(parts);
}

function faceMarks(): number[] {
  const out: number[] = [];
  const x = WALL[0] / 2 + RIM.reach + 0.002;
  const xSocket = WALL[0] / 2 + PLATE.t + PLATE.socket + 0.002;
  for (const side of [1, -1]) {
    for (const [py, pz] of Object.values(PORTS)) {
      for (const [dz, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const cz = pz + dz * (RIM.w / 2 - 0.07);
        const cy = py + dy * (RIM.h / 2 - 0.07);
        const r = 0.025;
        out.push(side * x, cy - r, cz, side * x, cy + r, cz, side * x, cy, cz - r, side * x, cy, cz + r);
      }
    }
    const sx = side * xSocket;
    const c = PLATE.cell / 2;
    for (const [cz, cy] of sockets()) {
      out.push(sx, cy - c, cz - c, sx, cy - c, cz + c, sx, cy - c, cz + c, sx, cy + c, cz + c, sx, cy + c, cz + c, sx, cy + c, cz - c, sx, cy + c, cz - c, sx, cy - c, cz - c);
    }
  }
  return out;
}

function build(kit: Kit): CustomBuild {
  const [, h, d] = WALL;
  kit.solid(wallGeometry(), { tone: 0.5 });
  kit.solid(rimGeometry(), { tone: 0.72 });
  kit.solid(plateGeometry(), { tone: 0.78 });
  kit.solid(socketGeometry(), { tone: 0.06, noEdges: true, castShadow: false });
  kit.lines(faceMarks(), { opacity: 0.6 });
  const names = ["terminal", "browser", "db", "http", "docker", "k8s", "ssh", "boards"];
  names.forEach((name, i) => kit.inside(name, [0, h * (0.15 + (0.7 * i) / (names.length - 1)), d / 2]));
  return { top: h };
}

export const preloadShape: PieceShape = { kind: "custom", build };
