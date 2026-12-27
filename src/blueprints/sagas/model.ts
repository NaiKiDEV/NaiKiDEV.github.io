export const ORDER = 1041;
export const SEATS: readonly string[] = ["B7", "B8"];
export const AMOUNT = "90.00 EUR";
export const HOLD_SECONDS = 600;
export const CALL_TIMEOUT = 30;
export const LATE_ANSWER = 660;
export const DB_MS = 15;
const PROVIDER_MS = 1200;

export function clock(seconds: number): string {
  return `19:${String(Math.floor(seconds / 60)).padStart(2, "0")}`;
}

export const seatList = (seats: readonly string[]): string => seats.join(", ");
export const duration = (ms: number): string => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

export type ProviderMode = "approve" | "decline" | "lose-answer";
export type Charge = "captured" | "declined" | "refunded";

export class Provider {
  readonly mode: ProviderMode;
  readonly charges = new Map<number, Charge>();

  constructor(mode: ProviderMode) {
    this.mode = mode;
  }

  charge(key: number): "captured" | "declined" {
    const seen = this.charges.get(key);
    if (seen === "captured" || seen === "declined") return seen;
    const result = this.mode === "decline" ? "declined" : "captured";
    this.charges.set(key, result);
    return result;
  }

  get answers(): boolean {
    return this.mode !== "lose-answer";
  }

  get answerMs(): number {
    return this.answers ? PROVIDER_MS : CALL_TIMEOUT * 1000;
  }

  refund(key: number): boolean {
    if (this.charges.get(key) !== "captured") return false;
    this.charges.set(key, "refunded");
    return true;
  }
}

export type OrderStatus = "pending" | "confirmed" | "cancelled" | "expired";

export interface SalesOrder {
  id: number;
  seats: readonly string[];
  status: OrderStatus;
  holdUntil: number;
}

export type SeatState = "free" | "held" | "sold";

export class Sales {
  readonly orders = new Map<number, SalesOrder>();
  private readonly seats = new Map<string, SeatState>(SEATS.map((s) => [s, "free"]));

  seat(seat: string): SeatState {
    return this.seats.get(seat) ?? "free";
  }

  place(id: number, seats: readonly string[], now: number): boolean {
    if (seats.some((s) => this.seat(s) !== "free")) return false;
    for (const s of seats) this.seats.set(s, "held");
    this.orders.set(id, { id, seats: [...seats], status: "pending", holdUntil: now + HOLD_SECONDS });
    return true;
  }

  confirm(id: number): boolean {
    return this.end(id, "confirmed", "sold");
  }

  cancel(id: number, status: "cancelled" | "expired"): boolean {
    return this.end(id, status, "free");
  }

  private end(id: number, status: OrderStatus, seat: SeatState): boolean {
    const order = this.orders.get(id);
    if (order?.status !== "pending") return false;
    order.status = status;
    for (const s of order.seats) this.seats.set(s, seat);
    return true;
  }
}

export type PaymentStatus = "charging" | "unknown" | "captured" | "declined" | "refunded";

export interface Payment {
  status: PaymentStatus;
  orderEnded: boolean;
}

export class Payments {
  readonly records = new Map<number, Payment>();

  start(order: number): boolean {
    if (this.records.has(order)) return false;
    this.records.set(order, { status: "charging", orderEnded: false });
    return true;
  }

  set(order: number, status: PaymentStatus): boolean {
    const payment = this.records.get(order);
    if (!payment || payment.status === status) return false;
    payment.status = status;
    return true;
  }

  endOrder(order: number): boolean {
    const payment = this.records.get(order);
    if (!payment || payment.orderEnded) return false;
    payment.orderEnded = true;
    return true;
  }
}

export class Entry {
  readonly waiting = new Map<number, readonly string[]>();
  readonly tickets = new Map<number, readonly string[]>();

  expect(order: number, seats: readonly string[]): boolean {
    if (this.tickets.has(order) || this.waiting.has(order)) return false;
    this.waiting.set(order, seats);
    return true;
  }

  issue(order: number, seats: readonly string[] | undefined): boolean {
    if (this.tickets.has(order) || !seats) return false;
    this.tickets.set(order, seats);
    this.waiting.delete(order);
    return true;
  }
}
