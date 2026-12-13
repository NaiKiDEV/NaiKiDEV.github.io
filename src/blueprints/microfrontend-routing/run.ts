import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";

type Variant = "url" | "store" | "events" | "shells";
type PartName = "seats" | "checkout" | "account" | "basket";
type Destination = { to: "seats"; performance: string } | { to: "checkout"; hold: string } | { to: "account" };

interface Release {
  version: string;
  file: string;
}

interface Route {
  prefix: string;
  part: PartName;
}

interface Match {
  part: PartName;
  base: string;
  rest: string;
}

interface Hold {
  id: string;
  seat: string;
  user: string;
}

interface SeatHeld {
  type: "seat-held";
  version: 1;
  hold: string;
  seat: string;
}

interface ShellDef {
  id: "customer" | "office";
  user: string;
  router: string;
  enter: string;
  lookup: string;
  refresh: string;
  navigate: string;
  routes: readonly Route[];
  href: (to: Destination) => string | null;
  mount: Partial<Record<PartName, string>>;
  token: Partial<Record<PartName, string>>;
  header: boolean;
}

const PERFORMANCE = "p12";
const SEATS = ["B7", "B8", "B9", "B10", "C4", "C5", "C6", "C7"];

const PUBLISHED: Readonly<Record<PartName, Release>> = {
  seats: { version: "2.0.0", file: "seats.4f1c.js" },
  checkout: { version: "1.6.2", file: "checkout.7a0d.js" },
  account: { version: "3.1.0", file: "account.9be2.js" },
  basket: { version: "1.2.0", file: "basket.c3e8.js" },
};
const UPLOADED = ["seats.4f1c.js", "checkout.7a0d.js", "basket.c3e8.js", "account.51aa.js"];

const CUSTOMER: ShellDef = {
  id: "customer",
  user: "customer",
  router: "router",
  enter: "c-browser-router",
  lookup: "c-router-manifest",
  refresh: "c-session-idp",
  navigate: "c-seats-router",
  routes: [
    { prefix: "/seats/", part: "seats" },
    { prefix: "/checkout/", part: "checkout" },
    { prefix: "/account/", part: "account" },
  ],
  href: (d) => (d.to === "seats" ? `/seats/${d.performance}` : d.to === "checkout" ? `/checkout/${d.hold}` : "/account/"),
  mount: { seats: "c-router-seats", checkout: "c-router-checkout", account: "c-router-account" },
  token: { seats: "c-seats-session", basket: "c-basket-session" },
  header: true,
};

const OFFICE: ShellDef = {
  id: "office",
  user: "staff",
  router: "orouter",
  enter: "c-browser-orouter",
  lookup: "c-orouter-manifest",
  refresh: "c-osession-idp",
  navigate: "c-seats-orouter",
  routes: [
    { prefix: "/sell/", part: "seats" },
    { prefix: "/pay/", part: "checkout" },
  ],
  href: (d) => (d.to === "seats" ? `/sell/${d.performance}` : d.to === "checkout" ? `/pay/${d.hold}` : null),
  mount: { seats: "c-orouter-seats", checkout: "c-orouter-checkout" },
  token: { seats: "c-seats-osession" },
  header: false,
};

function match(routes: readonly Route[], path: string): Match | null {
  let best: Route | null = null;
  for (const r of routes) {
    if (path.startsWith(r.prefix) && (!best || r.prefix.length > best.prefix.length)) best = r;
  }
  return best ? { part: best.part, base: best.prefix, rest: path.slice(best.prefix.length) } : null;
}

class LoadError extends Error {}

class Session {
  token: string | null = null;
  asks = 0;
  refreshes = 0;
  private pending: Promise<string> | null = null;
  private issued = 0;

  constructor(readonly user: string) {}

  get(refresh: () => Promise<void>): Promise<string> {
    this.asks += 1;
    if (this.token) return Promise.resolve(this.token);
    if (!this.pending) {
      this.pending = refresh()
        .then(() => {
          this.refreshes += 1;
          this.issued += 1;
          this.token = `${this.user}.${this.issued}`;
          return this.token;
        })
        .finally(() => {
          this.pending = null;
        });
    }
    return this.pending;
  }
}

class Channel {
  private readonly subs = new Map<string, Set<(m: SeatHeld) => void>>();

  subscribe(type: SeatHeld["type"], fn: (m: SeatHeld) => void): void {
    const set = this.subs.get(type) ?? new Set();
    set.add(fn);
    this.subs.set(type, set);
  }

  publish(m: SeatHeld): number {
    const set = this.subs.get(m.type);
    if (!set) return 0;
    for (const fn of set) fn(m);
    return set.size;
  }
}

class TicketsApi {
  readonly holds: Hold[] = [];
  private next = 1;

  private userOf(token: string): string {
    const user = token.split(".")[0];
    if (!user) throw new Error("no token");
    return user;
  }

  hold(token: string): Hold {
    const taken = new Set(this.holds.map((h) => h.seat));
    const seat = SEATS.find((s) => !taken.has(s));
    if (!seat) throw new Error("sold out");
    const h = { id: `h${this.next++}`, seat, user: this.userOf(token) };
    this.holds.push(h);
    return h;
  }

  basket(token: string): string[] {
    const user = this.userOf(token);
    return this.holds.filter((h) => h.user === user).map((h) => h.seat);
  }

  free(): number {
    return SEATS.length - this.holds.length;
  }
}

interface ShellState {
  path: string | null;
  manifest: Record<PartName, Release> | null;
  loaded: Set<PartName>;
  main: Match | null;
  fallback: PartName | null;
  session: Session;
  channel: Channel;
  store: Record<string, unknown>;
  basket: string[] | null;
  held: Hold[];
}

interface World {
  manifest: Record<PartName, Release>;
  cdn: Set<string>;
  api: TicketsApi;
  customer: ShellState;
  office: ShellState;
}

function freshShell(def: ShellDef): ShellState {
  return {
    path: null,
    manifest: null,
    loaded: new Set(),
    main: null,
    fallback: null,
    session: new Session(def.user),
    channel: new Channel(),
    store: { cart: { seats: [] } },
    basket: null,
    held: [],
  };
}

function seed(): World {
  return {
    manifest: { ...PUBLISHED },
    cdn: new Set(UPLOADED),
    api: new TicketsApi(),
    customer: freshShell(CUSTOMER),
    office: freshShell(OFFICE),
  };
}

const VARIANTS: readonly Variant[] = ["url", "store", "events", "shells"];
const worlds = new Map<Variant, World>();
function reset(): void {
  for (const v of VARIANTS) worlds.set(v, seed());
}
reset();

const world = (v: Variant): World => worlds.get(v)!;

const ROOM: Readonly<Record<Variant, ReadonlySet<string>>> = {
  url: new Set(["router", "session", "seats", "basket"]),
  store: new Set(["router", "session", "seats", "basket"]),
  events: new Set(["router", "session", "seats", "basket"]),
  shells: new Set(["seats", "checkout", "account"]),
};

function mark(ctx: RunContext, piece: string, text: string, tone?: Tone): void {
  if (ROOM[ctx.variant as Variant].has(piece)) ctx.mark(piece, text, tone);
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

function readCart(store: Record<string, unknown>): string[] {
  const cart = store.cart as { seats?: unknown } | undefined;
  return Array.isArray(cart?.seats) ? (cart.seats as string[]) : [];
}

function markBasket(ctx: RunContext, w: World, s: ShellState): void {
  if (!s.basket || !s.session.token) return;
  const shown = s.basket.length;
  const real = w.api.basket(s.session.token).length;
  mark(ctx, "basket", shown === real ? plural(shown, "seat") : `${plural(shown, "seat")}, stale`, shown === real ? "ok" : "fail");
}

async function getToken(ctx: RunContext, def: ShellDef, s: ShellState, part: PartName): Promise<string> {
  const arrow = def.token[part];
  if (!arrow) throw new Error(`${part} has no token arrow`);
  await ctx.hop(arrow, "get token", { ms: 260 });
  const token = await s.session.get(async () => {
    await ctx.hop(def.refresh, "refresh", { ms: 380, tone: "write" });
    await ctx.hop(def.refresh, "new access token", { back: true, ms: 380, tone: "write" });
  });
  await ctx.hop(arrow, "token", { back: true, ms: 260 });
  return token;
}

function unmount(ctx: RunContext, s: ShellState): void {
  if (!s.main) return;
  mark(ctx, s.main.part, "unmounted", "read");
  s.main = null;
}

async function show(ctx: RunContext, w: World, def: ShellDef, s: ShellState, route: Match): Promise<boolean> {
  if (!s.manifest) {
    await ctx.hop(def.lookup, "fetch manifest", { ms: 300 });
    s.manifest = { ...w.manifest };
    await ctx.hop(def.lookup, `${Object.keys(s.manifest).length} parts`, { back: true, ms: 300 });
  }
  const release = s.manifest[route.part];
  const arrow = def.mount[route.part];
  if (!arrow) throw new Error(`${def.id} cannot mount ${route.part}`);
  unmount(ctx, s);
  s.fallback = null;
  await ctx.hop(arrow, `load ${release.file}, mount`, { ms: 420 });
  try {
    if (!s.loaded.has(route.part)) {
      if (!w.cdn.has(release.file)) throw new LoadError(release.file);
      s.loaded.add(route.part);
    }
  } catch (err) {
    if (!(err instanceof LoadError)) throw err;
    await ctx.hop(arrow, `404 ${release.file}`, { back: true, ms: 420, tone: "fail" });
    s.fallback = route.part;
    return false;
  }
  s.main = route;
  mark(ctx, route.part, `base ${route.base}`, "ok");
  return true;
}

function markRouter(ctx: RunContext, s: ShellState, tone: Tone = "read"): void {
  if (s.path) mark(ctx, "router", s.path, tone);
}

async function seatsStart(ctx: RunContext, w: World, def: ShellDef, s: ShellState): Promise<void> {
  await getToken(ctx, def, s, "seats");
  await ctx.hop("c-seats-api", `seat map ${s.main?.rest ?? ""}`, { ms: 320, tone: "read" });
  await ctx.hop("c-seats-api", `${w.api.free()} free`, { back: true, ms: 320, tone: "read" });
}

async function basketStart(ctx: RunContext, v: Variant, w: World, def: ShellDef, s: ShellState): Promise<void> {
  if (!w.cdn.has((s.manifest ?? w.manifest).basket.file)) return;
  s.loaded.add("basket");
  const token = await getToken(ctx, def, s, "basket");
  await ctx.hop("c-basket-api", "basket", { ms: 320, tone: "read" });
  const seats = w.api.basket(token);
  await ctx.hop("c-basket-api", plural(seats.length, "seat"), { back: true, ms: 320, tone: "read" });
  if (v === "store") {
    s.store.cart = { seats: [...seats] };
    s.basket = readCart(s.store);
  } else {
    s.basket = [...seats];
  }
  if (v === "events") {
    s.channel.subscribe("seat-held", (m) => {
      if (s.basket && !s.basket.includes(m.seat)) s.basket = [...s.basket, m.seat];
    });
  }
  markBasket(ctx, w, s);
}

async function refetchBasket(ctx: RunContext, w: World, def: ShellDef, s: ShellState): Promise<void> {
  if (!s.basket) return;
  const token = await getToken(ctx, def, s, "basket");
  await ctx.hop("c-basket-api", "basket, route changed", { ms: 320, tone: "read" });
  s.basket = w.api.basket(token);
  await ctx.hop("c-basket-api", plural(s.basket.length, "seat"), { back: true, ms: 320, tone: "read" });
  markBasket(ctx, w, s);
}

const mounted = (s: ShellState): PartName | undefined => s.main?.part;
const shellOf = (v: Variant): ShellDef => (v === "shells" ? OFFICE : CUSTOMER);
const stateOf = (w: World, def: ShellDef): ShellState => (def.id === "office" ? w.office : w.customer);

async function open(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const w = world(v);
  const def = shellOf(v);
  if (w.api.free() === 0) worlds.set(v, seed());
  const fresh = freshShell(def);
  if (def.id === "office") world(v).office = fresh;
  else world(v).customer = fresh;
  const s = fresh;
  for (const piece of ROOM[v]) {
    if (def.id === "office" && piece === "account") continue;
    ctx.mark(piece, "");
  }
  const path = def.href({ to: "seats", performance: PERFORMANCE });
  if (!path) return;
  await ctx.hop(def.enter, `open ${path}`, { ms: 420 });
  s.path = path;
  markRouter(ctx, s);
  const route = match(def.routes, path);
  if (!route) return;
  if (!(await show(ctx, world(v), def, s, route))) return;
  const jobs = [seatsStart(ctx, world(v), def, s)];
  if (def.header) jobs.push(basketStart(ctx, v, world(v), def, s));
  await Promise.all(jobs);
  mark(ctx, "session", `${plural(s.session.asks, "ask")}, ${plural(s.session.refreshes, "refresh")}`, "write");
}

async function hold(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const def = shellOf(v);
  if (stateOf(world(v), def).main?.part !== "seats" || world(v).api.free() === 0) await open(ctx);
  const w = world(v);
  const s = stateOf(w, def);
  if (s.main?.part !== "seats") return;
  const token = await getToken(ctx, def, s, "seats");
  await ctx.hop("c-seats-api", "hold a seat", { ms: 320 });
  const h = w.api.hold(token);
  await ctx.hop("c-seats-api", `${h.id}, ${h.seat} held`, { back: true, ms: 320 });
  s.held.push(h);
  mark(ctx, "seats", `${h.seat} held`, "write");

  const message: SeatHeld = { type: "seat-held", version: 1, hold: h.id, seat: h.seat };
  switch (v) {
    case "store": {
      await ctx.hop("c-seats-store", "write own holds", { ms: 320 });
      s.store.seats = { holds: s.held.map((x) => x.seat) };
      await ctx.hop("c-basket-store", "state changed", { back: true, ms: 320 });
      s.basket = readCart(s.store);
      await ctx.hop("c-basket-store", "read cart", { ms: 320, tone: "read" });
      await ctx.hop("c-basket-store", plural(s.basket.length, "seat"), { back: true, ms: 320, tone: "read" });
      markBasket(ctx, w, s);
      break;
    }
    case "events": {
      await ctx.hop("e-seats-channel", "seat-held v1", { ms: 340, tone: "event" });
      const heard = s.channel.publish(message);
      if (heard > 0) await ctx.hop("e-channel-basket", "seat-held v1", { ms: 340, tone: "event" });
      markBasket(ctx, w, s);
      break;
    }
    case "shells":
      s.channel.publish(message);
      break;
    default:
      markBasket(ctx, w, s);
  }
}

async function checkout(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const def = shellOf(v);
  if (stateOf(world(v), def).main?.part !== "seats") await open(ctx);
  if (stateOf(world(v), def).held.length === 0) await hold(ctx);
  const w = world(v);
  const s = stateOf(w, def);
  const last = s.held[s.held.length - 1];
  if (!last || s.main?.part !== "seats") return;
  await ctx.hop(def.navigate, `navigate to checkout, ${last.id}`, { ms: 360 });
  const path = def.href({ to: "checkout", hold: last.id });
  if (!path) return;
  await ctx.hop(def.enter, `push ${path}`, { back: true, ms: 360 });
  s.path = path;
  markRouter(ctx, s);
  const route = match(def.routes, path);
  if (!route) return;
  const jobs: Promise<unknown>[] = [show(ctx, w, def, s, route)];
  if (v === "url" && def.header) jobs.push(refetchBasket(ctx, w, def, s));
  await Promise.all(jobs);
  if (mounted(s) === "checkout") markRouter(ctx, s, "ok");
}

async function fail(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const def = CUSTOMER;
  if (v !== "shells" && !world(v).customer.path) await open(ctx);
  const w = world(v);
  if (v === "shells") w.customer = freshShell(def);
  const s = w.customer;
  const path = def.href({ to: "account" });
  if (!path) return;
  await ctx.hop(def.enter, `open ${path}`, { ms: 420 });
  s.path = path;
  markRouter(ctx, s);
  const route = match(def.routes, path);
  if (!route) return;
  if (await show(ctx, w, def, s, route)) return;
  mark(ctx, "router", "fallback shown", "fail");
  mark(ctx, "account", "fallback shown", "fail");
  markBasket(ctx, w, s);
}

export const runtime: BlueprintRuntime = {
  scenarios: { open, hold, checkout, fail },
  reset,
  marks: (variant) => {
    const v = variant as Variant;
    const w = worlds.get(v);
    if (!w) return {};
    const out: Record<string, string> = {};
    const s = stateOf(w, shellOf(v));
    if (v === "shells") {
      if (s.main) out[s.main.part] = `base ${s.main.base}`;
      if (w.customer.fallback === "account") out.account = "fallback shown";
      return out;
    }
    if (s.fallback) out.router = "fallback shown";
    else if (s.path) out.router = s.path;
    if (s.main?.part === "seats") out.seats = `base ${s.main.base}`;
    if (s.basket) out.basket = plural(s.basket.length, "seat");
    return out;
  },
};
