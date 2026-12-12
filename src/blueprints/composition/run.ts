import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import { blueprint } from "./blueprint";
import {
  ComposedOrder,
  LIMIT,
  MEMBER_PERCENT,
  MemberPrice,
  MemberPricing,
  OnlineMemberOrder,
  OnlineOrder,
  Order,
  Refused,
  SeatLimit,
  SeatLimitRule,
  StandardPricing,
  Trace,
  dispatch,
  money,
  pieceOf,
  seatText,
  walk,
  type Sellable,
  type Step,
} from "./model";

type Variant = "inherit" | "wrap" | "parts";

interface Setup {
  member: boolean;
  oneStep: boolean;
  id: number;
}

const MS = 150;

function build(v: Variant, t: Trace, s: Setup): Sellable {
  if (v === "inherit") return s.member ? new OnlineMemberOrder(s.id, t, s.oneStep) : new OnlineOrder(s.id, t, s.oneStep);
  if (v === "wrap") {
    const limited = new SeatLimit(new Order(s.id, t, s.oneStep), t);
    return s.member ? new MemberPrice(limited, t) : limited;
  }
  return new ComposedOrder(s.id, [new SeatLimitRule(LIMIT)], s.member ? new MemberPricing(MEMBER_PERCENT) : new StandardPricing(), t, s.oneStep);
}

function add(v: Variant, t: Trace, o: Sellable, seats: readonly string[], text = `add ${seatText(seats)}`): boolean {
  const entry = pieceOf(o);
  if (v === "inherit") dispatch(t, o, "checkout", "addAll", text);
  else t.hop("checkout", entry, text, "write");
  try {
    o.addAll(seats);
    return true;
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    t.hop(entry, "checkout", e.message, "fail");
    t.mark("checkout", `${o.id}: ${o.seats.length} seats, refused`, "fail");
    return false;
  }
}

function total(v: Variant, t: Trace, o: Sellable): number {
  if (v === "inherit") {
    const at = dispatch(t, o, "checkout", "total", "total", "read");
    const value = o.total();
    walk(t, o, at, "checkout", money(value), "ok");
    return value;
  }
  const entry = pieceOf(o);
  t.hop("checkout", entry, "total", "read");
  const value = o.total();
  t.hop(entry, "checkout", money(value), "ok");
  return value;
}

function done(t: Trace, o: Sellable, value: number, tone: Tone = "ok"): void {
  t.mark("checkout", `${o.id}: ${o.seats.length} seats, ${money(value)}`, tone);
}

const SEATS4 = ["B7", "B8", "B9", "B10"];
const SEATS8 = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"];

function four(v: Variant): Step[] {
  const t = new Trace();
  const o = build(v, t, { member: true, oneStep: false, id: 1041 });
  if (add(v, t, o, SEATS4)) done(t, o, total(v, t, o));
  return t.steps;
}

function eight(v: Variant, oneStep: boolean): Step[] {
  const t = new Trace();
  if (oneStep) t.note("Order now adds a batch in one step", "event");
  const o = build(v, t, { member: false, oneStep, id: 1041 });
  if (!add(v, t, o, SEATS8)) return t.steps;
  if (o.seats.length > LIMIT) t.note(`${o.seats.length} seats accepted, limit is ${LIMIT}`, "fail");
  done(t, o, total(v, t, o), o.seats.length > LIMIT ? "fail" : "ok");
  return t.steps;
}

function join(v: Variant): Step[] {
  const t = new Trace();
  const guest = build(v, t, { member: false, oneStep: false, id: 1041 });
  const before = t.quietly(() => {
    guest.addAll(SEATS4);
    return guest.total();
  });
  t.note(`order ${guest.id}: ${seatText(guest.seats)}, ${money(before)}`, "read");
  t.mark("checkout", `${guest.id}: ${guest.seats.length} seats, ${money(before)}`, "read");
  t.note("buyer signs in as a member", "event");

  if (v === "inherit") {
    const next = new OnlineMemberOrder(guest.id + 1, t);
    t.note(`Online order ${guest.id} can't change its class`, "fail");
    if (!add(v, t, next, guest.seats, `new order ${next.id}, copy ${seatText(guest.seats)}`)) return t.steps;
    done(t, next, total(v, t, next));
    t.note(`order ${guest.id} dropped, references move to ${next.id}`, "write");
    return t.steps;
  }

  if (v === "wrap") {
    const wrapped = new MemberPrice(guest, t);
    t.hop("checkout", "member", `wrap order ${guest.id} in Member price`, "write");
    t.hop("member", pieceOf(guest), `wraps order ${guest.id}`, "write");
    done(t, wrapped, total(v, t, wrapped));
    return t.steps;
  }

  const order = guest as ComposedOrder;
  t.hop("checkout", "order", "use Member price", "write");
  order.use(new MemberPricing(MEMBER_PERCENT));
  done(t, order, total(v, t, order));
  return t.steps;
}

function arrowsOf(variant: string): Map<string, string> {
  const v = blueprint.variants.find((x) => x.id === variant);
  const map = new Map<string, string>();
  if (!v) return map;
  for (const a of blueprint.arrows) if (v.arrows.includes(a.id)) map.set(`${a.from}>${a.to}`, a.id);
  return map;
}

async function replay(ctx: RunContext, steps: readonly Step[]): Promise<void> {
  const arrows = arrowsOf(ctx.variant);
  for (const s of steps) {
    if (s.kind === "note") ctx.note(s.text, s.tone);
    else if (s.kind === "mark") ctx.mark(s.piece, s.text, s.tone);
    else {
      const forward = arrows.get(`${s.from}>${s.to}`);
      const id = forward ?? arrows.get(`${s.to}>${s.from}`);
      if (!id) throw new Error(`No arrow between ${s.from} and ${s.to} in ${ctx.variant}`);
      await ctx.hop(id, s.text, { back: !forward, tone: s.tone, ms: MS });
    }
  }
}

function scenario(make: (v: Variant) => Step[]) {
  return async (ctx: RunContext): Promise<void> => {
    ctx.mark("checkout", "");
    ctx.mark("order", "");
    await replay(ctx, make(ctx.variant as Variant));
  };
}

export const runtime: BlueprintRuntime = {
  scenarios: {
    four: scenario(four),
    eight: scenario((v) => eight(v, false)),
    change: scenario((v) => eight(v, true)),
    join: scenario(join),
  },
};
