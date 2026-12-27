import { BoxGeometry, CylinderGeometry } from "three";
import { rectOutline, ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { FACING, GOLDEN } from "./ground";
import type { Seat, SystemPiece } from "./types";

const DARK = 0.045;
const PLATE = 0.02;

export const SERVER = { width: 3.1, height: 0.95, depth: 2.1 };
export const RACK = { width: 3.1, height: 0.8, depth: 1.5 };
export const TROUGH = { width: 3, height: 0.26, depth: 0.95 };

function plate(kit: Kit, width: number, depth: number, at: Vec3): void {
  kit.solid(new BoxGeometry(width, PLATE, depth).translate(0, PLATE / 2, 0), { tone: DARK, at, castShadow: false });
}

function frontPlate(kit: Kit, width: number, height: number, at: Vec3): void {
  kit.solid(new BoxGeometry(width, height, PLATE).translate(0, 0, PLATE / 2), { tone: DARK, at, castShadow: false });
}

export function crowdGround(radius: number): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      kit.solid(new CylinderGeometry(radius, radius, 0.03, 72).translate(0, 0.015, 0), { tone: 0.13, noEdges: true, castShadow: false });
      kit.lines(ring(radius, 0.034, 72), { opacity: 0.34 });
      return { top: 0.03 };
    },
  };
}

export function asleep(count: number, radius: number): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      kit.solid(new CylinderGeometry(radius, radius, 0.03, 72).translate(0, 0.015, 0), { tone: 0.09, noEdges: true, castShadow: false });
      kit.lines(ring(radius, 0.034, 72), { opacity: 0.3, dash: 0.16 });
      for (const { x, z, turn } of asleepSpots(count, radius)) {
        kit.box([PHONE_DOWN.width, 0.06, PHONE_DOWN.length], { at: [x, 0.03, z], rotate: [0, turn, 0], tone: 0.42 });
      }
      return { top: 0.1 };
    },
  };
}

export const PHONE_DOWN = { width: 0.42, length: 0.8 };

export function screensDown(count: number, radius: number): Seat[] {
  return asleepSpots(count, radius).map(({ x, z, turn }) => ({ at: [x, 0.1, z], width: PHONE_DOWN.width * 0.72, height: PHONE_DOWN.length * 0.8, face: "top", turn }));
}

function asleepSpots(count: number, radius: number): { x: number; z: number; turn: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const r = radius * 0.78 * Math.sqrt((i + 0.35) / count);
    const angle = i * GOLDEN + 0.9;
    return { x: Math.cos(angle) * r, z: Math.sin(angle) * r, turn: FACING + (((i * 53) % 13) / 13 - 0.5) * 1.3 };
  });
}

export function server(front: { height: number }): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      const { width: w, height: h, depth: d } = SERVER;
      kit.box([w, h, d], { tone: 0.6 });
      plate(kit, w - 0.26, d - 0.26, [0, h, 0]);
      frontPlate(kit, w - 0.26, front.height, [0, h / 2, d / 2]);
      return { top: h };
    },
  };
}

export function rack(cabinets: number): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      const { width: w, height: h, depth: d } = RACK;
      const step = w / cabinets;
      for (let i = 0; i < cabinets; i++) {
        const x = -w / 2 + step * (i + 0.5);
        kit.box([step - 0.08, h, d], { at: [x, 0, 0], tone: 0.56 });
        plate(kit, step - 0.2, d - 0.16, [x, h, 0]);
        kit.lines([x - step * 0.3, h * 0.62, d / 2 + 0.003, x + step * 0.3, h * 0.62, d / 2 + 0.003, x - step * 0.3, h * 0.46, d / 2 + 0.003, x + step * 0.3, h * 0.46, d / 2 + 0.003], { opacity: 0.5 });
      }
      return { top: h };
    },
  };
}

export function trough(): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      const { width: w, height: h, depth: d } = TROUGH;
      kit.box([w, h, d], { tone: 0.5 });
      plate(kit, w - 0.12, d - 0.14, [0, h, 0]);
      kit.lines(rectOutline(0, h + PLATE + 0.004, 0, w - 0.2, d - 0.22), { opacity: 0.28, dash: 0 });
      return { top: h };
    },
  };
}

export function disc(radius: number, height: number, layers = 1): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      const gap = layers > 1 ? 0.07 : 0;
      const each = (height - gap * (layers - 1)) / layers;
      for (let i = 0; i < layers; i++) kit.cylinder(radius, each, { at: [0, i * (each + gap), 0], segments: 72 });
      kit.solid(new CylinderGeometry(radius - 0.13, radius - 0.13, PLATE, 72).translate(0, PLATE / 2, 0), { tone: DARK, at: [0, height, 0], castShadow: false });
      if (layers === 1) {
        const staves: number[] = [];
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          staves.push(Math.cos(a) * radius, 0, Math.sin(a) * radius, Math.cos(a) * radius, height, Math.sin(a) * radius);
        }
        kit.lines(staves, { opacity: 0.16 });
      }
      return { top: height };
    },
  };
}

export function gate(): PieceShape {
  return { kind: "membrane", size: [0.24, 1.05, 2.2], ports: [[0, 0.5, -0.55], [0, 0.5, 0.55]] };
}

export const PLATE_TOP = PLATE + 0.006;

type Extent = Pick<SystemPiece, "footprint" | "round" | "external">;

export const piece = (id: string, name: string, shape: PieceShape, extent: Extent): SystemPiece => ({ id, name, position: [0, 0, 0], shape, ...extent });

export const round = (radius: number, external = false): Extent => ({ footprint: [radius * 2, radius * 2], round: true, external });

export const square = ({ width, depth }: { width: number; depth: number }, external = false): Extent => ({ footprint: [width, depth], external });
