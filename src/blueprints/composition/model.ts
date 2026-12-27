import type { Method, Variant } from "./scene";
import { discount, dispatch, money, pieceOf, Refused, register, seatText, superTotal } from "./trace";
import type { Sellable, Trace } from "./trace";

export const LIMIT = 6;
export const MEMBER_PERCENT = 10;
export const SEAT_PRICE = 4500;

export class Order implements Sellable {
  readonly id: number;
  readonly seats: string[] = [];
  protected readonly t: Trace;
  private readonly oneStep: boolean;

  constructor(id: number, t: Trace, oneStep = false) {
    this.id = id;
    this.t = t;
    this.oneStep = oneStep;
  }

  add(seat: string): void {
    this.t.call("order", "add");
    this.seats.push(seat);
    this.t.do((s) => s.store([seat]));
  }

  addAll(seats: readonly string[]): void {
    this.t.call("order", "addAll");
    if (this.oneStep) {
      this.seats.push(...seats);
      this.t.wait(300);
      this.t.do((s) => s.store(seats));
      this.t.wait(300);
      return;
    }
    for (const seat of seats) {
      if (dispatch(this.t, this, "order", "add", `add ${seat}`) === "order") this.t.wait(120);
      this.add(seat);
    }
  }

  total(): number {
    const sum = this.seats.length * SEAT_PRICE;
    this.t.call("order", "total");
    this.t.value("order", "total", money(sum));
    return sum;
  }
}

export class OnlineOrder extends Order {
  override add(seat: string): void {
    const n = this.seats.length + 1;
    this.t.call("online", "add");
    this.t.value("online", "add", `${n} of ${LIMIT}`, n > LIMIT ? "fail" : undefined);
    if (n > LIMIT) {
      this.t.do((s) => s.refuse([seat]));
      this.t.wait(300);
      throw new Refused(`refused at ${seat}, ${this.seats.length} seats kept`, `refused at ${seat}`);
    }
    this.t.hop("online", "order", `${seat} is seat ${n} of ${LIMIT}, store it`, "write", `super.add(${seat})`);
    super.add(seat);
  }
}

export class MemberOrder extends Order {
  override total(): number {
    this.t.call("member", "total");
    const total = discount(superTotal(this.t, this, "member", () => super.total()), MEMBER_PERCENT);
    this.t.value("member", "total", money(total));
    return total;
  }
}

export class OnlineMemberOrder extends OnlineOrder {
  override total(): number {
    this.t.call("onlineMember", "total");
    const total = discount(superTotal(this.t, this, "onlineMember", () => super.total()), MEMBER_PERCENT);
    this.t.value("onlineMember", "total", money(total));
    return total;
  }
}

export class SeatLimit implements Sellable {
  private readonly inner: Sellable;
  private readonly t: Trace;

  constructor(inner: Sellable, t: Trace) {
    this.inner = inner;
    this.t = t;
  }

  get id(): number {
    return this.inner.id;
  }

  get seats(): readonly string[] {
    return this.inner.seats;
  }

  add(seat: string): void {
    this.check("add", [seat]);
    this.t.hop("online", pieceOf(this.inner), `add ${seat}`);
    this.inner.add(seat);
  }

  addAll(seats: readonly string[]): void {
    this.check("addAll", seats);
    this.t.hop("online", pieceOf(this.inner), `add ${seatText(seats)}`);
    this.inner.addAll(seats);
  }

  total(): number {
    const to = pieceOf(this.inner);
    this.t.call("online", "total");
    this.t.hop("online", to, "total", "read");
    const total = this.inner.total();
    this.t.hop(to, "online", money(total), "read");
    this.t.value("online", "total", money(total));
    return total;
  }

  private check(method: Method, seats: readonly string[]): void {
    const after = this.seats.length + seats.length;
    this.t.call("online", method);
    this.t.value("online", method, `${after} of ${LIMIT}`, after > LIMIT ? "fail" : undefined);
    this.t.wait(300);
    if (after <= LIMIT) return;
    this.t.do((s) => s.refuse(seats));
    this.t.wait(300);
    throw new Refused(`refused, ${this.seats.length} seats kept`);
  }
}

export class MemberPrice implements Sellable {
  private readonly inner: Sellable;
  private readonly t: Trace;

  constructor(inner: Sellable, t: Trace) {
    this.inner = inner;
    this.t = t;
  }

  get id(): number {
    return this.inner.id;
  }

  get seats(): readonly string[] {
    return this.inner.seats;
  }

  add(seat: string): void {
    this.t.call("member", "add");
    this.t.hop("member", pieceOf(this.inner), `add ${seat}`);
    this.inner.add(seat);
  }

  addAll(seats: readonly string[]): void {
    this.t.call("member", "addAll");
    this.t.hop("member", pieceOf(this.inner), `add ${seatText(seats)}`);
    this.inner.addAll(seats);
  }

  total(): number {
    const to = pieceOf(this.inner);
    this.t.call("member", "total");
    this.t.hop("member", to, "total", "read");
    const sub = this.inner.total();
    this.t.hop(to, "member", money(sub), "read");
    const total = discount(sub, MEMBER_PERCENT);
    this.t.value("member", "total", money(total));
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
  readonly max: number;

  constructor(max: number) {
    this.max = max;
  }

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
  readonly percent: number;

  constructor(percent: number) {
    this.percent = percent;
  }

  total(subtotal: number): number {
    return discount(subtotal, this.percent);
  }
}

export class ComposedOrder implements Sellable {
  readonly id: number;
  readonly seats: string[] = [];
  private readonly rules: readonly SeatRule[];
  private pricing: Pricing;
  private readonly t: Trace;
  private readonly oneStep: boolean;

  constructor(id: number, rules: readonly SeatRule[], pricing: Pricing, t: Trace, oneStep = false) {
    this.id = id;
    this.oneStep = oneStep;
    this.rules = rules;
    this.pricing = pricing;
    this.t = t;
  }

  add(seat: string): void {
    this.t.call("order", "add");
    this.join([seat]);
  }

  addAll(seats: readonly string[]): void {
    this.t.call("order", "addAll");
    this.join(seats);
  }

  use(pricing: Pricing): void {
    this.pricing = pricing;
    this.t.do((s) => void (s.pricing = pieceOf(pricing)));
  }

  total(): number {
    const sub = this.seats.length * SEAT_PRICE;
    const piece = pieceOf(this.pricing);
    this.t.call("order", "total");
    this.t.hop("order", "pricing", `price ${money(sub)}`, "read", `total(${money(sub)})`);
    this.t.hop("pricing", piece, `price ${money(sub)}`, "read", `total(${money(sub)})`);
    const total = this.pricing.total(sub);
    this.t.do((s) => void (s.priced = { piece, sub: money(sub), total: money(total) }));
    this.t.wait(300);
    this.t.hop(piece, "pricing", money(total), "read");
    this.t.hop("pricing", "order", money(total), "read");
    this.t.value("order", "total", money(total));
    return total;
  }

  private join(seats: readonly string[]): void {
    const held = this.seats.length;
    for (const rule of this.rules) {
      const piece = pieceOf(rule);
      const question = `allows(${held}, ${seats.length})?`;
      this.t.hop("order", "rule", `${held} held, add ${seats.length}?`, "read", question);
      this.t.hop("rule", piece, `${held} held, add ${seats.length}?`, "read", question);
      const ok = rule.allows(held, seats.length);
      this.t.do((s) => void (s.check = { held, adding: seats.length, ok }));
      this.t.wait(300);
      const answer = ok ? "allowed" : "refused";
      this.t.hop(piece, "rule", answer, ok ? "ok" : "fail");
      this.t.hop("rule", "order", answer, ok ? "ok" : "fail");
      if (!ok) {
        this.t.do((s) => s.refuse(seats));
        this.t.wait(300);
        throw new Refused(`refused, ${held} seats kept`);
      }
    }
    if (this.oneStep) {
      this.seats.push(...seats);
      this.t.do((s) => s.store(seats));
      this.t.wait(300);
      return;
    }
    for (const seat of seats) {
      this.seats.push(seat);
      this.t.do((s) => s.store([seat]));
      this.t.wait(140);
    }
  }
}

const CLASSES: Readonly<Record<Variant, Readonly<Record<string, { readonly prototype: object }>>>> = {
  inherit: { onlineMember: OnlineMemberOrder, online: OnlineOrder, member: MemberOrder, order: Order },
  wrap: { member: MemberPrice, online: SeatLimit, order: Order },
  parts: { order: ComposedOrder, online: SeatLimitRule, standard: StandardPricing, member: MemberPricing },
};

for (const classes of Object.values(CLASSES)) for (const [piece, type] of Object.entries(classes)) register(piece, type);

export const defines = (variant: Variant, piece: string, method: Method): boolean => {
  const type = CLASSES[variant][piece];
  return Boolean(type && Object.hasOwn(type.prototype, method));
};
