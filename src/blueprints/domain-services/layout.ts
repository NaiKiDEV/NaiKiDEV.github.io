import type { Arrow, Box, Piece, Region, RegionPlace, Route, Variant } from "../kit/types";

const client: Box = { x: 12, y: 0, w: 150, h: 32 };

function frame(main: number) {
  const right = main + 48;
  const wide = 708 - right;
  const column = (y: number, h: number): Box => ({ x: right, y, w: wide, h });
  return {
    booking: { x: 12, y: 66, w: main, h: 154 },
    pay: column(66, 40),
    repos: column(116, 104),
    order: column(262, 70),
    show: column(339, 70),
    customer: column(416, 70),
    promo: column(493, 70),
  };
}

const usual = frame(392);
const narrow = frame(446);

const bookingAround: Box = { ...usual.booking, h: 497 };
const orderAround: Box = { ...usual.booking, y: 262, h: 301 };

const domain: RegionPlace = { x: 0, y: 238, w: 720, h: 332, label: "end" };
const layers = (main: number): Record<"app" | "infra" | "domain", RegionPlace> => ({
  app: { x: 0, y: 44, w: main + 24, h: 182 },
  infra: { x: main + 36, y: 44, w: 684 - main, h: 182 },
  domain,
});

const service = {
  elig: { x: 40, y: 262, w: 364, h: 118 },
  pricing: { x: 40, y: 396, w: 364, h: 167 },
};

const policy = {
  elig: { x: 40, y: 262, w: 112, h: 96 },
  pricing: { x: 164, y: 262, w: 240, h: 96 },
  policy: { x: 40, y: 452, w: 142, h: 40 },
  prem: { x: 216, y: 394, w: 188, h: 80 },
  std: { x: 216, y: 483, w: 188, h: 80 },
};

const spec = {
  elig: { x: 36, y: 262, w: 116, h: 194 },
  within: { x: 183, y: 262, w: 108, h: 76 },
  sale: { x: 183, y: 346, w: 108, h: 110 },
  general: { x: 322, y: 326, w: 138, h: 54 },
  presale: { x: 322, y: 387, w: 138, h: 69 },
  pricing: { x: 36, y: 469, w: 424, h: 94 },
};

const across = (box: Box, x: number): number => (x - box.x) / box.w;
const along = (box: Box, y: number): number => (y - box.y) / box.h;

const drop = (from: Box, to: Box, x: number): Route => ({ out: "bottom", in: "top", outAt: across(from, x), inAt: across(to, x) });
const level = (from: Box, to: Box, y: number): Route => ({ out: "right", in: "left", outAt: along(from, y), inAt: along(to, y) });
const elbow = (from: Box, y0: number, to: Box, y1: number, mid = 0.5): Route => ({ out: "right", in: "left", outAt: along(from, y0), inAt: along(to, y1), mid });
const lane = (from: Box, to: Box, y: number): Route => ({ out: "bottom", in: "left", outAt: across(from, 24), inAt: along(to, y) });

const calls = (at: typeof usual): Record<string, Route> => ({
  "c-client-booking": drop(client, at.booking, 110),
  "c-booking-pay": level(at.booking, at.pay, 86),
  "c-booking-repos": level(at.booking, at.repos, 168),
  "c-booking-order": elbow(at.booking, 206, at.order, 297),
});

const { pay, repos, order, show, customer, promo, booking } = usual;

export const pieces: readonly Piece[] = [
  { id: "client", label: "Box office app", sub: "browser", shape: "actor" },
  { id: "booking", label: "Booking service", sheet: true },
  { id: "pay", label: "Payment client", sub: "infrastructure service" },
  { id: "repos", label: "Repositories", sheet: true },
  { id: "order", label: "Order", shape: "core", sheet: true },
  { id: "show", label: "Performance", shape: "core", sheet: true },
  { id: "customer", label: "Customer", shape: "core", sheet: true },
  { id: "promo", label: "Promo code", shape: "core", sheet: true },
  { id: "elig", label: "Eligibility", sheet: true },
  { id: "pricing", label: "Pricing", sheet: true },
  { id: "policy", label: "Discount policy", sub: "per performance", shape: "port" },
  { id: "std", label: "Standard discounts", sheet: true },
  { id: "prem", label: "Premiere discounts", sheet: true },
  { id: "within", label: "Within limit", sheet: true },
  { id: "sale", label: "Sale open", sheet: true },
  { id: "general", label: "General sale", sheet: true },
  { id: "presale", label: "Member presale", sheet: true },
];

export const regions: readonly Region[] = [
  { id: "app", label: "Application" },
  { id: "infra", label: "Infrastructure" },
  { id: "domain", label: "Domain" },
];

export const arrows: readonly Arrow[] = [
  { id: "c-client-booking", from: "client", to: "booking", kind: "call" },
  { id: "c-booking-repos", from: "booking", to: "repos", kind: "call" },
  { id: "c-booking-pay", from: "booking", to: "pay", kind: "call" },
  { id: "c-booking-order", from: "booking", to: "order", kind: "call" },

  { id: "c-booking-show", from: "booking", to: "show", kind: "call" },
  { id: "c-booking-customer", from: "booking", to: "customer", kind: "call" },
  { id: "c-booking-promo", from: "booking", to: "promo", kind: "call" },

  { id: "c-order-show", from: "order", to: "show", kind: "call" },
  { id: "c-order-customer", from: "order", to: "customer", kind: "call" },
  { id: "c-order-promo", from: "order", to: "promo", kind: "call" },
  { id: "c-order-repos", from: "order", to: "repos", kind: "call", route: { out: "right", in: "bottom", outAt: along(orderAround, 290) } },

  { id: "c-booking-pricing", from: "booking", to: "pricing", kind: "call" },
  { id: "c-booking-elig", from: "booking", to: "elig", kind: "call" },
  { id: "c-pricing-show", from: "pricing", to: "show", kind: "call" },
  { id: "c-pricing-customer", from: "pricing", to: "customer", kind: "call" },
  { id: "c-pricing-promo", from: "pricing", to: "promo", kind: "call" },

  { id: "c-pricing-policy", from: "pricing", to: "policy", kind: "call" },
  { id: "c-policy-std", from: "policy", to: "std", kind: "call" },
  { id: "c-policy-prem", from: "policy", to: "prem", kind: "call" },
  { id: "c-std-customer", from: "std", to: "customer", kind: "call" },
  { id: "c-std-promo", from: "std", to: "promo", kind: "call" },
  { id: "c-prem-customer", from: "prem", to: "customer", kind: "call" },

  { id: "c-elig-within", from: "elig", to: "within", kind: "call", label: "and" },
  { id: "c-elig-sale", from: "elig", to: "sale", kind: "call", label: "and" },
  { id: "c-sale-general", from: "sale", to: "general", kind: "call", label: "or" },
  { id: "c-sale-presale", from: "sale", to: "presale", kind: "call", label: "or" },
  { id: "c-repos-elig", from: "repos", to: "elig", kind: "call" },
];

export const variants: readonly Variant[] = [
  {
    id: "use-case",
    label: "In the use case",
    pieces: { client, ...usual, booking: bookingAround, elig: { x: 24, y: 206, w: 368, h: 120 }, pricing: { x: 24, y: 340, w: 368, h: 211 } },
    regions: { ...layers(392), app: { x: 0, y: 44, w: 416, h: 526 }, domain: { ...domain, x: 428, w: 292 } },
    labels: { elig: "Who may buy", pricing: "Price" },
    routes: {
      ...calls(usual),
      "c-client-booking": drop(client, bookingAround, 110),
      "c-booking-pay": level(bookingAround, pay, 86),
      "c-booking-repos": level(bookingAround, repos, 168),
      "c-booking-order": level(bookingAround, order, 297),
      "c-booking-show": level(bookingAround, show, 374),
      "c-booking-customer": level(bookingAround, customer, 451),
      "c-booking-promo": level(bookingAround, promo, 528),
    },
    arrows: ["c-client-booking", "c-booking-repos", "c-booking-pay", "c-booking-order", "c-booking-show", "c-booking-customer", "c-booking-promo"],
  },
  {
    id: "entity",
    label: "In Order",
    pieces: { client, ...usual, order: orderAround, elig: { x: 24, y: 316, w: 368, h: 98 }, pricing: { x: 24, y: 421, w: 368, h: 132 } },
    regions: layers(392),
    labels: { elig: "Who may buy", pricing: "Price" },
    routes: {
      ...calls(usual),
      "c-booking-order": drop(booking, orderAround, 208),
      "c-order-show": level(orderAround, show, 374),
      "c-order-customer": level(orderAround, customer, 451),
      "c-order-promo": level(orderAround, promo, 528),
    },
    arrows: ["c-client-booking", "c-booking-repos", "c-booking-pay", "c-booking-order", "c-order-show", "c-order-customer", "c-order-promo", "c-order-repos"],
  },
  {
    id: "service",
    label: "Domain service",
    pieces: { client, ...usual, ...service },
    regions: layers(392),
    routes: {
      ...calls(usual),
      "c-booking-elig": drop(booking, service.elig, 208),
      "c-booking-pricing": lane(booking, service.pricing, 480),
      "c-pricing-show": elbow(service.pricing, 412, show, 374),
      "c-pricing-customer": level(service.pricing, customer, 451),
      "c-pricing-promo": level(service.pricing, promo, 528),
    },
    arrows: ["c-client-booking", "c-booking-repos", "c-booking-pay", "c-booking-order", "c-booking-pricing", "c-booking-elig", "c-pricing-show", "c-pricing-customer", "c-pricing-promo"],
  },
  {
    id: "policy",
    label: "Policies",
    pieces: { client, ...usual, ...policy },
    regions: layers(392),
    routes: {
      ...calls(usual),
      "c-booking-elig": drop(booking, policy.elig, 95),
      "c-booking-pricing": drop(booking, policy.pricing, 284),
      "c-pricing-show": level(policy.pricing, show, 348),
      "c-pricing-policy": drop(policy.pricing, policy.policy, 173),
      "c-policy-prem": elbow(policy.policy, 464, policy.prem, 434),
      "c-policy-std": elbow(policy.policy, 480, policy.std, 523),
      "c-prem-customer": level(policy.prem, customer, 440),
      "c-std-customer": elbow(policy.std, 498, customer, 470),
      "c-std-promo": level(policy.std, promo, 528),
    },
    arrows: [
      "c-client-booking",
      "c-booking-repos",
      "c-booking-pay",
      "c-booking-order",
      "c-booking-pricing",
      "c-booking-elig",
      "c-pricing-show",
      "c-pricing-policy",
      "c-policy-std",
      "c-policy-prem",
      "c-std-customer",
      "c-std-promo",
      "c-prem-customer",
    ],
  },
  {
    id: "spec",
    label: "Specification",
    pieces: { client, ...narrow, ...spec },
    regions: layers(446),
    labels: { elig: "Eligible" },
    routes: {
      ...calls(narrow),
      "c-booking-elig": drop(narrow.booking, spec.elig, 80),
      "c-booking-pricing": lane(narrow.booking, spec.pricing, 516),
      "c-repos-elig": { out: "bottom", in: "top", outAt: across(narrow.repos, 540), inAt: across(spec.elig, 130) },
      "c-elig-within": level(spec.elig, spec.within, 300),
      "c-elig-sale": level(spec.elig, spec.sale, 401),
      "c-sale-general": level(spec.sale, spec.general, 356),
      "c-sale-presale": level(spec.sale, spec.presale, 424),
      "c-pricing-show": elbow(spec.pricing, 474, narrow.show, 374),
      "c-pricing-customer": level(spec.pricing, narrow.customer, 481),
      "c-pricing-promo": level(spec.pricing, narrow.promo, 528),
    },
    arrows: [
      "c-client-booking",
      "c-booking-repos",
      "c-booking-pay",
      "c-booking-order",
      "c-booking-pricing",
      "c-booking-elig",
      "c-pricing-show",
      "c-pricing-customer",
      "c-pricing-promo",
      "c-elig-within",
      "c-elig-sale",
      "c-sale-general",
      "c-sale-presale",
      "c-repos-elig",
    ],
  },
];
