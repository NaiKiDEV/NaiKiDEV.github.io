import { BoxGeometry } from "three";
import { rectOutline, ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import type { LampRegistry } from "./lamps";
import type { SystemPiece } from "./types";

const PHONES: readonly Vec3[] = [
  [-0.62, 0, -0.3],
  [0.05, 0, -0.52],
  [0.66, 0, -0.18],
  [-0.3, 0, 0.42],
  [0.42, 0, 0.5],
];

function face(w: number, h: number, y: number, z: number): number[] {
  const [x0, x1, y0, y1] = [-w / 2, w / 2, y - h / 2, y + h / 2];
  return [x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z];
}

export function people(count: number): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      PHONES.slice(0, count).forEach(([x, , z], i) => {
        const turn = ((i * 37) % 11) / 11 - 0.5;
        const phone = kit.box([0.34, 0.66, 0.06], { at: [x, 0, z], rotate: [-0.18, turn * 0.7, 0], tone: 0.62 });
        phone.add(kit.lines(face(0.26, 0.5, 0.35, 0.032), { opacity: 0.55 }));
      });
      kit.lines(ring(1.15, 0.004, 64), { opacity: 0.22, dash: 0.16 });
      return { top: 0.7 };
    },
  };
}

export function server(id: string, lamps: LampRegistry): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      const [w, h, d] = [1.5, 1.0, 1.2];
      kit.box([w, h, d], { tone: 0.58 });
      kit.lines(rectOutline(0, h + 0.002, 0, w * 0.8, d * 0.7));
      const vents: number[] = [];
      for (let i = 0; i < 5; i++) {
        const y = 0.16 + i * 0.07;
        vents.push(-w / 2 + 0.14, y, d / 2 + 0.002, -w / 2 + 0.5, y, d / 2 + 0.002);
      }
      kit.lines(vents, { opacity: 0.5 });
      const handles = Array.from({ length: 16 }, (_, i) => {
        const col = i % 8;
        const row = Math.floor(i / 8);
        return kit.indicator([-0.02 + col * 0.075, 0.62 - row * 0.12, d / 2 + 0.012], { size: 0.03 });
      });
      lamps.register(id, handles);
      return { top: h };
    },
  };
}

export function rack(): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      for (const x of [-0.7, 0, 0.7]) {
        kit.box([0.56, 0.72, 0.9], { at: [x, 0, 0], tone: 0.56 });
        kit.lines([x - 0.18, 0.5, 0.452, x + 0.18, 0.5, 0.452, x - 0.18, 0.4, 0.452, x + 0.18, 0.4, 0.452], { opacity: 0.5 });
      }
      return { top: 0.72 };
    },
  };
}

export function trough(): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      const [w, h, d] = [2.3, 0.22, 0.72];
      kit.solid(new BoxGeometry(w, h, d).translate(0, h / 2, 0), { tone: 0.42 });
      const slots: number[] = [];
      for (let i = 1; i < 12; i++) {
        const x = -w / 2 + (w / 12) * i;
        slots.push(x, h + 0.003, -d / 2 + 0.08, x, h + 0.003, d / 2 - 0.08);
      }
      kit.lines(slots, { opacity: 0.35 });
      return { top: h };
    },
  };
}

export const piece = (id: string, name: string, position: Vec3, shape: PieceShape, footprint: readonly [number, number], extra: Partial<SystemPiece> = {}): SystemPiece => ({
  id,
  name,
  position,
  shape,
  footprint,
  ...extra,
});
