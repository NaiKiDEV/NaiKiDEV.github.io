import type { BlueprintRuntime, RunContext } from "../kit/types";
import { match, PERFORMANCE, World, type Match, type PartName, type SeatHeld, type ShellState, type VariantId } from "./model";
import { view } from "./view";

interface Run {
  readonly ctx: RunContext;
  readonly w: World;
  readonly s: ShellState;
}

const VARIANTS: readonly VariantId[] = ["url", "store", "events", "shells"];
const worlds = new Map<string, World>(VARIANTS.map((v) => [v, new World(v)]));

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

function unseen(r: Run): Run {
  const ctx: RunContext = { variant: r.ctx.variant, signal: r.ctx.signal, hop: async () => {}, mark() {}, wait: async () => {} };
  return { ...r, ctx };
}

async function getToken(r: Run, part: PartName): Promise<string> {
  const { ctx, s } = r;
  const arrow = s.def.token[part];
  if (!arrow) throw new Error(`${part} has no token arrow`);
  await ctx.hop(arrow, "get token", { ms: 260, tone: "read", carry: "get token" });
  const token = await s.session.get(async (issue) => {
    await ctx.hop(s.def.refresh, "refresh", { ms: 360, tone: "write", carry: "refresh" });
    const next = issue();
    await ctx.hop(s.def.refresh, `new access token ${next}`, { back: true, ms: 360, tone: "write", carry: next });
    return next;
  });
  await ctx.hop(arrow, token, { back: true, ms: 260, tone: "ok", carry: token });
  return token;
}

async function show(r: Run, route: Match): Promise<boolean> {
  const { ctx, w, s } = r;
  if (!s.manifest) {
    await ctx.hop(s.def.lookup, "fetch manifest", { ms: 300, tone: "read", carry: "fetch manifest" });
    s.manifest = w.manifest;
    await ctx.hop(s.def.lookup, `${Object.keys(s.manifest).length} parts`, { back: true, ms: 300, tone: "read", carry: `${Object.keys(s.manifest).length} parts` });
  }
  const release = s.manifest[route.part];
  const arrow = s.def.mount[route.part];
  if (!arrow) throw new Error(`${s.def.id} cannot mount ${route.part}`);
  s.main = null;
  s.map = null;
  await ctx.hop(arrow, `load ${release.file}, mount`, { ms: 420, tone: "read", carry: release.file });
  if (!s.loaded.has(route.part) && !w.cdn.has(release.file)) {
    s.missing = route.part;
    ctx.mark(route.part, "", "fail");
    await ctx.hop(arrow, `404 ${release.file}`, { back: true, ms: 420, tone: "fail", carry: `404 ${release.file}` });
    s.failed = route.part;
    return false;
  }
  s.loaded.add(route.part);
  s.main = route;
  return true;
}

async function startSeats(r: Run): Promise<void> {
  const { ctx, w, s } = r;
  await getToken(r, "seats");
  await ctx.hop("c-seats-api", `seat map ${s.main?.rest ?? ""}`, { ms: 320, tone: "read", carry: `seat map ${s.main?.rest ?? ""}` });
  await ctx.hop("c-seats-api", `${w.api.free()} free`, { back: true, ms: 320, tone: "read", carry: `${w.api.free()} free` });
  s.map = w.api.seatMap();
}

async function fetchBasket(r: Run): Promise<readonly string[]> {
  const { ctx, w } = r;
  const token = await getToken(r, "basket");
  await ctx.hop("c-basket-api", "basket", { ms: 320, tone: "read", carry: "GET basket" });
  const seats = w.api.basket(token);
  await ctx.hop("c-basket-api", plural(seats.length, "seat"), { back: true, ms: 320, tone: "read", carry: plural(seats.length, "seat") });
  return seats;
}

async function startBasket(r: Run): Promise<void> {
  const { ctx, w, s } = r;
  s.loaded.add("basket");
  const seats = await fetchBasket(r);
  if (w.variant === "store") {
    await ctx.hop("c-basket-store", "write cart.seats", { ms: 300, tone: "write", carry: "write cart.seats" });
    s.store.cart = { seats };
    s.basket = s.store.cart.seats ?? [];
    return;
  }
  s.basket = seats;
  if (w.variant !== "events") return;
  await ctx.hop("e-channel-basket", "subscribe to seat-held", { back: true, ms: 300, tone: "event", carry: "subscribe" });
  s.channel.subscribe("basket", "seat-held", (m) => {
    if (s.basket && !s.basket.includes(m.seat)) s.basket = [...s.basket, m.seat];
  });
}

async function openSeats(r: Run): Promise<void> {
  const { ctx, s } = r;
  s.path = s.def.href({ to: "seats", performance: PERFORMANCE }) ?? "";
  await ctx.hop(s.def.enter, `open ${s.path}`, { ms: 420, tone: "read", carry: `open ${s.path}` });
  s.route = match(s.def.routes, s.path);
  if (!s.route || !(await show(r, s.route))) return;
  const jobs = [startSeats(r)];
  if (s.def.header) jobs.push(startBasket(r));
  await Promise.all(jobs);
}

async function holdSeat(r: Run): Promise<void> {
  const { ctx, w, s } = r;
  const token = await getToken(r, "seats");
  await ctx.hop("c-seats-api", "hold a seat", { ms: 320, tone: "write", carry: "hold a seat" });
  const h = w.api.hold(token);
  await ctx.hop("c-seats-api", `${h.id}, ${h.seat} held`, { back: true, ms: 320, tone: "write", carry: `${h.id}, ${h.seat} held` });
  s.held.push(h);
  s.map = new Map([...(s.map ?? []), [h.seat, h.user]]);
  const message: SeatHeld = { type: "seat-held", version: 1, hold: h.id, seat: h.seat };
  if (w.variant === "store") {
    await ctx.hop("c-seats-store", "write seats.holds", { ms: 320, tone: "write", carry: "write seats.holds" });
    s.store.seats = { holds: s.held.map((x) => x.seat) };
    await ctx.hop("c-basket-store", "state changed", { back: true, ms: 320, tone: "event", carry: "state changed" });
    await ctx.hop("c-basket-store", "read cart.seats", { ms: 320, tone: "read", carry: "read cart.seats" });
    const seats = s.store.cart?.seats ?? [];
    await ctx.hop("c-basket-store", plural(seats.length, "seat"), { back: true, ms: 320, tone: "read", carry: plural(seats.length, "seat") });
    s.basket = seats;
  } else if (w.variant === "events") {
    await ctx.hop("e-seats-channel", `seat-held v1, ${h.seat}`, { ms: 340, tone: "event", carry: `seat-held v1, ${h.seat}` });
    const deliver = s.channel.publish(message);
    await Promise.all(
      deliver.map(async (hand) => {
        await ctx.hop("e-channel-basket", `seat-held v1, ${h.seat}`, { ms: 340, tone: "event", carry: `seat-held v1, ${h.seat}` });
        hand();
      }),
    );
  } else if (w.variant === "shells") {
    s.channel.publish(message);
  }
}

async function goToCheckout(r: Run): Promise<void> {
  const { ctx, w, s } = r;
  const last = s.held.at(-1);
  if (!last) return;
  await ctx.hop(s.def.navigate, `navigate to checkout, ${last.id}`, { ms: 360, tone: "read", carry: `to checkout, ${last.id}` });
  const path = s.def.href({ to: "checkout", hold: last.id });
  if (!path) return;
  s.route = match(s.def.routes, path);
  await ctx.hop(s.def.enter, `push ${path}`, { back: true, ms: 360, tone: "read", carry: `push ${path}` });
  s.path = path;
  if (!s.route) return;
  const jobs: Promise<unknown>[] = [show(r, s.route)];
  if (w.variant === "url") {
    jobs.push(
      fetchBasket(r).then((seats) => {
        s.basket = seats;
      }),
    );
  }
  await Promise.all(jobs);
}

async function openAccount(r: Run): Promise<void> {
  const { ctx, s } = r;
  s.path = s.def.href({ to: "account" }) ?? "";
  await ctx.hop(s.def.enter, `open ${s.path}`, { ms: 420, tone: "read", carry: `open ${s.path}` });
  s.route = match(s.def.routes, s.path);
  if (s.route) await show(r, s.route);
}

function begin(ctx: RunContext): { customer: Run; main: Run } {
  const w = new World(ctx.variant as VariantId);
  worlds.set(w.variant, w);
  const customer = { ctx, w, s: w.customer };
  return { customer, main: w.variant === "shells" ? { ctx, w, s: w.office } : customer };
}

export const runtime: BlueprintRuntime = {
  scenarios: {
    async open(ctx) {
      const { customer, main } = begin(ctx);
      if (main !== customer) await openSeats(unseen(customer));
      await openSeats(main);
    },
    async hold(ctx) {
      const { customer, main } = begin(ctx);
      await openSeats(unseen(customer));
      if (main !== customer) await openSeats(unseen(main));
      await holdSeat(main);
    },
    async checkout(ctx) {
      const { customer, main } = begin(ctx);
      await openSeats(unseen(customer));
      if (main !== customer) await openSeats(unseen(main));
      await holdSeat(unseen(main));
      await goToCheckout(main);
    },
    async fail(ctx) {
      const { customer, main } = begin(ctx);
      await openSeats(unseen(customer));
      if (main !== customer) await openSeats(unseen(main));
      await openAccount(customer);
    },
  },
  view: (variant) => view(worlds.get(variant)!),
};
