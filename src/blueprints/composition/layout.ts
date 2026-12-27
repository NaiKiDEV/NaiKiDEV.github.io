import type { Arrow, Box, Piece, Region, Route, Variant } from "../kit/types";

const checkout: Box = { x: 16, y: 0, w: 376, h: 84 };
const build: Box = { x: 440, y: 0, w: 276, h: 84 };

const inherit = {
  checkout,
  build,
  onlineMember: { x: 16, y: 118, w: 376, h: 84 },
  online: { x: 16, y: 236, w: 376, h: 84 },
  member: { x: 440, y: 236, w: 276, h: 84 },
  order: { x: 16, y: 354, w: 376, h: 212 },
  objects: { x: 440, y: 354, w: 276, h: 212 },
};

const wrap = {
  checkout,
  build,
  member: { x: 16, y: 118, w: 376, h: 84 },
  online: { x: 16, y: 236, w: 376, h: 84 },
  order: { x: 16, y: 354, w: 376, h: 212 },
  objects: { x: 440, y: 118, w: 276, h: 448 },
};

const parts = {
  checkout,
  build,
  order: { x: 16, y: 118, w: 376, h: 208 },
  rule: { x: 16, y: 360, w: 376, h: 38 },
  online: { x: 16, y: 432, w: 376, h: 120 },
  standard: { x: 440, y: 118, w: 276, h: 160 },
  pricing: { x: 440, y: 312, w: 276, h: 38 },
  member: { x: 440, y: 384, w: 276, h: 168 },
};

const across = (box: Box, x: number): number => (x - box.x) / box.w;
const along = (box: Box, y: number): number => (y - box.y) / box.h;
const drop = (from: Box, to: Box, x: number, into = x): Route => ({ out: "bottom", in: "top", outAt: across(from, x), inAt: across(to, into) });
const rise = (from: Box, to: Box, x: number, into = x): Route => ({ out: "top", in: "bottom", outAt: across(from, x), inAt: across(to, into) });
const level = (from: Box, to: Box, y: number): Route => ({ out: "right", in: "left", outAt: along(from, y), inAt: along(to, y) });
const around: Route = { out: "left", in: "left", outAt: 0.7, inAt: 0.5 };

export const pieces: readonly Piece[] = [
  { id: "checkout", label: "Checkout", sheet: true },
  { id: "build", label: "Code in Checkout", sheet: true },
  { id: "onlineMember", label: "Online member order", sheet: true },
  { id: "member", label: "Member order", sheet: true },
  { id: "online", label: "Online order", sheet: true },
  { id: "order", label: "Order", shape: "core", sheet: true },
  { id: "objects", label: "In memory", sheet: true },
  { id: "rule", label: "Seat rule", sub: "allows(held, adding)", shape: "port" },
  { id: "pricing", label: "Pricing", sub: "total(subtotal)", shape: "port" },
  { id: "standard", label: "Standard price", sheet: true },
];

export const regions: readonly Region[] = [];

export const arrows: readonly Arrow[] = [
  { id: "i-checkout-om", from: "checkout", to: "onlineMember", kind: "depends" },
  { id: "i-checkout-online", from: "checkout", to: "online", kind: "depends" },
  { id: "i-om-online", from: "onlineMember", to: "online", kind: "depends", label: "extends" },
  { id: "online-order", from: "online", to: "order", kind: "depends", label: "extends" },
  { id: "i-member-order", from: "member", to: "order", kind: "depends", label: "extends" },
  { id: "i-member-copy", from: "member", to: "onlineMember", kind: "event", label: "code copied" },

  { id: "w-checkout-member", from: "checkout", to: "member", kind: "depends" },
  { id: "w-checkout-online", from: "checkout", to: "online", kind: "depends" },
  { id: "w-member-online", from: "member", to: "online", kind: "depends", label: "wraps" },

  { id: "p-checkout-order", from: "checkout", to: "order", kind: "depends" },
  { id: "p-order-rule", from: "order", to: "rule", kind: "depends" },
  { id: "p-order-pricing", from: "order", to: "pricing", kind: "depends" },
  { id: "p-limit-rule", from: "online", to: "rule", kind: "depends", label: "implements" },
  { id: "p-standard-pricing", from: "standard", to: "pricing", kind: "depends", label: "implements" },
  { id: "p-member-pricing", from: "member", to: "pricing", kind: "depends", label: "implements" },
];

export const variants: readonly Variant[] = [
  {
    id: "inherit",
    label: "Inheritance",
    pieces: inherit,
    regions: {},
    routes: {
      "i-checkout-om": drop(checkout, inherit.onlineMember, 89),
      "i-checkout-online": around,
      "i-om-online": drop(inherit.onlineMember, inherit.online, 89),
      "online-order": drop(inherit.online, inherit.order, 89),
      "i-member-order": drop(inherit.member, inherit.order, 510, 335),
      "i-member-copy": rise(inherit.member, inherit.onlineMember, 641, 335),
    },
    arrows: ["i-checkout-om", "i-checkout-online", "i-om-online", "online-order", "i-member-order", "i-member-copy"],
  },
  {
    id: "wrap",
    label: "Wrappers",
    pieces: wrap,
    regions: {},
    labels: { online: "Seat limit", member: "Member price" },
    arrowLabels: { "online-order": "wraps" },
    routes: {
      "w-checkout-member": drop(checkout, wrap.member, 89),
      "w-checkout-online": around,
      "w-member-online": drop(wrap.member, wrap.online, 89),
      "online-order": drop(wrap.online, wrap.order, 89),
    },
    arrows: ["w-checkout-member", "w-checkout-online", "w-member-online", "online-order"],
  },
  {
    id: "parts",
    label: "Parts",
    pieces: parts,
    regions: {},
    labels: { online: "Seat limit", member: "Member price" },
    routes: {
      "p-checkout-order": drop(checkout, parts.order, 89),
      "p-order-rule": drop(parts.order, parts.rule, 142),
      "p-order-pricing": level(parts.order, parts.pricing, 319),
      "p-limit-rule": rise(parts.online, parts.rule, 142),
      "p-standard-pricing": drop(parts.standard, parts.pricing, 578),
      "p-member-pricing": rise(parts.member, parts.pricing, 578),
    },
    arrows: ["p-checkout-order", "p-order-rule", "p-order-pricing", "p-limit-rule", "p-standard-pricing", "p-member-pricing"],
  },
];

export const labelOf = (variant: string, piece: string): string => variants.find((v) => v.id === variant)?.labels?.[piece] ?? pieces.find((p) => p.id === piece)?.label ?? piece;
