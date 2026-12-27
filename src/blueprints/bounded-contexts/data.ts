import { Money } from "./money";
import type { PaymentState } from "./provider";

export type VariantId = "one" | "shared" | "modules" | "services";

export const PRICE = new Money(45, "EUR");
export const SHOW = "performance 12";
export const SEAT_PLAN: readonly string[] = ["A", "B", "C", "D", "E"].flatMap((row) =>
  Array.from({ length: 8 }, (_, i) => `${row}${i + 1}`),
);

export const barcodeFor = (order: number, seat: string): string => `T${order}-${seat}`;

export class SeatTaken extends Error {}
export class MissingColumn extends Error {}

export interface Ticket {
  order: number;
  show: string;
  seat: string;
  price: number;
  currency: string;
  status: "reserved" | "paid" | "refunded";
  barcode: string;
  scannedAt: string | null;
  providerCharge: string | null;
  providerStatus: string | null;
  amountRefunded: number;
}

export type Field = keyof Ticket;
export type Module = "sales" | "payments" | "entry" | "catalogue";
export type Use = "read" | "write";

export const FIELDS: readonly Field[] = ["order", "show", "seat", "price", "currency", "status", "barcode", "scannedAt", "providerCharge", "providerStatus", "amountRefunded"];

export function canEnter(t: Ticket): string | null {
  if (t.status === "refunded") return "refunded";
  if (t.status !== "paid") return "not paid";
  if (t.scannedAt) return `used at ${t.scannedAt}`;
  return null;
}

export class SalesTicket {
  readonly order: number;
  readonly seat: string;
  readonly price: Money;
  status: Ticket["status"];

  constructor(order: number, seat: string, price: Money, status: Ticket["status"]) {
    this.order = order;
    this.seat = seat;
    this.price = price;
    this.status = status;
  }

  get barcode(): string {
    return barcodeFor(this.order, this.seat);
  }

  static sell(order: number, seat: string, taken: ReadonlySet<string>): SalesTicket {
    if (taken.has(seat)) throw new SeatTaken(seat);
    return new SalesTicket(order, seat, PRICE, "reserved");
  }
}

export class EntryTicket {
  readonly barcode: string;
  readonly seat: string;
  usedAt: string | null;
  voided: boolean;

  constructor(barcode: string, seat: string, usedAt: string | null, voided: boolean) {
    this.barcode = barcode;
    this.seat = seat;
    this.usedAt = usedAt;
    this.voided = voided;
  }

  admit(at: string): string | null {
    if (this.voided) return "refunded";
    if (this.usedAt) return `used at ${this.usedAt}`;
    this.usedAt = at;
    return null;
  }
}

export interface Payment {
  order: number;
  amount: Money;
  reference: string;
  state: PaymentState;
}

export interface SharedDb {
  seats: { show: string; seat: string }[];
  orders: { id: number; seat: string; total: Money; status: "paid" | "refunded" }[];

  tickets: { order: number; barcode: string; seat: string; status: "valid" | "refunded" }[];
  charges: Payment[];
  scans: { barcode: string; at: string }[];
}

export type SalesEvent =
  | { type: "TicketSold"; order: number; seat: string; barcode: string }
  | { type: "TicketRefunded"; order: number; barcode: string };

export interface OutboxRow {
  event: SalesEvent;
  published: boolean;
}

export interface Query {
  by: "sales" | "entry" | "payments";
  table: "charges" | "orders" | "tickets" | "scans" | "seats";
  columns: readonly string[];
  missing?: string;
}

export interface Translation {
  theirs: readonly [string, string];
  ours: readonly [string, string];
}
