import type { Drawing } from "../kit/types";
import { lampRegistry } from "../kit/lamps";
import { people, piece, rack, server, trough } from "../kit/shapes";

export const lamps = lampRegistry();

export const drawing: Drawing = {
  view: [-0.3, -0.78, -0.56],
  portraitView: [-0.5, -0.84, 0.08],
  lamp: { position: [-3, 26, 7], target: [-2.5, 0, 0.4], angle: 0.56 },
  lamps,
  pieces: [
    piece("near", "People nearby", [-8.4, 0, 3.4], people(5), [2.3, 2.3], { labelAt: [0, 1.05, -0.5], round: true }),
    piece("far", "People far away", [-12.2, 0, -4.3], people(4), [2.3, 2.3], { labelAt: [0, 1.05, -0.5], round: true }),
    piece("lb", "Load balancer", [-4.6, 0, 0], { kind: "membrane", size: [0.22, 1.0, 2.0], ports: [[0, 0.5, -0.5], [0, 0.5, 0.5]] }, [0.3, 2.0], { labelAt: [0, 1.35, 0] }),
    piece("app-a", "App server", [-1.2, 0, -1.7], server("app-a", lamps), [1.5, 1.2], { labelAt: [0, 1.55, 0] }),
    piece("app-b", "App server", [-1.2, 0, 1.7], server("app-b", lamps), [1.5, 1.2], { labelAt: [0, 1.55, 0] }),
    piece("disk-a", "Disk", [1.5, 0, -2.6], { kind: "drum", radius: 0.5, height: 0.55 }, [1.0, 1.0], { labelAt: [0, 0.95, 0], round: true }),
    piece("disk-b", "Disk", [1.5, 0, 2.6], { kind: "drum", radius: 0.5, height: 0.55 }, [1.0, 1.0], { labelAt: [0, 0.95, 0], round: true }),
    piece("bucket", "Object storage", [5.2, 0, -0.6], { kind: "drum", radius: 1.25, height: 1.1 }, [2.5, 2.5], { external: true, labelAt: [0, 1.55, 0], round: true }),
    piece("queue", "Thumbnail queue", [2.3, 0, 5.4], trough(), [2.3, 0.72], { external: true, labelAt: [0, 0.6, 0] }),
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
