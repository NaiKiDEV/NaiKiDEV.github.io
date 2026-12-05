import { BoxGeometry } from "three";
import { rectOutline, ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import type { Drawing, SystemPiece } from "../kit/types";
import { lampRegistry } from "../kit/lamps";

export const lamps = lampRegistry();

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

function people(count: number): PieceShape {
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

function server(id: string): PieceShape {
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

function rack(): PieceShape {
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

function trough(): PieceShape {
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

const piece = (id: string, name: string, position: Vec3, shape: PieceShape, footprint: readonly [number, number], extra: Partial<SystemPiece> = {}): SystemPiece => ({
  id,
  name,
  position,
  shape,
  footprint,
  ...extra,
});

export const drawing: Drawing = {
  view: [-0.3, -0.78, -0.56],
  portraitView: [-0.5, -0.84, 0.08],
  lamp: { position: [-3, 26, 7], target: [-2.5, 0, 0.4], angle: 0.56 },
  lamps,
  pieces: [
    piece("near", "People nearby", [-8.4, 0, 3.4], people(5), [2.3, 2.3], { labelAt: [0, 1.05, -0.5], round: true }),
    piece("far", "People far away", [-12.2, 0, -4.3], people(4), [2.3, 2.3], { labelAt: [0, 1.05, -0.5], round: true }),
    piece("lb", "Load balancer", [-4.6, 0, 0], { kind: "membrane", size: [0.22, 1.0, 2.0], ports: [[0, 0.5, -0.5], [0, 0.5, 0.5]] }, [0.3, 2.0], { labelAt: [0, 1.35, 0] }),
    piece("app-a", "App server", [-1.2, 0, -1.7], server("app-a"), [1.5, 1.2], { labelAt: [0, 1.55, 0] }),
    piece("app-b", "App server", [-1.2, 0, 1.7], server("app-b"), [1.5, 1.2], { labelAt: [0, 1.55, 0] }),
    piece("disk-a", "Disk", [1.5, 0, -2.6], { kind: "drum", radius: 0.5, height: 0.55 }, [1.0, 1.0], { labelAt: [0, 0.95, 0], round: true }),
    piece("disk-b", "Disk", [1.5, 0, 2.6], { kind: "drum", radius: 0.5, height: 0.55 }, [1.0, 1.0], { labelAt: [0, 0.95, 0], round: true }),
    piece("bucket", "Object storage", [5.2, 0, -0.6], { kind: "drum", radius: 1.25, height: 1.1 }, [2.5, 2.5], { external: true, labelAt: [0, 1.55, 0], round: true }),
    piece("queue", "Queue", [2.3, 0, 5.4], trough(), [2.3, 0.72], { external: true, labelAt: [0, 0.6, 0] }),
    piece("thumbs", "Thumbnail workers", [5.6, 0, 5.4], rack(), [2.0, 0.9], { labelAt: [0, 1.1, 0] }),
    piece("edge-near", "CDN edge", [-5.6, 0, 4.9], { kind: "drum", radius: 0.55, height: 0.5 }, [1.1, 1.1], { external: true, labelAt: [0, 0.9, 0], round: true }),
    piece("edge-far", "CDN edge", [-8.4, 0, -6.6], { kind: "drum", radius: 0.55, height: 0.5 }, [1.1, 1.1], { external: true, labelAt: [0, 0.9, 0], round: true }),
  ],
  wires: [
    { from: "near", to: "app-a" },
    { from: "far", to: "app-a" },
    { from: "near", to: "lb" },
    { from: "far", to: "lb" },
    { from: "lb", to: "app-a", lift: 0.1 },
    { from: "lb", to: "app-b", lift: 0.1 },
    { from: "app-a", to: "disk-a", lift: 0.1 },
    { from: "app-b", to: "disk-b", lift: 0.1 },
    { from: "app-a", to: "bucket" },
    { from: "app-b", to: "bucket" },
    { from: "near", to: "bucket", bend: [1.6, 0.9, 4.0], dashed: true },
    { from: "far", to: "bucket", bend: [1.6, 0.9, -4.6], dashed: true },
    { from: "app-a", to: "queue", bend: [0.6, 0.5, 3.6] },
    { from: "app-b", to: "queue" },
    { from: "queue", to: "thumbs", lift: 0.1 },
    { from: "thumbs", to: "bucket", dashed: true },
    { from: "near", to: "edge-near", lift: 0.15 },
    { from: "far", to: "edge-far", lift: 0.15 },
    { from: "edge-near", to: "bucket", bend: [0.2, 1.4, 3.9], dashed: true },
    { from: "edge-far", to: "bucket", bend: [0.6, 1.4, -5.6], dashed: true },
  ],
};
