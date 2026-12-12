import type { BlueprintRuntime, HopOptions, RunContext, Tone } from "../kit/types";
import { PRICE, SHOW, World, seatFrom, type Booking, type Policy } from "./model";

const POLICY: Readonly<Record<string, Policy>> = { map: "acl", conformist: "conformist", acl: "acl", ohs: "ohs" };
const MAP_ROUTES: Readonly<Record<string, string>> = { "c-adapter-legacy": "c-sales-legacy" };

const worlds = new Map<string, World>();

function world(variant: string): World {
  let w = worlds.get(variant);
  if (!w) {
    w = new World(POLICY[variant] ?? "acl");
    worlds.set(variant, w);
  }
  return w;
}

interface Step extends HopOptions {
  keep?: boolean;
}

async function go(ctx: RunContext, arrow: string, label: string, step: Step = {}): Promise<void> {
  const { keep, ...options } = step;
  if (ctx.variant !== "map") return ctx.hop(arrow, label, options);
  const routed = MAP_ROUTES[arrow];
  if (routed) await ctx.hop(routed, label, options);
  else if (keep) ctx.note(label, options.tone);
}

function show(ctx: RunContext, piece: string, text: string, tone?: Tone): void {
  if (ctx.variant !== "map") ctx.mark(piece, text, tone);
}

function paint(ctx: RunContext, w: World): void {
  if (ctx.variant === "map") return;
  for (const [piece, text] of Object.entries(w.marks())) ctx.mark(piece, text);
}

const line = (b: Booking): string => `${b.ref} ${b.seat} ${b.status}`;
const rows = (list: readonly Booking[]): string => (list.length ? list.map(line).join("; ") : "no changes");

function seatMark(ctx: RunContext, w: World, seat: string, expected: "sold" | "taken" | "free"): void {
  const state = w.state(seat);
  show(ctx, "sales", `${seat} ${state}`, state === expected ? "write" : "fail");
}

async function syncConformist(ctx: RunContext, w: World): Promise<void> {
  await go(ctx, "c-sales-legacy", `bookings changed since change ${w.cursor}`, { tone: "read", ms: 320 });
  const changed = w.counter.since(w.cursor).filter((b) => !w.copies.some((c) => c.ref === b.ref && c.status === b.status));
  w.cursor = w.counter.head;
  await go(ctx, "c-sales-legacy", rows(changed), { back: true, tone: "read", ms: 320 });
  for (const b of changed) {
    w.copy(b);
    await go(ctx, "c-sales-order", `store ${b.ref} as it is`, { ms: 240 });
    const seat = seatFrom(b.seat);
    if (b.status !== "PAID" && b.status !== "CANC" && w.state(seat) === "free") {
      ctx.note(`${seat} shows free, Sales counts only PAID as sold`, "fail");
    }
  }
  paint(ctx, w);
  const last = changed[changed.length - 1];
  if (last) seatMark(ctx, w, seatFrom(last.seat), last.status === "CANC" ? "free" : "sold");
}

async function syncAcl(ctx: RunContext, w: World): Promise<void> {
  await go(ctx, "c-sales-adapter", "counter sales since the last poll", { tone: "read", ms: 240 });
  await go(ctx, "c-adapter-legacy", `bookings changed since change ${w.cursor}`, { tone: "read", ms: 320 });
  const changed = w.counter.since(w.cursor).filter((b) => !w.isOwn(b));
  w.cursor = w.counter.head;
  await go(ctx, "c-adapter-legacy", rows(changed), { back: true, tone: "read", ms: 320 });
  const accepted = [];
  for (const b of changed) {
    await go(ctx, "c-adapter-tr", `${line(b)} ${b.price}`, { ms: 220 });
    const r = w.translate(b);
    if (r.ok) {
      accepted.push(r);
      await go(ctx, "c-adapter-tr", `counter sale ${r.sale.seat}, ${r.meaning}, ${r.sale.price}`, { back: true, ms: 220, keep: true });
    } else {
      w.park(b);
      await go(ctx, "c-adapter-tr", r.reason, { back: true, ms: 220, tone: "fail", keep: true });
      ctx.note(`${b.ref} parked, ${seatFrom(b.seat)} blocked, alert raised`, "fail");
    }
  }
  const parked = changed.length - accepted.length;
  const summary = `${accepted.length} counter sale${accepted.length === 1 ? "" : "s"}${parked ? `, ${parked} parked` : ""}`;
  await go(ctx, "c-sales-adapter", summary, { back: true, tone: parked ? "fail" : "read", ms: 240 });
  for (const r of accepted) {
    w.accept(r);
    await go(ctx, "c-sales-order", `record counter sale ${r.sale.seat}, ${r.sale.ref}`, { ms: 220 });
    if (r.meaning === "sold") {
      await go(ctx, "e-sales-entry", `TicketSold v1, ${r.sale.ref}, seat ${r.sale.seat}`, { tone: "event", ms: 480, keep: true });
    }
  }
  paint(ctx, w);
  const last = changed[changed.length - 1];
  if (last) seatMark(ctx, w, seatFrom(last.seat), "sold");
}

async function syncHost(ctx: RunContext, w: World): Promise<void> {
  await go(ctx, "c-host-legacy", `bookings changed since change ${w.cursor}`, { tone: "read", ms: 320 });
  const changed = w.counter.since(w.cursor);
  w.cursor = w.counter.head;
  await go(ctx, "c-host-legacy", rows(changed), { back: true, tone: "read", ms: 320 });
  for (const b of changed) {
    const events = w.hostTranslate(b);
    if (!events) {
      ctx.note(`the counter API has no mapping for ${b.status}`, "fail");
      continue;
    }
    for (const event of events) {
      w.receive(event);
      if (event.type === "TicketPaid") {
        await go(ctx, "e-host-entry", `TicketPaid v1, ${event.barcode}, seat ${event.seat}`, { tone: "event", ms: 480 });
      } else {
        await go(ctx, "e-host-sales", `${event.type} v1, seat ${event.seat}`, { tone: "event", ms: 480 });
      }
    }
  }
  paint(ctx, w);
  const last = changed[changed.length - 1];
  if (last) seatMark(ctx, w, seatFrom(last.seat), w.orders.has(seatFrom(last.seat)) ? "sold" : "taken");
}

function sync(ctx: RunContext, w: World): Promise<void> {
  if (w.policy === "conformist") return syncConformist(ctx, w);
  if (w.policy === "acl") return syncAcl(ctx, w);
  return syncHost(ctx, w);
}

async function scan(ctx: RunContext, w: World, barcode: string, seat: string): Promise<void> {
  await go(ctx, "c-scanner-entry", `scan ${barcode}`, { tone: "read", ms: 320, keep: true });
  const { admit, status } = w.admits(barcode);
  let why: string;
  if (w.policy === "conformist") {
    await go(ctx, "c-entry-legacy", `status of ${barcode}`, { tone: "read", ms: 300 });
    await go(ctx, "c-entry-legacy", status, { back: true, tone: "read", ms: 300 });
    why = admit ? `${status}, seat ${seat}` : `${status} is not PAID`;
  } else {
    why = admit ? `ticket for ${seat}` : `Entry has no ticket ${barcode}`;
  }
  await go(ctx, "c-scanner-entry", `${admit ? "admit" : "turn away"}, ${why}`, { back: true, tone: admit ? "ok" : "fail", ms: 320, keep: true });
  show(ctx, "scanner", admit ? "admitted" : "turned away", admit ? "ok" : "fail");
}

async function refuse(ctx: RunContext, w: World, seat: string): Promise<void> {
  await go(ctx, "c-sales-order", `sell ${seat}`, { ms: 220 });
  await go(ctx, "c-sales-order", `${seat} is ${w.state(seat)}`, { back: true, tone: "fail", ms: 220 });
  await go(ctx, "c-client-sales", "409 Conflict", { back: true, tone: "fail", keep: true });
  show(ctx, "client", "409 Conflict", "fail");
}

async function buyConformist(ctx: RunContext, w: World, seat: string): Promise<void> {
  const booking = w.bookOnline(seat);
  await go(ctx, "c-sales-order", `new booking ${booking.ref} ${booking.seat} ${booking.status}`, { ms: 240 });
  await go(ctx, "c-client-sales", `201 Created  ${booking.ref}`, { back: true, tone: "ok", keep: true });
  show(ctx, "client", "201 Created", "ok");
  await go(ctx, "c-sales-legacy", `push ${booking.ref} ${booking.seat} ${booking.status} ${booking.channel}`, { ms: 360 });
  const r = w.counter.push(booking);
  await go(ctx, "c-sales-legacy", r.ok ? "accepted" : `refused, ${r.reason}`, { back: true, tone: r.ok ? "write" : "fail", ms: 360 });
  paint(ctx, w);
  if (r.ok) {
    seatMark(ctx, w, seat, "sold");
    return;
  }
  const held = w.counter.occupant(booking.seat);
  ctx.note(`${seat} is sold online as ${booking.ref} and ${held ? `${held.status} at the counter as ${held.ref}` : "unknown to the counter"}`, "fail");
  show(ctx, "sales", held ? `${seat} booked twice` : `${seat} not at the counter`, "fail");
}

async function buyAcl(ctx: RunContext, w: World, seat: string): Promise<void> {
  const { order, event } = w.placeOrder(seat);
  await go(ctx, "c-sales-order", `sell ${seat} at ${PRICE}`, { ms: 220 });
  await go(ctx, "c-sales-order", `order ${order.id}, ${event.type}`, { back: true, ms: 220 });
  ctx.note(`${event.type} stays inside Sales`, "event");
  const ticket = w.publish(event);
  await go(ctx, "e-sales-entry", `${ticket.type} v${ticket.version}, ${ticket.barcode}, seat ${ticket.seat}`, { tone: "event", ms: 480, keep: true });
  await go(ctx, "c-client-sales", `201 Created  ${order.barcode}`, { back: true, tone: "ok", keep: true });
  show(ctx, "client", "201 Created", "ok");
  paint(ctx, w);
  await go(ctx, "c-sales-adapter", `reserve ${seat} for order ${order.id}`, { ms: 240 });
  const out = w.outbound(order);
  await go(ctx, "c-adapter-tr", `order ${order.id}, ${seat}, sold`, { ms: 220 });
  await go(ctx, "c-adapter-tr", `${out.seat} ${out.ref} ${out.status} ${out.price}`, { back: true, ms: 220, keep: true });
  await go(ctx, "c-adapter-legacy", `new booking ${out.seat} ${out.ref} ${out.status} ${out.channel}`, { ms: 360 });
  const r = w.counter.push(out);
  await go(ctx, "c-adapter-legacy", r.ok ? "accepted" : `refused, ${r.reason}`, { back: true, tone: r.ok ? "write" : "fail", ms: 360 });
  if (r.ok) {
    w.ids.set(order.id, out.ref);
    ctx.note(`order ${order.id} linked to ${out.ref}`, "write");
    seatMark(ctx, w, seat, "sold");
  } else {
    ctx.note(`push for order ${order.id} parked, alert raised`, "fail");
    show(ctx, "sales", `${seat} not at the counter`, "fail");
  }
}

async function buyHost(ctx: RunContext, w: World, seat: string): Promise<void> {
  const { order, event } = w.placeOrder(seat);
  await go(ctx, "c-sales-order", `sell ${seat} at ${PRICE}`, { ms: 220 });
  await go(ctx, "c-sales-order", `order ${order.id}, ${event.type}`, { back: true, ms: 220 });
  await go(ctx, "c-client-sales", `201 Created  ${order.barcode}`, { back: true, tone: "ok", keep: true });
  show(ctx, "client", "201 Created", "ok");
  await go(ctx, "c-sales-host", `TakeSeat v1, seat ${seat}, order ${order.id}`, { ms: 360 });
  const out = w.hostOutbound(order);
  await go(ctx, "c-host-legacy", `new booking ${out.seat} ${out.ref} ${out.status} ${out.channel}`, { ms: 320 });
  const r = w.counter.push(out);
  await go(ctx, "c-host-legacy", r.ok ? "accepted" : `refused, ${r.reason}`, { back: true, tone: r.ok ? "write" : "fail", ms: 320 });
  if (!r.ok) {
    await go(ctx, "c-sales-host", `SeatUnavailable v1, seat ${seat}`, { back: true, tone: "fail", ms: 360 });
    show(ctx, "sales", `${seat} not at the counter`, "fail");
    return;
  }
  await go(ctx, "c-sales-host", "accepted", { back: true, ms: 360 });
  await syncHost(ctx, w);
}

async function buy(ctx: RunContext, w: World, seat: string): Promise<void> {
  await go(ctx, "c-client-sales", `POST /orders  seat ${seat}`, { ms: 380, keep: true });
  if (w.state(seat) !== "free") return refuse(ctx, w, seat);
  if (w.policy === "conformist") return buyConformist(ctx, w, seat);
  if (w.policy === "acl") return buyAcl(ctx, w, seat);
  return buyHost(ctx, w, seat);
}

async function sellAtCounter(ctx: RunContext, w: World): Promise<void> {
  const seat = w.pick("counter");
  if (!seat) {
    ctx.note(`${SHOW} is sold out`, "fail");
    return;
  }
  const booking = w.counter.sell(seat);
  await go(ctx, "c-staff-legacy", `sell ${booking.seat} at ${booking.price}, ${booking.ref} ${booking.status}`, { ms: 380, keep: true });
  await sync(ctx, w);
  await scan(ctx, w, booking.ref, seat);
}

async function counter(ctx: RunContext): Promise<void> {
  await sellAtCounter(ctx, world(ctx.variant));
}

async function online(ctx: RunContext): Promise<void> {
  const w = world(ctx.variant);
  const seat = w.pick("online");
  if (!seat) {
    ctx.note(`${SHOW} is sold out`, "fail");
    return;
  }
  await buy(ctx, w, seat);
}

async function rename(ctx: RunContext): Promise<void> {
  const w = world(ctx.variant);
  const first = w.rename();
  ctx.note(first ? "counter system upgrade renames PAID to SETTLED" : "the counter system already says SETTLED", "write");
  if (first && w.policy === "ohs") ctx.note("the counter team maps SETTLED in the counter API in the same release", "event");
  await sellAtCounter(ctx, w);
}

async function hold(ctx: RunContext): Promise<void> {
  const w = world(ctx.variant);
  const first = w.addHolds();
  ctx.note(first ? "counter system upgrade adds HELD, a seat kept for a phone customer" : "the counter system already has HELD", "write");
  if (first && w.policy === "ohs") ctx.note("the counter team publishes HELD as SeatTaken in the same release", "event");
  const seat = w.pick("hold");
  if (!seat) {
    ctx.note(`${SHOW} is sold out`, "fail");
    return;
  }
  const booking = w.counter.hold(seat);
  await go(ctx, "c-staff-legacy", `hold ${booking.seat} for a phone customer, ${booking.ref} ${booking.status}`, { ms: 380, keep: true });
  await sync(ctx, w);
  await buy(ctx, w, seat);
}

export const runtime: BlueprintRuntime = {
  scenarios: { counter, online, rename, hold },
  marks: (variant) => (variant === "map" ? {} : world(variant).marks()),
};
