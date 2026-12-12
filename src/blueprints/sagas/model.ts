export const ORDER = 1041;
export const SEATS: readonly string[] = ["B7", "B8"];
export const AMOUNT = "90.00";
export const HOLD_SECONDS = 600;
export const CALL_TIMEOUT = 30;
export const LATE_ANSWER = 660;

export function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `19:${String(m).padStart(2, "0")}`;
}

export const seatList = (seats: readonly string[]): string => seats.join(", ");

export type ProviderMode = "approve" | "decline" | "lose-answer";
export type Charge = "captured" | "declined" | "refunded";

export class Provider {
  readonly charges = new Map<number, Charge>();

  constructor(readonly mode: ProviderMode) {}

  charge(key: number): "captured" | "declined" {
    const seen = this.charges.get(key);
    if (seen === "captured" || seen === "declined") return seen;
    const result = this.mode === "decline" ? "declined" : "captured";
    this.charges.set(key, result);
    return result;
  }

  answers(): boolean {
    return this.mode !== "lose-answer";
  }

  refund(key: number): boolean {
    if (this.charges.get(key) !== "captured") return false;
    this.charges.set(key, "refunded");
    return true;
  }

  mark(): string {
    const c = this.charges.get(ORDER);
    if (c === undefined) return "";
    if (c === "captured") return `${AMOUNT} charged`;
    if (c === "refunded") return "charge refunded";
    return "declined";
  }
}

export type OrderStatus = "pending" | "confirmed" | "cancelled" | "expired";

export interface SalesOrder {
  id: number;
  seats: readonly string[];
  status: OrderStatus;
  holdUntil: number;
}

export class SeatTaken extends Error {}

export class Sales {
  readonly orders = new Map<number, SalesOrder>();
  readonly holds = new Map<string, number | null>(SEATS.map((s) => [s, null]));
  readonly sold = new Map<string, number>();

  place(id: number, seats: readonly string[], now: number): SalesOrder {
    for (const s of seats) {
      if (this.holds.get(s) !== null || this.sold.has(s)) throw new SeatTaken(s);
    }
    for (const s of seats) this.holds.set(s, id);
    const order: SalesOrder = { id, seats: [...seats], status: "pending", holdUntil: now + HOLD_SECONDS };
    this.orders.set(id, order);
    return order;
  }

  confirm(id: number): boolean {
    const order = this.orders.get(id);
    if (!order || order.status !== "pending") return false;
    order.status = "confirmed";
    for (const s of order.seats) {
      this.holds.set(s, null);
      this.sold.set(s, id);
    }
    return true;
  }

  cancel(id: number, status: "cancelled" | "expired"): string[] {
    const order = this.orders.get(id);
    if (!order || order.status !== "pending") return [];
    order.status = status;
    const released: string[] = [];
    for (const s of order.seats) {
      if (this.holds.get(s) === id) {
        this.holds.set(s, null);
        released.push(s);
      }
    }
    return released;
  }

  status(id: number): OrderStatus | "missing" {
    return this.orders.get(id)?.status ?? "missing";
  }

  mark(): string {
    const state = (s: string): string => (this.sold.has(s) ? "sold" : this.holds.get(s) !== null ? "held" : "free");
    const states = SEATS.map(state);
    if (states.every((x) => x === states[0])) return `${SEATS.join(" ")} ${states[0]}`;
    return SEATS.map((s, i) => `${s} ${states[i]}`).join(", ");
  }
}

export type PaymentStatus = "charging" | "unknown" | "captured" | "declined" | "refunded";

export interface Payment {
  order: number;
  status: PaymentStatus;
  orderEnded: boolean;
}

export class Payments {
  readonly records = new Map<number, Payment>();

  start(order: number): Payment {
    const existing = this.records.get(order);
    if (existing) return existing;
    const p: Payment = { order, status: "charging", orderEnded: false };
    this.records.set(order, p);
    return p;
  }

  mark(): string {
    const p = this.records.get(ORDER);
    if (!p) return "";
    if (p.status === "captured") return `${AMOUNT} captured`;
    return p.status;
  }
}

export class Entry {
  readonly waiting = new Map<number, readonly string[]>();
  readonly tickets = new Map<number, readonly string[]>();

  expect(order: number, seats: readonly string[]): void {
    if (!this.tickets.has(order)) this.waiting.set(order, seats);
  }

  issue(order: number, seats?: readonly string[]): { issued: boolean; seats: readonly string[] } {
    const existing = this.tickets.get(order);
    if (existing) return { issued: false, seats: existing };
    const forSeats = seats ?? this.waiting.get(order);
    if (!forSeats) throw new Error(`No seats known for order ${order}`);
    this.tickets.set(order, forSeats);
    this.waiting.delete(order);
    return { issued: true, seats: forSeats };
  }

  mark(): string {
    const t = this.tickets.get(ORDER);
    if (t) return `${t.length} tickets`;
    if (this.waiting.has(ORDER)) return "waiting to issue";
    return "0 tickets";
  }
}

export type MessageType =
  | "order placed"
  | "payment captured"
  | "payment declined"
  | "tickets issued"
  | "deadline"
  | "payment refunded";

export interface Message {
  id: number;
  type: MessageType;
  order: number;
  seats?: readonly string[];
}

export type Step = "paying" | "issuing" | "done" | "cancelled" | "refunding" | "closed";

export interface ProcessRow {
  order: number;
  step: Step;
  seats: readonly string[];
  due: number;
  payment: "pending" | "captured" | "declined" | "refunded";
  handled: number[];
  version: number;
}

export type CommandType = "charge" | "issue tickets" | "confirm order" | "cancel order" | "refund";

export interface Command {
  type: CommandType;
  order: number;
  seats?: readonly string[];
}

export type Outcome = "started" | "moved" | "ignored" | "duplicate";

export interface Decision {
  outcome: Outcome;
  row: ProcessRow | undefined;
  commands: Command[];
}

export function decide(current: ProcessRow | undefined, msg: Message, now: number): Decision {
  if (current?.handled.includes(msg.id)) return { outcome: "duplicate", row: current, commands: [] };
  if (!current) {
    if (msg.type !== "order placed" || !msg.seats) return { outcome: "ignored", row: undefined, commands: [] };
    const row: ProcessRow = {
      order: msg.order,
      step: "paying",
      seats: msg.seats,
      due: now + HOLD_SECONDS,
      payment: "pending",
      handled: [msg.id],
      version: 1,
    };
    return { outcome: "started", row, commands: [{ type: "charge", order: msg.order }] };
  }
  const row: ProcessRow = { ...current, handled: [...current.handled, msg.id] };
  const moved = (patch: Partial<ProcessRow>, commands: Command[]): Decision => ({
    outcome: "moved",
    row: { ...row, ...patch, version: current.version + 1 },
    commands,
  });
  const ignored = (): Decision => ({ outcome: "ignored", row: { ...row, version: current.version + 1 }, commands: [] });

  switch (msg.type) {
    case "payment captured":
      if (row.step === "paying") return moved({ step: "issuing", payment: "captured" }, [{ type: "issue tickets", order: row.order, seats: row.seats }]);
      if (row.step === "cancelled") return moved({ step: "refunding", payment: "captured" }, [{ type: "refund", order: row.order }]);
      return ignored();
    case "payment declined":
      if (row.step === "paying") return moved({ step: "cancelled", payment: "declined" }, [{ type: "cancel order", order: row.order }]);
      if (row.step === "cancelled") return moved({ step: "closed", payment: "declined" }, []);
      return ignored();
    case "deadline":
      if (row.step === "paying" && now >= row.due) return moved({ step: "cancelled" }, [{ type: "cancel order", order: row.order }]);
      return ignored();
    case "tickets issued":
      if (row.step === "issuing") return moved({ step: "done" }, [{ type: "confirm order", order: row.order }]);
      return ignored();
    case "payment refunded":
      if (row.step === "refunding") return moved({ step: "closed", payment: "refunded" }, []);
      return ignored();
    default:
      return ignored();
  }
}
