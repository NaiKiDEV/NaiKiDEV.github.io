import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import {
  LIMIT,
  Money,
  Order,
  POLICIES,
  customerRows,
  discountWithBranch,
  eligibility,
  eligible,
  ordersHeld,
  seed,
  ticketsHeld,
  toQuery,
  type Candidate,
  type Customer,
  type Discount,
  type Evaluation,
  type PromoCode,
  type Show,
  type World,
} from "./model";

type Variant = "use-case" | "entity" | "service" | "policy" | "spec";

interface Purchase {
  customer: number;
  show: number;
  seats: readonly string[];
  code: string | null;
}

const MS = 170;

async function ask(ctx: RunContext, arrow: string, question: string, answer: string, tone: Tone, answerTone: Tone = tone): Promise<void> {
  await ctx.hop(arrow, question, { ms: MS, tone });
  await ctx.hop(arrow, answer, { back: true, ms: MS, tone: answerTone });
}

const seatList = (seats: readonly string[]): string => seats.join(", ");
const tickets = (n: number): string => (n === 1 ? "1 ticket" : `${n} tickets`);
const stageText = (show: Show): string => (show.stage === "general" ? "general sale" : "presale");
const memberText = (c: Customer): string => (c.member ? "member" : "not a member");

function describe(d: Discount, base: Money): string {
  const parts: string[] = [];
  if (!d.member.isZero()) parts.push(`member ${d.member}`);
  if (!d.code.isZero()) parts.push(`code ${d.code}`);
  let text = parts.length ? parts.join(", ") : "no discount";
  if (d.codeState === "refused") text += ", code refused";
  if (d.codeState === "expired") text += ", code expired";
  if (d.member.plus(d.code).cents > d.cap.cents) text += `, capped at ${d.cap}`;
  return `${text}, price ${base.minus(d.total)}`;
}

function codeAnswer(d: Discount, code: PromoCode): string {
  if (d.codeState === "expired") return "expired";
  return `valid, ${code.percent}% is ${d.code}`;
}

interface Loaded {
  w: World;
  show: Show;
  customer: Customer;
  code: PromoCode | null;
  held: number;
}

function load(p: Purchase): Loaded {
  const w = seed();
  const show = w.shows.get(p.show)!;
  const customer = w.customers.get(p.customer)!;
  const code = p.code ? (w.codes.get(p.code) ?? null) : null;
  return { w, show, customer, code, held: ticketsHeld(w, customer.id, show.id) };
}

async function refuse(ctx: RunContext, text: string): Promise<void> {
  await ctx.hop("c-client-booking", text, { back: true, ms: MS, tone: "fail" });
  ctx.mark("client", text, "fail");
}

function refusal(v: { open: boolean; after: number }): string {
  return v.open ? `refused, ${tickets(v.after)} over the limit of ${LIMIT}` : "refused, presale is for members";
}

async function finish(ctx: RunContext, l: Loaded, order: Order): Promise<void> {
  await ask(ctx, "c-booking-repos", `save order ${order.id}`, "saved", "write");
  l.w.orders.push({ id: order.id, customer: order.customer, show: order.show, seats: order.seats });
  await ask(ctx, "c-booking-pay", `charge ${order.total}`, "paid", "write", "ok");
  const text = `order ${order.id}, ${order.total}`;
  await ctx.hop("c-client-booking", text, { back: true, ms: MS, tone: "ok" });
  ctx.mark("client", text, "ok");
}

async function place(ctx: RunContext, l: Loaded, seats: readonly string[], total: Money): Promise<Order> {
  const order = Order.place(l.w.nextOrder++, l.customer.id, l.show.id, seats, total);
  await ask(ctx, "c-booking-order", `place ${seatList(seats)} for ${l.customer.id} at ${total}`, `order ${order.id}`, "write");
  return order;
}

async function useCase(ctx: RunContext, p: Purchase): Promise<void> {
  const l = load(p);
  await ask(ctx, "c-booking-repos", `load performance ${p.show}, customer ${p.customer}${p.code ? `, ${p.code}` : ""}, tickets held`, `loaded, ${l.held} tickets held`, "read");
  await ask(ctx, "c-booking-show", "sale stage", stageText(l.show), "read");
  await ask(ctx, "c-booking-customer", "membership", memberText(l.customer), "read");
  const v = eligibility(l.show, l.customer, l.held, p.seats.length);
  ctx.note(`Booking service: ${stageText(l.show)}, ${tickets(v.after)}, limit ${LIMIT}, ${v.ok ? "allowed" : "refused"}`, v.ok ? "ok" : "fail");
  if (!v.ok) return refuse(ctx, refusal(v));
  let total = Money.zero();
  for (const seat of p.seats) {
    const base = l.show.priceOf(seat);
    await ask(ctx, "c-booking-show", `price of ${seat}`, `${l.show.zoneOf(seat)}, ${base}`, "read");
    const d = discountWithBranch(l.show, base, l.customer, l.code);
    if (l.code && d.codeState !== "refused") await ask(ctx, "c-booking-promo", `discount on ${base}`, codeAnswer(d, l.code), "read");
    ctx.note(`Booking service: ${describe(d, base)}`, "ok");
    total = total.plus(base.minus(d.total));
  }
  await finish(ctx, l, await place(ctx, l, p.seats, total));
}

async function entity(ctx: RunContext, p: Purchase): Promise<void> {
  const l = load(p);
  await ask(ctx, "c-booking-repos", `load performance ${p.show}, customer ${p.customer}${p.code ? `, ${p.code}` : ""}`, "loaded", "read");
  await ctx.hop("c-booking-order", `new order for ${p.customer}: ${seatList(p.seats)}${p.code ? `, ${p.code}` : ""}`, { ms: MS, tone: "write" });
  await ask(ctx, "c-order-show", "sale stage", stageText(l.show), "read");
  await ask(ctx, "c-order-customer", "membership", memberText(l.customer), "read");
  const orders = ordersHeld(l.w, l.customer.id, l.show.id);
  await ask(ctx, "c-order-repos", `tickets of ${p.customer} for performance ${p.show}`, `${l.held} in ${orders} orders`, "read");
  const v = eligibility(l.show, l.customer, l.held, p.seats.length);
  ctx.note(`Order: ${stageText(l.show)}, ${tickets(v.after)}, limit ${LIMIT}, ${v.ok ? "allowed" : "refused"}`, v.ok ? "ok" : "fail");
  if (!v.ok) {
    await ctx.hop("c-booking-order", refusal(v), { back: true, ms: MS, tone: "fail" });
    return refuse(ctx, refusal(v));
  }
  let total = Money.zero();
  for (const seat of p.seats) {
    const base = l.show.priceOf(seat);
    await ask(ctx, "c-order-show", `price of ${seat}`, `${l.show.zoneOf(seat)}, ${base}`, "read");
    const d = discountWithBranch(l.show, base, l.customer, l.code);
    if (l.code && d.codeState !== "refused") await ask(ctx, "c-order-promo", `discount on ${base}`, codeAnswer(d, l.code), "read");
    ctx.note(`Order: ${describe(d, base)}`, "ok");
    total = total.plus(base.minus(d.total));
  }
  const order = Order.place(l.w.nextOrder++, l.customer.id, l.show.id, p.seats, total);
  ctx.mark("order", `${order.id}: ${order.total}`, "write");
  await ctx.hop("c-booking-order", `order ${order.id}, ${order.total}`, { back: true, ms: MS, tone: "write" });
  await finish(ctx, l, order);
}

async function checkBySpec(ctx: RunContext, c: Candidate): Promise<boolean> {
  const ev = eligible.evaluate(c);
  await ctx.hop("c-booking-elig", `${c.customer.id}, performance ${c.show.id}: holds ${c.held}, wants ${c.wanted}`, { ms: MS, tone: "read" });
  await walk(ctx, ev, c);
  await ctx.hop("c-booking-elig", ev.ok ? "eligible" : "not eligible", { back: true, ms: MS, tone: ev.ok ? "ok" : "fail" });
  return ev.ok;
}

function question(piece: string, c: Candidate): string {
  if (piece === "within") return `${tickets(c.held + c.wanted)}, at most ${LIMIT}?`;
  if (piece === "general") return `performance ${c.show.id} on general sale?`;
  if (piece === "presale") return `presale, is ${c.customer.id} a member?`;
  return "sale open?";
}

function answer(piece: string, ok: boolean, c: Candidate): string {
  if (piece === "within") return ok ? "yes" : `no, ${c.held + c.wanted} is over ${LIMIT}`;
  if (piece === "general" && !ok) return `no, ${stageText(c.show)}`;
  return ok ? "yes" : "no";
}

async function walk(ctx: RunContext, ev: Evaluation, c: Candidate): Promise<void> {
  for (const part of ev.parts) {
    const arrow = `c-${ev.spec.piece}-${part.spec.piece}`;
    await ctx.hop(arrow, question(part.spec.piece, c), { ms: MS, tone: "read" });
    await walk(ctx, part, c);
    await ctx.hop(arrow, answer(part.spec.piece, part.ok, c), { back: true, ms: MS, tone: part.ok ? "ok" : "fail" });
  }
  for (const s of ev.skipped) ctx.note(`${s.name} not checked`);
}

async function priceWithService(ctx: RunContext, l: Loaded, seat: string): Promise<Money> {
  const base = l.show.priceOf(seat);
  const d = discountWithBranch(l.show, base, l.customer, l.code);
  await ctx.hop("c-booking-pricing", `price ${seat} for ${l.customer.id}${l.code ? `, ${l.code.code}` : ""}`, { ms: MS, tone: "read" });
  await ask(ctx, "c-pricing-show", `price of ${seat}`, `${l.show.zoneOf(seat)}, ${base}${l.show.discounts === "premiere" ? ", premiere" : ""}`, "read");
  await ask(ctx, "c-pricing-customer", "member?", l.customer.member ? "yes" : "no", "read");
  if (l.code && d.codeState !== "refused") await ask(ctx, "c-pricing-promo", `discount on ${base}`, codeAnswer(d, l.code), "read");
  ctx.note(`Pricing: ${describe(d, base)}`, "ok");
  const price = base.minus(d.total);
  ctx.mark("pricing", `${seat}: ${price}`, "ok");
  await ctx.hop("c-booking-pricing", `${price}`, { back: true, ms: MS, tone: "ok" });
  return price;
}

async function priceWithPolicy(ctx: RunContext, l: Loaded, seat: string): Promise<Money> {
  const base = l.show.priceOf(seat);
  const policy = POLICIES[l.show.discounts];
  const d = policy.discount(base, l.customer, l.code, l.show.date);
  const impl = policy.kind === "premiere" ? "prem" : "std";
  await ctx.hop("c-booking-pricing", `price ${seat} for ${l.customer.id}${l.code ? `, ${l.code.code}` : ""}`, { ms: MS, tone: "read" });
  await ask(ctx, "c-pricing-show", `price and policy of ${seat}`, `${base}, ${policy.name.toLowerCase()}`, "read");
  await ctx.hop("c-pricing-policy", `discount on ${base}`, { ms: MS, tone: "read" });
  await ctx.hop(`c-policy-${impl}`, `${l.customer.id}${l.code ? `, ${l.code.code}` : ""}`, { ms: MS, tone: "read" });
  await ask(ctx, `c-${impl}-customer`, "member?", l.customer.member ? "yes" : "no", "read");
  if (l.code && d.codeState !== "refused") await ask(ctx, "c-std-promo", `discount on ${base}`, codeAnswer(d, l.code), "read");
  ctx.note(`${policy.name}: ${describe(d, base)}`, "ok");
  await ctx.hop(`c-policy-${impl}`, `${d.total} off`, { back: true, ms: MS, tone: "ok" });
  await ctx.hop("c-pricing-policy", `${d.total} off`, { back: true, ms: MS, tone: "ok" });
  const price = base.minus(d.total);
  ctx.mark("pricing", `${seat}: ${price}`, "ok");
  await ctx.hop("c-booking-pricing", `${price}`, { back: true, ms: MS, tone: "ok" });
  return price;
}

async function withServices(ctx: RunContext, p: Purchase, v: Variant): Promise<void> {
  const l = load(p);
  await ask(ctx, "c-booking-repos", `load performance ${p.show}, customer ${p.customer}${p.code ? `, ${p.code}` : ""}, tickets held`, `loaded, ${l.held} tickets held`, "read");
  const wanted = p.seats.length;
  if (v === "spec") {
    const ok = await checkBySpec(ctx, { show: l.show, customer: l.customer, held: l.held, wanted });
    if (!ok) return refuse(ctx, refusal(eligibility(l.show, l.customer, l.held, wanted)));
  } else {
    const verdict = eligibility(l.show, l.customer, l.held, wanted);
    await ask(
      ctx,
      "c-booking-elig",
      `${p.customer}, performance ${p.show}: holds ${l.held}, wants ${wanted}`,
      verdict.ok ? `allowed, ${tickets(verdict.after)}, limit ${LIMIT}` : refusal(verdict),
      "read",
      verdict.ok ? "ok" : "fail",
    );
    if (!verdict.ok) return refuse(ctx, refusal(verdict));
  }
  let total = Money.zero();
  for (const seat of p.seats) total = total.plus(v === "policy" ? await priceWithPolicy(ctx, l, seat) : await priceWithService(ctx, l, seat));
  await finish(ctx, l, await place(ctx, l, p.seats, total));
}

async function purchase(ctx: RunContext, p: Purchase): Promise<void> {
  ctx.mark("client", "");
  ctx.mark("pricing", "");
  ctx.mark("order", "");
  await ctx.hop("c-client-booking", `customer ${p.customer} buys ${seatList(p.seats)} for performance ${p.show}${p.code ? ` with ${p.code}` : ""}`, { ms: MS, tone: "write" });
  const v = ctx.variant as Variant;
  if (v === "use-case") return useCase(ctx, p);
  if (v === "entity") return entity(ctx, p);
  return withServices(ctx, p, v);
}

async function presale(ctx: RunContext): Promise<void> {
  ctx.mark("client", "");
  ctx.mark("pricing", "");
  ctx.mark("order", "");
  const w = seed();
  const show = w.shows.get(14)!;
  const rows = customerRows(w, show);
  const v = ctx.variant as Variant;
  await ctx.hop("c-client-booking", `customers who may buy for performance ${show.id}`, { ms: MS, tone: "read" });
  let picked: number[];
  if (v === "use-case" || v === "entity") {
    picked = rows.filter((r) => (r.stage === "general" || r.member) && r.tickets < LIMIT).map((r) => r.customer);
    await ask(ctx, "c-booking-repos", `query written for this list, performance ${show.id}`, picked.join(", "), "read");
    ctx.note("presale and limit rules written again in SQL", "read");
  } else if (v === "spec") {
    const q = toQuery(eligible, 1);
    await ctx.hop("c-booking-repos", `customers matching Eligible for performance ${show.id}`, { ms: MS, tone: "read" });
    await ctx.hop("c-repos-elig", "as SQL", { ms: MS, tone: "read" });
    for (const part of q.parts) ctx.note(`${part.name}: ${part.sql}`, "read");
    await ctx.hop("c-repos-elig", `one WHERE clause, ${q.parts.length} conditions`, { back: true, ms: MS, tone: "read" });
    picked = rows.filter(q.test).map((r) => r.customer);
    await ctx.hop("c-booking-repos", picked.join(", "), { back: true, ms: MS, tone: "read" });
  } else {
    await ask(ctx, "c-booking-repos", `customers and tickets for performance ${show.id}`, `${rows.length} customers`, "read");
    picked = rows.filter((r) => eligibility(show, w.customers.get(r.customer)!, r.tickets, 1).ok).map((r) => r.customer);
    await ask(ctx, "c-booking-elig", `check ${rows.length} customers, 1 ticket each`, `${picked.join(", ")} eligible`, "read", "ok");
  }
  const text = picked.join(", ");
  await ctx.hop("c-client-booking", text, { back: true, ms: MS, tone: "ok" });
  ctx.mark("client", text, "ok");
}

export const runtime: BlueprintRuntime = {
  scenarios: {
    price: (ctx) => purchase(ctx, { customer: 208, show: 12, seats: ["B7"], code: "SPRING" }),
    premiere: (ctx) => purchase(ctx, { customer: 208, show: 14, seats: ["B7"], code: "SPRING" }),
    limit: (ctx) => purchase(ctx, { customer: 208, show: 12, seats: ["E1", "E2", "E3"], code: null }),
    presale,
  },
};
