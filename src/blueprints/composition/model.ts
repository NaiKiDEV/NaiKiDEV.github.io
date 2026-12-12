import type { Tone } from "../kit/types";

export const LIMIT = 6;
export const MEMBER_PERCENT = 10;
export const SEAT_PRICE = 4500;

export type Step =
  | { kind: "hop"; from: string; to: string; text: string; tone: Tone }
  | { kind: "note"; text: string; tone: Tone }
  | { kind: "mark"; piece: string; text: string; tone?: Tone };

export class Trace {
  readonly steps: Step[] = [];
  private muted = false;

  hop(from: string, to: string, text: string, tone: Tone = "write"): void {
    if (!this.muted && from !== to) this.steps.push({ kind: "hop", from, to, text, tone });
  }

  note(text: string, tone: Tone = "write"): void {
    if (!this.muted) this.steps.push({ kind: "note", text, tone });
  }

  mark(piece: string, text: string, tone?: Tone): void {
    this.steps.push({ kind: "mark", piece, text, tone });
  }

  quietly<T>(fn: () => T): T {
    this.muted = true;
    try {
      return fn();
    } finally {
      this.muted = false;
    }
  }
}

export class Refused extends Error {}

export const money = (cents: number): string => (cents / 100).toFixed(2);

export const seatText = (seats: readonly string[]): string =>
  seats.length > 2 ? `${seats[0]} to ${seats[seats.length - 1]}` : seats.join(" and ");

export const discount = (cents: number, percent: number): number => cents - Math.round((cents * percent) / 100);

export interface Sellable {
  readonly id: number;
  readonly seats: readonly string[];
  add(seat: string): void;
  addAll(seats: readonly string[]): void;
  total(): number;
}

const PIECES = new Map<object, string>();

export function pieceOf(obj: object): string {
  const piece = PIECES.get(Object.getPrototypeOf(obj) as object);
  if (!piece) throw new Error("Object has no piece");
  return piece;
}

function chainOf(obj: object): string[] {
  const out: string[] = [];
  let proto = Object.getPrototypeOf(obj) as object | null;
  while (proto && PIECES.has(proto)) {
    out.push(PIECES.get(proto)!);
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  return out;
}

function definer(obj: object, method: string, from = 0): string {
  let proto = Object.getPrototypeOf(obj) as object | null;
  let at = 0;
  while (proto && PIECES.has(proto)) {
    if (at >= from && Object.prototype.hasOwnProperty.call(proto, method)) return PIECES.get(proto)!;
    proto = Object.getPrototypeOf(proto) as object | null;
    at++;
  }
  throw new Error(`No class defines ${method}`);
}

export function walk(t: Trace, obj: object, from: string, to: string, text: string, tone: Tone = "write", tag = false): void {
  const chain = chainOf(obj);
  const node = (i: number): string => (i < 0 ? "checkout" : chain[i]!);
  const index = (piece: string): number => {
    if (piece === "checkout") return -1;
    const at = chain.indexOf(piece);
    if (at < 0) throw new Error(`${piece} is not in the chain`);
    return at;
  };
  let i = index(from);
  const end = index(to);
  while (i !== end) {
    const next = i < end ? i + 1 : i - 1;
    const suffix = !tag || i < 0 ? "" : next > i ? ", inherited" : ", overridden";
    t.hop(node(i), node(next), `${text}${suffix}`, tone);
    i = next;
  }
}

export function dispatch(t: Trace, obj: object, at: string, method: string, text: string, tone: Tone = "write"): string {
  const target = definer(obj, method);
  walk(t, obj, at, target, text, tone, true);
  return target;
}

function superTarget(obj: object, at: string, method: string): string {
  return definer(obj, method, chainOf(obj).indexOf(at) + 1);
}

export class Order implements Sellable {
  readonly seats: string[] = [];

  constructor(
    readonly id: number,
    protected readonly t: Trace,
    private readonly oneStep = false,
  ) {}

  add(seat: string): void {
    this.seats.push(seat);
    this.t.mark("order", `${this.id}: ${this.seats.length} seats`, "write");
  }

  addAll(seats: readonly string[]): void {
    if (this.oneStep) {
      this.seats.push(...seats);
      this.t.note(`Order: ${seatText(seats)} added in one step`, "write");
      this.t.mark("order", `${this.id}: ${this.seats.length} seats`, "write");
      return;
    }
    for (const seat of seats) {
      dispatch(this.t, this, "order", "add", `add ${seat}`);
      this.add(seat);
    }
  }

  total(): number {
    return this.seats.length * SEAT_PRICE;
  }
}

export class OnlineOrder extends Order {
  override add(seat: string): void {
    const n = this.seats.length + 1;
    if (n > LIMIT) {
      this.t.note(`Online order: ${seat} would be seat ${n} of ${LIMIT}, refused`, "fail");
      throw new Refused(`refused at ${seat}, ${this.seats.length} seats kept`);
    }
    this.t.hop("online", "order", `${seat} is seat ${n} of ${LIMIT}, store it`, "write");
    super.add(seat);
  }
}

export class MemberOrder extends Order {
  override total(): number {
    walk(this.t, this, "member", superTarget(this, "member", "total"), "subtotal", "read");
    const sub = super.total();
    walk(this.t, this, superTarget(this, "member", "total"), "member", money(sub), "read");
    const total = discount(sub, MEMBER_PERCENT);
    this.t.note(`Member order: ${MEMBER_PERCENT}% off ${money(sub)} is ${money(total)}`, "write");
    return total;
  }
}

export class OnlineMemberOrder extends OnlineOrder {
  override total(): number {
    const base = superTarget(this, "onlineMember", "total");
    walk(this.t, this, "onlineMember", base, "subtotal", "read");
    const sub = super.total();
    walk(this.t, this, base, "onlineMember", money(sub), "read");
    const total = discount(sub, MEMBER_PERCENT);
    this.t.note(`Online member order: ${MEMBER_PERCENT}% off ${money(sub)} is ${money(total)}, code copied from Member order`, "write");
    return total;
  }
}

export class SeatLimit implements Sellable {
  constructor(
    private readonly inner: Sellable,
    private readonly t: Trace,
  ) {}

  get id(): number {
    return this.inner.id;
  }

  get seats(): readonly string[] {
    return this.inner.seats;
  }

  add(seat: string): void {
    this.check([seat]);
    this.t.hop("online", pieceOf(this.inner), `add ${seat}`, "write");
    this.inner.add(seat);
  }

  addAll(seats: readonly string[]): void {
    this.check(seats);
    this.t.hop("online", pieceOf(this.inner), `add ${seatText(seats)}`, "write");
    this.inner.addAll(seats);
  }

  total(): number {
    const to = pieceOf(this.inner);
    this.t.hop("online", to, "total", "read");
    const total = this.inner.total();
    this.t.hop(to, "online", money(total), "read");
    return total;
  }

  private check(seats: readonly string[]): void {
    const held = this.seats.length;
    const after = held + seats.length;
    if (after > LIMIT) {
      this.t.note(`Seat limit: ${held} + ${seats.length} is ${after} of ${LIMIT}, refused`, "fail");
      throw new Refused(`refused, ${held} seats kept`);
    }
    this.t.note(`Seat limit: ${held} + ${seats.length} is ${after} of ${LIMIT}, allowed`, "ok");
  }
}

export class MemberPrice implements Sellable {
  constructor(
    private readonly inner: Sellable,
    private readonly t: Trace,
  ) {}

  get id(): number {
    return this.inner.id;
  }

  get seats(): readonly string[] {
    return this.inner.seats;
  }

  add(seat: string): void {
    this.t.hop("member", pieceOf(this.inner), `add ${seat}`, "write");
    this.inner.add(seat);
  }

  addAll(seats: readonly string[]): void {
    this.t.hop("member", pieceOf(this.inner), `add ${seatText(seats)}`, "write");
    this.inner.addAll(seats);
  }

  total(): number {
    const to = pieceOf(this.inner);
    this.t.hop("member", to, "total", "read");
    const sub = this.inner.total();
    this.t.hop(to, "member", money(sub), "read");
    const total = discount(sub, MEMBER_PERCENT);
    this.t.note(`Member price: ${MEMBER_PERCENT}% off ${money(sub)} is ${money(total)}`, "write");
    return total;
  }
}

export interface SeatRule {
  allows(held: number, adding: number): boolean;
}

export interface Pricing {
  total(subtotal: number): number;
}

export class SeatLimitRule implements SeatRule {
  constructor(readonly max: number) {}

  allows(held: number, adding: number): boolean {
    return held + adding <= this.max;
  }
}

export class StandardPricing implements Pricing {
  total(subtotal: number): number {
    return subtotal;
  }
}

export class MemberPricing implements Pricing {
  constructor(readonly percent: number) {}

  total(subtotal: number): number {
    return discount(subtotal, this.percent);
  }
}

export class ComposedOrder implements Sellable {
  readonly seats: string[] = [];

  constructor(
    readonly id: number,
    private readonly rules: readonly SeatRule[],
    private pricing: Pricing,
    private readonly t: Trace,
    private readonly oneStep = false,
  ) {}

  add(seat: string): void {
    this.addAll([seat]);
  }

  addAll(seats: readonly string[]): void {
    const held = this.seats.length;
    for (const rule of this.rules) {
      const piece = pieceOf(rule);
      this.t.hop("order", "rule", `${held} held, add ${seats.length}?`, "read");
      this.t.hop("rule", piece, `${held} held, add ${seats.length}?`, "read");
      const ok = rule.allows(held, seats.length);
      const answer = ok ? "allowed" : `refused, over ${rule instanceof SeatLimitRule ? rule.max : "the limit"}`;
      this.t.hop(piece, "rule", answer, ok ? "ok" : "fail");
      this.t.hop("rule", "order", answer, ok ? "ok" : "fail");
      if (!ok) throw new Refused(`refused, ${held} seats kept`);
    }
    if (this.oneStep) {
      this.seats.push(...seats);
      this.t.note(`Order: ${seatText(seats)} added in one step`, "write");
    } else {
      for (const seat of seats) this.seats.push(seat);
    }
    this.t.mark("order", `${this.id}: ${this.seats.length} seats`, "write");
  }

  use(pricing: Pricing): void {
    this.pricing = pricing;
  }

  total(): number {
    const sub = this.seats.length * SEAT_PRICE;
    const piece = pieceOf(this.pricing);
    this.t.hop("order", "pricing", `price ${money(sub)}`, "read");
    this.t.hop("pricing", piece, `price ${money(sub)}`, "read");
    const total = this.pricing.total(sub);
    this.t.hop(piece, "pricing", money(total), "read");
    this.t.hop("pricing", "order", money(total), "read");
    return total;
  }
}

PIECES.set(Order.prototype, "order");
PIECES.set(OnlineOrder.prototype, "online");
PIECES.set(MemberOrder.prototype, "member");
PIECES.set(OnlineMemberOrder.prototype, "onlineMember");
PIECES.set(SeatLimit.prototype, "online");
PIECES.set(MemberPrice.prototype, "member");
PIECES.set(ComposedOrder.prototype, "order");
PIECES.set(SeatLimitRule.prototype, "online");
PIECES.set(StandardPricing.prototype, "standard");
PIECES.set(MemberPricing.prototype, "member");
