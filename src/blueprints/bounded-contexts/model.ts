import type { Money } from "./money";
import { PaymentProvider, ProviderAdapter, type ProviderCharge, type ProviderRefund, type Translated } from "./provider";
import { EntryTicket, MissingColumn, SEAT_PLAN, SHOW, SalesTicket, SeatTaken, barcodeFor, canEnter, type Field, type Module, type OutboxRow, type Payment, type Query, type SalesEvent, type SharedDb, type Ticket, type Translation, type Use, type VariantId } from "./data";

const FIRST_SEAT = SEAT_PLAN.indexOf("B5");
const ENTRY_COLUMNS: readonly string[] = ["barcode", "seat"];

export class World {
  readonly variant: VariantId;
  readonly provider = new PaymentProvider();
  readonly adapter = new ProviderAdapter(this.provider);
  nextOrder = 1041;
  focus = 0;
  asked = "";
  openOrder: number | null = null;
  draft: SalesTicket | null = null;
  pendingRow: Ticket | null = null;
  seatColumn: "seat" | "place" = "seat";
  query: Query | null = null;
  translation: Translation | null = null;
  readonly uses = new Map<string, Use>();
  readonly touched = new Set<string>();
  private minute = 0;

  readonly one: Ticket[] = [];
  readonly db: SharedDb = { seats: SEAT_PLAN.map((seat) => ({ show: SHOW, seat })), orders: [], tickets: [], charges: [], scans: [] };
  readonly sales: SalesTicket[] = [];
  readonly entry: EntryTicket[] = [];
  readonly payments: Payment[] = [];
  readonly catalogue: readonly string[] = SEAT_PLAN;
  readonly outbox: OutboxRow[] = [];

  constructor(variant: VariantId) {
    this.variant = variant;
    for (const seat of ["B5", "B6", "B7"]) {
      const t = this.reserve(seat);
      if (variant === "one") {
        this.chargeOne();
        this.markPaid();
      } else {
        this.ask(t.price);
        const result = this.chargeTranslated(t);
        this.answered(result.raw.status, result.state);
        this.savePayment(t, result);
      }
      const event = this.commitSale(t);
      if (event) this.handle(event);
    }
    this.canDropSeat("E8");
    this.outbox.length = 0;
    this.scan(barcodeFor(1041, "B5"));
    this.focus = 1043;
    this.query = null;
    this.touched.clear();
  }

  as(module: Module, row: Ticket): Ticket {
    const note = (field: string | symbol, use: Use): void => {
      const key = `${module}.${String(field)}`;
      if (use === "write" || !this.uses.has(key)) this.uses.set(key, use);
      this.touched.add(key);
    };
    return new Proxy(row, {
      get: (target, field) => {
        note(field, "read");
        return target[field as Field];
      },
      set: (target, field, value) => {
        note(field, "write");
        return Reflect.set(target, field, value);
      },
    });
  }

  private rows(module: Module): Ticket[] {
    return this.one.map((t) => this.as(module, t));
  }

  clock(): string {
    const m = 30 + this.minute;
    this.minute += 3;
    return `19:${String(m % 60).padStart(2, "0")}`;
  }

  canDropSeat(seat: string): boolean {
    return !this.rows("catalogue").some((t) => t.show === SHOW && t.seat === seat);
  }

  taken(): Set<string> {
    if (this.variant === "one") return new Set(this.rows("sales").filter((t) => t.status !== "refunded").map((t) => t.seat));
    if (this.variant === "shared") return new Set(this.db.orders.filter((o) => o.status === "paid").map((o) => o.seat));
    return new Set(this.sales.filter((t) => t.status !== "refunded").map((t) => t.seat));
  }

  nextSeat(): string {
    const taken = this.taken();
    for (let i = 0; i < SEAT_PLAN.length; i++) {
      const seat = SEAT_PLAN[(FIRST_SEAT + i) % SEAT_PLAN.length]!;
      if (!taken.has(seat)) return seat;
    }
    throw new SeatTaken(SHOW);
  }

  seatExists(seat: string): boolean {
    this.asked = seat;
    return this.variant === "shared" ? this.db.seats.some((s) => s.seat === seat) : this.catalogue.includes(seat);
  }

  reserve(seat: string): SalesTicket {
    const t = SalesTicket.sell(this.nextOrder, seat, this.taken());
    this.nextOrder += 1;
    this.focus = t.order;
    this.draft = t;
    if (this.variant === "one") {
      this.pendingRow = emptyRow();
      Object.assign(this.as("sales", this.pendingRow), { order: t.order, show: SHOW, seat: t.seat, price: t.price.amount, currency: t.price.currency, status: "reserved", barcode: t.barcode });
    }
    return t;
  }

  private pending(): Ticket {
    if (!this.pendingRow) throw new Error("No ticket is being sold");
    return this.pendingRow;
  }

  chargeOne(): ProviderCharge {
    const t = this.as("payments", this.pending());
    const raw = this.provider.createCharge({ amount: Math.round(t.price * 100), currency: t.currency.toLowerCase(), idempotency_key: `order-${t.order}` });
    t.providerCharge = raw.id;
    t.providerStatus = raw.status;
    return raw;
  }

  markPaid(): void {
    const t = this.as("sales", this.pending());
    if (t.providerStatus === "succeeded") t.status = "paid";
  }

  ask(amount: Money): string {
    const theirs = `${amount.minor} ${amount.currency.toLowerCase()}`;
    this.translation = { theirs: [theirs, ""], ours: [String(amount), ""] };
    return theirs;
  }

  answered(theirs: string, ours: string): void {
    const t = this.translation!;
    this.translation = { theirs: [t.theirs[0], theirs], ours: [t.ours[0], ours] };
  }

  chargeTranslated(t: SalesTicket): Translated<ProviderCharge> {
    return this.adapter.charge(t.price, `order-${t.order}`);
  }

  savePayment(t: SalesTicket, result: Translated<ProviderCharge>): void {
    (this.variant === "shared" ? this.db.charges : this.payments).push({ order: t.order, amount: t.price, reference: result.reference, state: result.state });
    if (result.state === "captured") t.status = "paid";
  }

  commitSale(t: SalesTicket): SalesEvent | null {
    if (this.variant === "one") {
      this.one.push(this.pending());
      this.pendingRow = null;
      return null;
    }
    this.draft = null;
    if (this.variant === "shared") {
      this.db.orders.push({ id: t.order, seat: t.seat, total: t.price, status: "paid" });
      this.db.tickets.push({ order: t.order, barcode: t.barcode, seat: t.seat, status: "valid" });
      return null;
    }
    this.sales.push(t);
    return this.publish({ type: "TicketSold", order: t.order, seat: t.seat, barcode: t.barcode });
  }

  refundable(): number {
    if (this.variant === "one") return [...this.rows("sales")].reverse().find((t) => t.status === "paid")!.order;
    if (this.variant === "shared") return [...this.db.orders].reverse().find((o) => o.status === "paid")!.id;
    return [...this.sales].reverse().find((t) => t.status === "paid")!.order;
  }

  payment(order: number): Payment | undefined {
    return (this.variant === "shared" ? this.db.charges : this.payments).find((p) => p.order === order);
  }

  refundOne(order: number): ProviderRefund {
    const t = this.as("payments", this.one.find((x) => x.order === order)!);
    const raw = this.provider.createRefund({ charge: t.providerCharge ?? "", amount: Math.round(t.price * 100) });
    if (raw.status === "succeeded") {
      t.providerStatus = "refunded";
      t.amountRefunded = raw.amount / 100;
    }
    return raw;
  }

  refundTranslated(order: number): Translated<ProviderRefund> {
    const payment = this.payment(order)!;
    return this.adapter.refund(payment.reference, payment.amount);
  }

  commitRefund(order: number): SalesEvent | null {
    this.focus = order;
    if (this.variant === "one") {
      const t = this.as("sales", this.one.find((x) => x.order === order)!);
      if (t.providerStatus === "refunded") t.status = "refunded";
      return null;
    }
    if (this.variant === "shared") {
      this.db.orders.find((x) => x.id === order)!.status = "refunded";
      this.db.tickets.find((x) => x.order === order)!.status = "refunded";
      return null;
    }
    const t = this.sales.find((x) => x.order === order)!;
    t.status = "refunded";
    return this.publish({ type: "TicketRefunded", order, barcode: t.barcode });
  }

  private publish(event: SalesEvent): SalesEvent {
    if (this.variant === "services") this.outbox.push({ event, published: false });
    return event;
  }

  handle(event: SalesEvent): void {
    if (event.type === "TicketSold") {
      if (!this.entry.some((t) => t.barcode === event.barcode)) this.entry.push(new EntryTicket(event.barcode, event.seat, null, false));
      return;
    }
    const t = this.entry.find((x) => x.barcode === event.barcode);
    if (t) t.voided = true;
  }

  unpublished(): OutboxRow | null {
    return this.outbox.find((r) => !r.published) ?? null;
  }

  rename(): void {
    this.seatColumn = "place";
  }

  entryTicket(barcode: string): EntryTicket | null {
    if (this.variant !== "shared") return this.entry.find((t) => t.barcode === barcode) ?? null;
    const columns = ["order", "barcode", this.seatColumn, "status"];
    const missing = ENTRY_COLUMNS.find((c) => !columns.includes(c));
    if (missing) throw new MissingColumn(missing);
    const row = this.db.tickets.find((t) => t.barcode === barcode);
    if (!row) return null;
    const scan = this.db.scans.find((s) => s.barcode === barcode);
    return new EntryTicket(row.barcode, row.seat, scan?.at ?? null, false);
  }

  scan(barcode: string): { refused: string | null; at: string } {
    const at = this.clock();
    if (this.variant === "one") {
      const row = this.rows("entry").find((t) => t.barcode === barcode);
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

  current(): SalesTicket | null {
    if (this.draft) return this.draft;
    if (this.variant === "shared") {
      const o = this.db.orders.find((x) => x.id === this.focus);
      return o ? new SalesTicket(o.id, o.seat, o.total, o.status) : null;
    }
    return this.sales.find((t) => t.order === this.focus) ?? null;
  }

  currentRow(): Ticket {
    return this.pendingRow ?? this.one.find((t) => t.order === this.focus) ?? emptyRow();
  }

  barcode(): string {
    return this.variant === "one" ? this.currentRow().barcode : (this.current()?.barcode ?? "");
  }

  refunded(barcode: string): boolean {
    if (this.variant === "one") return this.one.some((t) => t.barcode === barcode && t.status === "refunded");
    if (this.variant === "shared") return this.db.tickets.some((t) => t.barcode === barcode && t.status === "refunded");
    return this.sales.some((t) => t.barcode === barcode && t.status === "refunded");
  }
}

function emptyRow(): Ticket {
  return { order: 0, show: "", seat: "", price: 0, currency: "", status: "reserved", barcode: "", scannedAt: null, providerCharge: null, providerStatus: null, amountRefunded: 0 };
}
