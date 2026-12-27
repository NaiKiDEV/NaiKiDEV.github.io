import { asleep, crowdGround, disc, gate, piece, PLATE_TOP, RACK, rack, round, screensDown, SERVER, server, square, TROUGH, trough } from "../kit/shapes";
import { circle, grid } from "../kit/seats";
import type { Arrangement, Drawing, Seat } from "../kit/types";
import { SIZES } from "./model";

const PEOPLE = 2.1;
const OFFLINE = 1.5;
const PHONES_DOWN = 6;
const STORE = { radius: 1.65, height: 1.05 };
const HUB = { radius: 1.05, height: 0.42 };
const PRESENCE = { radius: 0.95, height: 0.34 };
const PUSH = { radius: 1.1, height: 0.7 };
const FRONT = 0.56;

const front = (): Seat[] => grid({ columns: 25, rows: 2, width: SERVER.width - 0.36, depth: FRONT - 0.12, centre: [0, SERVER.height / 2, SERVER.depth / 2 + 0.03], face: "front", fill: 0.72 });

const cabinets = (count: number, columns: number, rows: number): Seat[] => {
  const step = RACK.width / count;
  return Array.from({ length: count }, (_, i) => grid({ columns, rows, width: step - 0.28, depth: RACK.depth - 0.26, centre: [-RACK.width / 2 + step * (i + 0.5), RACK.height + PLATE_TOP, 0], fill: 0.66 })).flat();
};

const base: Arrangement = {
  at: {
    people: [-7.8, -2.4],
    offline: [-8.1, 5.4],
    lb: [-4.3, -2.2],
    "app-a": [-0.4, -5],
    "app-b": [-0.4, 2.9],
    broker: [-1, -1.1],
    presence: [4.2, 1.6],
    store: [7, -3.8],
    queue: [7.1, 5.4],
    workers: [2.4, 6.9],
    push: [-3.5, 6.3],
  },
  via: { "app-a|push": [-3.3, 1], "app-a|queue": [6, 0.7], "app-a|presence": [3.7, -2.2] },
  sides: { queue: ["below", "above"], broker: ["right"], "app-b": ["below", "right"], push: ["below"], presence: ["above", "below"], workers: ["above", "below"] },
};

const wide: readonly Arrangement[] = [
  { at: { ...base.at, people: [-6.7, -2.4], "app-a": [0, -2], store: [6.7, 0.4], push: [0.4, 4.7], offline: [-6.3, 4.6] }, sides: { push: ["below"] } },
  { ...base, at: { ...base.at, store: [6.2, -1] } },
  { ...base, at: { ...base.at, store: [6.2, -1] } },
  { ...base, at: { ...base.at, store: [6.8, -2.8], presence: [5, 4] }, via: { ...base.via, "app-a|presence": [4, -1.2] } },
  base,
];

const tallBase: Arrangement = {
  at: {
    people: [-3.4, -6.6],
    offline: [-3.9, 8.3],
    lb: [-4.7, -2.7],
    "app-a": [0.9, -5.9],
    "app-b": [-2.4, 2.9],
    broker: [1.7, -0.9],
    presence: [4.3, 2.2],
    store: [4.5, -4.2],
    queue: [3.6, 5.8],
    workers: [3.3, 9],
    push: [-0.4, 8],
  },
  via: { "app-a|push": [2.8, 1], "app-a|queue": [2.4, 1.4], "app-b|store": [2.7, 0], "app-a|presence": [3, -2.6] },
  sides: { lb: ["right"], broker: ["left"], "app-b": ["below"], presence: ["above"], queue: ["left"], push: ["below"], workers: ["below"] },
};

const tallMiddle: Arrangement = { ...tallBase, at: { ...tallBase.at, push: [2.6, 7.2], offline: [-3.6, 8.3] }, via: { ...tallBase.via, "app-a|push": [2.6, 1.2] }, sides: { ...tallBase.sides, offline: ["below"] } };

const tall: readonly Arrangement[] = [
  { at: { ...tallBase.at, people: [-3, -5.6], "app-a": [-0.4, -0.2], store: [3.4, -5], push: [2.6, 5.4], offline: [-2.6, 5.8] }, sides: { "app-a": ["below"], push: ["above"] } },
  tallMiddle,
  tallMiddle,
  { ...tallMiddle, at: { ...tallMiddle.at, push: [1.6, 7.2] }, via: { ...tallMiddle.via, "app-a|push": [2.6, 1.2] } },
  { ...tallBase, at: { ...tallBase.at, broker: [2, 0] }, via: { ...tallBase.via, "app-a|queue": [2, 2.4] } },
];

export const drawing: Drawing = {
  waitingPerMark: 25,
  plans: { wide, tall },
  legend: [
    { shape: "phone", text: "1,000 people" },
    { shape: "dot", text: "1,000 sockets" },
    { shape: "square", text: "connection in use" },
    { shape: "line", text: "25 waiting requests" },
  ],
  pieces: [
    piece("people", "People online", crowdGround(PEOPLE), round(PEOPLE)),
    piece("offline", "People offline", asleep(PHONES_DOWN, OFFLINE), round(OFFLINE)),
    piece("lb", "Load balancer", gate(), { footprint: [0.5, 2.2] }),
    piece("app-a", "Chat server", server({ height: FRONT }), square(SERVER)),
    piece("app-b", "Chat server", server({ height: FRONT }), square(SERVER)),
    piece("broker", "Pub/sub broker", disc(HUB.radius, HUB.height), round(HUB.radius)),
    piece("presence", "Presence service", disc(PRESENCE.radius, PRESENCE.height), round(PRESENCE.radius)),
    piece("store", "Database", disc(STORE.radius, STORE.height, 3), round(STORE.radius)),
    piece("queue", "Push queue", trough(), square(TROUGH)),
    piece("workers", "Push workers", rack(4), square(RACK)),
    piece("push", "Push service", disc(PUSH.radius, PUSH.height), round(PUSH.radius, true)),
  ],
  crowds: [{ piece: "people", count: "people", per: 1000, most: 1000, radius: PEOPLE }],
  boards: [
    { kind: "pack", piece: "app-a", count: "sockets-a", per: 1000, most: 500, centre: [0, SERVER.height + PLATE_TOP, 0], width: SERVER.width - 0.4, depth: SERVER.depth - 0.4, partners: ["people", "lb"] },
    { kind: "pack", piece: "app-b", count: "sockets-b", per: 1000, most: 500, centre: [0, SERVER.height + PLATE_TOP, 0], width: SERVER.width - 0.4, depth: SERVER.depth - 0.4, partners: ["people", "lb"] },
    { kind: "lamps", piece: "offline", partners: ["push"], seats: screensDown(PHONES_DOWN, OFFLINE) },
    { kind: "slots", piece: "app-a", pool: "app-a.push", shape: "square", seats: front() },
    { kind: "slots", piece: "app-b", pool: "app-b.push", shape: "square", seats: front() },
    { kind: "slots", piece: "store", pool: "db", shape: "square", seats: circle(SIZES.db, STORE.radius * 0.66, STORE.height + PLATE_TOP, 0.32) },
    { kind: "slots", piece: "broker", pool: "broker", shape: "square", seats: circle(SIZES.broker, HUB.radius * 0.5, HUB.height + PLATE_TOP, 0.4, 0.5) },
    { kind: "slots", piece: "presence", pool: "presence", shape: "square", seats: circle(SIZES.presence, PRESENCE.radius * 0.46, PRESENCE.height + PLATE_TOP, 0.36, 0.5) },
    { kind: "calls", piece: "push", pools: ["app-a.push", "app-b.push", "pushers"], most: 320, radius: PUSH.radius - 0.24, y: PUSH.height + PLATE_TOP },
    { kind: "slots", piece: "workers", pool: "pushers", shape: "square", seats: cabinets(4, 8, 10) },
  ],
  lines: [
    { piece: "store", pool: "db", where: "around" },
    { piece: "broker", pool: "broker", where: "around" },
    { piece: "app-a", pool: "app-a.push", where: "around" },
    { piece: "app-b", pool: "app-b.push", where: "around" },
    { piece: "queue", pool: "pushers", where: "top" },
  ],
  wires: [
    { from: "people", to: "app-a" },
    { from: "people", to: "lb" },
    { from: "lb", to: "app-a", lift: 0.1 },
    { from: "lb", to: "app-b", lift: 0.1 },
    { from: "app-a", to: "app-b", lift: 0.1, broken: true },
    { from: "app-a", to: "broker", lift: 0.1 },
    { from: "app-b", to: "broker", lift: 0.1 },
    { from: "app-a", to: "presence" },
    { from: "app-b", to: "presence" },
    { from: "app-a", to: "store" },
    { from: "app-b", to: "store" },
    { from: "app-a", to: "push" },
    { from: "app-b", to: "push" },
    { from: "app-a", to: "queue" },
    { from: "app-b", to: "queue", lift: 0.1 },
    { from: "queue", to: "workers", lift: 0.1 },
    { from: "workers", to: "push", lift: 0.1 },
    { from: "push", to: "offline", dashed: true },
  ],
};
