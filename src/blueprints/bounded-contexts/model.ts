import { Money } from "./money";
import { PaymentProvider, ProviderAdapter, type PaymentState, type ProviderCharge, type ProviderRefund, type Translated } from "./provider";

export type VariantId = "one" | "shared" | "modules" | "services";

export const PRICE = new Money(45, "EUR");
export const SHOW = "performance 12";
export const SEAT_PLAN: readonly string[] = ["A", "B", "C", "D", "E"].flatMap((row) =>
  Array.from({ length: 8 }, (_, i) => `${row}${i + 1}`),
);
const FIRST_SEAT = SEAT_PLAN.indexOf("B5");

export const barcodeFor = (order: number, seat: string): string => `T${order}-${seat}`;

export class SeatTaken extends Error {}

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

export function canEnter(t: Ticket): string | null {
  if (t.status === "refunded") return "refunded";
  if (t.status !== "paid") return "not paid";
  if (t.scannedAt) return `used at ${t.scannedAt}`;
  return null;
}

export class SalesTicket {
  constructor(
    readonly order: number,
    readonly seat: string,
    readonly price: Money,
    public status: "reserved" | "paid" | "refunded",
  ) {}

  get barcode(): string {
    return barcodeFor(this.order, this.seat);
  }

  static sell(order: number, seat: string, taken: ReadonlySet<string>): SalesTicket {
    if (taken.has(seat)) throw new SeatTaken(seat);
    return new SalesTicket(order, seat, PRICE, "reserved");
  }
}

export class EntryTicket {
  constructor(
    readonly barcode: string,
    readonly seat: string,
    public usedAt: string | null,
    public voided: boolean,
  ) {}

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

export const ENTRY_COLUMNS = ["barcode", "seat"] as const;

export type SalesEvent =
  | { type: "TicketSold"; order: number; seat: string; barcode: string }
  | { type: "TicketRefunded"; order: number; barcode: string };

export const RELAY_MS = 4000;

export interface OutboxRow {
  event: SalesEvent;
  due: number;
}

export class World {
  readonly provider = new PaymentProvider();
  readonly adapter = new ProviderAdapter(this.provider);
  nextOrder = 1041;
  focus = 0;
  private minute = 0;

  readonly one: Ticket[] = [];
  readonly db: SharedDb = { seats: SEAT_PLAN.map((seat) => ({ show: SHOW, seat })), orders: [], tickets: [], charges: [], scans: [] };
  readonly sales: SalesTicket[] = [];
  readonly entry: EntryTicket[] = [];
  readonly payments: Payment[] = [];
  readonly catalogue: readonly string[] = SEAT_PLAN;
  readonly outbox: OutboxRow[] = [];

  constructor(readonly variant: VariantId) {
    for (const seat of ["B5", "B6", "B7"]) {
      const t = this.reserve(seat);
      this.charge(t);
      this.commitSale(t);
    }
    this.deliverAll();
    this.scan(barcodeFor(1041, "B5"));
    const refund = this.refundable();
    if (refund) {
      this.refundPayment(refund);
      this.commitRefund(refund);
    }
    this.deliverAll();
    this.focus = 1043;
  }

  clock(): string {
    const m = 30 + this.minute;
    this.minute += 3;
    return `19:${String(m % 60).padStart(2, "0")}`;
  }

  taken(): Set<string> {
    if (this.variant === "one") return new Set(this.one.filter((t) => t.status !== "refunded").map((t) => t.seat));
    if (this.variant === "shared") return new Set(this.db.orders.filter((o) => o.status === "paid").map((o) => o.seat));
    return new Set(this.sales.filter((t) => t.status !== "refunded").map((t) => t.seat));
  }

  nextSeat(): string | null {
    const taken = this.taken();
    for (let i = 0; i < SEAT_PLAN.length; i++) {
      const seat = SEAT_PLAN[(FIRST_SEAT + i) % SEAT_PLAN.length]!;
      if (!taken.has(seat)) return seat;
    }
    return null;
  }

  seatExists(seat: string): boolean {
    return this.variant === "shared" ? this.db.seats.some((s) => s.seat === seat) : this.catalogue.includes(seat);
  }

  reserve(seat: string): SalesTicket {
    const t = SalesTicket.sell(this.nextOrder, seat, this.taken());
    this.nextOrder += 1;
    return t;
  }

  chargeRaw(t: Ticket): ProviderCharge {
    const raw = this.provider.createCharge({ amount: Math.round(t.price * 100), currency: t.currency.toLowerCase(), idempotency_key: `order-${t.order}` });
    t.providerCharge = raw.id;
    t.providerStatus = raw.status;
    return raw;
  }

  refundRaw(t: Ticket): ProviderRefund {
    const raw = this.provider.createRefund({ charge: t.providerCharge ?? "", amount: Math.round(t.price * 100) });
    if (raw.status === "succeeded") {
      t.providerStatus = "refunded";
      t.amountRefunded = raw.amount;
    }
    return raw;
  }

  charge(t: SalesTicket): void {
    if (this.variant === "one") this.chargeOne(t);
    else this.chargeTranslated(t);
  }

  chargeOne(t: SalesTicket): ProviderCharge {
    const row = this.toRow(t);
    this.pendingRow = row;
    return this.chargeRaw(row);
  }

  chargeTranslated(t: SalesTicket): Translated<ProviderCharge> {
    const result = this.adapter.charge(t.price, `order-${t.order}`);
    const payment: Payment = { order: t.order, amount: t.price, reference: result.reference, state: result.state };
    if (this.variant === "shared") this.db.charges.push(payment);
    else this.payments.push(payment);
    if (result.state === "captured") t.status = "paid";
    return result;
  }

  private pendingRow: Ticket | null = null;

  private toRow(t: SalesTicket): Ticket {
    return {
      order: t.order,
      show: SHOW,
      seat: t.seat,
      price: t.price.amount,
      currency: t.price.currency,
      status: "reserved",
      barcode: t.barcode,
      scannedAt: null,
      providerCharge: null,
      providerStatus: null,
      amountRefunded: 0,
    };
  }

  commitSale(t: SalesTicket): SalesEvent | null {
    switch (this.variant) {
      case "one": {
        const row = this.pendingRow ?? this.toRow(t);
        this.pendingRow = null;
        row.status = row.providerStatus === "succeeded" ? "paid" : "reserved";
        this.one.push(row);
        this.focus = row.order;
        return null;
      }
      case "shared":
        this.db.orders.push({ id: t.order, seat: t.seat, total: t.price, status: "paid" });
        this.db.tickets.push({ order: t.order, barcode: t.barcode, seat: t.seat, status: "valid" });
        this.focus = t.order;
        return null;
      default: {
        this.sales.push(t);
        this.focus = t.order;
        const event: SalesEvent = { type: "TicketSold", order: t.order, seat: t.seat, barcode: t.barcode };
        if (this.variant === "modules") this.handle(event);
        else this.queue(event);
        return event;
      }
    }
  }

  refundable(): number | null {
    if (this.variant === "one") return [...this.one].reverse().find((t) => t.status === "paid")?.order ?? null;
    if (this.variant === "shared") return [...this.db.orders].reverse().find((o) => o.status === "paid")?.id ?? null;
    return [...this.sales].reverse().find((t) => t.status === "paid")?.order ?? null;
  }

  refundPayment(order: number): void {
    if (this.variant === "one") this.refundOne(order);
    else this.refundTranslated(order);
  }

  refundOne(order: number): ProviderRefund | null {
    const row = this.one.find((t) => t.order === order);
    return row ? this.refundRaw(row) : null;
  }

  refundTranslated(order: number): Translated<ProviderRefund> | null {
    const store = this.variant === "shared" ? this.db.charges : this.payments;
    const payment = store.find((p) => p.order === order);
    if (!payment) return null;
    const result = this.adapter.refund(payment.reference, payment.amount);
    payment.state = result.state;
    return result;
  }

  commitRefund(order: number): SalesEvent | null {
    this.focus = order;
    switch (this.variant) {
      case "one": {
        const row = this.one.find((t) => t.order === order);
        if (row) row.status = "refunded";
        return null;
      }
      case "shared": {
        const o = this.db.orders.find((x) => x.id === order);
        if (o) o.status = "refunded";
        const t = this.db.tickets.find((x) => x.order === order);
        if (t) t.status = "refunded";
        return null;
      }
      default: {
        const t = this.sales.find((x) => x.order === order);
        if (!t) return null;
        t.status = "refunded";
        const event: SalesEvent = { type: "TicketRefunded", order, barcode: t.barcode };
        if (this.variant === "modules") this.handle(event);
        else this.queue(event);
        return event;
      }
    }
  }

  private queue(event: SalesEvent): void {
    this.outbox.push({ event, due: performance.now() + RELAY_MS });
  }

  handle(event: SalesEvent): void {
    if (event.type === "TicketSold") {
      if (!this.entry.some((t) => t.barcode === event.barcode)) this.entry.push(new EntryTicket(event.barcode, event.seat, null, false));
    } else {
      const t = this.entry.find((x) => x.barcode === event.barcode);
      if (t) t.voided = true;
    }
  }

  deliver(now: number): SalesEvent | null {
    const row = this.outbox[0];
    if (!row || row.due > now) return null;
    this.outbox.shift();
    this.handle(row.event);
    return row.event;
  }

  deliverAll(): void {
    while (this.deliver(Infinity));
  }

  nextDue(): number | null {
    return this.outbox[0]?.due ?? null;
  }

  pending(barcode: string): OutboxRow | null {
    return this.outbox.find((r) => r.event.barcode === barcode) ?? null;
  }

  oneRow(barcode: string): Ticket | null {
    return this.one.find((t) => t.barcode === barcode) ?? null;
  }

  entryTicket(barcode: string): EntryTicket | null {
    if (this.variant === "shared") {
      const row = this.db.tickets.find((t) => t.barcode === barcode);
      if (!row) return null;
      const picked = Object.fromEntries(ENTRY_COLUMNS.map((c) => [c, row[c]])) as Record<(typeof ENTRY_COLUMNS)[number], string>;
      const scan = this.db.scans.find((s) => s.barcode === barcode);
      return new EntryTicket(picked.barcode, picked.seat, scan?.at ?? null, false);
    }
    return this.entry.find((t) => t.barcode === barcode) ?? null;
  }

  scan(barcode: string): { refused: string | null; at: string } {
    const at = this.clock();
    if (this.variant === "one") {
      const row = this.oneRow(barcode);
      if (!row) return { refused: "unknown barcode", at };
      const refused = canEnter(row);
      if (!refused) row.scannedAt = at;
      return { refused, at };
    }
    const ticket = this.entryTicket(barcode);
    if (!ticket) return { refused: "unknown barcode", at };
    const refused = ticket.admit(at);
    if (!refused && this.variant === "shared") this.db.scans.push({ barcode, at });
    return { refused, at };
  }

  salesStatus(barcode: string): "paid" | "refunded" | "reserved" | null {
    if (this.variant === "one") return this.oneRow(barcode)?.status ?? null;
    if (this.variant === "shared") {
      const t = this.db.tickets.find((x) => x.barcode === barcode);
      return t ? (t.status === "refunded" ? "refunded" : "paid") : null;
    }
    return this.sales.find((t) => t.barcode === barcode)?.status ?? null;
  }

  focusBarcode(): string | null {
    if (this.variant === "one") return this.one.find((t) => t.order === this.focus)?.barcode ?? null;
    if (this.variant === "shared") return this.db.tickets.find((t) => t.order === this.focus)?.barcode ?? null;
    return this.sales.find((t) => t.order === this.focus)?.barcode ?? null;
  }

  marks(): Record<string, string> {
    switch (this.variant) {
      case "one":
        return { db: plural(this.one.length, "ticket row") };
      case "shared":
        return { db: `${plural(this.db.tickets.length, "ticket")}, ${plural(this.db.scans.length, "scan")}` };
      default: {
        const used = this.entry.filter((t) => t.usedAt).length;
        return {
          "sales-db": plural(this.sales.length, "order"),
          "entry-db": `${plural(this.entry.length, "ticket")}, ${used} used`,
          "pay-db": plural(this.payments.length, "payment"),
          "cat-db": plural(this.catalogue.length, "seat"),
        };
      }
    }
  }
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export const ONE_COLUMNS = Object.keys({
  order: 0,
  show: 0,
  seat: 0,
  price: 0,
  currency: 0,
  status: 0,
  barcode: 0,
  scannedAt: 0,
  providerCharge: 0,
  providerStatus: 0,
  amountRefunded: 0,
} satisfies Record<keyof Ticket, number>).length;
