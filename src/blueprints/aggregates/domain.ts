export const MAX_SEATS = 6;
export const HOLD_MINUTES = 10;
export const PERFORMANCE = 12;
export const ROWS = "ABCDEFGHIJKLMNOPQRST";
export const PER_ROW = 24;
export const FIRST_ORDER = 1041;

export class SeatId {
  private constructor(
    readonly row: string,
    readonly number: number,
  ) {}

  static parse(text: string): SeatId {
    const m = /^([A-Z])(\d{1,2})$/.exec(text);
    const n = Number(m?.[2]);
    if (!m || !ROWS.includes(m[1]!) || n < 1 || n > PER_ROW) throw new Error(`No seat ${text} in this hall`);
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
  private constructor(
    readonly cents: number,
    readonly currency: string,
  ) {}

  static of(text: string, currency = "EUR"): Money {
    return new Money(Math.round(Number(text) * 100), currency);
  }

  static fromCents(cents: number, currency = "EUR"): Money {
    return new Money(cents, currency);
  }

  static zero(currency = "EUR"): Money {
    return new Money(0, currency);
  }

  plus(other: Money): Money {
    if (other.currency !== this.currency) throw new Error(`Cannot add ${other.currency} to ${this.currency}`);
    return new Money(this.cents + other.cents, this.currency);
  }

  times(n: number): Money {
    return new Money(this.cents * n, this.currency);
  }

  equals(other: Money): boolean {
    return this.cents === other.cents && this.currency === other.currency;
  }

  toString(): string {
    return (this.cents / 100).toFixed(2);
  }
}

export const PRICE = Money.of("45.00");

export class SeatTaken extends Error {
  constructor(
    readonly seat: SeatId,
    readonly by: number,
  ) {
    super(`${seat} is held by ${by}`);
  }
}

export class TooManySeats extends Error {
  constructor(readonly count: number) {
    super(`${count} seats, at most ${MAX_SEATS}`);
  }
}

export class VersionConflict extends Error {
  constructor(
    readonly expected: number,
    readonly actual: number,
  ) {
    super(`expected v${expected}, found v${actual}`);
  }
}

export class UniqueViolation extends Error {
  constructor(
    readonly index: string,
    readonly key: string,
  ) {
    super(`duplicate key ${key} violates ${index}`);
  }
}

export const list = (seats: readonly (SeatId | string)[]): string => {
  if (seats.length <= 3) return seats.join(", ");
  return `${seats[0]} to ${seats[seats.length - 1]}`;
};

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

export const clock = (minute: number): string => `19:${String(minute).padStart(2, "0")}`;

export type OrderEvent =
  | { type: "OrderPlaced"; order: number; seats: readonly SeatId[]; at: number }
  | { type: "OrderExpired"; order: number; seats: readonly SeatId[]; at: number };

export type OrderStatus = "awaiting payment" | "paid" | "expired";

export interface OrderData {
  id: number;
  performance: number;
  seats: string[];
  total: number;
  status: OrderStatus;
  placedAt: number;
}

export class Order {
  private events: OrderEvent[] = [];

  private constructor(
    readonly id: number,
    readonly performance: number,
    private seatIds: SeatId[],
    private sum: Money,
    private state: OrderStatus,
    readonly placedAt: number,
  ) {}

  static place(id: number, performance: number, seats: readonly SeatId[], price: Money, now: number): Order {
    if (seats.length === 0) throw new Error("An order needs a seat");
    if (seats.length > MAX_SEATS) throw new TooManySeats(seats.length);
    const order = new Order(id, performance, [...seats], price.times(seats.length), "awaiting payment", now);
    order.events.push({ type: "OrderPlaced", order: id, seats: [...seats], at: now });
    return order;
  }

  addSeat(seat: SeatId, price: Money): void {
    if (this.state !== "awaiting payment") throw new Error(`Order ${this.id} is ${this.state}`);
    if (this.seatIds.some((s) => s.equals(seat))) return;
    if (this.seatIds.length + 1 > MAX_SEATS) throw new TooManySeats(this.seatIds.length + 1);
    this.seatIds.push(seat);
    this.sum = this.sum.plus(price);
  }

  expire(now: number): boolean {
    if (this.state !== "awaiting payment") return false;
    if (now - this.placedAt < HOLD_MINUTES) return false;
    this.state = "expired";
    this.events.push({ type: "OrderExpired", order: this.id, seats: [...this.seatIds], at: now });
    return true;
  }

  get seats(): readonly SeatId[] {
    return this.seatIds;
  }

  get total(): Money {
    return this.sum;
  }

  get status(): OrderStatus {
    return this.state;
  }

  pullEvents(): OrderEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  toData(): OrderData {
    return {
      id: this.id,
      performance: this.performance,
      seats: this.seatIds.map(String),
      total: this.sum.cents,
      status: this.state,
      placedAt: this.placedAt,
    };
  }

  static fromData(d: OrderData): Order {
    return new Order(d.id, d.performance, d.seats.map(SeatId.parse), Money.fromCents(d.total), d.status, d.placedAt);
  }
}

export interface SeatData {
  id: string;
  price: number;
  order: number | null;
}

export interface PerformanceData {
  id: number;
  seats: SeatData[];
  placed: { order: number; at: number; paid: boolean }[];
}

class Seat {
  constructor(
    readonly id: SeatId,
    readonly price: Money,
    public order: number | null,
  ) {}
}

export class Performance {
  private constructor(
    readonly id: number,
    private readonly seats: Map<string, Seat>,
    private readonly placed: Map<number, { at: number; paid: boolean }>,
  ) {}

  static fromData(d: PerformanceData): Performance {
    const seats = new Map(d.seats.map((s) => [s.id, new Seat(SeatId.parse(s.id), Money.fromCents(s.price), s.order)]));
    const placed = new Map(d.placed.map((p) => [p.order, { at: p.at, paid: p.paid }]));
    return new Performance(d.id, seats, placed);
  }

  toData(): PerformanceData {
    return {
      id: this.id,
      seats: [...this.seats.values()].map((s) => ({ id: String(s.id), price: s.price.cents, order: s.order })),
      placed: [...this.placed].map(([order, p]) => ({ order, ...p })),
    };
  }

  holder(seat: string): number | null {
    return this.seats.get(seat)?.order ?? null;
  }

  heldBy(order: number): number {
    return [...this.seats.values()].filter((s) => s.order === order).length;
  }

  hold(order: number, wanted: readonly SeatId[], now: number): Money {
    const seats = wanted.map((id) => {
      const seat = this.seats.get(String(id));
      if (!seat) throw new Error(`No seat ${id}`);
      return seat;
    });
    for (const seat of seats) {
      if (seat.order !== null && seat.order !== order) throw new SeatTaken(seat.id, seat.order);
    }
    const already = this.heldBy(order);
    const adding = seats.filter((s) => s.order !== order).length;
    if (already + adding > MAX_SEATS) throw new TooManySeats(already + adding);
    for (const seat of seats) seat.order = order;
    if (!this.placed.has(order)) this.placed.set(order, { at: now, paid: false });
    return seats.reduce((sum, s) => sum.plus(s.price), Money.zero(PRICE.currency));
  }

  releaseExpired(now: number): SeatId[] {
    const released: SeatId[] = [];
    for (const [order, p] of this.placed) {
      if (p.paid || now - p.at < HOLD_MINUTES) continue;
      for (const seat of this.seats.values()) {
        if (seat.order === order) {
          seat.order = null;
          released.push(seat.id);
        }
      }
      this.placed.delete(order);
    }
    return released;
  }
}

export interface HoldData {
  seat: string;
  order: number | null;
}

export class SeatHold {
  private constructor(
    readonly seat: SeatId,
    private holder: number | null,
  ) {}

  static fromData(d: HoldData): SeatHold {
    return new SeatHold(SeatId.parse(d.seat), d.order);
  }

  toData(): HoldData {
    return { seat: String(this.seat), order: this.holder };
  }

  get order(): number | null {
    return this.holder;
  }

  hold(order: number): void {
    if (this.holder !== null && this.holder !== order) throw new SeatTaken(this.seat, this.holder);
    this.holder = order;
  }

  release(order: number): boolean {
    if (this.holder !== order) return false;
    this.holder = null;
    return true;
  }
}

export function seatIds(): string[] {
  const out: string[] = [];
  for (const row of ROWS) for (let n = 1; n <= PER_ROW; n++) out.push(`${row}${n}`);
  return out;
}
