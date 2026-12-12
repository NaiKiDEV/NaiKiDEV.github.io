import { rectOutline, ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { lampRegistry } from "../kit/lamps";
import { people, piece, rack, server, trough } from "../kit/shapes";
import type { Drawing } from "../kit/types";

export const lamps = lampRegistry();

const PHONES_DOWN: readonly Vec3[] = [
  [-0.55, 0, -0.38],
  [0.32, 0, -0.5],
  [0.62, 0, 0.28],
  [-0.2, 0, 0.42],
];

function asleep(): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      PHONES_DOWN.forEach(([x, , z], i) => {
        const turn = (((i * 53) % 13) / 13 - 0.5) * 1.4;
        const phone = kit.box([0.34, 0.06, 0.66], { at: [x, 0, z], rotate: [0, turn, 0], tone: 0.5 });
        phone.add(kit.lines(rectOutline(0, 0.062, 0, 0.26, 0.54), { opacity: 0.3 }));
      });
      kit.lines(ring(1.05, 0.004, 64), { opacity: 0.22, dash: 0.16 });
      return { top: 0.4 };
    },
  };
}

function hub(): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      const [r, h] = [0.6, 0.34];
      kit.cylinder(r, h, { segments: 48 });
      kit.lines(ring(r * 0.28, h + 0.002, 32));
      const spokes: number[] = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        spokes.push(Math.cos(a) * r * 0.36, h + 0.002, Math.sin(a) * r * 0.36, Math.cos(a) * r * 0.86, h + 0.002, Math.sin(a) * r * 0.86);
      }
      kit.lines(spokes, { opacity: 0.6 });
      return { top: h };
    },
  };
}

function lightHub(): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      const [r, h] = [0.46, 0.26];
      kit.cylinder(r, h, { segments: 40 });
      kit.lines(ring(r * 0.66, h + 0.002, 40), { opacity: 0.7, dash: 0.08 });
      return { top: h };
    },
  };
}

function stack(): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      const [r, h, gap] = [1.0, 0.27, 0.07];
      for (let i = 0; i < 3; i++) kit.cylinder(r, h, { at: [0, i * (h + gap), 0], segments: 56 });
      const top = 3 * h + 2 * gap;
      kit.lines(ring(r * 0.72, top + 0.002, 48));
      return { top };
    },
  };
}

const CORRIDOR: Vec3 = [-3.7, 0.6, 4.0];

export const drawing: Drawing = {
  view: [-0.3, -0.78, -0.56],
  portraitView: [-0.24, -0.9, -0.42],
  lamp: { position: [-3.5, 26, 9], target: [-2.6, 0, 1.4], angle: 0.56 },
  lamps,
  pieces: [
    piece("people", "People online", [-9.9, 0, 3.8], people(5), [2.3, 2.3], { labelAt: [0, 1.05, -0.5], round: true }),
    piece("offline", "People offline", [-7.8, 0, 8.3], asleep(), [2.1, 2.1], { labelAt: [0, 0.75, -0.4], round: true }),
    piece("lb", "Load balancer", [-7.4, 0, 0.2], { kind: "membrane", size: [0.22, 1.0, 2.0], ports: [[0, 0.5, -0.5], [0, 0.5, 0.5]] }, [0.3, 2.0], { labelAt: [0, 1.35, 0] }),
    piece("app-a", "Chat server", [-4.9, 0, -4.1], server("app-a", lamps), [1.5, 1.2], { labelAt: [0, 1.55, 0] }),
    piece("app-b", "Chat server", [-0.8, 0, 3.6], server("app-b", lamps), [1.5, 1.2], { labelAt: [0, 1.55, 0] }),
    piece("broker", "Pub/sub broker", [-2.8, 0, -0.2], hub(), [1.2, 1.2], { labelAt: [0, 0.75, 0], round: true }),
    piece("presence", "Presence service", [2.9, 0, -1.0], lightHub(), [0.92, 0.92], { labelAt: [0, 0.65, 0], round: true }),
    piece("store", "Database", [2.5, 0, -7.2], stack(), [2.0, 2.0], { labelAt: [0, 1.4, 0], round: true }),
    piece("queue", "Push queue", [4.5, 0, 5.8], trough(), [2.3, 0.72], { external: true, labelAt: [0, 0.6, 0] }),
    piece("workers", "Push workers", [0.7, 0, 9.3], rack(), [2.0, 0.9], { labelAt: [0, 1.1, 0] }),
    piece("push", "Push service", [-4.1, 0, 8.9], { kind: "drum", radius: 0.55, height: 0.5 }, [1.1, 1.1], { external: true, labelAt: [0, 0.9, 0], round: true }),
  ],
  wires: [
    { from: "people", to: "app-a" },
    { from: "people", to: "lb" },
    { from: "lb", to: "app-a", lift: 0.1 },
    { from: "lb", to: "app-b", lift: 0.1 },
    { from: "app-a", to: "broker", lift: 0.1 },
    { from: "app-b", to: "broker", lift: 0.1 },
    { from: "app-a", to: "presence" },
    { from: "app-b", to: "presence" },
    { from: "app-a", to: "store" },
    { from: "app-b", to: "store" },
    { from: "app-a", to: "push", bend: CORRIDOR },
    { from: "app-b", to: "push" },
    { from: "app-a", to: "queue", bend: CORRIDOR },
    { from: "app-b", to: "queue", lift: 0.1 },
    { from: "queue", to: "workers", lift: 0.1 },
    { from: "workers", to: "push", lift: 0.1 },
    { from: "push", to: "offline", dashed: true },
  ],
};
