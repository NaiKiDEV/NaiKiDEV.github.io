import { across, along } from "../microfrontends/layout";
import type { Blueprint, Box, Route } from "../kit/types";

const oneShell = {
  browser: { x: 0, y: 0, w: 324, h: 197 },
  manifest: { x: 390, y: 0, w: 330, h: 115 },
  idp: { x: 390, y: 143, w: 330, h: 54 },
  router: { x: 12, y: 250, w: 344, h: 84 },
  session: { x: 390, y: 250, w: 318, h: 84 },
  checkout: { x: 0, y: 380, w: 152, h: 84 },
  account: { x: 0, y: 486, w: 152, h: 84 },
  seats: { x: 362, y: 380, w: 168, h: 84 },
  basket: { x: 564, y: 380, w: 156, h: 84 },
  api: { x: 362, y: 499, w: 358, h: 71 },
} satisfies Record<string, Box>;

const twoShells = {
  browser: { x: 0, y: 0, w: 340, h: 170 },
  obrowser: { x: 368, y: 0, w: 352, h: 170 },
  router: { x: 12, y: 230, w: 156, h: 84 },
  manifest: { x: 206, y: 210, w: 134, h: 115 },
  orouter: { x: 380, y: 230, w: 156, h: 84 },
  osession: { x: 572, y: 230, w: 136, h: 84 },
  account: { x: 0, y: 366, w: 130, h: 84 },
  checkout: { x: 170, y: 366, w: 172, h: 84 },
  seats: { x: 380, y: 366, w: 172, h: 99 },
  idp: { x: 584, y: 366, w: 136, h: 54 },
  api: { x: 170, y: 499, w: 550, h: 71 },
} satisfies Record<string, Box>;

const linked = { ...oneShell, seats: { x: 200, y: 380, w: 140, h: 84 }, api: { x: 200, y: 499, w: 520, h: 71 } };
const between: Box = { x: 376, y: 377, w: 152, h: 90 };
const shell: Box = { x: 0, y: 226, w: 720, h: 120 };

const one = (from: keyof typeof oneShell, to: keyof typeof oneShell, x: number): Route => along(oneShell[from], oneShell[to], x);
const two = (from: keyof typeof twoShells, to: keyof typeof twoShells, x: number): Route => along(twoShells[from], twoShells[to], x);
const side = (out: "left" | "right"): Route => ({ out, in: out === "right" ? "left" : "right", mid: 0 });

const linkedRoutes: Record<string, Route> = {
  "c-router-seats": along(linked.router, linked.seats, 226),
  "c-seats-router": along(linked.seats, linked.router, 276),
  "c-seats-session": { out: "top", in: "bottom", outAt: 116 / 140, inAt: 40 / 318 },
  "c-seats-api": along(linked.seats, linked.api, 324),
  "c-basket-api": along(linked.basket, linked.api, 642),
};

const twoShellRoutes: Record<string, Route> = {
  "c-browser-router": two("browser", "router", 90),
  "c-router-manifest": across(twoShells.router, twoShells.manifest, 272),
  "c-router-account": two("router", "account", 60),
  "c-router-checkout": { out: "bottom", in: "top", outAt: 118 / 156, inAt: 40 / 172, mid: 0.72 },
  "c-router-seats": { out: "bottom", in: "top", outAt: 138 / 156, inAt: 34 / 172, mid: 0.42 },
  "c-seats-api": two("seats", "api", 466),
};

const oneShellArrows = [
  "c-browser-router",
  "c-router-manifest",
  "c-router-seats",
  "c-router-checkout",
  "c-router-account",
  "c-seats-router",
  "c-seats-session",
  "c-basket-session",
  "c-session-idp",
  "c-seats-api",
  "c-basket-api",
];

export const drawing: Pick<Blueprint, "pieces" | "regions" | "arrows" | "variants"> = {
  pieces: [
    { id: "browser", label: "Browser", sheet: true },
    { id: "obrowser", label: "Clerk's browser", sheet: true },
    { id: "idp", label: "Identity provider", shape: "external", sheet: true },
    { id: "manifest", label: "Manifest", shape: "store", sheet: true },
    { id: "router", label: "Router", sheet: true },
    { id: "session", label: "Session", sheet: true },
    { id: "store", label: "Shared store", shape: "store", sheet: true },
    { id: "channel", label: "Event channel", sheet: true },
    { id: "seats", label: "Seats", sheet: true },
    { id: "checkout", label: "Checkout", sheet: true },
    { id: "basket", label: "Basket", sheet: true },
    { id: "account", label: "Account", sheet: true },
    { id: "api", label: "Tickets API", shape: "external", sheet: true },
    { id: "orouter", label: "Router", sheet: true },
    { id: "osession", label: "Session", sheet: true },
  ],
  regions: [
    { id: "shell", label: "Shell" },
    { id: "office", label: "Box office" },
  ],
  arrows: [
    { id: "c-browser-router", from: "browser", to: "router", kind: "call", route: one("browser", "router", 170) },
    { id: "c-router-manifest", from: "router", to: "manifest", kind: "call", route: { out: "top", in: "left", outAt: 329 / 344 } },
    { id: "c-router-seats", from: "router", to: "seats", kind: "call", route: { out: "bottom", in: "top", outAt: 304 / 344, inAt: 16 / 168, mid: 0.79 } },
    { id: "c-router-checkout", from: "router", to: "checkout", kind: "call", route: one("router", "checkout", 76) },
    { id: "c-router-account", from: "router", to: "account", kind: "call", route: { out: "bottom", in: "right", outAt: 164 / 344 } },
    { id: "c-seats-router", from: "seats", to: "router", kind: "call", route: { out: "top", in: "bottom", outAt: 36 / 168, inAt: 328 / 344, mid: 0.55 } },
    { id: "c-seats-session", from: "seats", to: "session", kind: "call", route: one("seats", "session", 480) },
    { id: "c-basket-session", from: "basket", to: "session", kind: "call", route: one("basket", "session", 642) },
    { id: "c-session-idp", from: "session", to: "idp", kind: "call", route: one("session", "idp", 560) },
    { id: "c-seats-api", from: "seats", to: "api", kind: "call", route: one("seats", "api", 446) },
    { id: "c-basket-api", from: "basket", to: "api", kind: "call", route: one("basket", "api", 642) },
    { id: "c-seats-store", from: "seats", to: "store", kind: "call", route: side("right") },
    { id: "c-basket-store", from: "basket", to: "store", kind: "call", route: side("left") },
    { id: "e-seats-channel", from: "seats", to: "channel", kind: "event", route: side("right") },
    { id: "e-channel-basket", from: "channel", to: "basket", kind: "event", route: side("right") },
    { id: "c-browser-orouter", from: "obrowser", to: "orouter", kind: "call", route: two("obrowser", "orouter", 458) },
    { id: "c-orouter-manifest", from: "orouter", to: "manifest", kind: "call", route: across(twoShells.orouter, twoShells.manifest, 272) },
    { id: "c-orouter-seats", from: "orouter", to: "seats", kind: "call", route: two("orouter", "seats", 440) },
    { id: "c-orouter-checkout", from: "orouter", to: "checkout", kind: "call", route: { out: "bottom", in: "top", outAt: 12 / 156, inAt: 140 / 172, mid: 0.72 } },
    { id: "c-seats-orouter", from: "seats", to: "orouter", kind: "call", route: two("seats", "orouter", 490) },
    { id: "c-seats-osession", from: "seats", to: "osession", kind: "call", route: { out: "top", in: "bottom", outAt: 150 / 172, inAt: 24 / 136 } },
    { id: "c-osession-idp", from: "osession", to: "idp", kind: "call", route: two("osession", "idp", 652) },
  ],
  variants: [
    {
      id: "url",
      label: "URL only",
      pieces: oneShell,
      regions: { shell },
      arrows: oneShellArrows,
    },
    {
      id: "store",
      label: "Shared store",
      pieces: { ...linked, store: between },
      regions: { shell },
      routes: linkedRoutes,
      arrows: [...oneShellArrows, "c-seats-store", "c-basket-store"],
    },
    {
      id: "events",
      label: "Event channel",
      pieces: { ...linked, channel: { ...between, y: 380, h: 84 } },
      regions: { shell },
      routes: linkedRoutes,
      arrows: [...oneShellArrows, "e-seats-channel", "e-channel-basket"],
    },
    {
      id: "shells",
      label: "Two shells",
      pieces: twoShells,
      regions: {
        shell: { x: 0, y: 206, w: 180, h: 120 },
        office: { x: 368, y: 206, w: 352, h: 120, label: "end" },
      },
      labels: { browser: "Customer's browser" },
      routes: twoShellRoutes,
      arrows: [
        "c-browser-router",
        "c-router-manifest",
        "c-router-seats",
        "c-router-checkout",
        "c-router-account",
        "c-browser-orouter",
        "c-orouter-manifest",
        "c-orouter-seats",
        "c-orouter-checkout",
        "c-seats-orouter",
        "c-seats-osession",
        "c-osession-idp",
        "c-seats-api",
      ],
    },
  ],
};
