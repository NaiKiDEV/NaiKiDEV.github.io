import { crowdGround, disc, gate, piece, PLATE_TOP, RACK, rack, round, SERVER, server, square, TROUGH, trough } from "../kit/shapes";
import { grid } from "../kit/seats";
import type { Arrangement, Drawing, Seat } from "../kit/types";

const NEAR = 2.1;
const FAR = 1.7;
const DISK = { radius: 1.35, height: 0.85 };
const BUCKET = { radius: 2.05, height: 1.15 };
const EDGE = { radius: 1.2, height: 0.6 };
const FRONT = 0.5;
const PHOTOS_PER_MARK = 100;

const workers = (): Seat[] => grid({ columns: 8, rows: 2, width: SERVER.width - 0.44, depth: SERVER.depth - 0.5, centre: [0, SERVER.height + PLATE_TOP, 0], fill: 0.78 });
const cores = (): Seat[] => grid({ columns: 4, rows: 1, width: SERVER.width - 0.4, depth: FRONT - 0.04, centre: [0, SERVER.height / 2, SERVER.depth / 2 + 0.03], face: "front", fill: 0.7 });

function thumbSeats(): Seat[] {
  const step = RACK.width / 4;
  return Array.from({ length: 4 }, (_, i) => grid({ columns: 4, rows: 4, width: step - 0.26, depth: RACK.depth - 0.28, centre: [-RACK.width / 2 + step * (i + 0.5), RACK.height + PLATE_TOP, 0], fill: 0.72 })).flat();
}

const base: Arrangement = {
  at: {
    far: [-8.2, -4.4],
    near: [-7.9, 3.4],
    lb: [-4, -0.6],
    "app-a": [-0.2, -4],
    "app-b": [-0.2, 2],
    "disk-a": [5.4, -4],
    "disk-b": [5.4, 2],
    bucket: [6.9, -2.2],
    queue: [2.6, 6.2],
    thumbs: [7.2, 4.8],
    "edge-near": [-4, 6.4],
    "edge-far": [-4, -6.6],
  },
  via: { "bucket|near": [0.6, 4.6], "bucket|far": [1.2, -6.9], "bucket|edge-near": [2, 4.8], "bucket|edge-far": [2.4, -6.6], "app-a|queue": [2.8, -0.2] },
  sides: { "app-a": ["above", "below"], "app-b": ["below", "right"], queue: ["below", "above"], thumbs: ["below", "right"], "edge-near": ["below", "left"], "edge-far": ["above", "left"] },
};

const spread = { far: [-7.8, -5.4], near: [-7.6, 4.6], lb: [-3.8, -0.4], "app-a": [-0.2, -4.8], "app-b": [-0.2, 3.4], "disk-a": [5.4, -4.8], "disk-b": [5.4, 3.4], bucket: [6.6, -0.8] } as const;

const arcs = { "bucket|near": [0.2, 6.9], "bucket|far": [0.4, -7.9] } as const;

const wide: readonly Arrangement[] = [
  { at: { ...base.at, far: [-5.8, -4.6], near: [-5.8, 3.8], "app-a": [0.6, -0.4], "disk-a": [5.8, -0.4] } },
  { ...base, at: { ...base.at, ...spread }, via: arcs },
  { ...base, at: { ...base.at, ...spread }, via: arcs },
  base,
  base,
];

const tallBase: Arrangement = {
  at: {
    near: [-3.7, -7.8],
    far: [4.2, -8],
    lb: [0, -5.2],
    "app-a": [-2.5, 1.4],
    "app-b": [2.4, 1.2],
    "disk-a": [-4, 5.4],
    "disk-b": [4, 5.4],
    bucket: [2.9, 7.7],
    queue: [-2.7, 6],
    thumbs: [-3.2, 9.8],
    "edge-near": [-4.6, -4.4],
    "edge-far": [4.7, -4.4],
  },
  via: { "bucket|near": [-0.1, 0], "bucket|far": [0.3, 0], "bucket|edge-far": [0.5, 0.4], "bucket|edge-near": [-0.3, 0.4] },
  sides: { lb: ["above"], "app-a": ["below"], "app-b": ["below"], "edge-near": ["below"], "edge-far": ["below"], queue: ["below"], bucket: ["below"], thumbs: ["below"] },
};

const tallDisks: Arrangement = { ...tallBase, at: { ...tallBase.at, "app-a": [-2.5, 0.1], "app-b": [2.5, 0.2], bucket: [0, 7.6] }, sides: { ...tallBase.sides, "app-a": ["above"], "app-b": ["above"], "disk-a": ["below"], "disk-b": ["below"] } };

const tall: readonly Arrangement[] = [
  { at: { ...tallBase.at, near: [-3, -6.4], far: [3.4, -6.8], "app-a": [0, 0], "disk-a": [0, 6] }, sides: { "app-a": ["right", "left"], "disk-a": ["left"] } },
  tallDisks,
  tallDisks,
  tallBase,
  { ...tallBase, at: { ...tallBase.at, "edge-near": [-4.8, -4.6], "app-a": [-2.3, 1.7], "app-b": [2.4, 1.5], queue: [-3.1, 6.6], thumbs: [-3.6, 10.3], bucket: [2.8, 8.3] } },
];

const stored = (piece: string, held: "count" | "fills", most: number, y: number, spacing: number): Drawing["boards"][number] => ({ kind: "stored", piece, source: piece, held, per: PHOTOS_PER_MARK, most, y: y + PLATE_TOP, spacing, paint: held === "fills" ? "hit" : "read" });

export const drawing: Drawing = {
  waitingPerMark: 2,
  plans: { wide, tall },
  legend: [
    { shape: "phone", text: "2,000 people" },
    { shape: "square", text: "worker or core in use" },
    { shape: "dot", text: "100 photos" },
    { shape: "line", text: "2 waiting requests" },
  ],
  pieces: [
    piece("near", "People nearby", crowdGround(NEAR), round(NEAR)),
    piece("far", "People far away", crowdGround(FAR), round(FAR)),
    piece("lb", "Load balancer", gate(), { footprint: [0.5, 2.2] }),
    piece("app-a", "App server", server({ height: FRONT }), square(SERVER)),
    piece("app-b", "App server", server({ height: FRONT }), square(SERVER)),
    piece("disk-a", "Disk", disc(DISK.radius, DISK.height, 2), round(DISK.radius)),
    piece("disk-b", "Disk", disc(DISK.radius, DISK.height, 2), round(DISK.radius)),
    piece("bucket", "Object storage", disc(BUCKET.radius, BUCKET.height), round(BUCKET.radius, true)),
    piece("queue", "Thumbnail queue", trough(), square(TROUGH, true)),
    piece("thumbs", "Thumbnail workers", rack(4), square(RACK)),
    piece("edge-near", "CDN edge", disc(EDGE.radius, EDGE.height), round(EDGE.radius, true)),
    piece("edge-far", "CDN edge", disc(EDGE.radius, EDGE.height), round(EDGE.radius, true)),
  ],
  crowds: [
    { piece: "near", count: "near", per: 2000, most: 600, radius: NEAR },
    { piece: "far", count: "far", per: 2000, most: 300, radius: FAR },
  ],
  boards: [
    { kind: "slots", piece: "app-a", pool: "app-a.workers", shape: "square", seats: workers() },
    { kind: "slots", piece: "app-b", pool: "app-b.workers", shape: "square", seats: workers() },
    { kind: "slots", piece: "app-a", pool: "app-a.cores", shape: "square", seats: cores() },
    { kind: "slots", piece: "app-b", pool: "app-b.cores", shape: "square", seats: cores() },
    { kind: "slots", piece: "thumbs", pool: "thumbs", shape: "square", seats: thumbSeats() },
    stored("disk-a", "count", 210, DISK.height, 0.15),
    stored("disk-b", "count", 210, DISK.height, 0.15),
    stored("bucket", "count", 330, BUCKET.height, 0.185),
    stored("edge-near", "fills", 260, EDGE.height, 0.118),
    stored("edge-far", "fills", 260, EDGE.height, 0.118),
  ],
  lines: [
    { piece: "app-a", pool: "app-a.workers", where: "around" },
    { piece: "app-b", pool: "app-b.workers", where: "around" },
    { piece: "queue", pool: "thumbs", where: "top" },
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
    { from: "near", to: "bucket", dashed: true },
    { from: "far", to: "bucket", dashed: true },
    { from: "app-a", to: "queue" },
    { from: "app-b", to: "queue" },
    { from: "queue", to: "thumbs", lift: 0.1 },
    { from: "thumbs", to: "bucket", dashed: true },
    { from: "near", to: "edge-near", lift: 0.15 },
    { from: "far", to: "edge-far", lift: 0.15 },
    { from: "edge-near", to: "bucket", dashed: true },
    { from: "edge-far", to: "bucket", dashed: true },
  ],
};
