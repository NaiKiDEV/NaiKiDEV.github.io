import type { BlueprintRuntime, HopOptions, RunContext } from "../kit/types";
import { MapWorld, RENAMES, type Neighbour } from "./map";
import { PRICE, World, seatFrom, type Booking, type Pick, type Policy } from "./model";
import { view } from "./view";

const worlds = new Map<string, World | MapWorld>();

function world(variant: string): World | MapWorld {
  let w = worlds.get(variant);
  if (!w) {
    w = variant === "map" ? new MapWorld("sale") : new World(variant as Policy);
    worlds.set(variant, w);
  }
  return w;
}

async function begin(ctx: RunContext, kind: Pick): Promise<{ w: World; seat: string }> {
  await ctx.wait(0);
  const w = new World(ctx.variant as Policy);
  worlds.set(ctx.variant, w);
  const seat = w.pick(kind)!;
  w.focus = seat;
  return { w, seat };
}

const line = (b: Booking): string => `${b.ref} ${b.seat} ${b.status}`;
const rows = (list: readonly Booking[]): string => (list.length ? list.map(line).join("; ") : "no changes");
const brief = (b: Booking | undefined): string => (b ? `${b.seat} ${b.status}` : "no changes");

function mark(ctx: RunContext, w: World, seat: string): void {
  const state = w.state(seat);
  ctx.mark("sales", w.double(seat) ? `${seat} sold twice` : `${seat} ${state}`, w.wrong(seat) ? "fail" : "write");
}

async function syncConformist(ctx: RunContext, w: World): Promise<void> {
  await ctx.hop("c-sales-legacy", "bookings changed since the last poll", { tone: "read", ms: 420, carry: "changed bookings?" });
  const changed = w.counter.since(w.cursor);
  await ctx.hop("c-sales-legacy", rows(changed), { back: true, tone: "read", ms: 520, carry: brief(changed[0]) });
  for (const b of changed) {
    await ctx.hop("c-sales-order", `store ${b.ref} as it is`, { ms: 340, carry: brief(b) });
    w.copy(b);
    w.cursor = b.change;
    mark(ctx, w, seatFrom(b.seat));
  }
}

async function syncAcl(ctx: RunContext, w: World): Promise<void> {
  await ctx.hop("c-sales-adapter", "counter sales since the last poll", { tone: "read", ms: 340, carry: "counter sales?" });
  await ctx.hop("c-adapter-legacy", "bookings changed since the last poll", { tone: "read", ms: 340, carry: "changed bookings?" });
  const changed = w.counter.since(w.cursor).filter((b) => !w.isOwn(b));
  await ctx.hop("c-adapter-legacy", rows(changed), { back: true, tone: "read", ms: 420, carry: brief(changed[0]) });
  for (const b of changed) {
    await ctx.hop("c-adapter-tr", line(b), { ms: 340, carry: brief(b) });
    const r = w.translate(b);
    await ctx.wait(620);
    if (!r.ok) {
      ctx.mark("translator", "1 parked", "fail");
      await ctx.hop("c-adapter-tr", r.reason, { back: true, tone: "fail", ms: 340, carry: `no rule for ${b.status}` });
      await ctx.hop("c-sales-adapter", `${b.ref} parked, seat to be blocked, alert raised`, { back: true, tone: "fail", ms: 400, carry: `block ${seatFrom(b.seat)}` });
      w.park(b);
      w.cursor = b.change;
      mark(ctx, w, seatFrom(b.seat));
      continue;
    }
    const { sale } = r;
    await ctx.hop("c-adapter-tr", `counter sale ${sale.seat}, ${r.meaning}, ${sale.price}`, { back: true, ms: 340, carry: `${sale.seat} ${r.meaning}` });
    await ctx.hop("c-sales-adapter", `counter sale of ${sale.seat}`, { back: true, tone: "read", ms: 400, carry: `${sale.seat} ${r.meaning}` });
    await ctx.hop("c-sales-order", `record the counter sale of ${sale.seat}`, { ms: 320, carry: `${sale.seat} ${r.meaning}` });
    w.counterSales.set(sale.seat, sale);
    w.cursor = b.change;
    mark(ctx, w, sale.seat);
    await ctx.hop("e-sales-entry", `TicketSold v1, ${sale.ref}, seat ${sale.seat}`, { tone: "event", ms: 640, carry: `TicketSold v1 ${sale.seat}` });
    w.accept(r);
  }
}

async function syncHost(ctx: RunContext, w: World): Promise<void> {
  await ctx.hop("c-host-legacy", "bookings changed since the last poll", { tone: "read", ms: 380, carry: "changed bookings?" });
  const changed = w.counter.since(w.cursor);
  await ctx.hop("c-host-legacy", rows(changed), { back: true, tone: "read", ms: 420, carry: brief(changed[0]) });
  for (const b of changed) {
    const events = w.hostTranslate(b) ?? [];
    await ctx.wait(700);
    w.cursor = b.change;
    await Promise.all(
      events.map(async (event) => {
        const paid = event.type === "TicketPaid";
        await ctx.hop(paid ? "e-host-entry" : "e-host-sales", `${event.type} v1, seat ${event.seat}`, { tone: "event", ms: paid ? 700 : 520, carry: `${event.type} v1 ${event.seat}` });
        w.receive(event);
        if (!paid) mark(ctx, w, event.seat);
      }),
    );
  }
}

const sync = (ctx: RunContext, w: World): Promise<void> => (w.policy === "conformist" ? syncConformist : w.policy === "acl" ? syncAcl : syncHost)(ctx, w);

async function scan(ctx: RunContext, w: World, barcode: string): Promise<void> {
  await ctx.hop("c-scanner-entry", `scan ${barcode}`, { tone: "read", ms: 400, carry: barcode });
  if (w.policy === "conformist") await ctx.hop("c-entry-legacy", `status of ${barcode}`, { tone: "read", ms: 420, carry: `status of ${barcode}?` });
  const { admit, status } = w.admits(barcode);
  if (w.policy === "conformist") await ctx.hop("c-entry-legacy", status, { back: true, tone: "read", ms: 420, carry: status });
  await ctx.hop("c-scanner-entry", admit ? "let in" : "turned away", { back: true, tone: admit ? "ok" : "fail", ms: 400, carry: admit ? "let in" : "turned away" });
  ctx.mark("scanner", admit ? "let in" : "turned away", admit ? "ok" : "fail");
}

const reply = (ctx: RunContext, text: string, options: HopOptions): Promise<void> => ctx.hop("c-client-sales", text, { back: true, ms: 420, carry: text, ...options });

async function buyConformist(ctx: RunContext, w: World, seat: string): Promise<void> {
  const booking = w.bookOnline(seat);
  await ctx.hop("c-sales-order", `new booking ${line(booking)}`, { ms: 340, carry: brief(booking) });
  mark(ctx, w, seat);
  await reply(ctx, "sold", { tone: "ok" });
  ctx.mark("client", `${seat} sold`, "ok");
  await ctx.hop("c-sales-legacy", `new booking ${line(booking)}`, { ms: 460, carry: brief(booking) });
  const r = w.counter.push(booking);
  await ctx.hop("c-sales-legacy", r.ok ? "accepted" : `refused, ${r.reason}`, { back: true, tone: r.ok ? "write" : "fail", ms: 460, carry: r.ok ? "accepted" : "refused, held" });
  w.cursor = w.counter.head;
  mark(ctx, w, seat);
}

async function buyAcl(ctx: RunContext, w: World, seat: string): Promise<void> {
  await ctx.hop("c-sales-order", `sell ${seat} at ${PRICE}`, { ms: 340, carry: `${seat} at ${PRICE}` });
  const { order, event } = w.placeOrder(seat);
  mark(ctx, w, seat);
  await reply(ctx, "sold", { tone: "ok" });
  ctx.mark("client", `${seat} sold`, "ok");
  const announce = async (): Promise<void> => {
    await ctx.hop("e-sales-entry", `TicketSold v1, ${order.barcode}, seat ${seat}`, { tone: "event", ms: 640, carry: `TicketSold v1 ${seat}` });
    w.publish(event);
  };
  const push = async (): Promise<void> => {
    await ctx.hop("c-sales-adapter", `tell the counter about order ${order.id}`, { ms: 360, carry: `order ${order.id}, ${seat}` });
    await ctx.hop("c-adapter-tr", `order ${order.id}, ${seat}, sold`, { ms: 340, carry: `${seat} sold` });
    const out = w.outbound(order);
    await ctx.wait(620);
    await ctx.hop("c-adapter-tr", `${out.seat} ${out.ref} ${out.status} ${out.price}`, { back: true, ms: 340, carry: `${out.seat} ${out.status}` });
    await ctx.hop("c-adapter-legacy", `new booking ${out.seat} ${out.ref} ${out.status}, sold on the web`, { ms: 420, carry: `${out.seat} ${out.status}` });
    const r = w.counter.push(out);
    if (r.ok) w.ids.set(order.id, out.ref);
    await ctx.hop("c-adapter-legacy", r.ok ? "accepted" : `refused, ${r.reason}`, { back: true, tone: r.ok ? "write" : "fail", ms: 380, carry: r.ok ? "accepted" : "refused" });
  };
  await Promise.all([announce(), push()]);
}

async function buyHost(ctx: RunContext, w: World, seat: string): Promise<void> {
  await ctx.hop("c-sales-order", `sell ${seat} at ${PRICE}`, { ms: 340, carry: `${seat} at ${PRICE}` });
  const { order } = w.placeOrder(seat);
  mark(ctx, w, seat);
  await reply(ctx, "sold", { tone: "ok" });
  ctx.mark("client", `${seat} sold`, "ok");
  await ctx.hop("c-sales-host", `TakeSeat v1, seat ${seat}, order ${order.id}`, { ms: 460, carry: `TakeSeat v1 ${seat}` });
  const out = w.hostOutbound(order);
  await ctx.wait(500);
  await ctx.hop("c-host-legacy", `new booking ${out.seat} ${out.ref} ${out.status}, sold on the web`, { ms: 420, carry: `${out.seat} ${out.status}` });
  w.counter.push(out);
  await ctx.hop("c-sales-host", "accepted", { back: true, ms: 420, carry: "accepted" });
  await syncHost(ctx, w);
}

async function buy(ctx: RunContext, w: World, seat: string): Promise<void> {
  await ctx.hop("c-client-sales", `buy seat ${seat}`, { ms: 420, carry: `buy ${seat}` });
  if (w.state(seat) !== "free") {
    await ctx.wait(300);
    await reply(ctx, `${seat} is ${w.state(seat)}`, { tone: "fail" });
    ctx.mark("client", `${seat} refused`, "ok");
    return;
  }
  await (w.policy === "conformist" ? buyConformist : w.policy === "acl" ? buyAcl : buyHost)(ctx, w, seat);
}

async function sellAtCounter(ctx: RunContext, w: World, seat: string): Promise<void> {
  await ctx.hop("c-staff-legacy", `sell ${seat} at the counter`, { ms: 420, carry: `sell ${seat}` });
  const booking = w.counter.sell(seat);
  ctx.mark("staff", booking.ref, "ok");
  await ctx.wait(300);
  await sync(ctx, w);
  await scan(ctx, w, booking.ref);
}

async function counter(ctx: RunContext): Promise<void> {
  const { w, seat } = await begin(ctx, "counter");
  await sellAtCounter(ctx, w, seat);
}

async function online(ctx: RunContext): Promise<void> {
  if (ctx.variant === "map") return onlineAcrossMap(ctx);
  const { w, seat } = await begin(ctx, "online");
  await buy(ctx, w, seat);
}

async function rename(ctx: RunContext): Promise<void> {
  if (ctx.variant === "map") return renameAcrossMap(ctx);
  const { w, seat } = await begin(ctx, "counter");
  await ctx.wait(300);
  w.rename();
  await ctx.wait(900);
  await sellAtCounter(ctx, w, seat);
}

async function hold(ctx: RunContext): Promise<void> {
  const { w, seat } = await begin(ctx, "hold");
  await ctx.wait(300);
  w.addHolds();
  await ctx.wait(900);
  await ctx.hop("c-staff-legacy", `hold ${seat} for a phone customer`, { ms: 420, carry: `hold ${seat}` });
  const booking = w.counter.hold(seat);
  ctx.mark("staff", booking.ref, "ok");
  await ctx.wait(300);
  await sync(ctx, w);
  await buy(ctx, w, seat);
}

function mapWorld(mode: "sale" | "rename"): MapWorld {
  const w = new MapWorld(mode);
  worlds.set("map", w);
  return w;
}

const ROUTES: Readonly<Record<Neighbour, string>> = { catalogue: "c-map-cat", memberships: "c-map-mem", legacy: "c-sales-legacy", payments: "c-map-pay", psp: "c-map-psp", entry: "e-sales-entry" };

async function onlineAcrossMap(ctx: RunContext): Promise<void> {
  await ctx.wait(0);
  const w = mapWorld("sale");
  const ask = async (to: Neighbour, text: string, answer: string): Promise<void> => {
    await ctx.hop(ROUTES[to], text, { tone: "read", ms: 460, carry: text });
    await ctx.hop(ROUTES[to], answer, { back: true, tone: "read", ms: 460, carry: answer });
  };
  await ask("catalogue", "show 12, seat C4", w.words.catalogue);
  w.cross("catalogue", "show 12, seat C4", "Catalogue's");
  await ask("memberships", "price for gold", "5.00 off");
  w.cross("memberships", "price for a gold member", "agreed by both");
  await ctx.hop(ROUTES.payments, "charge 40.00 EUR", { ms: 420, carry: "40.00 EUR" });
  await ctx.hop(ROUTES.psp, "charge 4000 eur", { ms: 380, carry: "4000 eur" });
  await ctx.hop(ROUTES.psp, w.words.psp, { back: true, ms: 380, carry: w.words.psp });
  await ctx.hop(ROUTES.payments, w.words.payments, { back: true, ms: 420, carry: w.words.payments });
  w.sold = true;
  w.cross("payments", `40.00 EUR ${w.words.payments}`, "planned with Sales");
  await Promise.all([
    ctx.hop(ROUTES.legacy, `booking C/04 ${w.words.legacy}`, { ms: 620, carry: `C/04 40,00 ${w.words.legacy}` }).then(() => w.cross("legacy", `C/04 40,00 ${w.words.legacy}`, "translated by Sales")),
    ctx.hop(ROUTES.entry, "TicketSold v1, T1041-C4", { tone: "event", ms: 620, carry: "TicketSold v1 C4" }),
  ]);
}

async function renameAcrossMap(ctx: RunContext): Promise<void> {
  await ctx.wait(0);
  const w = mapWorld("rename");
  for (const from of ["catalogue", "memberships", "legacy", "payments", "psp", "entry"] as const) {
    const [old, next] = RENAMES[from];
    await ctx.wait(200);
    const label = `${old} is now ${next}`;
    const down = ctx.hop(ROUTES[from], label, { back: from !== "entry", ms: 620, tone: from === "entry" ? "event" : "write", carry: from === "entry" ? "TicketSold v1" : `now ${next}` });
    if (from === "memberships") await Promise.all([down, ctx.hop(ROUTES[from], "the change is agreed", { ms: 620, tone: "write" })]);
    else await down;
    w.rename(from);
    if (from === "psp") ctx.mark("payments", "one rule in the layer", "write");
    if (from === "entry") ctx.mark("entry", "nothing to change", "ok");
  }
}

export const runtime: BlueprintRuntime = {
  scenarios: { counter, online, rename, hold },
  marks: (variant): Readonly<Record<string, string>> => (variant === "map" ? { merch: "separate ways" } : {}),
  view: (variant) => view(world(variant)),
};
