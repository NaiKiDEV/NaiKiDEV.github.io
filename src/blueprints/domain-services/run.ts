import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import { Desk, VARIANTS, type Purchase, type Variant } from "./desk";
import {
  LIMIT,
  LIST_SQL,
  Money,
  Order,
  POLICIES,
  conditions,
  customerRows,
  discountWithBranch,
  eligibility,
  eligible,
  listedByHand,
  ordersHeld,
  toQuery,
  type Candidate,
  type Customer,
  type Discount,
  type Evaluation,
  type PromoCode,
  type Show,
  type Verdict,
} from "./model";
import { view } from "./view";

const desks = new Map<Variant, Desk>(VARIANTS.map((v) => [v, new Desk(v, null)]));

const MS = 290;

interface Asked {
  readonly question: string;
  readonly answer: string;
  readonly ask?: string;
  readonly say?: string;
  readonly tone?: Tone;
  readonly answerTone?: Tone;
}

async function ask(ctx: RunContext, arrow: string, a: Asked): Promise<void> {
  const tone = a.tone ?? "read";
  await ctx.hop(arrow, a.question, { ms: MS, tone, carry: a.ask ?? a.question });
  await ctx.hop(arrow, a.answer, { back: true, ms: MS, tone: a.answerTone ?? tone, carry: a.say ?? a.answer });
}

const seatList = (seats: readonly string[]): string => seats.join(", ");
const tickets = (n: number): string => (n === 1 ? "1 ticket" : `${n} tickets`);
const stageText = (show: Show): string => (show.stage === "general" ? "general sale" : "presale");
const memberText = (c: Customer): string => (c.member ? "member" : "not a member");

function codeAnswer(d: Discount, code: PromoCode): string {
  return d.codeState === "expired" ? "expired" : `${code.percent}% is ${d.code}`;
}

function begin(ctx: RunContext, purchase: Purchase | null, show?: number): Desk {
  const v = ctx.variant as Variant;
  const desk = new Desk(v, purchase, show);
  desks.set(v, desk);
  for (const piece of ["client", "pricing", "elig", "order", "repos"]) ctx.mark(piece, "");
  return desk;
}

async function refuse(ctx: RunContext, verdict: Verdict): Promise<void> {
  const text = verdict.open ? `refused, ${tickets(verdict.after)} over the limit of ${LIMIT}` : "refused, presale is for members";
  await ctx.hop("c-client-booking", text, { back: true, ms: MS, tone: "fail", carry: "refused" });
  ctx.mark("client", verdict.open ? `refused, ${verdict.after} is over ${LIMIT}` : "refused, members only", "fail");
}

function decide(ctx: RunContext, desk: Desk, verdict: Verdict): void {
  desk.allowed = verdict.ok;
  if (desk.variant === "policy") return;
  const text = desk.variant === "spec" ? (verdict.ok ? "yes" : "no") : verdict.ok ? "allowed" : "refused";
  ctx.mark("elig", text, verdict.ok ? "ok" : "fail");
}

const checkText = (v: Verdict): string => `${v.ok ? "allowed" : "refused"}, ${v.after} of ${LIMIT} tickets`;

async function finish(ctx: RunContext, desk: Desk, order: Order): Promise<void> {
  await ask(ctx, "c-booking-repos", { question: `save order ${order.id}`, answer: "saved", tone: "write" });
  desk.w.orders.push({ id: order.id, customer: order.customer, show: order.show, seats: order.seats });
  desk.saved = true;
  desk.did("save", "saved");
  await ask(ctx, "c-booking-pay", { question: `charge ${order.total}`, answer: "paid", tone: "write", answerTone: "ok" });
  desk.did("charge", `${order.total}, paid`);
  const text = `order ${order.id}, ${order.total}`;
  await ctx.hop("c-client-booking", text, { back: true, ms: MS, tone: "ok", carry: text });
  ctx.mark("client", text, "ok");
}

async function place(ctx: RunContext, desk: Desk, total: Money): Promise<Order> {
  const { seats } = desk.purchase!;
  const order = Order.place(desk.w.nextOrder++, desk.customer.id, desk.show.id, seats, total);
  await ctx.hop("c-booking-order", `place ${seatList(seats)} for ${desk.customer.id} at ${total}`, { ms: MS, tone: "write", carry: `${seatList(seats)} at ${total}` });
  desk.order = order;
  await ctx.hop("c-booking-order", `order ${order.id}`, { back: true, ms: MS, tone: "write", carry: `order ${order.id}` });
  desk.did("place", `order ${order.id}`);
  return order;
}

const loadText = (p: Purchase): string => `performance ${p.show}, customer ${p.customer}${p.code ? `, ${p.code}` : ""}`;

async function loadAll(ctx: RunContext, desk: Desk): Promise<void> {
  const p = desk.purchase!;
  await ctx.hop("c-booking-repos", `load ${loadText(p)}, tickets held`, { ms: MS, tone: "read", carry: `load ${p.show}, ${p.customer}${p.code ? `, ${p.code}` : ""}` });
  const held = desk.count();
  await ctx.hop("c-booking-repos", `loaded, ${held} tickets held`, { back: true, ms: MS, tone: "read", carry: `${held} held` });
  desk.did("load", `${loadText(p)}, ${held} held`);
  desk.wanted = p.seats.length;
}

async function readStage(ctx: RunContext, desk: Desk, from: string): Promise<void> {
  await ask(ctx, `c-${from}-show`, { question: "sale stage?", answer: stageText(desk.show) });
  desk.facts.add("stage");
  await ask(ctx, `c-${from}-customer`, { question: "member?", answer: memberText(desk.customer) });
  desk.facts.add("member");
}

async function priceHere(ctx: RunContext, desk: Desk, from: string): Promise<Money> {
  const { show, customer, code } = desk;
  let total = Money.zero();
  for (const seat of desk.purchase!.seats) {
    const base = show.priceOf(seat);
    await ask(ctx, `c-${from}-show`, { question: `price of ${seat}?`, answer: `${show.zoneOf(seat)}, ${base}`, say: `${base}` });
    desk.facts.add("price");
    if (show.discounts === "premiere") desk.facts.add("discounts");
    desk.price = { seat, base, discount: null };
    if (from === "pricing") {
      await ask(ctx, "c-pricing-customer", { question: "member?", answer: customer.member ? "yes" : "no" });
      desk.facts.add("member");
    }
    const d = discountWithBranch(show, base, customer, code);
    if (code && d.codeState !== "refused") {
      await ask(ctx, `c-${from}-promo`, { question: `discount on ${base}?`, answer: codeAnswer(d, code), say: `${d.code}` });
      desk.facts.add("percent");
      desk.facts.add("until");
    }
    desk.price.discount = d;
    total = total.plus(base.minus(d.total));
    await ctx.wait(MS);
  }
  return total;
}

async function useCase(ctx: RunContext, desk: Desk): Promise<void> {
  await loadAll(ctx, desk);
  await readStage(ctx, desk, "booking");
  const verdict = eligibility(desk.show, desk.customer, desk.held!, desk.wanted!);
  decide(ctx, desk, verdict);
  desk.did("check", checkText(verdict), verdict.ok ? "done" : "failed");
  await ctx.wait(MS);
  if (!verdict.ok) return refuse(ctx, verdict);
  const total = await priceHere(ctx, desk, "booking");
  desk.did("price", `${total}`);
  await finish(ctx, desk, await place(ctx, desk, total));
}

async function entity(ctx: RunContext, desk: Desk): Promise<void> {
  const p = desk.purchase!;
  await ask(ctx, "c-booking-repos", { question: `load ${loadText(p)}`, answer: "loaded", ask: `load ${p.show}, ${p.customer}${p.code ? `, ${p.code}` : ""}` });
  desk.did("load", loadText(p));
  await ctx.hop("c-booking-order", `new order for ${p.customer}: ${seatList(p.seats)}${p.code ? `, ${p.code}` : ""}`, { ms: MS, tone: "write", carry: `new Order, ${seatList(p.seats)}` });
  desk.wanted = p.seats.length;
  await readStage(ctx, desk, "order");
  await ctx.hop("c-order-repos", `tickets of ${p.customer} for performance ${p.show}`, { ms: MS, tone: "read", carry: `tickets of ${p.customer}?` });
  const held = desk.count();
  await ctx.hop("c-order-repos", `${held} in ${ordersHeld(desk.w, p.customer, p.show)} orders`, { back: true, ms: MS, tone: "read", carry: `${held} held` });
  const verdict = eligibility(desk.show, desk.customer, held, desk.wanted);
  decide(ctx, desk, verdict);
  await ctx.wait(MS);
  if (!verdict.ok) {
    await ctx.hop("c-booking-order", "refused", { back: true, ms: MS, tone: "fail", carry: "refused" });
    desk.did("order", checkText(verdict), "failed");
    return refuse(ctx, verdict);
  }
  const total = await priceHere(ctx, desk, "order");
  const order = Order.place(desk.w.nextOrder++, desk.customer.id, desk.show.id, p.seats, total);
  desk.order = order;
  await ctx.hop("c-booking-order", `order ${order.id}, ${order.total}`, { back: true, ms: MS, tone: "write", carry: `order ${order.id}` });
  desk.did("order", `order ${order.id}, ${order.total}`);
  await finish(ctx, desk, order);
}

function reply(ev: Evaluation, c: Candidate): string {
  const { piece } = ev.spec;
  if (piece === "within") return `${c.held + c.wanted} of ${LIMIT}`;
  if (piece === "sale") return ev.ok ? "open" : "closed";
  return ev.ok ? "yes" : "no";
}

function skip(desk: Desk, ev: Evaluation): void {
  for (const s of ev.skipped) {
    desk.answers.set(s.piece, { text: "not checked", ok: null });
    if (s.piece === "sale") for (const piece of ["general", "presale"]) desk.answers.set(piece, { text: "not checked", ok: null });
  }
}

async function walk(ctx: RunContext, desk: Desk, ev: Evaluation, c: Candidate): Promise<void> {
  for (const part of ev.parts) {
    const arrow = `c-${ev.spec.piece}-${part.spec.piece}`;
    await ctx.hop(arrow, `${part.spec.name}?`, { ms: MS, tone: "read", carry: `${part.spec.name}?` });
    if (part.parts.length > 0) await walk(ctx, desk, part, c);
    else await ctx.wait(MS / 2);
    desk.answers.set(part.spec.piece, { text: reply(part, c), ok: part.ok });
    if (part.spec.piece === "general" || part.spec.piece === "presale") desk.facts.add("stage");
    if (part.spec.piece === "presale") desk.facts.add("member");
    await ctx.hop(arrow, part.ok ? "yes" : "no", { back: true, ms: MS, tone: part.ok ? "ok" : "fail", carry: part.ok ? "yes" : "no" });
  }
  skip(desk, ev);
}

async function check(ctx: RunContext, desk: Desk): Promise<Verdict> {
  const verdict = eligibility(desk.show, desk.customer, desk.held!, desk.wanted!);
  const label = `${desk.customer.id}, performance ${desk.show.id}: holds ${desk.held}, wants ${desk.wanted}`;
  await ctx.hop("c-booking-elig", label, { ms: MS, tone: "read", carry: `holds ${desk.held}, wants ${desk.wanted}` });
  desk.checked = true;
  if (desk.variant === "spec") {
    const candidate = { show: desk.show, customer: desk.customer, held: desk.held!, wanted: desk.wanted! };
    await walk(ctx, desk, eligible.evaluate(candidate), candidate);
  } else {
    desk.facts.add("stage");
    desk.facts.add("member");
    await ctx.wait(MS);
  }
  decide(ctx, desk, verdict);
  await ctx.hop("c-booking-elig", checkText(verdict), { back: true, ms: MS, tone: verdict.ok ? "ok" : "fail", carry: verdict.ok ? "allowed" : "refused" });
  desk.did("check", checkText(verdict), verdict.ok ? "done" : "failed");
  return verdict;
}

async function priceByPolicy(ctx: RunContext, desk: Desk): Promise<Money> {
  const { show, customer, code } = desk;
  const policy = POLICIES[show.discounts];
  const impl = policy.kind === "premiere" ? "prem" : "std";
  let total = Money.zero();
  for (const seat of desk.purchase!.seats) {
    const base = show.priceOf(seat);
    const d = policy.discount(base, customer, code, show.date);
    await ask(ctx, "c-pricing-show", { question: `price and policy of ${seat}?`, answer: `${base}, ${policy.name.toLowerCase()}`, ask: `price of ${seat}?`, say: `${base}, ${policy.kind}` });
    desk.facts.add("price");
    desk.facts.add("discounts");
    desk.price = { seat, base, discount: null };
    await ctx.hop("c-pricing-policy", `discount on ${base}`, { ms: MS, tone: "read", carry: `discount on ${base}?` });
    await ctx.hop(`c-policy-${impl}`, `discount on ${base}`, { ms: MS, tone: "read", carry: `discount on ${base}?` });
    await ask(ctx, `c-${impl}-customer`, { question: "member?", answer: customer.member ? "yes" : "no" });
    desk.facts.add("member");
    if (code && d.codeState !== "refused") {
      await ask(ctx, "c-std-promo", { question: `discount on ${base}?`, answer: codeAnswer(d, code), say: `${d.code}` });
      desk.facts.add("percent");
      desk.facts.add("until");
    }
    desk.price.discount = d;
    await ctx.wait(MS);
    await ctx.hop(`c-policy-${impl}`, `${d.total} off`, { back: true, ms: MS, tone: "ok", carry: `${d.total} off` });
    await ctx.hop("c-pricing-policy", `${d.total} off`, { back: true, ms: MS, tone: "ok", carry: `${d.total} off` });
    total = total.plus(base.minus(d.total));
  }
  return total;
}

async function withServices(ctx: RunContext, desk: Desk): Promise<void> {
  const p = desk.purchase!;
  await loadAll(ctx, desk);
  const verdict = await check(ctx, desk);
  if (!verdict.ok) return refuse(ctx, verdict);
  await ctx.hop("c-booking-pricing", `price ${seatList(p.seats)} for ${p.customer}${p.code ? `, ${p.code}` : ""}`, { ms: MS, tone: "read", carry: `price of ${seatList(p.seats)}?` });
  const total = desk.variant === "policy" ? await priceByPolicy(ctx, desk) : await priceHere(ctx, desk, "pricing");
  await ctx.hop("c-booking-pricing", `${total}`, { back: true, ms: MS, tone: "ok", carry: `${total}` });
  desk.did("price", `${total}`);
  await finish(ctx, desk, await place(ctx, desk, total));
}

async function purchase(ctx: RunContext, p: Purchase): Promise<void> {
  const desk = begin(ctx, p);
  const label = `customer ${p.customer} buys ${seatList(p.seats)} for performance ${p.show}${p.code ? ` with ${p.code}` : ""}`;
  await ctx.hop("c-client-booking", label, { ms: MS, tone: "write", carry: `buy ${seatList(p.seats)}${p.code ? `, ${p.code}` : ""}` });
  if (desk.variant === "use-case") return useCase(ctx, desk);
  if (desk.variant === "entity") return entity(ctx, desk);
  return withServices(ctx, desk);
}

async function presale(ctx: RunContext): Promise<void> {
  const desk = begin(ctx, null, 14);
  const { w, show, variant } = desk;
  const rows = customerRows(w, show);
  const services = variant === "service" || variant === "policy";
  desk.plan(services ? ["load", "check", "answer"] : ["query", "answer"]);
  await ctx.hop("c-client-booking", `customers who may buy for performance ${show.id}`, { ms: MS, tone: "read", carry: "who may buy?" });
  const listed = (test: (row: (typeof rows)[number]) => boolean): void => {
    desk.list = rows.map((r) => ({ ...r, ok: test(r) }));
  };
  if (variant === "use-case" || variant === "entity") {
    await ctx.hop("c-booking-repos", `query written for this list, performance ${show.id}`, { ms: MS, tone: "read", carry: "SELECT customer" });
    desk.query = conditions(LIST_SQL);
    await ctx.wait(MS);
    listed(listedByHand);
    desk.did("query", "limit and presale rule, written again as SQL");
  } else if (variant === "spec") {
    await ctx.hop("c-booking-repos", `customers matching Eligible for performance ${show.id}`, { ms: MS, tone: "read", carry: "matching(eligible)" });
    await ctx.hop("c-repos-elig", "as SQL", { ms: MS, tone: "read", carry: "as SQL?" });
    const query = toQuery(eligible, 1);
    desk.checked = true;
    for (const [i, piece] of ["within", "general", "presale"].entries()) desk.answers.set(piece, { text: query.parts[i]!.sql, ok: null });
    desk.answers.set("sale", { text: "OR", ok: null });
    await ctx.wait(MS);
    await ctx.hop("c-repos-elig", `one WHERE clause, ${query.parts.length} conditions`, { back: true, ms: MS, tone: "read", carry: `${query.parts.length} conditions` });
    desk.query = conditions(query.sql);
    await ctx.wait(MS);
    listed(query.test);
    desk.did("query", "customers matching Eligible");
  } else {
    await ctx.hop("c-booking-repos", `customers and tickets for performance ${show.id}`, { ms: MS, tone: "read", carry: "all customers" });
    desk.list = rows.map((r) => ({ ...r, ok: null }));
    desk.listed = true;
    await ctx.hop("c-booking-repos", `${rows.length} customers`, { back: true, ms: MS, tone: "read", carry: `${rows.length} customers` });
    desk.did("load", `${rows.length} customers and their tickets`);
    await ctx.hop("c-booking-elig", `check ${rows.length} customers, 1 ticket each`, { ms: MS, tone: "read", carry: `${rows.length} customers` });
    desk.checked = true;
    desk.facts.add("stage");
    desk.facts.add("member");
    for (const row of desk.list) {
      row.ok = eligibility(show, w.customers.get(row.customer)!, row.tickets, 1).ok;
      await ctx.wait(MS / 2);
    }
  }
  const picked = desk.list!.filter((r) => r.ok).map((r) => r.customer);
  const text = picked.join(", ");
  if (services) {
    await ctx.hop("c-booking-elig", `${text} eligible`, { back: true, ms: MS, tone: "ok", carry: text });
    desk.did("check", `${picked.length} of ${rows.length} eligible`);
  } else await ctx.hop("c-booking-repos", text, { back: true, ms: MS, tone: "read", carry: text });
  desk.did("answer", text);
  await ctx.hop("c-client-booking", text, { back: true, ms: MS, tone: "ok", carry: text });
  ctx.mark("client", `${text} may buy`, "ok");
}

export const runtime: BlueprintRuntime = {
  scenarios: {
    price: (ctx) => purchase(ctx, { customer: 208, show: 12, seats: ["B7"], code: "SPRING" }),
    premiere: (ctx) => purchase(ctx, { customer: 208, show: 14, seats: ["B7"], code: "SPRING" }),
    limit: (ctx) => purchase(ctx, { customer: 208, show: 12, seats: ["E1", "E2", "E3"], code: null }),
    presale,
  },
  view: (variant) => view(desks.get(variant as Variant) ?? new Desk(variant as Variant, null)),
};
