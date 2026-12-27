import type { Arrow, Box, Piece, Region, RegionPlace, Route, Variant } from "../kit/types";

const client: Box = { x: 24, y: 0, w: 150, h: 32 };
const main = (y: number, h: number): Box => ({ x: 24, y, w: 376, h });
const side = (y: number, h: number): Box => ({ x: 436, y, w: 252, h });

const layered = {
  client,
  api: main(66, 85),
  booking: main(197, 99),
  order: side(197, 99),
  "orders-dal": main(342, 70),
  "pay-client": side(342, 70),
  db: main(453, 115),
  psp: side(459, 40),
};

const bands: Readonly<Record<string, RegionPlace>> = {
  presentation: { x: 0, y: 56, w: 720, h: 105, label: "end" },
  business: { x: 0, y: 173, w: 720, h: 133 },
  data: { x: 0, y: 318, w: 720, h: 104 },
};

const onion = {
  client,
  api: main(66, 70),
  booking: main(170, 99),
  order: side(173, 96),
  "orders-port": main(303, 34),
  "pay-port": side(303, 34),
  "orders-dal": main(371, 69),
  "pay-client": side(371, 69),
  db: main(474, 94),
  psp: side(480, 40),
};

const front: Box = { x: 236, y: 0, w: 150, h: 32 };

const slices = {
  client: front,
  api: { x: 236, y: 66, w: 468, h: 84 },
  booking: { x: 8, y: 208, w: 216, h: 110 },
  "pay-client": { x: 8, y: 352, w: 142, h: 69 },
  refund: { x: 252, y: 208, w: 216, h: 110 },
  map: { x: 496, y: 208, w: 216, h: 213 },
  order: { x: 252, y: 352, w: 178, h: 96 },
  psp: { x: 8, y: 468, w: 142, h: 40 },
  db: { x: 236, y: 463, w: 468, h: 105 },
};

const across = (box: Box, x: number): number => (x - box.x) / box.w;
const along = (box: Box, y: number): number => (y - box.y) / box.h;

const drop = (from: Box, to: Box, x: number, into = x): Route => ({ out: "bottom", in: "top", outAt: across(from, x), inAt: across(to, into) });
const rise = (from: Box, to: Box, x: number): Route => ({ out: "top", in: "bottom", outAt: across(from, x), inAt: across(to, x) });
const level = (from: Box, to: Box, y: number): Route => ({ out: "right", in: "left", outAt: along(from, y), inAt: along(to, y) });

const LEFT = 130;
const TURN = 330;
const RIGHT = 562;

const stacked: Readonly<Record<string, Route>> = {
  "c-client-api": drop(client, layered.api, 78),
  "c-api-booking": drop(layered.api, layered.booking, LEFT),
  "d-api-booking": drop(layered.api, layered.booking, LEFT),
  "c-booking-order": level(layered.booking, layered.order, 246),
  "d-booking-order": level(layered.booking, layered.order, 246),
  "c-booking-orders": drop(layered.booking, layered["orders-dal"], LEFT),
  "d-booking-orders": drop(layered.booking, layered["orders-dal"], LEFT),
  "c-booking-pay": { ...drop(layered.booking, layered["pay-client"], TURN, RIGHT), mid: 0.35 },
  "d-booking-pay": { ...drop(layered.booking, layered["pay-client"], TURN, RIGHT), mid: 0.35 },
  "c-api-orders": { out: "left", in: "left", outAt: 0.7, inAt: 0.5 },
  "d-api-orders": { out: "left", in: "left", outAt: 0.7, inAt: 0.5 },
  "c-orders-db": drop(layered["orders-dal"], layered.db, LEFT),
  "c-pay-psp": drop(layered["pay-client"], layered.psp, RIGHT),
};

const inward: Readonly<Record<string, Route>> = {
  "c-client-api": drop(client, onion.api, 78),
  "c-api-booking": drop(onion.api, onion.booking, LEFT),
  "d-api-booking": drop(onion.api, onion.booking, LEFT),
  "c-booking-order": level(onion.booking, onion.order, 210),
  "d-booking-order": level(onion.booking, onion.order, 210),
  "c-booking-oport": drop(onion.booking, onion["orders-port"], LEFT),
  "d-booking-oport": drop(onion.booking, onion["orders-port"], LEFT),
  "c-booking-pport": drop(onion.booking, onion["pay-port"], TURN, RIGHT),
  "d-booking-pport": drop(onion.booking, onion["pay-port"], TURN, RIGHT),
  "c-oport-orders": drop(onion["orders-port"], onion["orders-dal"], LEFT),
  "d-orders-oport": rise(onion["orders-dal"], onion["orders-port"], LEFT),
  "c-pport-pay": drop(onion["pay-port"], onion["pay-client"], RIGHT),
  "d-pay-pport": rise(onion["pay-client"], onion["pay-port"], RIGHT),
  "d-oport-order": { out: "right", in: "left", outAt: 0.5, inAt: along(onion.order, 250) },
  "c-orders-db": drop(onion["orders-dal"], onion.db, LEFT),
  "c-pay-psp": drop(onion["pay-client"], onion.psp, RIGHT),
};

const columns: Readonly<Record<string, Route>> = {
  "c-client-api": drop(front, slices.api, 290),
  "c-api-booking": { out: "bottom", in: "top", outAt: across(slices.api, 256) },
  "d-api-booking": { out: "bottom", in: "top", outAt: across(slices.api, 256) },
  "c-api-refund": drop(slices.api, slices.refund, 360),
  "d-api-refund": drop(slices.api, slices.refund, 360),
  "c-api-map": drop(slices.api, slices.map, 604),
  "d-api-map": drop(slices.api, slices.map, 604),
  "c-booking-pay": drop(slices.booking, slices["pay-client"], 79),
  "d-booking-pay": drop(slices.booking, slices["pay-client"], 79),
  "c-booking-order": { out: "right", in: "left", outAt: 0.86 },
  "d-booking-order": { out: "right", in: "left", outAt: 0.86 },
  "c-booking-db": { out: "bottom", in: "left", outAt: across(slices.booking, 188) },
  "c-pay-psp": drop(slices["pay-client"], slices.psp, 79),
  "c-refund-order": drop(slices.refund, slices.order, 341),
  "d-refund-order": drop(slices.refund, slices.order, 341),
  "c-refund-db": drop(slices.refund, slices.db, 450),
  "c-map-db": drop(slices.map, slices.db, 604),
};

export const pieces: readonly Piece[] = [
  { id: "client", label: "Box office app", sub: "browser", shape: "actor" },
  { id: "api", label: "Tickets API", sheet: true },
  { id: "booking", label: "Booking service", sheet: true },
  { id: "order", label: "Order", shape: "core", sheet: true },
  { id: "orders-port", label: "Orders", sub: "seat, all, save", shape: "port" },
  { id: "pay-port", label: "Payments", sub: "charge", shape: "port" },
  { id: "orders-dal", label: "Orders data access", sheet: true },
  { id: "pay-client", label: "Payment client", sheet: true },
  { id: "map", label: "Seat map handler", sheet: true },
  { id: "refund", label: "Refund handler", sheet: true },
  { id: "db", label: "Database", shape: "store", sheet: true },
  { id: "psp", label: "Payment provider", shape: "external" },
];

export const regions: readonly Region[] = [
  { id: "presentation", label: "Presentation" },
  { id: "business", label: "Business" },
  { id: "data", label: "Data access" },
  { id: "infra", label: "Infrastructure" },
  { id: "app", label: "Application" },
  { id: "domain", label: "Domain" },
  { id: "slice-buy", label: "Buy a seat" },
  { id: "slice-map", label: "Seat map" },
  { id: "slice-refund", label: "Refund" },
];

export const arrows: readonly Arrow[] = [
  { id: "c-client-api", from: "client", to: "api", kind: "call", label: "HTTP" },
  { id: "c-api-booking", from: "api", to: "booking", kind: "call" },
  { id: "c-booking-order", from: "booking", to: "order", kind: "call" },
  { id: "c-booking-orders", from: "booking", to: "orders-dal", kind: "call" },
  { id: "c-booking-pay", from: "booking", to: "pay-client", kind: "call" },
  { id: "c-orders-db", from: "orders-dal", to: "db", kind: "call" },
  { id: "c-pay-psp", from: "pay-client", to: "psp", kind: "call" },
  { id: "c-api-orders", from: "api", to: "orders-dal", kind: "call" },
  { id: "c-booking-oport", from: "booking", to: "orders-port", kind: "call" },
  { id: "c-booking-pport", from: "booking", to: "pay-port", kind: "call" },
  { id: "c-oport-orders", from: "orders-port", to: "orders-dal", kind: "call" },
  { id: "c-pport-pay", from: "pay-port", to: "pay-client", kind: "call" },
  { id: "c-api-map", from: "api", to: "map", kind: "call" },
  { id: "c-api-refund", from: "api", to: "refund", kind: "call" },
  { id: "c-booking-db", from: "booking", to: "db", kind: "call" },
  { id: "c-map-db", from: "map", to: "db", kind: "call" },
  { id: "c-refund-db", from: "refund", to: "db", kind: "call" },
  { id: "c-refund-order", from: "refund", to: "order", kind: "call" },

  { id: "d-api-booking", from: "api", to: "booking", kind: "depends" },
  { id: "d-booking-order", from: "booking", to: "order", kind: "depends" },
  { id: "d-booking-orders", from: "booking", to: "orders-dal", kind: "depends" },
  { id: "d-booking-pay", from: "booking", to: "pay-client", kind: "depends" },
  { id: "d-api-orders", from: "api", to: "orders-dal", kind: "depends" },
  { id: "d-booking-oport", from: "booking", to: "orders-port", kind: "depends" },
  { id: "d-booking-pport", from: "booking", to: "pay-port", kind: "depends" },
  { id: "d-orders-oport", from: "orders-dal", to: "orders-port", kind: "depends", label: "implements" },
  { id: "d-pay-pport", from: "pay-client", to: "pay-port", kind: "depends", label: "implements" },
  { id: "d-oport-order", from: "orders-port", to: "order", kind: "depends" },
  { id: "d-api-map", from: "api", to: "map", kind: "depends" },
  { id: "d-api-refund", from: "api", to: "refund", kind: "depends" },
  { id: "d-refund-order", from: "refund", to: "order", kind: "depends" },
];

export const variants: readonly Variant[] = [
  {
    id: "strict",
    label: "Strict layers",
    pieces: layered,
    regions: bands,
    routes: stacked,
    arrows: [
      "c-client-api",
      "c-api-booking",
      "c-booking-order",
      "c-booking-orders",
      "c-booking-pay",
      "c-orders-db",
      "c-pay-psp",
      "d-api-booking",
      "d-booking-order",
      "d-booking-orders",
      "d-booking-pay",
    ],
  },
  {
    id: "relaxed",
    label: "Relaxed layers",
    pieces: layered,
    regions: bands,
    routes: stacked,
    arrows: [
      "c-client-api",
      "c-api-booking",
      "c-api-orders",
      "c-booking-order",
      "c-booking-orders",
      "c-booking-pay",
      "c-orders-db",
      "c-pay-psp",
      "d-api-booking",
      "d-api-orders",
      "d-booking-order",
      "d-booking-orders",
      "d-booking-pay",
    ],
  },
  {
    id: "inverted",
    label: "Inverted",
    pieces: onion,
    regions: {
      infra: { x: 0, y: 56, w: 720, h: 392, label: "end" },
      app: { x: 8, y: 144, w: 704, h: 201 },
      domain: { x: 426, y: 149, w: 272, h: 128 },
    },
    labels: { booking: "Use cases", "orders-dal": "SQL orders", "pay-client": "Card payments" },
    routes: inward,
    arrows: [
      "c-client-api",
      "c-api-booking",
      "c-booking-order",
      "c-booking-oport",
      "c-booking-pport",
      "c-oport-orders",
      "c-pport-pay",
      "c-orders-db",
      "c-pay-psp",
      "d-api-booking",
      "d-booking-order",
      "d-booking-oport",
      "d-booking-pport",
      "d-orders-oport",
      "d-pay-pport",
      "d-oport-order",
    ],
  },
  {
    id: "slices",
    label: "Slices",
    pieces: slices,
    regions: {
      "slice-buy": { x: 0, y: 184, w: 232, h: 246 },
      "slice-refund": { x: 244, y: 184, w: 232, h: 143 },
      "slice-map": { x: 488, y: 184, w: 232, h: 246 },
    },
    labels: { booking: "Buy seat handler" },
    routes: columns,
    arrows: [
      "c-client-api",
      "c-api-booking",
      "c-api-map",
      "c-api-refund",
      "c-booking-order",
      "c-booking-db",
      "c-booking-pay",
      "c-pay-psp",
      "c-map-db",
      "c-refund-db",
      "c-refund-order",
      "d-api-booking",
      "d-api-map",
      "d-api-refund",
      "d-booking-order",
      "d-booking-pay",
      "d-refund-order",
    ],
  },
];

export function imports(variant: string, piece: string): string[] {
  const v = variants.find((x) => x.id === variant);
  if (!v) return [];
  return arrows.filter((a) => a.kind === "depends" && a.from === piece && v.arrows.includes(a.id)).map((a) => v.labels?.[a.to] ?? pieces.find((p) => p.id === a.to)?.label ?? a.to);
}
