export const LIMIT = 8;
export const MAX_SEATS = 6;
export const MEMBER_PERCENT = 10;

export class Money {
  private constructor(readonly cents: number) {}

  static of(text: string): Money {
    return new Money(Math.round(Number(text) * 100));
  }

  static zero(): Money {
    return new Money(0);
  }

  plus(other: Money): Money {
    return new Money(this.cents + other.cents);
  }

  minus(other: Money): Money {
    return new Money(this.cents - other.cents);
  }

  percent(p: number): Money {
    return new Money(Math.round((this.cents * p) / 100));
  }

  min(other: Money): Money {
    return this.cents <= other.cents ? this : other;
  }

  isZero(): boolean {
    return this.cents === 0;
  }

  toString(): string {
    return (this.cents / 100).toFixed(2);
  }
}

export type Zone = "stalls" | "circle";
export type Stage = "general" | "presale";
export type DiscountKind = "standard" | "premiere";

const STALLS = "ABCDEFGH";

export class Show {
  constructor(
    readonly id: number,
    readonly date: string,
    readonly stage: Stage,
    readonly discounts: DiscountKind,
    private readonly prices: Readonly<Record<Zone, Money>>,
  ) {}

  zoneOf(seat: string): Zone {
    return STALLS.includes(seat[0] ?? "") ? "stalls" : "circle";
  }

  priceOf(seat: string): Money {
    return this.prices[this.zoneOf(seat)];
  }
}

export class Customer {
  constructor(
    readonly id: number,
    readonly member: boolean,
  ) {}
}

export class PromoCode {
  constructor(
    readonly code: string,
    readonly percent: number,
    readonly until: string,
  ) {}

  validOn(date: string): boolean {
    return date <= this.until;
  }

  discountOn(base: Money): Money {
    return base.percent(this.percent);
  }
}

export class Order {
  private constructor(
    readonly id: number,
    readonly customer: number,
    readonly show: number,
    readonly seats: readonly string[],
    readonly total: Money,
  ) {}

  static place(id: number, customer: number, show: number, seats: readonly string[], total: Money): Order {
    if (seats.length > MAX_SEATS) throw new Error(`${seats.length} seats in one order, at most ${MAX_SEATS}`);
    return new Order(id, customer, show, seats, total);
  }
}

export type CodeState = "none" | "applied" | "expired" | "refused";

export interface Discount {
  member: Money;
  code: Money;
  codeState: CodeState;
  cap: Money;
  total: Money;
}

function codeDiscount(base: Money, code: PromoCode | null, date: string): { amount: Money; state: CodeState } {
  if (!code) return { amount: Money.zero(), state: "none" };
  if (!code.validOn(date)) return { amount: Money.zero(), state: "expired" };
  return { amount: code.discountOn(base), state: "applied" };
}

export function discountWithBranch(show: Show, base: Money, customer: Customer, code: PromoCode | null): Discount {
  const member = customer.member ? base.percent(MEMBER_PERCENT) : Money.zero();
  if (show.discounts === "premiere") {
    const cap = base.percent(10);
    return { member, code: Money.zero(), codeState: code ? "refused" : "none", cap, total: member.min(cap) };
  }
  const c = codeDiscount(base, code, show.date);
  const cap = base.percent(20);
  return { member, code: c.amount, codeState: c.state, cap, total: member.plus(c.amount).min(cap) };
}

export interface DiscountPolicy {
  readonly kind: DiscountKind;
  readonly name: string;
  discount(base: Money, customer: Customer, code: PromoCode | null, date: string): Discount;
}

export class StandardDiscounts implements DiscountPolicy {
  readonly kind = "standard";
  readonly name = "Standard discounts";

  discount(base: Money, customer: Customer, code: PromoCode | null, date: string): Discount {
    const member = customer.member ? base.percent(MEMBER_PERCENT) : Money.zero();
    const c = codeDiscount(base, code, date);
    const cap = base.percent(20);
    return { member, code: c.amount, codeState: c.state, cap, total: member.plus(c.amount).min(cap) };
  }
}

export class PremiereDiscounts implements DiscountPolicy {
  readonly kind = "premiere";
  readonly name = "Premiere discounts";

  discount(base: Money, customer: Customer, code: PromoCode | null): Discount {
    const member = customer.member ? base.percent(MEMBER_PERCENT) : Money.zero();
    const cap = base.percent(10);
    return { member, code: Money.zero(), codeState: code ? "refused" : "none", cap, total: member.min(cap) };
  }
}

export const POLICIES: Readonly<Record<DiscountKind, DiscountPolicy>> = {
  standard: new StandardDiscounts(),
  premiere: new PremiereDiscounts(),
};

export interface Verdict {
  ok: boolean;
  open: boolean;
  after: number;
}

export function eligibility(show: Show, customer: Customer, held: number, wanted: number): Verdict {
  const open = show.stage === "general" || (show.stage === "presale" && customer.member);
  const after = held + wanted;
  return { ok: open && after <= LIMIT, open, after };
}

export interface Candidate {
  show: Show;
  customer: Customer;
  held: number;
  wanted: number;
}

export interface Evaluation {
  spec: Spec;
  ok: boolean;
  parts: Evaluation[];
  skipped: Spec[];
}

export abstract class Spec {
  constructor(
    readonly piece: string,
    readonly name: string,
  ) {}

  abstract evaluate(c: Candidate): Evaluation;

  isSatisfiedBy(c: Candidate): boolean {
    return this.evaluate(c).ok;
  }

  and(other: Spec, piece: string, name: string): Spec {
    return new And(this, other, piece, name);
  }

  or(other: Spec, piece: string, name: string): Spec {
    return new Or(this, other, piece, name);
  }
}

export class Leaf extends Spec {
  constructor(
    piece: string,
    name: string,
    private readonly test: (c: Candidate) => boolean,
  ) {
    super(piece, name);
  }

  evaluate(c: Candidate): Evaluation {
    return { spec: this, ok: this.test(c), parts: [], skipped: [] };
  }
}

export class And extends Spec {
  constructor(
    readonly left: Spec,
    readonly right: Spec,
    piece: string,
    name: string,
  ) {
    super(piece, name);
  }

  evaluate(c: Candidate): Evaluation {
    const a = this.left.evaluate(c);
    if (!a.ok) return { spec: this, ok: false, parts: [a], skipped: [this.right] };
    const b = this.right.evaluate(c);
    return { spec: this, ok: b.ok, parts: [a, b], skipped: [] };
  }
}

export class Or extends Spec {
  constructor(
    readonly left: Spec,
    readonly right: Spec,
    piece: string,
    name: string,
  ) {
    super(piece, name);
  }

  evaluate(c: Candidate): Evaluation {
    const a = this.left.evaluate(c);
    if (a.ok) return { spec: this, ok: true, parts: [a], skipped: [this.right] };
    const b = this.right.evaluate(c);
    return { spec: this, ok: b.ok, parts: [a, b], skipped: [] };
  }
}

export const withinLimit = new Leaf("within", "Within limit", (c) => c.held + c.wanted <= LIMIT);
export const generalSale = new Leaf("general", "General sale", (c) => c.show.stage === "general");
export const memberPresale = new Leaf("presale", "Member presale", (c) => c.show.stage === "presale" && c.customer.member);
export const eligible = withinLimit.and(generalSale.or(memberPresale, "sale", "Sale open"), "elig", "Eligible");

export interface CustomerRow {
  customer: number;
  member: boolean;
  tickets: number;
  stage: Stage;
}

export interface Query {
  sql: string;
  test: (row: CustomerRow) => boolean;
  parts: readonly { name: string; sql: string }[];
}

export function toQuery(spec: Spec, wanted: number): Query {
  if (spec instanceof And) {
    const a = toQuery(spec.left, wanted);
    const b = toQuery(spec.right, wanted);
    return { sql: `${a.sql} AND ${b.sql}`, test: (r) => a.test(r) && b.test(r), parts: [...a.parts, ...b.parts] };
  }
  if (spec instanceof Or) {
    const a = toQuery(spec.left, wanted);
    const b = toQuery(spec.right, wanted);
    return { sql: `(${a.sql} OR ${b.sql})`, test: (r) => a.test(r) || b.test(r), parts: [...a.parts, ...b.parts] };
  }
  const leaf = (sql: string, test: (r: CustomerRow) => boolean): Query => ({ sql, test, parts: [{ name: spec.name, sql }] });
  if (spec === withinLimit) return leaf(`tickets <= ${LIMIT - wanted}`, (r) => r.tickets <= LIMIT - wanted);
  if (spec === generalSale) return leaf("stage = 'general'", (r) => r.stage === "general");
  if (spec === memberPresale) return leaf("stage = 'presale' AND member", (r) => r.stage === "presale" && r.member);
  throw new Error(`No SQL for ${spec.name}`);
}

export const LIST_SQL = `tickets < ${LIMIT} AND (stage = 'general' OR member)`;

export const listedByHand = (row: CustomerRow): boolean => row.tickets < LIMIT && (row.stage === "general" || row.member);

export const conditions = (sql: string): string[] => sql.split(/\s(?=AND |OR )/);

export interface OrderRow {
  id: number;
  customer: number;
  show: number;
  seats: readonly string[];
}

export interface World {
  shows: Map<number, Show>;
  customers: Map<number, Customer>;
  codes: Map<string, PromoCode>;
  orders: OrderRow[];
  nextOrder: number;
}

export function seed(): World {
  const shows = new Map<number, Show>([
    [12, new Show(12, "2027-03-14", "general", "standard", { stalls: Money.of("45.00"), circle: Money.of("32.00") })],
    [14, new Show(14, "2027-03-20", "presale", "premiere", { stalls: Money.of("60.00"), circle: Money.of("42.00") })],
  ]);
  const customers = new Map<number, Customer>([
    [208, new Customer(208, true)],
    [311, new Customer(311, false)],
    [415, new Customer(415, true)],
    [502, new Customer(502, true)],
  ]);
  const codes = new Map<string, PromoCode>([["SPRING", new PromoCode("SPRING", 15, "2027-03-31")]]);
  const orders: OrderRow[] = [
    { id: 1035, customer: 208, show: 12, seats: ["B3", "B4", "B5"] },
    { id: 1036, customer: 311, show: 12, seats: ["C1"] },
    { id: 1037, customer: 208, show: 12, seats: ["D4", "D5", "D6"] },
    { id: 1038, customer: 415, show: 14, seats: ["A1", "A2", "A3", "A4", "A5", "A6"] },
    { id: 1039, customer: 415, show: 14, seats: ["A7", "A8"] },
    { id: 1040, customer: 502, show: 14, seats: ["F1", "F2"] },
  ];
  return { shows, customers, codes, orders, nextOrder: 1041 };
}

export function ticketsHeld(w: World, customer: number, show: number): number {
  return w.orders.filter((o) => o.customer === customer && o.show === show).reduce((n, o) => n + o.seats.length, 0);
}

export function ordersHeld(w: World, customer: number, show: number): number {
  return w.orders.filter((o) => o.customer === customer && o.show === show).length;
}

export function customerRows(w: World, show: Show): CustomerRow[] {
  return [...w.customers.values()].map((c) => ({ customer: c.id, member: c.member, tickets: ticketsHeld(w, c.id, show.id), stage: show.stage }));
}
