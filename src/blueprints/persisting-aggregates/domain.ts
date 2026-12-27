export const ORDER = 1041;
export const PERFORMANCE = 12;
const MAX_TICKETS = 6;
const ROWS = "ABCDEFGHIJKLMNOPQRST";
const PER_ROW = 24;

export class SeatId {
  readonly row: string;
  readonly number: number;

  private constructor(row: string, number: number) {
    this.row = row;
    this.number = number;
  }

  static parse(text: string): SeatId {
    const m = /^([A-Z])(\d{1,2})$/.exec(text);
    const n = Number(m?.[2]);
    if (!m || !ROWS.includes(m[1]!) || n < 1 || n > PER_ROW) throw new BrokenOrder(`no seat ${text} in this hall`);
    return new SeatId(m[1]!, n);
  }

  equals(other: SeatId): boolean {
    return this.row === other.row && this.number === other.number;
  }

  toString(): string {
    return `${this.row}${this.number}`;
  }
}

export class Money {
  readonly cents: number;
  readonly currency: string;

  private constructor(cents: number, currency: string) {
    this.cents = cents;
    this.currency = currency;
  }

  static of(amount: string, currency = "EUR"): Money {
    if (!/^\d+\.\d{2}$/.test(amount)) throw new BrokenOrder(`${amount} is not an amount`);
    if (!/^[A-Z]{3}$/.test(currency)) throw new BrokenOrder(`${currency} is not a currency`);
    return new Money(Math.round(Number(amount) * 100), currency);
  }

  static zero(currency = "EUR"): Money {
    return new Money(0, currency);
  }

  plus(other: Money): Money {
    if (other.currency !== this.currency) throw new BrokenOrder(`cannot add ${other.currency} to ${this.currency}`);
    return new Money(this.cents + other.cents, this.currency);
  }

  equals(other: Money): boolean {
    return this.cents === other.cents && this.currency === other.currency;
  }

  get amount(): string {
    return (this.cents / 100).toFixed(2);
  }

  toString(): string {
    return this.amount;
  }
}

export class Fee {
  readonly name: string;
  readonly price: Money;

  constructor(name: string, price: Money) {
    this.name = name;
    this.price = price;
  }

  equals(other: Fee): boolean {
    return this.name === other.name && this.price.equals(other.price);
  }
}

export class Ticket {
  readonly number: number;
  readonly seat: SeatId;
  private priceValue: Money;

  constructor(number: number, seat: SeatId, price: Money) {
    this.number = number;
    this.seat = seat;
    this.priceValue = price;
  }

  get price(): Money {
    return this.priceValue;
  }

  reprice(price: Money): void {
    this.priceValue = price;
  }
}

export const PRICE = Money.of("45.00");
const CONCESSION = Money.of("36.00");
const BOOKING_FEE = new Fee("booking fee", Money.of("2.50"));

type Status = "awaiting payment" | "paid";

export interface OrderState {
  readonly id: number;
  readonly performance: number;
  readonly status: Status;
  readonly total: Money;
  readonly tickets: readonly { readonly number: number; readonly seat: SeatId; readonly price: Money }[];
  readonly fees: readonly Fee[];
}

export const addUp = (s: OrderState): Money => [...s.tickets, ...s.fees].reduce((sum, x) => sum.plus(x.price), Money.zero(s.total.currency));

export class BrokenOrder extends Error {}

export class PaymentMismatch extends Error {
  readonly total: Money;

  constructor(paid: Money, total: Money) {
    super(`paid ${paid}, total is ${total}`);
    this.total = total;
  }
}

export class Order {
  readonly id: number;
  readonly performance: number;
  private status: Status;
  private tickets: Ticket[];
  private fees: Fee[];
  private total: Money;

  private constructor(state: Pick<OrderState, "id" | "performance" | "status" | "total">, tickets: Ticket[], fees: Fee[]) {
    this.id = state.id;
    this.performance = state.performance;
    this.status = state.status;
    this.total = state.total;
    this.tickets = tickets;
    this.fees = fees;
  }

  static place(id: number, performance: number, seats: readonly SeatId[], price: Money): Order {
    const tickets = seats.map((seat, i) => new Ticket(i + 1, seat, price));
    const order = new Order({ id, performance, status: "awaiting payment", total: Money.zero(price.currency) }, tickets, tickets.map(() => BOOKING_FEE));
    order.total = order.sum();
    order.check();
    return order;
  }

  static restore(state: OrderState): Order {
    const order = new Order(state, state.tickets.map((t) => new Ticket(t.number, t.seat, t.price)), [...state.fees]);
    order.check();
    return order;
  }

  get state(): OrderState {
    return {
      id: this.id,
      performance: this.performance,
      status: this.status,
      total: this.total,
      tickets: this.tickets.map((t) => ({ number: t.number, seat: t.seat, price: t.price })),
      fees: [...this.fees],
    };
  }

  makeConcession(seat: SeatId): Ticket {
    this.mustBeOpen();
    const ticket = this.ticketFor(seat);
    ticket.reprice(CONCESSION);
    this.total = this.sum();
    return ticket;
  }

  removeSeat(seat: SeatId): Ticket {
    this.mustBeOpen();
    const ticket = this.ticketFor(seat);
    if (this.tickets.length === 1) throw new BrokenOrder("an order keeps at least one ticket");
    this.tickets = this.tickets.filter((t) => t !== ticket);
    const fee = this.fees.findLastIndex((f) => f.equals(BOOKING_FEE));
    if (fee >= 0) this.fees = this.fees.filter((_, i) => i !== fee);
    this.total = this.sum();
    return ticket;
  }

  pay(amount: Money): void {
    this.mustBeOpen();
    if (!amount.equals(this.total)) throw new PaymentMismatch(amount, this.total);
    this.status = "paid";
  }

  private ticketFor(seat: SeatId): Ticket {
    const ticket = this.tickets.find((t) => t.seat.equals(seat));
    if (!ticket) throw new BrokenOrder(`${seat} is not in order ${this.id}`);
    return ticket;
  }

  private mustBeOpen(): void {
    if (this.status !== "awaiting payment") throw new BrokenOrder(`order ${this.id} is ${this.status}`);
  }

  private sum(): Money {
    return addUp(this.state);
  }

  private check(): void {
    if (this.tickets.length === 0) throw new BrokenOrder("an order keeps at least one ticket");
    if (this.tickets.length > MAX_TICKETS) throw new BrokenOrder(`${this.tickets.length} tickets, at most ${MAX_TICKETS}`);
    const seats = new Set(this.tickets.map((t) => String(t.seat)));
    if (seats.size !== this.tickets.length) throw new BrokenOrder("a seat appears twice");
    const numbers = new Set(this.tickets.map((t) => t.number));
    if (numbers.size !== this.tickets.length) throw new BrokenOrder("a ticket number appears twice");
    const sum = this.sum();
    if (!sum.equals(this.total)) throw new BrokenOrder(`total ${this.total} but lines add up to ${sum}`);
  }
}

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
